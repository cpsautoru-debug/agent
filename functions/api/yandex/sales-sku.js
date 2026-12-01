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
 if(evidence.issues.length)return json(200,{code:'sad_sales_unavailable',month,reason:'quantity_coverage_incomplete',readOnly:true});
 return json(200,{code:'sad_sales_sku',month,campaignId:149082506,readOnly:true,changedRecords:0,coverageComplete:true,rows:evidence.rows.map(x=>{const gross=moneyComplete?(grossMap.get(x.shopSku)??0):null,refund=moneyComplete?(refundMap.get(x.shopSku)??0):null,cost=Number.isSafeInteger(x.costKopecks)?x.costKopecks*x.deliveredUnits:null;return {sku:x.shopSku,name:x.name,sold:x.deliveredUnits,returned:x.returnedUnits,grossKopecks:gross,refundKopecks:refund,costKopecks:cost,marginBeforeServicesKopecks:[gross,refund,cost].every(Number.isSafeInteger)?gross-refund-cost:null};})});
 }catch{return json(503,{code:'sad_sales_unavailable',month,reason:'source_unavailable'});}
 };
}
export const onRequestGet=createSadSalesSku();
