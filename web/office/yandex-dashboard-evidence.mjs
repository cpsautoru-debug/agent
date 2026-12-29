import {restoreYandexReportJobs} from './yandex-finance-job-cache.mjs';
import {buildYandexMonthlyEvidence} from './yandex-month-evidence.mjs';

// Shared read-only monthly Yandex evidence. Only verified source totals are
// retained in memory; never persist signed URLs, raw order rows or customers.
const TYPES=['orders','services','payments'];
const MONTH=/^20\d{2}-(0[1-9]|1[0-2])$/;
const CACHE_MS=5*60*1000;
const cache=new Map();
const pending=new Map();
const known=new Map();
const safeInt=x=>Number.isSafeInteger(x);

export function deriveYandexDashboardEvidence(month,sources){
 if(!MONTH.test(month)||!sources||typeof sources!=='object')
  return {month,status:'unavailable',incomeKopecks:null,
   netProfitKopecks:null,reason:'no_verified_sources'};
 for(const type of TYPES){
  const x=sources[type];
  if(x?.code!=='yandex_report_archive_audited'||x.readOnly!==true||
    x.changedRecords!==0||x.financeProfitVerified!==false||
    !Array.isArray(x.sheets))
   return {month,status:'unavailable',incomeKopecks:null,
    netProfitKopecks:null,reason:'source_'+type+'_not_audited'};
 }
 const result=buildYandexMonthlyEvidence(sources);
 const amount=result.preliminaryOrderAfterServiceKopecks;
 const rows=result.orderMargin?.rows;
 if(!safeInt(amount)||!safeInt(rows)||rows<=0)
  return {month,status:'unavailable',incomeKopecks:null,
   netProfitKopecks:null,reason:'order_margin_coverage_incomplete'};
 return {month,status:'order_income_verified',
  incomeKopecks:amount,orders:rows,
  includedServicesKopecks:result.orderMargin?.commission?.kopecks??null,
  serviceAuditComplete:!result.blocks.includes(
   'service_amount_coverage_incomplete'),
  paymentAuditComplete:!result.blocks.includes(
   'payment_coverage_incomplete'),
  blockers:result.blocks.filter(x=>x!=='sales_returns_and_sku_cogs_not_reconciled'),
  netProfitKopecks:null,
  evidence:'incomeWithoutServices from audited Yandex order-margin sheet; all 3 official reports read-only',
  meaning:'Доход по заказам после уже включённых услуг Яндекса. Не выручка до комиссий, не выплата и не чистая прибыль ИП.'};
}
export function deriveSadOrderIncomeOnly(month,archive){
 const unavailable={month,status:'unavailable',incomeKopecks:null,netProfitKopecks:null,reason:'order_archive_incomplete'};
 if(!MONTH.test(month)||month<'2026-10'||archive?.code!=='yandex_report_archive_audited'||archive.readOnly!==true||archive.changedRecords!==0||archive.financeProfitVerified!==false||!Array.isArray(archive.sheets))return unavailable;
 const sheets=archive.sheets.filter(s=>s.isOrderMarginSource===true&&s.sheet==='services_and_orders_margin.json');
 if(sheets.length!==1)return unavailable;
 const s=sheets[0],v=s.sumFields?.incomeWithoutServices,rows=s.rows,shop=s.shops?.[0];
 if(!safeInt(rows)||rows<=0||s.ordersWithIds!==rows||s.duplicateOrderIds!==0||s.recognizedShopRows!==rows||s.groupingStatus!=='verified_campaign_or_shop_name'||s.shops?.length!==1||shop?.partnerId!==149082506||shop.rows!==rows||v?.present!==rows||v.invalid!==0||!safeInt(v.totalKopecks)||shop.amounts?.incomeWithoutServices!==v.totalKopecks)return unavailable;
 return {month,status:'order_income_partial',incomeKopecks:v.totalKopecks,orders:rows,netProfitKopecks:null,reason:'only_order_margin_archive_verified'};
}

