import {readSalesEvidence,readStockEvidence} from './evidence.mjs';
import {assessMarketplaceCoverage} from '../orders/fulfillment-source-coverage.mjs';

import {buildDemand} from '../orders/fulfillment-demand.mjs';
import {classifyCurrentOrder,ORDER_QUEUE_READ_SQL,OPERATIONAL_COUNT_SQL,operationalTruncated,maskUnverifiedFulfillment} from '../orders/persistent-queue.js';
import {readReviews} from '../orders/fulfillment-review.mjs';

const ORIGIN='https://autosklad63-office-staging.pages.dev';
const PATH='/api/jarvis/overview';
const WINDOW=60000;
const enc=new TextEncoder();
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{
 'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'
}});
const validSecret=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const int=n=>Number.isSafeInteger(n)&&n>=0;
const unknown=reason=>({value:null,status:'unavailable',reason});
export async function verifyJarvisSignature(secret,stamp,nonce,signature,now){
 if(!validSecret(secret)||!/^\d{13}$/.test(stamp||'')||
 !/^[a-f0-9]{32}$/.test(nonce||'')||!/^[a-f0-9]{64}$/.test(signature||'')||
 !int(now)||Math.abs(now-Number(stamp))>WINDOW)return false;
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const bytes=Uint8Array.from(signature.match(/../g),x=>parseInt(x,16));
 return crypto.subtle.verify('HMAC',key,bytes,enc.encode(['GET',ORIGIN+PATH,stamp,nonce].join('\n')));
}
export function summarizeSources(rows,now){
 if(!Array.isArray(rows))return unknown('source_evidence_unavailable');
 const coverage=assessMarketplaceCoverage(rows,{now});
 return {status:coverage.complete?'verified':'partial',complete:coverage.complete,
  scope:'open_order_source_coverage_not_sales',sources:coverage.sources.map(s=>{
   const row=rows.find(r=>r.source===s.source),stamp=Date.parse(row?.last_success_at||'');
   const valid=Number.isFinite(stamp)&&stamp<=now;
   return {...s,observedAt:valid?new Date(stamp).toISOString():null};
  })};
}
export function summarizeProduction(row,now){
 if(!row||!int(row.generation)||row.generation===0||!int(row.next_offset)||
 !int(row.total_first_seen)||row.next_offset>row.total_first_seen||
 !int(row.last_success_ms)||row.last_success_ms>now||
 !['scanning','pass_complete','paused','error'].includes(row.run_status))
 return unknown('production_monitor_unavailable');
 const fresh=now-row.last_success_ms<=20*60*1000;
 return {status:fresh?'observed':'stale',observedAt:new Date(row.last_success_ms).toISOString(),
  source:'ms_production_auto_runtime',scope:'historical_scan_progress_not_live_sewing_queue',
  scanned:row.next_offset,totalAtStart:row.total_first_seen,runStatus:row.run_status,
  liveQueueCount:null};
}
export async function readSewingDemand(db,syncRows,now){
 const coverage=assessMarketplaceCoverage(syncRows,{now});
 if(!coverage.complete)return unknown('marketplace_coverage_unverified');
 const [orderResult,count]=await Promise.all([
  db.prepare(ORDER_QUEUE_READ_SQL).all(),db.prepare(OPERATIONAL_COUNT_SQL).first()
 ]);
 if(!Array.isArray(orderResult?.results)||orderResult.results.length>150)return unknown('queue_unavailable');
 const latest=new Map(syncRows.map(r=>[r.source,r.last_success_at]));
 const displayed=orderResult.results.map(r=>{
  const c=classifyCurrentOrder(r,latest),items=JSON.parse(r.items_json);
  if(!Array.isArray(items)||!items.length||items.length>100)throw Error('invalid_items');
  return {...r,items,queue_bucket:c.bucket,queue_reason:c.reason};
 });
 if(operationalTruncated(displayed,count?.n))return unknown('operational_queue_truncated');
 const keys=displayed.filter(o=>o.queue_bucket==='active').map(o=>o.order_key);
 const saved=await readReviews(db,keys);
 if(!Array.isArray(saved?.results))return unknown('allocation_unverified');
 const active=new Set(keys);
 const reviews=saved.results.filter(r=>active.has(r.order_key)).map(r=>({
  ...JSON.parse(r.result_json),orderKey:r.order_key,checkedAt:r.checked_at
 }));
 // Guard against a source refresh between separate read queries.
 const latestRows=(await db.prepare('SELECT source,last_success_at,coverage,rows_seen FROM office_order_queue_sync ORDER BY source LIMIT 12').all()).results;
 if(JSON.stringify(latestRows)!==JSON.stringify(syncRows))return unknown('source_changed_during_read');
 const safe=maskUnverifiedFulfillment(reviews,coverage,false,now);
 const demand=buildDemand(displayed,safe,coverage,{now,truncated:false});
 if(!demand.complete||!int(demand.counts.sewing))return unknown('allocation_unverified');
 return {status:'verified',value:demand.counts.sewing,unit:'units',
  scope:'verified_operational_order_demand_not_production_task_count',
  source:'office_order_queue_and_fulfillment',observedAt:new Date(now).toISOString(),
  approvedForDispatch:false};
}
export function identifyProblems({orders,production,sales,stock,sewingQueue}){
 const problems=[];
 if(orders.complete!==true)problems.push({code:'order_coverage_unverified',action:'Проверить полноту и свежесть источников заказов'});
 if(['stale','unavailable'].includes(production.status)||['paused','error'].includes(production.runStatus))
  problems.push({code:'production_monitor_unverified',action:'Проверить монитор производства'});
 if(sewingQueue.value===null)problems.push({code:'sewing_demand_unverified',action:'Сверить покрытие заказов складом и производством'});
 if(stock.value===null)problems.push({code:'stock_evidence_unavailable',action:'Подтвердить полный охват готовой продукции'});
 if(sales.value===null)problems.push({code:'sales_evidence_unavailable',action:'Подтвердить фактические продажи за день'});
 return problems.slice(0,3).map(x=>({...x,kind:'data_quality',notConfirmedBusinessLoss:true}));
}
export function createJarvisOverview({now=Date.now}={}){
 return async({request,env})=>{
  if(request.method!=='GET')return reply(405,{code:'method_not_allowed'});
  const u=new URL(request.url);
  if(u.origin!==ORIGIN||u.pathname!==PATH||u.search||u.hash)return reply(400,{code:'invalid_scope'});
  if(!validSecret(env?.JARVIS_OVERVIEW_SECRET)||!env.OZON_FINANCE_DB)
   return reply(503,{code:'jarvis_not_configured'});
  const t=now(),stamp=request.headers.get('X-Jarvis-Time'),nonce=request.headers.get('X-Jarvis-Nonce');
  let valid=false;
  try{valid=await verifyJarvisSignature(env.JARVIS_OVERVIEW_SECRET,stamp,nonce,request.headers.get('X-Jarvis-Signature'),t);}catch{}
  if(!valid)return reply(401,{code:'unauthorized'});
  const db=env.OZON_FINANCE_DB;
  try{
   // Only authentication bookkeeping is written. Business tables are never mutated.
   const results=await db.batch([
    db.prepare('DELETE FROM jarvis_overview_nonces WHERE expires_ms < ?').bind(t),
    db.prepare('INSERT OR IGNORE INTO jarvis_overview_nonces(nonce,expires_ms) VALUES (?,?)').bind(nonce,Number(stamp)+WINDOW)
   ]);
   if(results?.[1]?.meta?.changes===0)return reply(401,{code:'unauthorized'});
   if(results?.[1]?.meta?.changes!==1)return reply(503,{code:'auth_unavailable'});
  }catch{return reply(503,{code:'auth_unavailable'});}
  let orders=unknown('source_evidence_unavailable'),production=unknown('production_monitor_unavailable'),sewingQueue=unknown('live_sewing_queue_not_connected');
  try{
   const rows=(await db.prepare('SELECT source,last_success_at,coverage,rows_seen FROM office_order_queue_sync ORDER BY source LIMIT 12').all()).results;
   orders=summarizeSources(rows,t);
   sewingQueue=await readSewingDemand(db,rows,t);
  }catch{sewingQueue=unknown('allocation_unavailable');}
  try{if(env.MS_PRODUCTION_DB)production=summarizeProduction(await env.MS_PRODUCTION_DB.prepare('SELECT generation,next_offset,total_first_seen,run_status,last_success_ms FROM ms_production_auto_runtime WHERE id=1').first(),t);}catch{}
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Samara',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(t));
  const part=k=>day.find(x=>x.type===k).value;
  const businessDate=[part('year'),part('month'),part('day')].join('-');
  const [sales,stock]=await Promise.all([readSalesEvidence(env,businessDate),readStockEvidence(env)]);

  const problems=identifyProblems({orders,production,sales,stock,sewingQueue});
  return reply(200,{code:'jarvis_overview_readiness',schemaVersion:1,readOnly:true,changedBusinessRecords:0,
   businessDate,observedAt:new Date(t).toISOString(),
   sales,stock,sewingQueue,orders,production,problems});
 };
}
export const onRequest=createJarvisOverview();
