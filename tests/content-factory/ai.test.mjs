import {test} from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';
import {chooseMedia,inferCategory,generateDraft,MODEL,LIMIT} from '../../workers/content-factory/ai.mjs';
import {createContentApi} from '../../functions/api/content-factory/index.js';
function adapter(){const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../../migrations/content/002_content_ai.sql',import.meta.url),'utf8'));return {prepare(sql){return {bind(...p){return {first:async()=>db.prepare(sql).get(...p)}}}},close:()=>db.close()}}
const payload={response:{title:'Коврики для Весты',text:'Красный кант добавляет акцент в салоне.'}};
const base={topic:'Коврики EVA Веста с красным кантом',category:'covers',channel:'telegram',now:Date.parse('2026-12-25T10:00:00Z')};
test('topic chooses correct category, model and colour, not other model or unconfirmed match',()=>{
 assert.equal(inferCategory(base.topic,'covers'),'mats');
 assert.deepEqual(chooseMedia(base.topic,'mats').map(m=>m.id),['vesta-red']);
 assert.deepEqual(chooseMedia('EVA коврики Granta с красным кантом','mats'),[]);
 assert.deepEqual(chooseMedia('Коврики Kia Rio','mats'),[]);
 assert.equal(inferCategory('замер ковриков','covers'),'measurement');
 assert.equal(chooseMedia('Чехлы Vesta соты','covers')[0].id,'vesta-honeycomb');
});
test('real generator receives only bounded topic, verified business facts; returns draft only; no calls if off',async()=>{
 const db=adapter();let calls=0;
 const ai={run:async(model,p)=>{calls++;assert.equal(model,MODEL);assert.equal(p.max_tokens,1100);assert.match(JSON.stringify(p),/Проверенные сведения/);return payload}};
 await assert.rejects(generateDraft({...base,db,env:{CONTENT_AI:ai}}),/ai_disabled/);
 const x=await generateDraft({...base,db,env:{CONTENT_AI_ENABLED:'yes',CONTENT_AI:ai}});
 assert.equal(x.category,'mats');assert.equal(x.media[0].id,'vesta-red');assert.match(x.text,/t.me\/autosklad63_bot/);assert.equal(x.needsReview,true);assert.equal(x.remaining,LIMIT-1);assert.equal(calls,1);
 await assert.rejects(generateDraft({...base,topic:'пароль: секрет',db,env:{CONTENT_AI_ENABLED:'yes',CONTENT_AI:ai}}),/invalid_topic/);assert.equal(calls,1);db.close();
});
test('daily usage atomic and rejected content not reported successful',async()=>{
 const db=adapter();let calls=0;const env={CONTENT_AI_ENABLED:'yes',CONTENT_AI:{run:async()=>{calls++;return payload}}};
 const all=await Promise.allSettled(Array.from({length:LIMIT+2},()=>generateDraft({...base,env,db})));assert.equal(all.filter(x=>x.status==='fulfilled').length,LIMIT);assert.equal(calls,LIMIT);
 await assert.rejects(generateDraft({...base,env,db}),/ai_daily_limit/);
 const res=await generateDraft({...base,now:base.now+86400000,env,db});assert.equal(res.remaining,LIMIT-1);
 await assert.rejects(generateDraft({...base,now:base.now+86400000,env:{...env,CONTENT_AI:{run:async()=>({response:{title:'Скидка',text:'Всего 2000 руб.'}})}} ,db}),/ai_invalid_output/);db.close()
});
test('generation API denies unauthorized requests, does not use finance database',async()=>{
 const url='https://autosklad63-office-staging.pages.dev/api/content-factory/';
 const req=origin=>new Request(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'generate',...base})});
 const env={CONTENT_FACTORY_DB:{prepare(){assert.fail('database touched')}},CONTENT_AI_ENABLED:'yes',CONTENT_AI:{run(){assert.fail('AI touched')}}};
 assert.equal((await createContentApi({authorize:async()=>401})({request:req(new URL(url).origin),env})).status,401);
 assert.equal((await createContentApi({authorize:async()=>200})({request:req('https://example.org'),env})).status,403);
});
