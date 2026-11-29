import {assessMarketplaceCoverage} from '../orders/fulfillment-source-coverage.mjs';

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
  let orders=unknown('source_evidence_unavailable'),production=unknown('production_monitor_unavailable');
  try{orders=summarizeSources((await db.prepare('SELECT source,last_success_at,coverage,rows_seen FROM office_order_queue_sync ORDER BY source LIMIT 12').all()).results,t);}catch{}
  try{if(env.MS_PRODUCTION_DB)production=summarizeProduction(await env.MS_PRODUCTION_DB.prepare('SELECT generation,next_offset,total_first_seen,run_status,last_success_ms FROM ms_production_auto_runtime WHERE id=1').first(),t);}catch{}
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Samara',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(t));
  const part=k=>day.find(x=>x.type===k).value;
  return reply(200,{code:'jarvis_overview_readiness',schemaVersion:1,readOnly:true,changedBusinessRecords:0,
   businessDate:[part('year'),part('month'),part('day')].join('-'),observedAt:new Date(t).toISOString(),
   sales:unknown('daily_sales_evidence_not_connected'),stock:unknown('finished_goods_coverage_not_connected'),
   sewingQueue:unknown('live_sewing_queue_not_connected'),orders,production});
 };
}
export const onRequest=createJarvisOverview();
