import {json,verifyYandexOwner} from './finance-source.js';
import {onRequestGet as auditReport} from './report-audit.js';
import {onRequestGet as costAudit} from '../finance/cost-audit.js';
import {reconcileYandexSharedCosts} from '../../../web/office/yandex-cost-crosswalk-core.mjs';
import {collectYandexRealizationCandidates,buildYandexSafeSkuEvidence} from '../../../web/office/yandex-realization-cost-evidence.mjs';
export function createSadSalesSku({audit=auditReport,now=Date.now}={}){
 return async({request,env})=>{
 const u=new URL(request.url),month=u.searchParams.get('month');
 if(request.method!=='GET')return json(405,{code:'method_not_allowed'});
 if(u.pathname!=='/api/yandex/sales-sku'||u.searchParams.size!==1||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||'')||month<'2026-10'||month>=new Date(now()).toISOString().slice(0,7))return json(400,{code:'invalid_month'});
 const auth=await verifyYandexOwner(request,env);if(auth)return json(auth.status,{code:auth.code});
 try{
 const job=await env.OZON_FINANCE_DB.prepare("SELECT report_id,status FROM yandex_finance_report_jobs WHERE month=? AND scope='149082506' AND report_type='realization'").bind(month).first();
 if(job?.status!=='DONE'||!(/^[a-zA-Z0-9_-]{1,255}$/).test(job.report_id||''))return json(200,{code:'sad_sales_unavailable',month,reason:'sad_report_not_ready',readOnly:true});
 const internal=new Request(u.origin+'/api/yandex/report-audit?reportId='+encodeURIComponent(job.report_id),{headers:{Cookie:request.headers.get('Cookie')||''}});
 const response=await audit({request:internal,env});
 if(!response.ok)return json(503,{code:'sad_sales_unavailable',month,reason:'archive_unavailable'});
 const archive=await response.json(),reports={149082506:archive};
 let costs={month,rows:[]};
 try{
  const res=await costAudit({request:new Request(u.origin+'/api/finance/cost-audit?month='+month,{headers:{Cookie:request.headers.get('Cookie')||''}}),env});
  if(res.ok)costs=reconcileYandexSharedCosts(collectYandexRealizationCandidates(reports,month),await res.json(),month);
 }catch{}
 const evidence=buildYandexSafeSkuEvidence(costs,reports);
 const grossMap=new Map(),refundMap=new Map();
 let moneyComplete=true;
 for(const [sheetName,field,map] of [['delivered.json','deliveredPriceSumWithVatAndNoDiscounts',grossMap],['returned.json','returnPriceSumWithVatAndNoDiscounts',refundMap]]){
  const s=archive.sheets?.find(x=>x.sheet===sheetName),items=s?.realizationSkuSummaries;
  if(!Array.isArray(items)||s.sumFields?.[field]?.present!==s.rows||s.sumFields[field].invalid!==0||items.some(x=>x.invalidMoneyRows!==0||!Number.isSafeInteger(x.grossKopecks))||items.reduce((n,x)=>n+x.grossKopecks,0)!==s.sumFields[field].totalKopecks||s.recognizedShopRows!==s.rows||s.shops?.some(x=>x.partnerId!==149082506)){moneyComplete=false;break;}
  for(const x of items)map.set(x.shopSku,x.grossKopecks);
 }
 let promotion=null;
 try{
  const load=async type=>{
   const job=await env.OZON_FINANCE_DB.prepare("SELECT report_id,status FROM yandex_finance_report_jobs WHERE month=? AND scope='all' AND report_type=?").bind(month,type).first();
   if(job?.status!=='DONE'||!/^[a-zA-Z0-9_-]{1,255}$/.test(job.report_id||''))return null;
   const res=await audit({request:new Request(u.origin+'/api/yandex/report-audit?reportId='+encodeURIComponent(job.report_id),{headers:{Cookie:request.headers.get('Cookie')||''}}),env});
   const d=res.ok?await res.json():null;
   return d?.code==='yandex_report_archive_audited'&&d.readOnly===true&&d.changedRecords===0?d:null;
  };
  const [services,payments]=await Promise.all([load('services'),load('payments')]);
  const sheets=services?.sheets;
  const kinds=['boost.json','cpm-boost.json'];
  const parts=kinds.map(k=>{
   if(!Array.isArray(sheets))return {type:k,expenseKopecks:null,reason:'services_archive_unavailable'};
   const matches=sheets.filter(s=>s.sheet===k);
   if(matches.length!==1)return {type:k,expenseKopecks:null,reason:matches.length?'duplicate_sheet':'sheet_absent'};
   const s=matches[0],v=s.sumFields?.servicePrice;
   if(!Number.isSafeInteger(s.rows)||s.rows<0||!v||v.present!==s.rows||v.invalid!==0||!Number.isSafeInteger(v.totalKopecks))return {type:k,expenseKopecks:null,reason:'money_incomplete'};
   if(!Array.isArray(s.shops)||s.recognizedShopRows!==s.rows||s.shops.some(x=>x.partnerId!==149082506)){
    const known=s.shops?.find(x=>x.partnerId===149082506)?.amounts?.servicePrice;
    const others=(s.shops||[]).reduce((n,x)=>n+(Number.isSafeInteger(x.amounts?.servicePrice)?x.amounts.servicePrice:0),0);
    return {type:k,expenseKopecks:null,confirmedSadKopecks:Number.isSafeInteger(known)?known:null,unassignedKopecks:Number.isSafeInteger(v.totalKopecks-others)?v.totalKopecks-others:null,reason:'shop_scope_incomplete',rows:s.rows,recognizedRows:s.recognizedShopRows,identityCoverage:s.shopIdentityEvidence?.present??null};
   }
   return {type:k,expenseKopecks:v.totalKopecks,reason:null};
  });
  const ps=payments?.sheets?.find(s=>s.sheet==='transaction_date.json'),ledger=ps?.paymentOrderLedger;
  const monthOf=v=>typeof v==='string'?(/^\d{2}\.\d{2}\.\d{4}$/.test(v)?v.slice(6,10)+'-'+v.slice(3,5):/^\d{4}-\d{2}-\d{2}$/.test(v)?v.slice(0,7):null):null;
  const valid=Array.isArray(ledger)&&ledger.length===ps.rows&&ledger.every(x=>x.partnerId===149082506&&Number.isSafeInteger(x.amountKopecks)&&monthOf(x.transactionDate))&&ledger.reduce((n,x)=>n+x.amountKopecks,0)===ps.sumFields?.transactionSum?.totalKopecks;
  const normalize=v=>String(v??'').normalize('NFKC').replace(/ё/g,'е').replace(/\s+/g,' ').trim().toLocaleLowerCase('ru');
  const discounts=valid?-ledger.filter(x=>monthOf(x.transactionDate)===month&&['скидка за участие в совместных акциях','возврат скидки за участие в совместных акциях'].includes(normalize(x.source))).reduce((n,x)=>n+x.amountKopecks,0):null;
  promotion={source:'SAD_REPORT_ARCHIVES',month,paidPromotionKopecks:parts.length===2&&parts.every(x=>Number.isSafeInteger(x.expenseKopecks))?parts.reduce((n,x)=>n+x.expenseKopecks,0):null,byType:parts,discountsKopecks:discounts,attributedSalesVerified:false,includedInExistingFinance:true};
 }catch{}
 if(evidence.issues.length)return json(200,{code:'sad_sales_unavailable',month,reason:'quantity_coverage_incomplete',readOnly:true});
 return json(200,{code:'sad_sales_sku',month,campaignId:149082506,readOnly:true,changedRecords:0,coverageComplete:true,promotion,rows:evidence.rows.map(x=>{const gross=moneyComplete?(grossMap.get(x.shopSku)??0):null,refund=moneyComplete?(refundMap.get(x.shopSku)??0):null,cost=Number.isSafeInteger(x.costKopecks)?x.costKopecks*x.deliveredUnits:null;return {sku:x.shopSku,name:x.name,sold:x.deliveredUnits,returned:x.returnedUnits,grossKopecks:gross,refundKopecks:refund,costKopecks:cost,marginBeforeServicesKopecks:[gross,refund,cost].every(Number.isSafeInteger)?gross-refund-cost:null};})});
 }catch{return json(503,{code:'sad_sales_unavailable',month,reason:'source_unavailable'});}
 };
}
export const onRequestGet=createSadSalesSku();
