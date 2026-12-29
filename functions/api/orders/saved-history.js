import {verifySession} from '../auth/session.js';
import {classifyOrderBucket} from './order-buckets.js';
const ORIGIN='https://autosklad63-office-staging.pages.dev';
const PATH='/api/orders/saved-history';
const SOURCES=new Set(['ozon','ozon_fbo','wb','yandex','avito','plamya','dealer_ruslan','dealer_irina']);
export const DATE_EXPR="COALESCE(json_extract(items_json,'$[0].orderTransaction.createdAt'),'')";
const columns='order_key,source,external_id,source_status,production_disposition,items_json,source_checked_at,first_seen_at';
const headers={'Content-Type':'application/json;charset=utf-8','Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});
const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const stamp=v=>/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v||'')&&Number.isFinite(Date.parse(v));
const key=v=>typeof v==='string'&&v.length<=240&&/^AS63:[a-z0-9_.:-]+$/i.test(v);
const samaraStart=d=>new Date(d+'T00:00:00+04:00').toISOString();
const nextDay=d=>new Date(Date.parse(d+'T00:00:00Z')+86400000).toISOString().slice(0,10);
export function querySpec(params){
 const allowed=['source','from','to','cursorDate','cursorKey'];
 if([...params].some(([k])=>!allowed.includes(k)||params.getAll(k).length!==1))throw Error('invalid_filter');
 const source=params.get('source')||'',from=params.get('from')||'',to=params.get('to')||'',cd=params.get('cursorDate'),ck=params.get('cursorKey');
 if(source&&!SOURCES.has(source)||from&&!day(from)||to&&!day(to)||from&&to&&from>to||(cd===null)!==(ck===null)||cd!==null&&(!key(ck)||cd!==''&&!stamp(cd)))throw Error('invalid_filter');
 const where=[],args=[];
 if(source){where.push('source=?');args.push(source);}
 if(from){where.push(DATE_EXPR+'>=?');args.push(samaraStart(from));}
 if(to){where.push(DATE_EXPR+'>? AND '+DATE_EXPR+'<?');args.push('',samaraStart(nextDay(to)));}
 if(cd!==null){where.push('('+DATE_EXPR+',order_key)<(?,?)');args.push(cd,ck);}
 return {sql:'SELECT '+columns+','+DATE_EXPR+' AS created_at FROM office_order_queue '+(where.length?'WHERE '+where.join(' AND ')+' ':'')+'ORDER BY '+DATE_EXPR+' DESC,order_key DESC LIMIT 51',args,filter:{source,from,to}};
}
export function historyPayload(rows,filter){
 const page=rows.slice(0,50),tail=page.at(-1),items=page.map(row=>{
  const c=classifyOrderBucket(row);
  return {key:row.order_key,source:row.source,externalId:row.external_id,status:row.source_status,bucket:c.bucket,createdAt:stamp(row.created_at)?row.created_at:null,firstSeenAt:row.first_seen_at,checkedAt:row.source_checked_at,items:JSON.parse(row.items_json).map(x=>({name:x.name||x.sku||x.itemId,quantity:x.quantity}))};
 });
 return {code:'saved_order_history',orders:items,filter,next:rows.length>50?{cursorDate:tail.created_at,cursorKey:tail.order_key}:null,scope:'saved_mirror_not_all_sales',readOnly:true};
}
export async function onRequestGet({request,env}){
 const url=new URL(request.url);
 if(url.origin!==(env?.OFFICE_RUNTIME_ORIGIN||ORIGIN)||url.pathname!==PATH)return reply(400,{code:'invalid_scope'});
 let spec;try{spec=querySpec(url.searchParams);}catch{return reply(400,{code:'invalid_filter'});}
 if(!env?.OFFICE_SESSION_SECRET||!env.OFFICE_ALLOWED_EMAIL||!env.OZON_FINANCE_DB)return reply(503,{code:'owner_auth_unavailable'});
 let sub;try{sub=await verifySession(request,env.OFFICE_SESSION_SECRET);}catch{}
 if(!sub)return reply(401,{code:'owner_session_required'});
 try{
  const db=env.OZON_FINANCE_DB;
  const user=await db.prepare("SELECT 1 AS allowed FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1").bind(sub,env.OFFICE_ALLOWED_EMAIL).first();
  if(user?.allowed!==1)return reply(403,{code:'owner_only'});
  const result=await db.prepare(spec.sql).bind(...spec.args).all();
  if(!Array.isArray(result.results))throw Error();
  return reply(200,historyPayload(result.results,spec.filter));
 }catch{return reply(503,{code:'saved_history_unavailable'});}
}
export const onRequestPost=()=>reply(405,{code:'method_not_allowed'});
