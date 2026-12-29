import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initDb} from '../../apps/ceh-crm-ru/sqlite-d1.mjs';
import {createOwner} from '../../apps/ceh-crm-ru/local-auth.mjs';
import {createRuApplication} from '../../apps/ceh-crm-ru/app.mjs';
const origin='https://crm.example.invalid',config={origin,secret:'fixture-secret-'.repeat(8),locationConfirmed:true,autoskladSecret:'a'.repeat(64)};
const db=initDb(':memory:');createOwner(db,'owner','synthetic-owner-password');
const app=createRuApplication({db,config});
function req(path,{body,cookie='',host=origin}={}){return new Request(host+path,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:host,'Content-Type':'application/json','X-Ceh-Action':'save'},body:body?JSON.stringify(body):undefined})}
const getCookie=(response,prefix)=>response.headers.getSetCookie().find(x=>x.startsWith(prefix+'=')&&!x.startsWith(prefix+'=;')).split(';')[0];
test('local deployment fail-closed and no external OAuth route',async()=>{
 assert.throws(()=>createRuApplication({db,config:{...config,locationConfirmed:false}}));
 assert.throws(()=>createRuApplication({db,config:{...config,origin:'http://crm.example.invalid'}}));
 assert.equal((await app(req('/api/ceh/crm'))).status,401);
 assert.equal((await app(req('/api/ceh/crm',{host:'https://evil.invalid'}))).status,403);
 assert.equal((await app(req('/api/auth/google/start'))).status,404);
});
test('local owner credential, manager issuance, contact data, duplicate and revoke',async()=>{
 const owner=await app(req('/api/ceh/local-login',{body:{login:'owner',password:'synthetic-owner-password'}}));
 assert.equal(owner.status,200);const ownerCookie=getCookie(owner,'__Host-office_session');
 const invited=await app(req('/api/ceh/crm-access',{cookie:ownerCookie,body:{email:'manager-fixture',action:'invite'}}));assert.equal(invited.status,200);const {initialPassword}=await invited.json();assert.ok(initialPassword.length>=24);
 const manager=await app(req('/api/ceh/local-login',{body:{login:'manager-fixture',password:initialPassword}}));
 assert.equal(manager.status,200);const managerCookie=getCookie(manager,'__Host-ceh_crm_session');
 assert.equal((await app(req('/api/ceh/crm-access',{cookie:managerCookie}))).status,403);
 assert.equal((await app(req('/api/ceh/records',{cookie:managerCookie}))).status,401);
 assert.equal((await app(req('/api/ceh/crm-access',{cookie:ownerCookie,body:{email:'manager-fixture',action:'invite'}}))).status,409);
 const hook='/api/ceh/crm-webhook/autosklad63/'+config.autoskladSecret,lead={consent:true,externalId:'fixture-order',customer:'Fixture',phone:'+79000000000',product:'Fixture product'};
 const first=await app(req(hook,{body:lead}));assert.equal(first.status,200);assert.equal((await first.json()).duplicate,false);
 assert.equal((await(await app(req(hook,{body:lead}))).json()).duplicate,true);
 const list=await app(req('/api/ceh/crm',{cookie:managerCookie}));assert.equal(list.status,200);assert.equal((await list.json()).items[0].customer,'Fixture');
 const revoke=await app(req('/api/ceh/crm-access',{cookie:ownerCookie,body:{email:'manager-fixture',action:'revoke'}}));assert.equal(revoke.status,200);
 assert.equal((await app(req('/api/ceh/crm',{cookie:managerCookie}))).status,403);
});
