import {crmIdentity} from './crm-auth.mjs';
import {normalizeEmail,readBoundedJson,reply,localSave,crmLocal} from './crm-core.mjs';
export async function onRequest({request:r,env}){
 if(!crmLocal(env,r))return reply(503,{code:'crm_ru_required'});
 if(!['GET','POST'].includes(r.method))return reply(405,{code:'method'});
 if(r.method==='POST'&&!localSave(r))return reply(403,{code:'origin'});
 const auth=await crmIdentity(r,env);if(auth.role!=='owner')return reply(auth.status||403,{code:'owner_only'});
 try{
 const db=env.OZON_FINANCE_DB;
 if(r.method==='GET'){
  const rows=await db.prepare('SELECT email,active,created_at,updated_at,google_sub IS NOT NULL AS joined FROM ceh_crm_manager_access ORDER BY email LIMIT 101').all();
  return reply(200,{items:rows.results.slice(0,100),truncated:rows.results.length>100})
 }
 const v=await readBoundedJson(r,2048),email=normalizeEmail(v?.email);
 if(!email||email===env.OFFICE_ALLOWED_EMAIL.toLowerCase()||!['invite','revoke'].includes(v?.action))return reply(400,{code:'invalid'});
 if(v.action==='invite'){
  await db.prepare("INSERT INTO ceh_crm_manager_access(email,active) VALUES (?,1) ON CONFLICT(email) DO UPDATE SET active=1,updated_at=CURRENT_TIMESTAMP").bind(email).run()
 }else await db.prepare('UPDATE ceh_crm_manager_access SET active=0,updated_at=CURRENT_TIMESTAMP WHERE email=?').bind(email).run();
 return reply(200,{email,active:v.action==='invite'})
 }catch{return reply(503,{code:'storage_unavailable'})}
}
