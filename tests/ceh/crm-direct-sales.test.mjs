import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {normalizeIncoming,receiptId,validateCrmFields,parseFormEncoded} from '../../functions/api/ceh/crm-core.mjs';
import {createSession,createCrmSession,verifySession} from '../../functions/api/auth/session.js';
import {createGoogleCallbackHandler} from '../../functions/api/auth/google/callback.js';
import {bindApprovedCrmManager,crmIdentity} from '../../functions/api/ceh/crm-auth.mjs';
import {onRequest as records} from '../../functions/api/ceh/records.js';
import {onRequest as crm} from '../../functions/api/ceh/crm.js';
import {onRequest as access} from '../../functions/api/ceh/crm-access.js';
import {onRequestGet as history} from '../../functions/api/ceh/crm-history.js';
import {onRequest as webhook} from '../../functions/api/ceh/crm-webhook/[source]/[key].js';
const origin='https://autosklad63-office-staging.pages.dev';
const db=new DatabaseSync(':memory:');
db.exec("CREATE TABLE office_authorized_users(google_sub text,email text,role text);INSERT INTO office_authorized_users VALUES('owner-id','owner@example.invalid','owner')");
const migration=readFileSync(new URL('../../migrations/office/0002_crm_direct_sales.sql',import.meta.url),'utf8');db.exec(migration);db.exec(migration);
const env={CEH_PERSONAL_DATA_LOCATION:'RU_LOCAL',CEH_CRM_RUNTIME:'ru-local',CEH_WORKSPACE_ORIGIN:origin,OFFICE_SESSION_SECRET:'fixtures-only-'+crypto.randomUUID(),OFFICE_ALLOWED_EMAIL:'owner@example.invalid',
CEH_AUTOSKLAD_WEBHOOK_SECRET:'a'.repeat(64),CEH_VESTA_WEBHOOK_SECRET:'b'.repeat(64),CEH_VESTA_HOSTS:'vesta.example.invalid',OZON_FINANCE_DB:{cehLocalSqlite:true,prepare(sql){
 const q=db.prepare(sql);let p=[];return {bind(...a){p=a;return this},first:async()=>q.get(...p),run:async()=>({meta:q.run(...p)}),all:async()=>({results:q.all(...p)})}
}}};
const session=async sub=>(await createSession(sub,env.OFFICE_SESSION_SECRET)).split(';')[0];
const ownerCookie=await session('owner-id'),managerCookie=(await createCrmSession('mgr-id',env.OFFICE_SESSION_SECRET)).split(';')[0],otherCookie=(await createCrmSession('other-id',env.OFFICE_SESSION_SECRET)).split(';')[0];
const request=(path,cookie,body,headers={})=>new Request(origin+path,{method:body?'POST':'GET',headers:{Cookie:cookie||'',Origin:origin,'Content-Type':'application/json','X-Ceh-Action':'save',...headers},body:body?JSON.stringify(body):undefined});
const invoke=(handler,path,cookie,body,headers)=>handler({env,request:request(path,cookie,body,headers)});
const testLead={consent:true,externalId:'lead-example',customer:'Synthetic customer',phone:'8 (900) 000-00-00',product:'Example covers',productUrl:'https://autosklad63.ru/catalog/?sku=demo&phone=secret&category=covers',note:'example note'};
const webhookCall=(source,key,body)=>webhook({env,params:{source,key},request:request('/api/ceh/crm-webhook/'+source+'/'+key,'',body)});
test('Tilda/website normalization preserves only allowed fields, does not infer payment',async()=>{
 const x=normalizeIncoming('autosklad63',testLead,{hosts:['autosklad63.ru']});
 assert.equal(x.phone,'+79000000000');assert.equal(x.productUrl,'https://autosklad63.ru/catalog/?category=covers&sku=demo');assert.equal(x.paid,0);assert.equal(x.priceKnown,false);
 assert.equal(normalizeIncoming('autosklad63',{...testLead,productUrl:'https://evil.invalid/foo'},{hosts:['autosklad63.ru']}).productUrl,'');
 assert.throws(()=>normalizeIncoming('autosklad63',{...testLead,phone:'invalid'},{hosts:['autosklad63.ru']}));
 assert.ok(!validateCrmFields({productUrl:'javascript:alert(1)'}));
 const t=normalizeIncoming('vesta63',{tranid:'fixture',Name:'Test',Phone:'+79000000001',Comments:'first\nsecond',Url:'https://vesta.example.invalid/form'},{hosts:['vesta.example.invalid']});assert.equal(t.note,'first second');assert.equal(t.sourcePageUrl,'https://vesta.example.invalid/form');
 assert.notEqual(await receiptId('autosklad63','same'),await receiptId('vesta63','same'));
});
test('webhooks authenticated, duplicate retries preserve reviewed order, source immutable',async()=>{
 assert.equal((await webhookCall('autosklad63','wrong',testLead)).status,404);
 assert.equal((await webhookCall('autosklad63',env.CEH_AUTOSKLAD_WEBHOOK_SECRET,{...testLead,externalId:''})).status,400);
 const a=await webhookCall('autosklad63',env.CEH_AUTOSKLAD_WEBHOOK_SECRET,testLead);assert.equal(a.status,200);const {id,duplicate}=await a.json();assert.equal(duplicate,false);
 assert.equal((await invoke(crm,'/api/ceh/crm','')).status,401);
 let list=(await(await invoke(records,'/api/ceh/records',ownerCookie)).json()).items;const item=list.find(x=>x.id===id);assert.equal(item.customer,testLead.customer);
 assert.equal((await invoke(records,'/api/ceh/records',ownerCookie,{...item,source:'vesta63'})).status,400);
 const updated=await invoke(records,'/api/ceh/records',ownerCookie,{...item,stage:'Принят',unit:790000,priceKnown:true});
 assert.equal(updated.status,200);
 assert.equal((await(await webhookCall('autosklad63',env.CEH_AUTOSKLAD_WEBHOOK_SECRET,{...testLead,product:'duplicate rewrite'})).json()).duplicate,true);
 list=(await(await invoke(crm,'/api/ceh/crm',ownerCookie)).json()).items;assert.equal(list.find(x=>x.id===id).stage,'Принят');assert.equal(list.find(x=>x.id===id).product,testLead.product);
 const hist=await invoke(history,'/api/ceh/crm-history?id='+id,ownerCookie);assert.deepEqual((await hist.json()).items.map(x=>x.stage),['Принят','Заявка']);
 const t=await webhookCall('vesta63',env.CEH_VESTA_WEBHOOK_SECRET,{tranid:'lead-tilda',Name:'Test',Phone:'+79000000001',product:'Vesta',product_url:'https://vesta.example.invalid/product'});
 assert.equal(t.status,200);assert.equal(await t.text(),'ok');
});
test('manager preapproval, scoped access, CSRF and immediate revoke',async()=>{
 assert.equal((await crmIdentity(request('/api/ceh/crm',managerCookie),env)).status,403);
 assert.equal(await bindApprovedCrmManager(env.OZON_FINANCE_DB,{email:'manager@example.invalid',sub:'mgr-id'}),false);
 assert.equal((await invoke(access,'/api/ceh/crm-access',ownerCookie,{email:'manager@example.invalid',action:'invite'},{Origin:'https://evil.invalid'})).status,403);
 assert.equal((await invoke(access,'/api/ceh/crm-access',ownerCookie,{email:'manager@example.invalid',action:'invite'})).status,200);
 assert.equal(await bindApprovedCrmManager(env.OZON_FINANCE_DB,{email:'manager@example.invalid',sub:'mgr-id'}),true);
 assert.equal(await bindApprovedCrmManager(env.OZON_FINANCE_DB,{email:'manager@example.invalid',sub:'other-id'}),false);
 assert.equal((await invoke(records,'/api/ceh/records',managerCookie)).status,401);
 assert.equal(await verifySession(request('/api/auth/me',managerCookie.replace('__Host-ceh_crm_session','__Host-office_session')),env.OFFICE_SESSION_SECRET),null);
 assert.equal((await invoke(access,'/api/ceh/crm-access',managerCookie)).status,403);
 assert.equal((await invoke(crm,'/api/ceh/crm',otherCookie)).status,403);
 const list=(await(await invoke(crm,'/api/ceh/crm',managerCookie)).json()).items;
 assert.ok(list.every(x=>x.kind==='order'));
 assert.equal((await invoke(crm,'/api/ceh/crm',managerCookie,{...list[0],rev:0,id:crypto.randomUUID(),kind:'ad',stage:'Открыто'})).status,400);
 assert.equal((await invoke(crm,'/api/ceh/crm',managerCookie,{...list[0],person:'Manager'})).status,200);
 assert.equal((await invoke(access,'/api/ceh/crm-access',ownerCookie,{email:'manager@example.invalid',action:'revoke'})).status,200);
 assert.equal((await invoke(crm,'/api/ceh/crm',managerCookie)).status,403);
});