export function rememberYandexDashboardEvidence(snapshot){
 if(!snapshot||!MONTH.test(snapshot.month)||
  snapshot.status!=='order_income_verified'||
  !safeInt(snapshot.incomeKopecks)||!safeInt(snapshot.orders)||
  snapshot.netProfitKopecks!==null)return false;
 known.set(snapshot.month,{...snapshot,checkedAt:Date.now()});
 return true;
}
export function lastYandexDashboardEvidence(month){
 const x=known.get(month);
 return x&&Date.now()-x.checkedAt<CACHE_MS?{...x}:null;
}
export async function loadYandexDashboardEvidence({
 month,fetcher=fetch,storage=typeof window!=='undefined'?
  window.localStorage:null,force=false}={}){
 if(!MONTH.test(month))return {month,status:'unavailable',incomeKopecks:null,
  netProfitKopecks:null,reason:'invalid_month'};
 const jobs=restoreYandexReportJobs(storage);
 let ids=TYPES.map(type=>{
  const job=jobs.get(month+':all:'+type);
  return job?.status==='DONE'&&job.audited===true&&job.noData!==true?
   job.reportId:null;
 });
 if(ids.some(id=>!id)){
  // Fresh browsers have no audited local cache, but verified report IDs
  // already exist in owner-protected D1. Use them as locators ONLY:
  // the archive itself must still pass all three independent audits.
  try{
   const response=await fetcher('/api/yandex/report-jobs?month='+
    encodeURIComponent(month),{method:'GET',credentials:'same-origin',
    cache:'no-store',signal:AbortSignal.timeout(15000),
    headers:{accept:'application/json'}});
   if(response.ok){
    const data=await response.json();
    if(data?.code==='yandex_report_jobs_saved'&&
       data.readOnly===true&&Array.isArray(data.jobs)){
     ids=ids.map((id,i)=>{
      if(id)return id;
      const matching=data.jobs.filter(job=>
       job?.month===month&&job.scope==='all'&&
       job.reportType===TYPES[i]&&job.status==='DONE'&&
       /^[a-zA-Z0-9_-]{1,255}$/.test(job.reportId||''));
      return matching.length===1?matching[0].reportId:null;
     });
    }
   }
  }catch{/* No fabricated value if D1 or owner session is unavailable. */}
 }
 if(!ids[0])
  return {month,status:'unavailable',incomeKopecks:null,
   netProfitKopecks:null,reason:'verified_report_ids_missing'};
 const k=month+':'+ids.join(':');
 const cached=cache.get(k);
 if(!force&&cached&&Date.now()-cached.time<CACHE_MS)
  return {...cached.value};
 if(pending.has(k))return pending.get(k);
 const work=(async()=>{
  try{
   const data=await Promise.all(ids.map(async id=>{
    if(!id)return null;
    try{const r=await fetcher('/api/yandex/report-audit?reportId='+encodeURIComponent(id),{
     method:'GET',credentials:'same-origin',cache:'no-store',
     signal:AbortSignal.timeout(30000),headers:{accept:'application/json'}});
     return r.ok?await r.json():null;
    }catch{return null;}
   }));
   const source=Object.fromEntries(TYPES.map((type,i)=>[type,data[i]]));
   let evidence=deriveYandexDashboardEvidence(month,source);
   if(evidence.status!=='order_income_verified'){
    const partial=deriveSadOrderIncomeOnly(month,source.orders);
    if(partial.status==='order_income_partial')evidence=partial;
   }
   if(evidence.status==='order_income_verified'&&
      typeof window!=='undefined'&&
      typeof window.dispatchEvent==='function')
    window.dispatchEvent(new CustomEvent('yandex-financial-sources-audited',{
     detail:{month,sources:source}}));
   if(evidence.status==='order_income_verified'){
    rememberYandexDashboardEvidence(evidence);
    cache.set(k,{time:Date.now(),value:evidence});
   }else if(evidence.status==='order_income_partial'){
    cache.set(k,{time:Date.now(),value:evidence});
   }
   return evidence;
  }catch{
   return {month,status:'unavailable',incomeKopecks:null,
    netProfitKopecks:null,reason:'archive_read_failed'};
  }finally{pending.delete(k);}
 })();
 pending.set(k,work);
 return work;
}
