import {readFileSync,existsSync,realpathSync} from 'node:fs';
import {resolve,isAbsolute,dirname,basename} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {sqliteD1} from './sqlite-d1.mjs';
import {OWNER_EMAIL} from './local-auth.mjs';
import {crmIdentity} from '../../functions/api/ceh/crm-auth.mjs';
import {clearSession,clearCrmSession} from '../../functions/api/auth/session.js';
import {onRequestGet as history} from '../../functions/api/orders/saved-history.js';
import {onRequest as social} from '../../functions/api/marketing/social.js';
import {onRequestGet as marketing} from '../../functions/api/marketing/summary.js';
import {onRequest as content} from '../../functions/api/content-factory/index.js';
import {onRequestGet as productionStatus} from '../../functions/api/ms/production-auto-status.js';
import {onRequestGet as profit} from '../../functions/api/ozon/profit.js';
import {onRequestGet as income} from '../../functions/api/finance/income-evidence.js';
import {onRequestGet as tax} from '../../functions/api/finance/marketplace-tax-estimate.js';
import {onRequestGet as wbSaved} from '../../functions/api/wb/saved-report.js';
import {createReadOnlyLocalRpc} from './office-rpc.mjs';

const ROOT=new URL('../../web/office/',import.meta.url);
const type={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css'};
const ORIGIN_RE=/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i;
const headers={'Cache-Control':'private, no-store','Pragma':'no-cache','Vary':'Cookie',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
 'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const response=(status,body)=>Response.json(body,{status,headers});
const redirect=(location)=>new Response(null,{status:302,headers:{...headers,Location:location}});
const ownerSql=/^select (?:role|google_sub|1(?: as)? allowed) from office_authorized_users where google_sub ?= ?\? and email ?= ?\? and role ?= ?'owner' limit 1$/i;
const norm=s=>s.trim().replace(/\s+/g,' ');
const safeRead=s=>typeof s==='string'&&/^(?:SELECT|WITH)\b/i.test(s.trim())&&!/[;]|\b(?:ATTACH|DETACH|INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|PRAGMA|VACUUM|REINDEX)\b/i.test(s);
export function readOnlyBinding(source,authSource){
 // The snapshot may contain former cloud authorization rows. Never use them.
 const src=source&&sqliteD1(source),auth=authSource&&sqliteD1(authSource);
 return {prepare(sql){
   const normalized=norm(sql);
   const owner=ownerSql.test(normalized);
   if(/\boffice_authorized_users\b/i.test(sql)&&!owner)throw Error('owner_query_not_allowlisted');
   if(!owner&&!safeRead(sql))throw Error('read_only_mirror');
   if(!owner&&!src)throw Error('snapshot_missing');
   const stmt=(owner?auth:src).prepare(sql);
   const read={bind(...args){stmt.bind(...args);return read},first:(col)=>stmt.first(col),all:()=>stmt.all(),run:()=>{throw Error('read_only_mirror')}};
   return read;
 }};
}
export function openSnapshots(paths,privateRoot){
 if(!paths||Object.keys(paths).length===0)return {};
 if(!isAbsolute(privateRoot)||!existsSync(privateRoot))throw Error('private_root_missing');
 const root=realpathSync(privateRoot),out={};
 if(/(^|[\\/])public_html([\\/]|$)/i.test(root))throw Error('public_data_forbidden');
 for(const k of ['finance','wb','content','production']){
   const path=paths[k];if(path===undefined)continue;
   if(!isAbsolute(path)||!existsSync(path))throw Error('snapshot_missing_'+k);
   const real=realpathSync(path);
   // A separate immutable file under private-root; no dynamic SQLite database creation.
   if(dirname(real)!==root||!/^[-a-z0-9_.]+\.sqlite$/i.test(basename(real)))throw Error('invalid_snapshot_path');
   out[k]=new DatabaseSync(real,{readOnly:true});
   out[k].exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;');
   const check=out[k].prepare('PRAGMA schema_version').get();
   if(!check||!Number.isInteger(Object.values(check)[0]))throw Error('snapshot_integrity_failed');
 }
 return out;
}
const routes=new Map([
 ['/api/orders/saved-history',{handler:history,need:'finance'}],
 ['/api/marketing/social',{handler:social,need:'content'}],
 ['/api/marketing/summary',{handler:marketing,need:'finance'}],
 ['/api/content-factory',{handler:content,need:'content'}],
 ['/api/content-factory/',{handler:content,need:'content'}],
 ['/api/ms/production-auto-status',{handler:productionStatus,need:'production'}],
 ['/api/ozon/profit',{handler:profit,need:'finance'}],
 ['/api/finance/income-evidence',{handler:income,need:'finance'}],
 ['/api/finance/marketplace-tax-estimate',{handler:tax,need:'finance'}],
 ['/api/wb/saved-report',{handler:wbSaved,need:'wb'}],
]);
const authPaths=new Set(['/api/auth/me','/api/auth/logout','/api/auth/google/start']);
export function createOfficeMirror({db,config,snapshots={}}){
 if(!config.locationConfirmed||!ORIGIN_RE.test(config.origin)||config.secret.length<48)throw Error('local_secure_host_required');
 const authEnv={CEH_PERSONAL_DATA_LOCATION:'RU_LOCAL',CEH_CRM_RUNTIME:'ru-local',CEH_WORKSPACE_ORIGIN:config.origin,
   OFFICE_SESSION_SECRET:config.secret,OFFICE_ALLOWED_EMAIL:OWNER_EMAIL,OZON_FINANCE_DB:sqliteD1(db)};
 // Credentials deliberately not copied from Cloudflare. Initial candidate serves saved local snapshots only.
 const env={...authEnv,OFFICE_RUNTIME_ORIGIN:config.origin,CONTENT_OFFICE_ORIGIN:config.origin,
   OZON_FINANCE_DB:readOnlyBinding(snapshots.finance,db)};
 if(snapshots.content)env.CONTENT_FACTORY_DB=readOnlyBinding(snapshots.content,db);
 if(snapshots.wb){env.WB_REPORT_SNAPSHOT_DB=readOnlyBinding(snapshots.wb,db);env.WB_REPORT_ACCOUNT_ID='4271851';env.WB_REPORT_SAVE_MODE='test-only';}
 if(snapshots.production)env.MS_PRODUCTION_DB=readOnlyBinding(snapshots.production,db);
 let rpcPromise;
 return async request=>{
   const u=new URL(request.url),path=u.pathname;
   if(u.origin!==config.origin)return response(403,{code:'invalid_origin'});
   const document=path==='/office.html';
   const asset=/^\/[a-z0-9][a-z0-9_.-]{0,120}\.(?:css|m?js)$/i.test(path)&&!path.includes('.test.')&&existsSync(new URL(path.slice(1),ROOT));
   // CRM routes and its public login assets are separate from the owner-only mirror.
   if(path.startsWith('/api/ceh/')||/^\/(?:crm-manager|local-login|local-workspace|ceh-workspace-records)\./.test(path)||path==='/')return null;
   if(!authPaths.has(path)&&!document&&!asset&&!path.startsWith('/api/'))return null;
   if(path==='/api/auth/google/start'&&request.method==='GET')return redirect('/local-login.html');
   const actor=await crmIdentity(request,authEnv);
   if(actor.role!=='owner'){
     if(document&&actor.status===401)return redirect('/local-login.html');
     return response(actor.role==='manager'?403:actor.status||403,{code:'owner_required',authenticated:false});
   }
   if(path==='/api/auth/me'&&request.method==='GET')return response(200,{authenticated:true,role:'owner',runtime:'sprinthost'});
   if(path==='/api/auth/logout'&&request.method==='POST'){
      if(request.headers.get('origin')!==u.origin)return response(403,{code:'invalid_origin'});
      const h=new Headers({...headers,'Content-Type':'application/json'});h.append('Set-Cookie',clearSession());h.append('Set-Cookie',clearCrmSession());
      return new Response(JSON.stringify({authenticated:false,loggedOut:true}),{headers:h});
   }
   if(!['GET','HEAD'].includes(request.method))return response(405,{code:'mirror_read_only',readOnly:true});
   if(document||asset){
     const name=document?'index.html':path.slice(1),ext=name.split('.').pop();
     let body=readFileSync(new URL(name,ROOT));
     if(document){
       // Surface the migration status; never display a zero for an unconnected system.
       body=Buffer.from(body.toString('utf8').replace(/<body(?:\s[^>]*)?>/i,m=>m+'<div role="status" style="padding:8px;background:#3f3218;color:#fff;text-align:center">Локальный кабинет · перенос данных · только проверенные источники</div>'));
     }
     return new Response(request.method==='HEAD'?null:body,{headers:{...headers,'Content-Type':type[ext]+'; charset=utf-8'}});
   }
   const route=routes.get(path);
   if(!route||!snapshots[route.need])return response(503,{code:'source_not_migrated',readOnly:true});
   try{
     if(!rpcPromise)rpcPromise=createReadOnlyLocalRpc({...env,OZON_PROFIT_TARGET_ID:'ce9dd331-929d-4c3e-9073-368de3346bc9'}).catch(err=>{rpcPromise=undefined;throw err;});const rpc=await rpcPromise;env.OZON_FINANCE_SYNC=rpc.finance;env.OZON_ADS_WORKER=rpc.ads;
     return await route.handler({request,env})
   }catch{return response(503,{code:'local_snapshot_unavailable',readOnly:true});}
 };
}
