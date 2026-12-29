import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createSocialMarketingApi,POSTS_SQL,OBSERVATIONS_SQL} from '../../functions/api/marketing/social.js';
import {buildSocialReport,rangeFor} from '../../workers/content-factory/social-report.mjs';
import {makeStore} from '../../workers/content-factory/store.mjs';
const now=Date.parse('2027-01-03T10:00:00Z'),origin='https://autosklad63-office-staging.pages.dev',url=origin+'/api/marketing/social';
const fixture={id:'11111111-1111-4111-8111-111111111111',channel:'telegram',category:'covers',title:'ТЕСТ',text:'Вымышленный материал',assetType:'text',asset:'',date:'2027-01-03T10:05:00.000Z',factsSource:'Вымышленный источник'};
function dbAdapter(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../../migrations/content/001_content_factory.sql',import.meta.url),'utf8'));
 db.exec(readFileSync(new URL('../../migrations/content/003_social_daily_observations.sql',import.meta.url),'utf8'));
 return {db,prepare(sql){let a=[];return {bind(...p){a=p;return this},async first(){return db.prepare(sql).get(...a)??null},async all(){return {results:db.prepare(sql).all(...a)}},async run(){return {meta:db.prepare(sql).run(...a)}}}},close(){db.close()}}
}
const api=createSocialMarketingApi({authorize:async()=>200,now:()=>now}),call=(env,path=url)=>api({request:new Request(path),env});
test('owner gate, exact scope, GET only and dedicated storage',async()=>{
 const noTouch={prepare(){assert.fail('database touched')}};
 const blocked=createSocialMarketingApi({authorize:async()=>401,now:()=>now});
 assert.equal((await blocked({request:new Request(url),env:{CONTENT_FACTORY_DB:noTouch}})).status,401);
 assert.equal((await call({CONTENT_FACTORY_DB:noTouch},url+'?days=100')).status,400);
 assert.equal((await call({CONTENT_FACTORY_DB:noTouch},url+'?days=7&days=7')).status,400);
 assert.equal((await call({CONTENT_FACTORY_DB:noTouch},'https://evil.test/api/marketing/social')).status,400);
 assert.equal((await api({request:new Request(url,{method:'POST'}),env:{CONTENT_FACTORY_DB:noTouch}})).status,405);
 assert.equal((await call({CONTENT_FACTORY_DB:noTouch,OZON_FINANCE_DB:noTouch})).status,503);
});
test('actual observations stay separate from absent metrics and publisher credentials',async()=>{
 const d=dbAdapter(),st=makeStore(d),env={CONTENT_FACTORY_DB:d,CONTENT_VK_GROUP_ID:'12345',CONTENT_TELEGRAM_TOKEN:'fixture_secret_not_returned'};
 await st.create(fixture,now-60000);await st.markExternal(fixture.id,1,{facts:true,rights:true},now-60000);
 await st.confirmExternal(fixture.id,1,'https://t.me/autosklad63_tlt/7',now-60000);
 await st.metrics(fixture.id,{reach:12,clicks:0,leads:null,source:'fixture report',observedAt:'2027-01-02T19:59:00.000Z'},now);
 await st.metrics(fixture.id,{reach:14,clicks:0,leads:null,source:'fixture report',observedAt:'2027-01-02T20:01:00.000Z'},now);
 await st.metrics(fixture.id,{reach:15,clicks:0,leads:null,source:'fixture report',observedAt:'2027-01-03T09:00:00.000Z'},now);
 const response=await call(env),j=await response.json();assert.equal(response.status,200);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.equal(j.posts.length,1);assert.equal(j.posts[0].reach,15);assert.equal(j.posts[0].clicks,0);assert.equal(j.posts[0].leads,null);
 assert.equal(j.posts[0].views,null);assert.equal(j.channels.find(c=>c.type==='telegram-bot').activeUsers,null);
 assert.deepEqual(j.observations.map(x=>[x.day,x.reach]),[['2027-01-03',15],['2027-01-02',12]]);
 assert.equal(j.channels.find(c=>c.type==='telegram-channel').metrics.reach.value,15);
 assert.equal(j.channels.find(c=>c.type==='telegram-channel').metrics.clicks.value,0);
 assert.equal(j.channels.find(c=>c.type==='telegram-channel').metrics.leads.value,null);
 assert.equal(j.channels.find(c=>c.key==='vk:12345').publication.status,'unverified');
 assert.ok(!JSON.stringify(j).includes('fixture_secret_not_returned'));
 assert.equal(j.coverage.providerCoverage,'not_verified');
 const before=d.db.prepare('SELECT count(*) n FROM content_social_daily_observations').get().n;
 await call(env);assert.equal(d.db.prepare('SELECT count(*) n FROM content_social_daily_observations').get().n,before);
 d.close();
});
test('indexed date reads are bounded; migration replay does not duplicate',async()=>{
 const d=dbAdapter(),r=rangeFor(7,now);
 const explain=(sql,...args)=>d.db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(x=>x.detail).join(' ');
 assert.match(explain(POSTS_SQL,r.from,r.to,101),/SEARCH.*content_posts_social_published/);
 assert.match(explain(OBSERVATIONS_SQL,r.fromDay,r.toDay,201),/SEARCH.*content_social_daily_by_day/);
 d.db.exec(readFileSync(new URL('../../migrations/content/003_social_daily_observations.sql',import.meta.url),'utf8'));
 d.close();
});
test('invalid receipts and truncated publication list do not imply coverage',()=>{
 const r=rangeFor(7,now);
 const make=i=>({id:'fixture'+i,channel:'telegram',title:'Fixture',state:'published',external_url:'https://t.me/autosklad63_tlt/'+(i+1),published_at:new Date(now).toISOString(),metrics_at:null,reach:999});
 const result=buildSocialReport({posts:[{...make(1),external_url:'https://evil.test/x'},...Array.from({length:100},(_,i)=>make(i))],range:r,now});
 assert.equal(result.coverage.postsTruncated,true);assert.equal(result.posts.length,99);
 assert.equal(result.posts[0].reach,null);
 assert.equal(result.channels.find(c=>c.type==='telegram-channel').metrics.reach.value,null);
 assert.equal(result.channels.find(c=>c.type==='telegram-channel').analytics,'not_verified');
});
