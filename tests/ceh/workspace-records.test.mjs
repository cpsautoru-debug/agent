import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createSession} from '../../functions/api/auth/session.js';
import {onRequest,validateWorkspaceRecord} from '../../functions/api/ceh/workspace-records.js';
const db=new DatabaseSync(':memory:');
db.exec("CREATE TABLE office_authorized_users(google_sub text,email text,role text);INSERT INTO office_authorized_users VALUES('fixture','fixture@example.invalid','owner');INSERT INTO office_authorized_users VALUES('staff','staff@example.invalid','manager');CREATE TABLE ceh_private_register_v2(id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
const ddl=readFileSync(new URL('../../migrations/office/0003_workspace_records.sql',import.meta.url),'utf8');
db.exec(ddl);db.exec(ddl); // idempotent migration
const env={CEH_PERSONAL_DATA_LOCATION:'RU_LOCAL',CEH_CRM_RUNTIME:'ru-local',CEH_WORKSPACE_ORIGIN:'https://example.invalid',OFFICE_SESSION_SECRET:crypto.randomUUID(),OFFICE_ALLOWED_EMAIL:'fixture@example.invalid',OZON_FINANCE_DB:{prepare(sql){
 const query=db.prepare(sql);let params=[];return {bind(...p){params=p;return this},first:()=>query.get(...params),run:()=>({meta:query.run(...params)}),all:()=>({results:query.all(...params)})}
}}};
const cookie=(await createSession('fixture',env.OFFICE_SESSION_SECRET)).split(';')[0];
const staffCookie=(await createSession('staff',env.OFFICE_SESSION_SECRET)).split(';')[0];
const origin='https://example.invalid';
const send=(x,query='?kind=employee',headers={})=>onRequest({env,request:new Request(origin+'/api/ceh/workspace-records'+query,{method:x?'POST':'GET',headers:{cookie,origin,'X-Ceh-Action':'save','Content-Type':'application/json',...headers},body:x?JSON.stringify(x):undefined})});
const employee={id:crypto.randomUUID(),kind:'employee',rev:0,name:'Example',position:'Worker',department:'Test',phone:'+7 123 456',email:'fixture@example.invalid',status:'active',note:'First note'};
test('Personal-data access is denied on unconfigured/cloud runtime before DB access',async()=>{
 const unavailable={...env,CEH_PERSONAL_DATA_LOCATION:'RU_LOCAL',CEH_CRM_RUNTIME:'cloud',OZON_FINANCE_DB:{prepare(){throw Error('must not access storage')}}};
 const blocked=await onRequest({env:unavailable,request:new Request(origin+'/api/ceh/workspace-records?kind=employee',{headers:{cookie}})});
 assert.equal(blocked.status,503);assert.equal((await blocked.json()).code,'local_storage_required');
 const wrongOrigin=await onRequest({env:{...env,CEH_WORKSPACE_ORIGIN:'https://different.invalid'},request:new Request(origin+'/api/ceh/workspace-records?kind=employee',{headers:{cookie}})});
 assert.equal(wrongOrigin.status,503);
 const cap=await send(null,'?capability=1');assert.deepEqual(await cap.json(),{enabled:true});
});
test('Owner protection, validation, persistence and optimistic conflict',async()=>{
 assert.equal((await send(null,'?kind=employee',{cookie:''})).status,401);
 assert.equal((await send(employee,'',{cookie:staffCookie})).status,403);
 assert.equal((await send(employee,'',{origin:'https://other.invalid'})).status,403);
 for(const changes of [{name:''},{note:'a'.repeat(1201)},{status:'administrator'},{email:'not-an-email'},{role:'owner'},{kind:'other'},{id:'bad'},{phone:'<html>'}])assert.equal((await send({...employee,...changes})).status,400);
 const empty=await(await send()).json();assert.deepEqual(empty.items,[]);
 const {item}=await(await send(employee)).json();assert.equal(item.rev,1);
 assert.equal((await send(employee)).status,409);
 assert.equal((await send({...item,status:'archived'})).status,200);
 assert.equal((await send(item)).status,409);
 const {items}=await(await send()).json();assert.equal(items.length,1);assert.equal(items[0].status,'archived');assert.equal(items[0].note,'First note');assert.equal(items[0].rev,2);
 assert.deepEqual(db.prepare('SELECT action,rev FROM ceh_workspace_record_audit ORDER BY event_id').all().map(x=>[x.action,x.rev]),[['create',1],['update',2]]);
 assert.equal((await send(null,'?kind=other')).status,400);
 assert.equal((await send(null,'?kind=employee&after=wrong')).status,400);
});
test('Document drafts must link to an existing order and persist text',async()=>{
 const orderId=crypto.randomUUID(),doc={id:crypto.randomUUID(),kind:'document',rev:0,orderId,type:'Счёт',title:'Пример',body:'Черновик\nТест',status:'draft'};
 assert.equal(validateWorkspaceRecord(doc),true);
 assert.equal((await send(doc)).status,422);
 db.prepare('INSERT INTO ceh_private_register_v2 VALUES (?,?)').run(orderId,JSON.stringify({kind:'order',unit:0,priceKnown:false}));
 assert.equal((await(await send(doc)).json()).code,'price_unconfirmed');
 const proposal={...doc,id:crypto.randomUUID(),type:'Коммерческое предложение',body:'Сумма не согласована'};
 assert.equal((await send(proposal)).status,200);
 db.prepare('UPDATE ceh_private_register_v2 SET payload=? WHERE id=?').run(JSON.stringify({kind:'order',unit:100,priceKnown:true}),orderId);
 const {item}=await(await send(doc)).json();assert.equal(item.rev,1);
 assert.equal((await send({...item,orderId:crypto.randomUUID()})).status,422);
 assert.equal((await send({...item,body:'Сохранённый текст'})).status,200);
 const {items}=await(await send(null,'?kind=document')).json();const saved=items.find(x=>x.id===doc.id);assert.equal(saved.body,'Сохранённый текст');assert.equal(saved.orderId,orderId);assert.equal(saved.rev,2);
 const {updatedAt,...edit}=saved;
 db.prepare('UPDATE ceh_private_register_v2 SET payload=? WHERE id=?').run(JSON.stringify({kind:'order',unit:0,priceKnown:false}),orderId);
 assert.equal((await(await send({...edit,body:'Новая версия'})).json()).code,'price_unconfirmed');
 assert.equal((await(await send()).json()).items.some(x=>x.kind==='document'),false);
});
