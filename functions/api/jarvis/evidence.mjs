import {buildCurrentWarehouseUrl,findStore,parseCurrentStock} from '../ms/warehouse-availability.js';
import {buildNamesUrl,extractNames} from '../ms/stock-bystore.js';

const unavailable=reason=>({value:null,status:'unavailable',reason});
export async function readSalesEvidence(env,day){
 // This RPC is a daily accrual control, not sales, cash flow or revenue.
 const out={...unavailable('daily_sales_evidence_not_connected'),ozonAccruals:unavailable('ozon_daily_accruals_unverified')};
 try{
  const rpc=env.OZON_FINANCE_SYNC;
  if(typeof rpc?.getAccrualDailyTotals!=='function')return out;
  const data=await rpc.getAccrualDailyTotals(day,day);
  const d=data?.daily?.[0];
  if(data?.source!=='ozon_seller_api'||data.currency!=='RUB'||data.periodStart!==day||data.periodEnd!==day||
   data.daily.length!==1||d.operationDate!==day||d.status!=='complete'||d.syncComplete!==true||
   d.reconciled!==true||!Number.isSafeInteger(d.recordCount)||d.recordCount<0||
   !Number.isSafeInteger(d.totalKopecks))return out;
  out.ozonAccruals={status:'observed',value:d.totalKopecks,unit:'kopecks',date:day,
   source:'ozon_seller_api',scope:'reconciled_accrual_snapshot_not_sales_or_profit',recordCount:d.recordCount};
 }catch{}
 return out;
}
export function approvedStockScope(raw){
 try{
  if(typeof raw!=='string'||raw.length>3000)return null;
  const s=JSON.parse(raw),valid=x=>typeof x==='string'&&x.length>0&&x.length<=180&&x===x.trim()&&!/[\u0000-\u001f\u007f]/.test(x);
  if(!s||Object.keys(s).sort().join(',')!=='catalogPaths,store,unit'||!valid(s.store)||!valid(s.unit)||
   !Array.isArray(s.catalogPaths)||!s.catalogPaths.length||s.catalogPaths.length>10||
   !s.catalogPaths.every(valid)||new Set(s.catalogPaths).size!==s.catalogPaths.length)return null;
  return s;
 }catch{return null;}
}
export function summarizeScopedStock(lines,names,scope){
 if(!Array.isArray(lines)||lines.length>40||!(names instanceof Map)||names.size!==lines.length)return unavailable('stock_coverage_unverified');
 let positiveUnits=0,negativeUnits=0,positions=0;
 for(const line of lines){
  const item=names.get(line.id);
  if(!item?.name||!item.catalogPath||!Number.isFinite(line.stock))return unavailable('stock_classification_unverified');
  if(!scope.catalogPaths.includes(item.catalogPath))continue;
  if(item.uom!==scope.unit||!Number.isSafeInteger(line.stock))return unavailable('stock_units_unverified');
  positions++;
  if(line.stock>0)positiveUnits+=line.stock;
  if(line.stock<0)negativeUnits+=-line.stock;
 }
 // No selected nonzero positions is not proof the approved catalogue is empty.
 if(!positions)return unavailable('no_classified_nonzero_positions');
 return {value:null,status:'partial',reason:'only_approved_one_store_nonzero_scope',scope:'one_store_selected_catalog_paths_nonzero_only',
  source:'MOYSKLAD_BYSTORE_CURRENT_NONZERO',positiveUnits,negativeUnits,positions,unit:scope.unit,notAvailableToPromise:true};
}
async function limited(response,cap){
 if(response.status!==200||!response.body){await response.body?.cancel().catch(()=>{});throw Error('upstream');}
 const reader=response.body.getReader();let bytes=0,raw='';const decoder=new TextDecoder('utf-8',{fatal:true});
 try{for(;;){const p=await reader.read();if(p.done){raw+=decoder.decode();break;}bytes+=p.value.byteLength;if(bytes>cap)throw Error('limit');raw+=decoder.decode(p.value,{stream:true});}}
 finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(raw);
}
export async function readStockEvidence(env,{fetcher=fetch,wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const scope=approvedStockScope(env.JARVIS_STOCK_SCOPE);
 if(!scope)return unavailable('owner_approved_stock_scope_missing');
 if(typeof env.MS_API_TOKEN!=='string'||!env.MS_API_TOKEN||/\s/.test(env.MS_API_TOKEN))return unavailable('stock_source_unavailable');
 let calls=0;const start=Date.now();
 const get=async(url,cap)=>{
  if(calls>=6||Date.now()-start>20000)throw Error('budget');
  if(calls++)await wait(2000);
  return limited(await fetcher(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+env.MS_API_TOKEN,Accept:'application/json'}}),cap);
 };
 try{
  const store=findStore(await get('https://api.moysklad.ru/api/remap/1.2/entity/store?limit=50&offset=0',65536),scope.store);
  const lines=parseCurrentStock(await get(buildCurrentWarehouseUrl(store.id),262144),store.id);
  if(lines.length>40)return unavailable('stock_snapshot_over_limit');
  const names=new Map();
  for(let i=0;i<lines.length;i+=10){
   const ids=lines.slice(i,i+10).map(x=>x.id),u=new URL(buildNamesUrl(ids));u.searchParams.set('expand','uom');
   const part=extractNames(await get(u.toString(),131072),ids);
   if(part.size!==ids.length)return unavailable('stock_names_unverified');
   for(const [id,item] of part)names.set(id,item);
  }
  return {...summarizeScopedStock(lines,names,scope),observedAt:new Date().toISOString()};
 }catch{return unavailable('stock_source_unavailable');}
}
