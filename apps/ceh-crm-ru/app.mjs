import {readFileSync} from 'node:fs';
import {sqliteD1} from './sqlite-d1.mjs';
import {createOfficeMirror} from './office-mirror.mjs';
import {setupAvailable,ownerSetup} from './owner-setup.mjs';
import {localLogin,localManagerAccess,OWNER_EMAIL} from './local-auth.mjs';
import {onRequest as records} from '../../functions/api/ceh/records.js';
import {onRequest as crm} from '../../functions/api/ceh/crm.js';
import {onRequestGet as history} from '../../functions/api/ceh/crm-history.js';
import {onRequest as webhook} from '../../functions/api/ceh/crm-webhook/[source]/[key].js';
import {onRequestPost as logout} from '../../functions/api/ceh/crm-logout.js';
import {crmIdentity} from '../../functions/api/ceh/crm-auth.mjs';
import {reply} from '../../functions/api/ceh/crm-core.mjs';
const root=new URL('../../',import.meta.url);
const secureHeaders={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
function secure(response){const h=new Headers(response.headers);for(const [k,v] of Object.entries(secureHeaders))h.set(k,v);return new Response(response.body,{status:response.status,headers:h})}
function file(path,contentType,transform=x=>x){return new Response(transform(readFileSync(new URL(path,root),'utf8')),{headers:{'Content-Type':contentType+'; charset=utf-8'}})}
export function createRuApplication({db,config}){
 const origin=new URL(config.origin);if(origin.protocol!=='https:'||origin.origin!==config.origin)throw Error('canonical_https_origin_required');
 if(config.locationConfirmed!==true||typeof config.secret!=='string'||config.secret.length<48)throw Error('ru_host_confirmation_and_secret_required');
 const env={CEH_PERSONAL_DATA_LOCATION:'RU_LOCAL',CEH_CRM_RUNTIME:'ru-local',CEH_WORKSPACE_ORIGIN:origin.origin,
  OFFICE_ALLOWED_EMAIL:OWNER_EMAIL,OFFICE_SESSION_SECRET:config.secret,OZON_FINANCE_DB:sqliteD1(db),
  CEH_AUTOSKLAD_WEBHOOK_SECRET:config.autoskladSecret||'',CEH_VESTA_WEBHOOK_SECRET:config.vestaSecret||'',CEH_VESTA_HOSTS:config.vestaHosts||'vesta63.ru,www.vesta63.ru'};
 const office=config.officeMirror===true?createOfficeMirror({db,config,snapshots:config.officeSnapshots||{}}):null;
 return async request=>{
  const url=new URL(request.url);if(url.origin!==origin.origin)return secure(reply(403,{code:'origin'}));
  const ctx={request,env,db},path=url.pathname;let r;
  try{
   if(path==='/api/ceh/owner-setup')return secure(await ownerSetup(request,db,config.ownerSetup));
   if(path==='/owner-setup.html'||path==='/owner-setup-client.mjs'){
    if(request.method!=='GET'||!setupAvailable(db,config.ownerSetup))return secure(reply(404,{code:'setup_unavailable'}));
    return secure(file('apps/ceh-crm-ru/'+path.slice(1),path.endsWith('.html')?'text/html':'text/javascript'));
   }
   if(office){const candidate=await office(request);if(candidate!==null)return secure(candidate);}
   if(path==='/api/ceh/local-login')r=await localLogin(ctx);
   else if(path==='/api/ceh/crm-access')r=await localManagerAccess(ctx);
   else if(path==='/api/ceh/crm')r=await crm(ctx);
   else if(path==='/api/ceh/records')r=await records(ctx);
   else if(path==='/api/ceh/crm-history'&&request.method==='GET')r=await history(ctx);
   else if(path==='/api/ceh/crm-logout'&&request.method==='POST')r=await logout(ctx);
   else if(path==='/api/ceh/workspace-records'){
    // This owner-only module comes from the staff/documents release.
    try{
   if(path==='/api/ceh/owner-setup')return secure(await ownerSetup(request,db,config.ownerSetup));
   if(path==='/owner-setup.html'||path==='/owner-setup-client.mjs'){
    if(request.method!=='GET'||!setupAvailable(db,config.ownerSetup))return secure(reply(404,{code:'setup_unavailable'}));
    return secure(file('apps/ceh-crm-ru/'+path.slice(1),path.endsWith('.html')?'text/html':'text/javascript'));
   }
   if(office){const candidate=await office(request);if(candidate!==null)return secure(candidate);}const workspace=await import('../../functions/api/ceh/workspace-records.js');r=await workspace.onRequest(ctx)}
    catch{r=reply(503,{code:'workspace_module_unavailable'})}
   }else if(path.startsWith('/api/ceh/crm-webhook/')){
    const m=path.match(/^\/api\/ceh\/crm-webhook\/(autosklad63|vesta63)\/([A-Za-z0-9_-]{32,160})$/);
    r=m?await webhook({...ctx,params:{source:m[1],key:m[2]}}):reply(404,{code:'not_found'})
   }else if(path==='/api/ceh/local-role'&&request.method==='GET'){
    const a=await crmIdentity(request,env);r=a.role?reply(200,{role:a.role}):reply(a.status,{code:'access'})
   }else if(request.method==='GET'||request.method==='HEAD'){
    if(path==='/'||path==='/crm-manager.html')r=file('web/office/crm-manager.html','text/html',s=>s.replace('href="/#cehSales"',(office?'href="/office.html#cehSales" id="officeLink" hidden':'href="https://autosklad63-office-staging.pages.dev/#cehSales" id="officeLink" hidden')).replace('href="/api/auth/google/start?next=crmManager"','href="/local-login.html"').replace('Войти через Google','Войти в CRM').replace('Сотрудник входит с приглашённым Google-адресом.','Сотрудник входит через локальную учётную запись. Пароль показывается один раз.').replace('Email Google <input type="email"','Логин <input type="text"').replace('Доступ менеджеров</h2>','Доступ менеджеров</h2>').replace('</main>','<section id="workspaceOwner" hidden><h2>Сотрудники и документы</h2><p>Данные хранятся здесь, в российской базе. Только для владельца.</p><div id="workspaceTabs"></div></section></main>').replace('</body>','<script type="module" src="/local-workspace.mjs"></script></body>'));
    else if(path==='/crm-manager.css')r=file('web/office/crm-manager.css','text/css');
    else if(path==='/crm-manager.mjs')r=file('web/office/crm-manager.mjs','text/javascript',s=>s.replace("Войдите с разрешённым Google-аккаунтом.","Войдите с локальной учётной записью.").replace("await api('/api/ceh/crm-access',{email,action});$('accessNotice').textContent='Изменение сохранено.';","const result=await api('/api/ceh/crm-access',{email,action});$('accessNotice').textContent=result.initialPassword?'Логин: '+result.email+' · начальный пароль: '+result.initialPassword+' (скопируйте сейчас, повторно не показывается)':'Изменение сохранено.';").replace("$('access').hidden=false;","$('access').hidden=false;$('officeLink').hidden=false;"));
    else if(path==='/local-login.html')r=file('apps/ceh-crm-ru/local-login.html','text/html');
    else if(path==='/local-login.mjs')r=file('apps/ceh-crm-ru/local-login.mjs','text/javascript');
    else if(path==='/local-workspace.mjs')r=file('apps/ceh-crm-ru/local-workspace.mjs','text/javascript');
    else if(path==='/ceh-workspace-records.mjs')r=file('web/office/ceh-workspace-records.mjs','text/javascript');
    else r=reply(404,{code:'not_found'})
   }else r=reply(405,{code:'method'});
   return secure(r)
  }catch{return secure(reply(503,{code:'unavailable'}))}
 }
}
