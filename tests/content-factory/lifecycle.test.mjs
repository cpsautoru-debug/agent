import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import * as core from '../../workers/content-factory/core.mjs';
import {makeStore} from '../../workers/content-factory/store.mjs';
import {runDue, publishOne} from '../../workers/content-factory/publish.mjs';
const now=Date.parse('2027-01-03T10:00:00Z');
const input={id:'11111111-1111-4111-8111-111111111111',channel:'telegram',category:'installation',title:'ТЕСТ',text:'Вымышленный учебный материал',assetType:'text',asset:'',date:'2027-01-03T10:05:00.000Z',factsSource:'Вымышленная карточка'};
function dbAdapter({d1Style=false}={}){
 const db=new DatabaseSync(':memory:'); db.exec(readFileSync(new URL('../../migrations/content/001_content_factory.sql',import.meta.url),'utf8'));
 return {prepare(sql){let params=[];return {bind(...p){params=p;return this},async first(){return db.prepare(sql).get(...params)??null},async all(){return {results:db.prepare(sql).all(...params)}},async run(){const before=d1Style?db.prepare('SELECT total_changes() AS n').get().n:0;const meta=db.prepare(sql).run(...params);if(d1Style)meta.changes=db.prepare('SELECT total_changes() AS n').get().n-before;return {meta}}}},close(){db.close()}};
}
test('strict validation of dates, destinations and media with no arbitrary host',()=>{
 assert.equal(core.validateDraft(input).channel,'telegram');
 for(const patch of [{channel:'instagram'},{date:'tomorrow'},{text:''},{assetType:'photo',asset:'https://evil.test/foo.jpg'},{assetType:'photo',asset:'https://autosklad63.ru.evil.test/a.jpg'},{channel:'vk',assetType:'photo',asset:'photo-1_2;https://evil.test'}])assert.throws(()=>core.validateDraft({...input,...patch}));
 assert.throws(()=>core.validateDraft({...input,text:'x'.repeat(1025),assetType:'photo',asset:'https://autosklad63.ru/images/a.jpg'}));
});
test('approval checks exact revision, facts and rights',async()=>{
 const st=makeStore(dbAdapter()); const post=await st.create(core.validateDraft(input),now);
 assert.equal(post.state,'draft'); assert.equal(post.revision,1);
 await assert.rejects(st.schedule(post.id,1,{facts:true,rights:false},now));
 const approved=await st.schedule(post.id,1,{facts:true,rights:true},now);
 assert.equal(approved.state,'scheduled');assert.equal(approved.approved_revision,1);
 const amended=await st.edit(post.id,1,core.validateDraft({...input,text:'changed'}),now+1);
 assert.equal(amended.state,'draft');assert.equal(amended.revision,2);assert.equal(amended.approved_revision,null);
 await assert.rejects(st.schedule(post.id,1,{facts:true,rights:true},now));
});
test('same id never creates duplicate or overwrites content',async()=>{
 const st=makeStore(dbAdapter()); await st.create(core.validateDraft(input),now);
 await assert.rejects(st.create(core.validateDraft({...input,text:'different'}),now));
 assert.equal((await st.list()).length,1);
});
test('atomic claim and verified receipt protect no duplicate on concurrent run',async()=>{
 const st=makeStore(dbAdapter());await st.create(core.validateDraft(input),now);await st.schedule(input.id,1,{facts:true,rights:true},now);
 let calls=0;const adapter=async()=>{calls++;return {id:'77',url:'https://t.me/autosklad63_tlt/77'}};
 const t=now+360000;
 await Promise.all([runDue(st,{telegram:adapter},t),runDue(st,{telegram:adapter},t)]);
 assert.equal(calls,1);assert.equal((await st.get(input.id)).state,'published');assert.equal((await st.get(input.id)).external_id,'77');
 await runDue(st,{telegram:adapter},t+9999);assert.equal(calls,1);
});
test('network uncertainty is held, not retried',async()=>{
 const st=makeStore(dbAdapter());await st.create(core.validateDraft(input),now);await st.schedule(input.id,1,{facts:true,rights:true},now);
 let calls=0;const adapter=async()=>{calls++;throw Error('some sensitive payload')};
 await runDue(st,{telegram:adapter},now+360000);await runDue(st,{telegram:adapter},now+370000);
 assert.equal(calls,1);const p=await st.get(input.id);assert.equal(p.state,'review_required');assert.equal(p.last_error,'provider_result_uncertain');
});
test('missed channel disabled and external events are never published automatically',async()=>{
 const st=makeStore(dbAdapter());await st.create(core.validateDraft(input),now);
 await st.markExternal(input.id,1,{facts:true,rights:true},now);
 assert.equal((await st.get(input.id)).state,'external_scheduled');
 await runDue(st,{telegram:async()=>assert.fail('unexpected publish')},now+360000);
 assert.equal((await st.get(input.id)).state,'external_scheduled');
 const id='22222222-2222-4222-8222-222222222222'; await st.create(core.validateDraft({...input,id,text:'Другой вымышленный материал'}),now);await st.schedule(id,1,{facts:true,rights:true},now);
 await runDue(st,{},now+360000);assert.equal((await st.get(id)).state,'scheduled');
});
test('record real external URL and metric source, never invent totals',async()=>{
 const st=makeStore(dbAdapter());await st.create(core.validateDraft(input),now);await st.markExternal(input.id,1,{facts:true,rights:true},now);
 await assert.rejects(st.confirmExternal(input.id,1,'https://evil.test/77',now));
 const p=await st.confirmExternal(input.id,1,'https://t.me/autosklad63_tlt/77',now);assert.equal(p.state,'published');
 await assert.rejects(st.metrics(input.id,{reach:5,clicks:0,leads:0,source:'',observedAt:new Date(now).toISOString()},now));
 await st.metrics(input.id,{reach:5,clicks:0,leads:null,source:'https://t.me/autosklad63_tlt/77',observedAt:new Date(now).toISOString()},now);
 assert.equal((await st.get(input.id)).reach,5);assert.equal((await st.get(input.id)).leads,null);
});
test('cancel scheduled, stale version and interrupted claim cannot be replayed',async()=>{
 const st=makeStore(dbAdapter());await st.create(core.validateDraft(input),now);await st.schedule(input.id,1,{facts:true,rights:true},now);
 await assert.rejects(st.cancel(input.id,2,now)); assert.equal((await st.cancel(input.id,1,now)).state,'cancelled');
 const id='22222222-2222-4222-8222-222222222222';await st.create(core.validateDraft({...input,id}),now);await st.schedule(id,1,{facts:true,rights:true},now);
 assert.equal(await st.claim(id,1,now+360000),true);
 await runDue(st,{telegram:async()=>assert.fail('no claim twice')},now+360000+900000);
 assert.equal((await st.get(id)).state,'review_required');
});
test('same channel/media/date content cannot be queued twice by different IDs, templates not publishable',async()=>{
 const st=makeStore(dbAdapter());await st.create(core.validateDraft(input),now);
 await assert.rejects(st.create(core.validateDraft({...input,id:'22222222-2222-4222-8222-222222222222'}),now));
 const id='33333333-3333-4333-8333-333333333333';
 await st.create(core.validateDraft({...input,id,text:'[Модель автомобиля, материал, дизайн]'}),now);
 await assert.rejects(st.schedule(id,1,{facts:true,rights:true},now));
});

test('Cloudflare D1 counts trigger writes; RETURNING confirms only the intended row',async()=>{
 const db=dbAdapter({d1Style:true}),st=makeStore(db);
 await st.create(input,now);await st.schedule(input.id,1,{facts:true,rights:true},now);
 assert.equal(await st.claim(input.id,1,now+360000),true);
 assert.equal(await st.claim(input.id,1,now+360000),false);
 const result=await st.receipt(input.id,1,{id:'88',url:'https://t.me/autosklad63_tlt/88'},now+360001);
 assert.equal(result.state,'published');assert.equal((await st.events(input.id)).length,4);
 db.close();
});
