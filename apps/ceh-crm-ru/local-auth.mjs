import {randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {createSession,createCrmSession,clearSession,clearCrmSession} from '../../functions/api/auth/session.js';
import {crmIdentity} from '../../functions/api/ceh/crm-auth.mjs';
import {readBoundedJson,localSave,reply} from '../../functions/api/ceh/crm-core.mjs';
export const OWNER_EMAIL='owner@local.invalid';
const loginName=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9._-]{2,63}$/.test(x)?x:null;
const hash=(password,salt)=>scryptSync(password,salt,64).toString('hex');
const dummySalt='synthetic-login-dummy';
const dummyDigest=hash('not-a-real-password',dummySalt);
const safePassword=x=>typeof x==='string'&&x.length>=16&&x.length<=200;
function account(db,login,password,role){
 if(!loginName(login)||!safePassword(password)||!['owner','manager'].includes(role))throw Error('invalid_account');
 const sub='local:'+randomUUID(),salt=randomBytes(24).toString('hex'),digest=hash(password,salt);
 db.prepare('INSERT INTO ceh_local_accounts(login,sub,role,salt,digest) VALUES(?,?,?,?,?)').run(login,sub,role,salt,digest);
 if(role==='owner')db.prepare("INSERT INTO office_authorized_users(google_sub,email,role) VALUES(?,?,'owner')").run(sub,OWNER_EMAIL);
 else db.prepare("INSERT INTO ceh_crm_manager_access(email,google_sub,active) VALUES(?,?,1) ON CONFLICT(email) DO UPDATE SET google_sub=excluded.google_sub,active=1,updated_at=CURRENT_TIMESTAMP").run(login,sub);
 return sub
}
function txn(db,fn){db.exec('BEGIN IMMEDIATE');try{const res=fn();db.exec('COMMIT');return res}catch(e){db.exec('ROLLBACK');throw e}}
export function createOwner(db,login,password){return txn(db,()=>account(db,login,password,'owner'))}
export async function localLogin({request:r,env,db}){
 if(r.method!=='POST'||!localSave(r))return reply(403,{code:'origin'});
 let v;try{v=await readBoundedJson(r,2048)}catch{return reply(400,{code:'invalid'})}
 const login=loginName(v?.login),password=typeof v?.password==='string'&&v.password.length<=200?v.password:'';
 let row;
 try{
  // One indexed row; bounded aggregate attempts across all worker processes.
  const slot=Math.floor(Date.now()/60000);
  const limiter=db.prepare("INSERT INTO ceh_local_login_rate(id,slot,n) VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET n=CASE WHEN slot=excluded.slot THEN n+1 ELSE 1 END,slot=excluded.slot RETURNING n").get(slot);
  if(limiter.n>60)return reply(429,{code:'rate_limit'});
  row=login?db.prepare('SELECT * FROM ceh_local_accounts WHERE login=?').get(login):null;
  const digest=hash(password,row?.salt||dummySalt),target=row?.digest||dummyDigest;
  const good=timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(target,'hex'));
  if(!row||row.active!==1||row.locked_until>Date.now()||!good){
   if(row?.active===1&&row.locked_until<=Date.now())db.prepare('UPDATE ceh_local_accounts SET failures=CASE WHEN failures>=4 THEN 0 ELSE failures+1 END,locked_until=CASE WHEN failures>=4 THEN ? ELSE locked_until END WHERE login=?').run(Date.now()+10*60*1000,login);
   return reply(401,{code:'invalid_credentials'})
  }
  db.prepare('UPDATE ceh_local_accounts SET failures=0,locked_until=0 WHERE login=?').run(login);
 }catch{return reply(503,{code:'auth_unavailable'})}
 const headers=new Headers({'Cache-Control':'no-store','Content-Type':'application/json'});
 if(row.role==='owner'){headers.append('Set-Cookie',clearCrmSession());headers.append('Set-Cookie',await createSession(row.sub,env.OFFICE_SESSION_SECRET))}
 else{headers.append('Set-Cookie',clearSession());headers.append('Set-Cookie',await createCrmSession(row.sub,env.OFFICE_SESSION_SECRET))}
 return new Response(JSON.stringify({authenticated:true,role:row.role}),{headers})
}
export async function localManagerAccess({request:r,env,db}){
 if(!['GET','POST'].includes(r.method))return reply(405,{code:'method'});
 if(r.method==='POST'&&!localSave(r))return reply(403,{code:'origin'});
 const auth=await crmIdentity(r,env);if(auth.role!=='owner')return reply(auth.status||403,{code:'owner_only'});
 try{
  if(r.method==='GET'){
   const rows=db.prepare("SELECT login AS email,active,1 AS joined FROM ceh_local_accounts WHERE role='manager' ORDER BY login LIMIT 101").all();
   return reply(200,{items:rows.slice(0,100),truncated:rows.length>100,local:true})
  }
  const v=await readBoundedJson(r,2048),login=loginName(v?.email||v?.login);
  if(!login||!['invite','revoke'].includes(v?.action))return reply(400,{code:'invalid'});
  const existing=db.prepare('SELECT role,active,sub FROM ceh_local_accounts WHERE login=?').get(login);
  if(existing?.role==='owner'||(v.action==='invite'&&existing?.active===1))return reply(409,{code:'existing_account'});
  if(v.action==='revoke'){
   if(existing?.role!=='manager')return reply(404,{code:'not_found'});
   txn(db,()=>{db.prepare('UPDATE ceh_local_accounts SET active=0 WHERE login=?').run(login);db.prepare('UPDATE ceh_crm_manager_access SET active=0,updated_at=CURRENT_TIMESTAMP WHERE email=?').run(login)});
   return reply(200,{email:login,active:false})
  }
  const password=randomBytes(24).toString('base64url');
  txn(db,()=>{if(existing)db.prepare("DELETE FROM ceh_local_accounts WHERE login=? AND role='manager' AND active=0").run(login);account(db,login,password,'manager')});
  return reply(200,{email:login,active:true,initialPassword:password})
 }catch{return reply(503,{code:'storage_unavailable'})}
}
