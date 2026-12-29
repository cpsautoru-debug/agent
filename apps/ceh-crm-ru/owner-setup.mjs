import {createHash,timingSafeEqual} from 'node:crypto';
import {createOwner} from './local-auth.mjs';
import {readBoundedJson,localSave,reply} from '../../functions/api/ceh/crm-core.mjs';
export function setupAvailable(db,setup,now=Date.now()){
 if(!setup||!/^[a-f0-9]{64}$/.test(setup.hash||'')||!Number.isSafeInteger(setup.expires)||setup.expires<=now||setup.expires>now+86400000)return false;
 try{return db.prepare('SELECT COUNT(*) AS n FROM ceh_local_accounts').get().n===0}catch{return false}
}
export async function ownerSetup(request,db,setup){
 if(!setupAvailable(db,setup))return reply(404,{code:'setup_unavailable'});
 if(request.method!=='POST'||!localSave(request))return reply(403,{code:'origin'});
 let v;try{v=await readBoundedJson(request,2048)}catch{return reply(400,{code:'invalid'})}
 try{
  db.exec("CREATE TABLE IF NOT EXISTS ceh_owner_setup_rate(id INTEGER PRIMARY KEY CHECK(id=1),slot INTEGER NOT NULL,n INTEGER NOT NULL)");
  const slot=Math.floor(Date.now()/60000),limit=db.prepare("INSERT INTO ceh_owner_setup_rate(id,slot,n) VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET n=CASE WHEN slot=excluded.slot THEN n+1 ELSE 1 END,slot=excluded.slot RETURNING n").get(slot);
  if(limit.n>8)return reply(429,{code:'rate_limit'});
  const t=v?.token;
  if(typeof t!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(t)||!timingSafeEqual(createHash('sha256').update(t).digest(),Buffer.from(setup.hash,'hex')))return reply(403,{code:'invalid_setup_code'});
  if(typeof v.login!=='string'||!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(v.login)||typeof v.password!=='string'||v.password.length<16||v.password.length>200)return reply(400,{code:'invalid_credentials'});
  if(!setupAvailable(db,setup))return reply(404,{code:'setup_unavailable'});
  createOwner(db,v.login,v.password);
  return reply(201,{created:true,redirect:'/local-login.html'});
 }catch{return reply(503,{code:'setup_unavailable'})}
}
