import {SOURCES,readBoundedText,normalizeIncoming,receiptId,reply,crmLocal} from '../../crm-core.mjs';
const ENV_KEYS={autosklad63:'CEH_AUTOSKLAD_WEBHOOK_SECRET',vesta63:'CEH_VESTA_WEBHOOK_SECRET'};
async function equal(a,b){
 if(typeof b!=='string'||b.length<32||b.length>160||typeof a!=='string'||a.length!==b.length)return false;
 const [x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))));
 let diff=0;const xx=new Uint8Array(x),yy=new Uint8Array(y);for(let i=0;i<xx.length;i++)diff|=xx[i]^yy[i];return diff===0
}
export async function onRequest({request:r,env,params}){
 if(!crmLocal(env,r))return reply(503,{code:'crm_ru_required'});
 if(r.method!=='POST')return reply(405,{code:'method'});
 const source=params?.source;
 if(!Object.hasOwn(SOURCES,source)||!await equal(params?.key,env[ENV_KEYS[source]]))return reply(404,{code:'not_found'});
 if(!env.OZON_FINANCE_DB)return reply(503,{code:'storage_unavailable'});
 const type=r.headers.get('content-type')||'';let body;
 try{
  const raw=await readBoundedText(r,24000);
  if(/^application\/json(?:;|$)/i.test(type))body=JSON.parse(raw);
  else if(/^application\/x-www-form-urlencoded(?:;|$)/i.test(type))body=Object.fromEntries(new URLSearchParams(raw));
  else return reply(415,{code:'content_type'});
  if(source==='vesta63'&&body?.test==='test'&&Object.keys(body).length===1)return new Response('ok',{headers:{'Cache-Control':'no-store'}});
 }catch(err){return reply(err.message==='size'?413:400,{code:'invalid'})}
 try{
  const hosts=source==='autosklad63'?['autosklad63.ru','www.autosklad63.ru']:(env.CEH_VESTA_HOSTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(!hosts.length)return reply(503,{code:'source_not_configured'});
  // Reject malformed leads, never reflect customer data or the capability secret.
  let payload;try{payload=normalizeIncoming(source,body,{hosts,referer:r.headers.get('referer')||''})}catch{return reply(400,{code:'invalid_lead'})}
  const id=await receiptId(source,payload.externalId);
  const result=await env.OZON_FINANCE_DB.prepare('INSERT OR IGNORE INTO ceh_private_register_v2(id,rev,payload,updated) VALUES (?,1,?,CURRENT_TIMESTAMP)').bind(id,JSON.stringify(payload)).run();
  if(result?.meta?.changes!==1&&result?.meta?.changes!==0)return reply(503,{code:'storage_unavailable'});
  // For Tilda, acknowledge only after successful insert or existing stable lead ID.
  if(source==='vesta63')return new Response('ok',{headers:{'Cache-Control':'no-store'}});
  return reply(200,{accepted:true,duplicate:result.meta.changes===0,id});
 }catch{return reply(503,{code:'storage_unavailable'})}
}
