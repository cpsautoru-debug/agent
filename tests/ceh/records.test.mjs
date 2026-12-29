import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSession} from '../../functions/api/auth/session.js';
import {onRequest} from '../../functions/api/ceh/records.js';
const db=new DatabaseSync(':memory:');
db.exec("CREATE TABLE office_authorized_users(google_sub text,email text,role text);INSERT INTO office_authorized_users VALUES('fixture','fixture@example.invalid','owner')");
const env={CEH_PERSONAL_DATA_LOCATION:'RU_LOCAL',CEH_CRM_RUNTIME:'ru-local',CEH_WORKSPACE_ORIGIN:'https://example.invalid',OFFICE_SESSION_SECRET:crypto.randomUUID(),OFFICE_ALLOWED_EMAIL:'fixture@example.invalid',OZON_FINANCE_DB:{cehLocalSqlite:true,prepare(sql){
 const query=db.prepare(sql);let params=[];return {bind(...p){params=p;return this},first:()=>query.get(...params),run:()=>({meta:query.run(...params)}),all:()=>({results:query.all(...params)})}
}}};
const cookie=(await createSession('fixture',env.OFFICE_SESSION_SECRET)).split(';')[0];
const origin='https://example.invalid';
const send=(x,headers={})=>onRequest({env,request:new Request(origin+'/api/ceh/records',{method:x?'POST':'GET',headers:{cookie,origin,'X-Ceh-Action':'save','Content-Type':'application/json',...headers},body:x?JSON.stringify(x):undefined})});
const record={kind:'order',id:crypto.randomUUID(),rev:0,customer:'example',product:'sample',created:'2026-12-29',stage:'Заявка',unit:100,count:1,rate:0,paid:0,deadline:'',channel:'',person:'',note:''};
test('Access, validation, save, conflict and reload',async()=>{
 assert.equal((await send(null,{cookie:''})).status,401);
 assert.equal((await send(record,{cookie:''})).status,401);
 assert.equal((await send(record,{origin:'https://other.invalid'})).status,403);
 assert.equal((await send({...record,paid:101})).status,400);
 assert.deepEqual((await (await send()).json()).items,[]);
 assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='ceh_private_register_v2'").get().n,0);
 const {item}=await(await send(record)).json();assert.equal(item.rev,1);
 assert.equal((await send(record)).status,409);
 assert.equal((await send({...item,stage:'Пошив'})).status,200);
 assert.equal((await send(item)).status,409);
 assert.deepEqual((await(await send()).json()).items,[{...item,stage:'Пошив',rev:2}]);
 for(const kind of ['ad','task'])assert.equal((await send({...record,id:crypto.randomUUID(),kind,stage:'Открыто'})).status,200);
});

test('Task priority is validated and persisted, existing records unchanged',async()=>{
 const task={...record,id:crypto.randomUUID(),kind:'task',stage:'Открыто',priority:'Высокий'};
 assert.equal((await send({...task,priority:'wrong'})).status,400);
 assert.equal((await send({...record,id:crypto.randomUUID(),priority:'Высокий'})).status,400);
 const {item}=await(await send(task)).json();assert.equal(item.priority,'Высокий');
 const reload=await(await send()).json();assert.equal(reload.items.find(x=>x.id===task.id).priority,'Высокий');
 assert.equal((await send({...item,priority:'Низкий'})).status,200);
});
