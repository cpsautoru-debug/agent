import { createScheduler } from './scheduler.mjs';
import { readiness } from './publish.mjs';
const EXPECTED='autosklad63_content_bot',CHANNEL='@autosklad63_tlt';
const reply=(status)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
const b64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
export async function authorized(request,env,now=Date.now()){
 const u=new URL(request.url);
 if(request.method!=='POST'||u.pathname!=='/tick'||u.search||Number(request.headers.get('Content-Length')||0)!==0||!env?.CONTENT_CRON_PUBLIC_KEY)return false;
 const ts=request.headers.get('X-AS63-Timestamp')||'',sig=request.headers.get('X-AS63-Signature')||'';
 if(!/^\d{10}$/.test(ts)||!/^[A-Za-z0-9+/]{86}==$/.test(sig)||Math.abs(now/1000-Number(ts))>180)return false;
 try{const key=await crypto.subtle.importKey('spki',b64(env.CONTENT_CRON_PUBLIC_KEY),{name:'Ed25519'},false,['verify']);return await crypto.subtle.verify({name:'Ed25519'},key,b64(sig),new TextEncoder().encode('AS63-CONTENT-TICK:v1:'+ts))}catch{return false}
}
async function telegramCheck(env,fetcher) {
 if(!readiness(env).telegram.configured)return 'telegram_not_configured';
 try {
 const query=async(method,body)=>{const r=await fetcher('https://api.telegram.org/bot'+env.CONTENT_TELEGRAM_TOKEN+'/'+method,{method:'POST',body:new URLSearchParams(body),signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error('provider');const j=await r.json();if(!j.ok)throw Error('provider');return j.result};
 const me=await query('getMe',{});if(me?.username!==EXPECTED||me?.is_bot!==true)return 'telegram_wrong_bot';
 const role=await query('getChatMember',{chat_id:CHANNEL,user_id:String(me.id)});
 if(role?.status!=='administrator'||role?.can_post_messages!==true||role?.can_promote_members||role?.can_edit_messages||role?.can_delete_messages||role?.can_change_info||role?.can_invite_users||role?.can_manage_direct_messages)return 'telegram_rights_mismatch';
 return 'telegram_verified';
 }catch{return 'telegram_check_failed'}
}
export function makeTick({now=Date.now,fetcher=fetch,runner=createScheduler({now,fetcher})}={}){
 return {async fetch(request,env,ctx){
 const t=now();if(!await authorized(request,env,t))return reply(404);
 const db=env.CONTENT_FACTORY_DB;if(!db?.prepare)return reply(503);
 try{
 const slot=Math.floor(t/300000);
 const claim=await db.prepare("INSERT INTO content_cron_claim(singleton,slot) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET slot=excluded.slot WHERE content_cron_claim.slot<excluded.slot RETURNING slot").bind(slot).first();
 if(!claim)return reply(204);
 await runner.scheduled({},env,ctx);
 if(env.CONTENT_PUBLISH_MODE!=='live'){
  const result=await telegramCheck(env,fetcher);
  await db.prepare("UPDATE content_runtime_status SET last_result=? WHERE singleton=1").bind(result).run();
 }
 return reply(204);
 }catch{return reply(503)}
 }};
}
export default makeTick();