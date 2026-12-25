import { onRequestGet as ownerSession } from '../auth/me.js';
import { makeStore } from '../../../workers/content-factory/store.mjs';
import { dateValue,validId } from '../../../workers/content-factory/core.mjs';
import { generateDraft } from '../../../workers/content-factory/ai.mjs';
const DEFAULT_ORIGIN='https://autosklad63-office-staging.pages.dev';
const response=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
const error=(status,code)=>response(status,{code});
const codes={invalid_text:400,invalid_draft:400,invalid_media:400,invalid_receipt:400,invalid_metrics:400,invalid_schedule:400,invalid_id:400,invalid_topic:400,ai_disabled:503,ai_daily_limit:429,ai_invalid_output:502,ai_unavailable:503,invalid_revision:400,checks_required:400,template_incomplete:400,not_found:404,conflict:409};
async function readBody(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return null;
 let bytes=0;const chunks=[];const reader=req.body?.getReader();if(!reader)return null;
 while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>18000){await reader.cancel();return null}chunks.push(value)}
 const all=new Uint8Array(bytes);let at=0;for(const chunk of chunks){all.set(chunk,at);at+=chunk.byteLength}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all))}catch{return null}
}
const realAuth=async(request,env)=>(await ownerSession({request,env})).status;
export function createContentApi({authorize=realAuth,now=Date.now}={}){
 return async({request,env})=>{
  const u=new URL(request.url),origin=env?.CONTENT_OFFICE_ORIGIN||DEFAULT_ORIGIN;
  if(u.origin!==origin||!['/api/content-factory','/api/content-factory/'].includes(u.pathname))return error(400,'invalid_scope');
  if(!['GET','POST'].includes(request.method))return error(405,'method_not_allowed');
  if(request.method==='POST'&&(request.headers.get('Origin')!==origin||request.headers.get('Sec-Fetch-Site')==='cross-site'||u.search))return error(403,'origin_not_allowed');
  let auth;try{auth=await authorize(request,env)}catch{return error(503,'auth_unavailable')}
  if(auth!==200)return error([401,403].includes(auth)?auth:503,'owner_session_required');
  if(!env?.CONTENT_FACTORY_DB||env.CONTENT_FACTORY_DB===env.OZON_FINANCE_DB)return error(503,'content_storage_unavailable');
  const db=env.CONTENT_FACTORY_DB,store=makeStore(db);
  try{
   if(request.method==='GET'){
    if(u.searchParams.has('id')){
     if(u.searchParams.size!==1||!validId(u.searchParams.get('id')))return error(400,'invalid_id');
     const post=await store.get(u.searchParams.get('id'));if(!post)return error(404,'not_found');
     return response(200,{post,events:await store.events(post.id)})
    }
    const from=u.searchParams.get('from'),to=u.searchParams.get('to');
    if(u.searchParams.size&&(!from||!to||u.searchParams.size!==2||!dateValue(from)||!dateValue(to)||Date.parse(to)<=Date.parse(from)||Date.parse(to)-Date.parse(from)>63*86400000))return error(400,'invalid_range');
    const posts=await store.list({from,to});
    const state=await db.prepare("SELECT checked_at,mode,telegram_configured,telegram_enabled,vk_configured,vk_enabled,last_result FROM content_runtime_status WHERE singleton=1").first();
    const fresh=!!state&&Date.parse(state.checked_at)>=now()-15*60000&&Date.parse(state.checked_at)<=now()+60000;
    const flag=(k)=>({configured:fresh&&state[k+'_configured']===1,enabled:fresh&&state[k+'_enabled']===1});
    return response(200,{posts,connection:{schedulerSeen:!!state,fresh,checkedAt:state?.checked_at??null,mode:fresh?state.mode:'unknown',channels:{telegram:flag('telegram'),vk:flag('vk')}},limit:100,aiEnabled:env.CONTENT_AI_ENABLED==='yes'&&typeof env.CONTENT_AI?.run==='function'});
   }
   const b=await readBody(request);if(!b||Array.isArray(b)||typeof b!=='object')return error(400,'invalid_body');
   const t=now();let result;
   switch(b.action){
    case 'generate':return response(200,{draft:await generateDraft({env,db,topic:b.topic,category:b.category,channel:b.channel,now:t})});
    case 'create':result=await store.create(b.draft,t);break;
    case 'edit':result=await store.edit(b.id,b.revision,b.draft,t);break;
    case 'schedule':result=await store.schedule(b.id,b.revision,b.checks,t);break;
    case 'external':result=await store.markExternal(b.id,b.revision,b.checks,t);break;
    case 'cancel':result=await store.cancel(b.id,b.revision,t);break;
    case 'confirm':{
      const p=await store.get(b.id);if(!p)return error(404,'not_found');
      if(p.channel==='vk'&&!/^[1-9]\d{0,17}$/.test(env.CONTENT_VK_GROUP_ID||''))return error(503,'vk_group_unverified');
      result=await store.confirmExternal(b.id,b.revision,b.url,t,env.CONTENT_VK_GROUP_ID);break
    }
    case 'metrics':result=await store.metrics(b.id,b.metrics,t);break;
    default:return error(400,'invalid_action')
   }
   return response(b.action==='create'?201:200,{post:result})
  }catch(e){const code=String(e?.message||'');return codes[code]?error(codes[code],code):error(503,'content_storage_unavailable')}
 }
}
export const onRequest=createContentApi();