test('task priority optional and constrained, does not apply to orders',async()=>{
 const task={kind:'task',id:crypto.randomUUID(),rev:0,customer:'',product:'fixture task',channel:'',created:'2026-12-29',person:'',deadline:'',note:'',stage:'Открыто',count:1,unit:0,paid:0,rate:0};
 assert.equal((await invoke(records,'/api/ceh/records',ownerCookie,{...task,priority:'Высокий'})).status,200);
 assert.equal((await invoke(records,'/api/ceh/records',ownerCookie,{...task,id:crypto.randomUUID(),priority:'unknown'})).status,400);
 assert.equal((await invoke(records,'/api/ceh/records',ownerCookie,{...task,id:crypto.randomUUID(),kind:'order',stage:'Заявка',customer:'fixture',priority:'Высокий'})).status,400);
});

test('approved Google manager gets isolated CRM cookie and redirect, not owner session',async()=>{
 const e={...env,GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture'};
 const managerEmail='oauth-manager@example.invalid',sub='oauth-manager-id';
 const invite=await invoke(access,'/api/ceh/crm-access',ownerCookie,{email:managerEmail,action:'invite'});assert.equal(invite.status,200);
 const callback=createGoogleCallbackHandler({fetcher:async()=>Response.json({id_token:'fixture'}),verifyIdentity:async()=>({sub,email:managerEmail})});
 const req=new Request(origin+'/api/auth/google/callback?state=state-example&code=fixture',{headers:{Cookie:'oauth_state=state-example; oauth_verifier=fixture; oauth_return=overview'}});
 const response=await callback({env:e,request:req});assert.equal(response.status,303);assert.equal(response.headers.get('Location'),origin+'/crm-manager.html');
 const cookies=response.headers.getSetCookie();assert.ok(cookies.some(c=>c.startsWith('__Host-ceh_crm_session=')));assert.ok(cookies.some(c=>c.startsWith('__Host-office_session=; Max-Age=0')));
 const crmCookie=cookies.find(c=>c.startsWith('__Host-ceh_crm_session=')).split(';')[0];assert.equal((await crmIdentity(request('/api/ceh/crm',crmCookie),e)).role,'manager');assert.equal(await verifySession(request('/api/auth/me',crmCookie),e.OFFICE_SESSION_SECRET),null);
});

test('Cloudflare runtime fails closed for personal records even if a secret exists',async()=>{
 const cloud={...env,CEH_PERSONAL_DATA_LOCATION:'',CEH_CRM_RUNTIME:''};const req=request('/api/ceh/crm',ownerCookie);
 assert.equal((await crm({env:cloud,request:req})).status,503);
 assert.equal((await webhook({env:cloud,params:{source:'autosklad63',key:env.CEH_AUTOSKLAD_WEBHOOK_SECRET},request:request('/api/ceh/crm-webhook','',testLead)})).status,503);
 const orders=(await(await records({env:cloud,request:request('/api/ceh/records',ownerCookie)})).json()).items;
 assert.ok(orders.every(x=>x.kind!=='order'));
 const existing=(await(await invoke(crm,'/api/ceh/crm',ownerCookie)).json()).items[0];
 assert.equal((await records({env:cloud,request:request('/api/ceh/records',ownerCookie,existing)})).status,503);
});

test('Actual Tilda home/model/cart and messenger consultation aliases, repeated fields and consent',()=>{
 const hosts=['vesta63.ru'];
 const home=normalizeIncoming('vesta63',{tranid:'home-1',formid:'form2483794051',Name:'Fixture',Phone:'+79000000000',comment:'Seat covers',consent_vesta63_20261215:'yes'},{hosts});
 assert.equal(home.sourceFormId,'form2483794051');assert.equal(home.consentStatus,'yes');assert.equal(home.note,'Seat covers');
 assert.throws(()=>normalizeIncoming('vesta63',{tranid:'refusal',Name:'Fixture',Phone:'+79000000000',consent_vesta63_20261215:'no'},{hosts}));
 const form=parseFormEncoded('tranid=consult-1&formid=form2490799001&messenger-type=Max&messenger-id=&messenger-id=%40fixture_max');
 assert.deepEqual(form['messenger-id'],['','@fixture_max']);const consult=normalizeIncoming('vesta63',form,{hosts});
 assert.equal(consult.customer,'Имя не указано');assert.equal(consult.contactMethod,'Max');assert.equal(consult.contactHandle,'@fixture_max');assert.equal(consult.consentStatus,'not_provided');
 const telephone=normalizeIncoming('vesta63',parseFormEncoded('tranid=consult-2&messenger-type=%D0%A2%D0%B5%D0%BB%D0%B5%D1%84%D0%BE%D0%BD&messenger-id=&messenger-id=%2B79000000000'),{hosts});assert.equal(telephone.phone,'+79000000000');
 assert.throws(()=>normalizeIncoming('vesta63',{...form,'messenger-id':['@fixture_max','@different']},{hosts}));
 assert.throws(()=>normalizeIncoming('vesta63',{...form,'messenger-id':'test'},{hosts}));
 assert.throws(()=>normalizeIncoming('vesta63',{...form,'messenger-type':'Телефон','messenger-id':'@fixture_max'},{hosts}));
 const model=normalizeIncoming('vesta63',{tranid:'model-1','Модель':'Priora','Имя':'Fixture','Телефон':'+79000000001','Комментарий':'fixture'},{hosts});assert.equal(model.vehicleModel,'Priora');assert.ok(model.product.includes('уточнить товар'));
 const cart=normalizeIncoming('vesta63',{tranid:'cart-1',Name:'Fixture',Phone:'+79000000001',Email:'fixture@example.invalid',Delivery:'test',paymentsystem:'test','form-spec-comments':'test note',products:[{name:'unverified cart structure'}]},{hosts});assert.equal(cart.product,'Заявка с сайта · уточнить товар');assert.equal(cart.email,'fixture@example.invalid');assert.equal(cart.note,'test note');assert.equal(cart.priceKnown,false);
 const quick=normalizeIncoming('autosklad63',{externalId:'saved-quick-1',car:'Lada Granta',phone:'8 (900) 000-00-00',name:'',note:'fixture',website:'',form:'quick-order',consent:true},{hosts:['autosklad63.ru']});assert.equal(quick.customer,'Имя не указано');assert.equal(quick.vehicleModel,'Lada Granta');assert.equal(quick.productUrl,'');assert.equal(quick.consentStatus,'yes');
 assert.throws(()=>normalizeIncoming('autosklad63',{externalId:'saved-quick-2',car:'Lada Granta',phone:'+79000000001',consent:false},{hosts:['autosklad63.ru']}));
 assert.throws(()=>normalizeIncoming('autosklad63',{externalId:'saved-quick-3',car:'Lada Granta',phone:'+79000000001',consent:true,website:'spam'},{hosts:['autosklad63.ru']}));
});
