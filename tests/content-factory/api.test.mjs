import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createContentApi} from '../../functions/api/content-factory/index.js';
import {buildAdapters} from '../../workers/content-factory/publish.mjs';
import {createScheduler} from '../../workers/content-factory/scheduler.mjs';
const now=Date.parse('2027-01-03T10:00:00Z'),origin='https://autosklad63-office-staging.pages.dev',url=origin+'/api/content-factory/';
const fixture={id:'11111111-1111-4111-8111-111111111111',channel:'telegram',category:'covers',title:'ТЕСТ',text:'Вымышленный материал',assetType:'text',asset:'',date:'2027-01-03T10:05:00.000Z',factsSource:'Вымышленный источник'};
const fakeEnv={CONTENT_PUBLISH_MODE:'live',CONTENT_TELEGRAM_ENABLED:'yes',CONTENT_TELEGRAM_TOKEN:'123456:fictional_fixture_token_123456',CONTENT_TELEGRAM_CHANNEL:'@autosklad63_tlt',CONTENT_VK_ENABLED:'yes',CONTENT_VK_TOKEN:'fictional_vk_fixture_token_123456',CONTENT_VK_GROUP_ID:'12345'};
function dbAdapter(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../../migrations/content/001_content_factory.sql',import.meta.url),'utf8'));
 return {prepare(sql){let a=[];return {bind(...p){a=p;return this},async first(){return db.prepare(sql).get(...a)??null},async all(){return {results:db.prepare(sql).all(...a)}},async run(){return {meta:db.prepare(sql).run(...a)}}}},close(){db.close()}}
}
const req=(body=null,site=origin)=>new Request(url,body?{method:'POST',headers:{'Content-Type':'application/json',Origin:site},body:JSON.stringify(body)}:{});
test('private API denies unauthenticated and cross-origin calls before database',async()=>{
 const unsafe={CONTENT_FACTORY_DB:{prepare(){assert.fail('database touched')}}};
 assert.equal((await createContentApi({authorize:async()=>401})({request:req(),env:unsafe})).status,401);
 assert.equal((await createContentApi({authorize:async()=>200})({request:req({action:'create',draft:fixture},'https://evil.test'),env:unsafe})).status,403);
});
test('content store never falls back to finance D1',async()=>{
 const api=createContentApi({authorize:async()=>200,now:()=>now});
 assert.equal((await api({request:req(),env:{OZON_FINANCE_DB:{prepare(){assert.fail('finance touched')}}}})).status,503);
});
test('API create schedule/list cancel validation; secrets absent from response',async()=>{
 const env={CONTENT_FACTORY_DB:dbAdapter(),...fakeEnv},api=createContentApi({authorize:async()=>200,now:()=>now});
 const call=body=>api({request:req(body),env});
 assert.equal((await call({action:'create',draft:fixture})).status,201);
 const result=await call({action:'schedule',id:fixture.id,revision:1,checks:{facts:true,rights:true}});
 assert.equal(result.status,200);assert.equal((await result.json()).post.state,'scheduled');
 assert.equal((await call({action:'edit',id:fixture.id,revision:2,draft:fixture})).status,409);
 let response=await call(null);let json=await response.json();assert.equal(json.posts.length,1);assert.equal(json.connection.schedulerSeen,false);assert.ok(!JSON.stringify(json).includes(fakeEnv.CONTENT_TELEGRAM_TOKEN));
 assert.equal((await call({action:'cancel',id:fixture.id,revision:1})).status,200);
});
test('adapter has zero network in test/disabled modes; exact destinations and provider evidence',async()=>{
 assert.deepEqual(buildAdapters({...fakeEnv,CONTENT_PUBLISH_MODE:'test'},()=>assert.fail('network')),{});assert.deepEqual(buildAdapters({...fakeEnv,CONTENT_TELEGRAM_CHANNEL:'@someone_else',CONTENT_VK_ENABLED:'no'},()=>assert.fail('network')),{});
 const calls=[];const f=async(u,o)=>{calls.push({u,b:Object.fromEntries(o.body)});return Response.json(u.includes('telegram')?{ok:true,result:{chat:{username:'autosklad63_tlt'},message_id:7}}:{response:{post_id:8}})};
 const a=buildAdapters(fakeEnv,f);
 assert.deepEqual(await a.telegram({id:fixture.id,channel:'telegram',asset_type:'photo',asset:'https://autosklad63.ru/photos/a.jpg',text:fixture.text}),{id:'7',url:'https://t.me/autosklad63_tlt/7'});
 assert.deepEqual(await a.vk({id:fixture.id,channel:'vk',asset_type:'photo',asset:'photo-12345_1',text:fixture.text}),{id:'12345_8',url:'https://vk.com/wall-12345_8'});
 assert.equal(calls[0].b.chat_id,'@autosklad63_tlt');assert.equal(calls[1].b.owner_id,'-12345');assert.equal(calls[1].b.from_group,'1');
 await assert.rejects(a.vk({id:fixture.id,channel:'vk',asset_type:'photo',asset:'photo-111_1',text:'x'}));assert.equal(calls.length,2)
});
test('scheduler records heartbeat in test mode without publishing',async()=>{
 const env={CONTENT_FACTORY_DB:dbAdapter(),...fakeEnv,CONTENT_PUBLISH_MODE:'test'};
 const worker=createScheduler({now:()=>now,fetcher:()=>assert.fail('network')});
 await worker.scheduled({},env,{waitUntil:p=>p});
 const api=createContentApi({authorize:async()=>200,now:()=>now});
 const s=await (await api({request:req(),env})).json();
 assert.equal(s.connection.schedulerSeen,true);assert.equal(s.connection.channels.telegram.enabled,false);
});
