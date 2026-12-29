import {verifySession,verifyCrmSession} from '../auth/session.js';
import {normalizeEmail} from './crm-core.mjs';
export async function crmIdentity(request,env){
 if(!env?.OZON_FINANCE_DB||!env.OFFICE_SESSION_SECRET||!env.OFFICE_ALLOWED_EMAIL)return {status:503};
 const ownerSub=await verifySession(request,env.OFFICE_SESSION_SECRET),managerSub=await verifyCrmSession(request,env.OFFICE_SESSION_SECRET);
 if(!ownerSub&&!managerSub)return {status:401};
 try{
  const db=env.OZON_FINANCE_DB;
  if(ownerSub){
   const owner=await db.prepare("SELECT role FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1").bind(ownerSub,env.OFFICE_ALLOWED_EMAIL).first();
   if(owner?.role==='owner')return {role:'owner',sub:ownerSub};
  }
  if(!managerSub)return {status:403};
  const manager=await db.prepare('SELECT email FROM ceh_crm_manager_access WHERE google_sub=? AND active=1 LIMIT 1').bind(managerSub).first();
  return manager?{role:'manager',sub:managerSub,email:manager.email}:{status:403}
 }catch{return {status:503}}
}
// Called only after the existing callback has verified the Google token.
export async function bindApprovedCrmManager(db,claims){
 const email=normalizeEmail(claims?.email);if(!email||typeof claims?.sub!=='string'||!claims.sub)return false;
 try{
  // Pre-approved verified address may bind only once. Revocation blocks later sessions.
  const eligible=await db.prepare('SELECT google_sub FROM ceh_crm_manager_access WHERE email=? AND active=1').bind(email).first();
  if(!eligible||eligible.google_sub&&eligible.google_sub!==claims.sub)return false;
  const result=await db.prepare('UPDATE ceh_crm_manager_access SET google_sub=? WHERE email=? AND active=1 AND (google_sub IS NULL OR google_sub=?)').bind(claims.sub,email,claims.sub).run();
  return result?.meta?.changes===1
 }catch{return false}
}
