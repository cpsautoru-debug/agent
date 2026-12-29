import {crmIdentity} from './crm-auth.mjs';
import {reply,crmLocal} from './crm-core.mjs';
export async function onRequestGet({request,env}){
 if(!crmLocal(env,request))return reply(503,{code:'crm_ru_required'});
 const auth=await crmIdentity(request,env);if(!auth.role)return reply(auth.status,{code:'access'});
 const id=new URL(request.url).searchParams.get('id');
 if(!/^[a-f0-9-]{36}$/.test(id||''))return reply(400,{code:'invalid'});
 try{
 const {results}=await env.OZON_FINANCE_DB.prepare('SELECT revision,changed_at,stage,person,unit,paid,note FROM ceh_crm_order_history WHERE order_id=? ORDER BY revision DESC LIMIT 51').bind(id).all();
 return reply(200,{items:results.slice(0,50),truncated:results.length>50,scope:'changes_since_crm_install'})
 }catch{return reply(503,{code:'storage_unavailable'})}
}
