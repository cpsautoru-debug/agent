import {onRequestGet as ownerSession} from '../auth/me.js';
import {storePublicSnapshot,validatePublicSnapshot} from '../../../workers/content-factory/public-telegram.mjs';
const ORIGIN='https://autosklad63-office-staging.pages.dev',PATH='/api/marketing/telegram-public-observation';
const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
const authorize=async(request,env)=>(await ownerSession({request,env})).status;
async function body(request){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))throw Error('invalid_snapshot');
 const reader=request.body?.getReader();if(!reader)throw Error('invalid_snapshot');let n=0,raw='';const d=new TextDecoder('utf-8',{fatal:true});
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>16000){await reader.cancel();throw Error('invalid_snapshot')}raw+=d.decode(value,{stream:true})}
 raw+=d.decode();return JSON.parse(raw);
}
export function createOwnerPublicObservationApi({auth=authorize,now=Date.now}={}){
 return async({request,env})=>{
  const u=new URL(request.url),origin=env?.CONTENT_OFFICE_ORIGIN||ORIGIN;
  if(u.origin!==origin||u.pathname!==PATH||u.search)return reply(400,{code:'invalid_scope'});
  if(request.method!=='POST')return reply(405,{code:'method_not_allowed'});
  if(request.headers.get('Origin')!==origin||request.headers.get('Sec-Fetch-Site')==='cross-site'||request.headers.get('X-Ceh-Action')!=='record_public_telegram')return reply(403,{code:'origin_not_allowed'});
  let allowed;try{allowed=await auth(request,env)}catch{return reply(503,{code:'auth_unavailable'})}
  if(allowed!==200)return reply([401,403].includes(allowed)?allowed:503,{code:'owner_session_required'});
  if(!env?.CONTENT_FACTORY_DB?.prepare||env.CONTENT_FACTORY_DB===env.OZON_FINANCE_DB)return reply(503,{code:'content_storage_unavailable'});
  let snapshot,t=now();try{snapshot=await body(request);if(snapshot.channel!=='@autosklad63_tlt')return reply(400,{code:'invalid_snapshot'});validatePublicSnapshot(snapshot,t)}catch{return reply(400,{code:'invalid_snapshot'})}
  try{return reply(200,{code:'public_telegram_observation_saved',...await storePublicSnapshot(env.CONTENT_FACTORY_DB,'owner_browser_public_preview',snapshot,t)})}
  catch{return reply(503,{code:'content_storage_unavailable'})}
 };
}
export const onRequest=createOwnerPublicObservationApi();
