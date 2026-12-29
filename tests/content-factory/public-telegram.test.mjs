import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {parsePublicTelegramHtml,fetchPublicTelegram,validatePublicSnapshot,readPublicTelegram,MAX_HTML,PUBLIC_TELEGRAM_URL} from '../../workers/content-factory/public-telegram.mjs';
import {createPublicTelegramCollector} from '../../workers/content-factory/public-telegram-scheduler.mjs';
import {createOwnerPublicObservationApi} from '../../functions/api/marketing/telegram-public-observation.js';
import {rangeFor} from '../../workers/content-factory/social-report.mjs';
const NOW=Date.parse('2027-01-03T05:00:00Z'),time=new Date(NOW).toISOString();
const html=`<!doctype html><div class="tgme_channel_info_counter"><span class="counter_value"><b>125</b></span> <span class="counter_type">subscribers</span></div>
<div class="tgme_channel_info_counter"><span class="counter_value">99</span><span class="counter_type">photos</span></div>
<div class="tgme_widget_message text_not_supported_wrap" data-post="autosklad63_tlt/101"><span class="tgme_widget_message_views">1&nbsp;200</span><a><time datetime="2027-01-02T10:00:00+00:00">date</time></a></div>
<div data-post='autosklad63_tlt/102' class='tgme_widget_message'><span class='tgme_widget_message_views'>1.2K</span></div>
<div class='tgme_widget_message' data-post='autosklad63_tlt/103'><span class='tgme_widget_message_views'>0</span></div>
<div class='tgme_widget_message' data-post='foreign/5'><span class='tgme_widget_message_views'>999</span></div>`;
function database(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../../migrations/content/004_telegram_public_observations.sql',import.meta.url),'utf8'));
 return {db,prepare(sql){let a=[];return {bind(...p){a=p;return this},async first(){return db.prepare(sql).get(...a)??null},async all(){return {results:db.prepare(sql).all(...a)}},async run(){return {meta:db.prepare(sql).run(...a)}}}}}
}
test('only exact channel public counters; cumulative views distinct from missing and rounded numbers',()=>{
 const s=parsePublicTelegramHtml(html);assert.equal(s.subscribers,125);assert.equal(s.truncated,false);
 assert.deepEqual(s.posts,[{id:'103',views:0,publishedAt:null},{id:'102',views:null,publishedAt:null},{id:'101',views:1200,publishedAt:'2027-01-02T10:00:00.000Z'}]);
 assert.throws(()=>parsePublicTelegramHtml('<div class="tgme_widget_message" data-post="other/1">42</div>'),/channel_not_verified/);
 assert.throws(()=>parsePublicTelegramHtml('x'.repeat(MAX_HTML+1)),/preview_too_large/);
 assert.throws(()=>validatePublicSnapshot({...s,observedAt:time,posts:[s.posts[0],s.posts[0]]},NOW));
});
test('network is a single fixed public GET, rejects redirects/non-HTML and big body',async()=>{
 let calls=0;const s=await fetchPublicTelegram(async(u,o)=>{calls++;assert.equal(u,PUBLIC_TELEGRAM_URL);assert.equal(o.method,'GET');assert.equal(o.redirect,'error');return new Response(html,{headers:{'content-type':'text/html; charset=utf-8'}})});
 assert.equal(calls,1);assert.equal(s.subscribers,125);
 await assert.rejects(fetchPublicTelegram(async()=>new Response('{}',{headers:{'content-type':'application/json'}})));
 await assert.rejects(fetchPublicTelegram(async()=>new Response('x'.repeat(MAX_HTML+1),{headers:{'content-type':'text/html'}})),/preview_too_large/);
});
test('once daily claim prevents duplicate successful or failed fetches; read stores no private content',async()=>{
 const d=database();let calls=0;
 const env={CONTENT_FACTORY_DB:d,CONTENT_PUBLIC_TELEGRAM_ENABLED:'yes'};
 const w=createPublicTelegramCollector({now:()=>NOW,fetcher:async()=>{calls++;return new Response(html,{headers:{'content-type':'text/html'}})}});
 await Promise.all([w.scheduled({},env),w.scheduled({},env)]);assert.equal(calls,1);
 const report=await readPublicTelegram(d,rangeFor(7,NOW),NOW);assert.equal(report.latest.subscribers,125);assert.equal(report.latest.source,'telegram_public_preview');
 assert.equal(report.lastCollector.status,'observed');assert.equal(report.scope,'official_public_preview_sample_not_reach');
 const fail=createPublicTelegramCollector({now:()=>NOW+86400000,fetcher:async()=>{calls++;throw Error('provider_secret_should_not_be_logged')}});
 await fail.scheduled({},env);await fail.scheduled({},env);assert.equal(calls,2);
 const after=await readPublicTelegram(d,rangeFor(7,NOW+86400000),NOW+86400000);assert.equal(after.lastCollector.status,'preview_unavailable');
 assert.equal(after.snapshots.length,1);assert.ok(!JSON.stringify(after).includes('provider_secret'));
 d.db.close();
});
test('owner browser snapshot is authenticated, explicit same-origin, separate source and strict bounds',async()=>{
 const origin='https://autosklad63-office-staging.pages.dev',url=origin+'/api/marketing/telegram-public-observation',d=database();
 const req=(patch={},site=origin)=>new Request(url,{method:'POST',headers:{Origin:site,'Content-Type':'application/json','X-Ceh-Action':'record_public_telegram'},body:JSON.stringify({channel:'@autosklad63_tlt',observedAt:time,...parsePublicTelegramHtml(html),...patch})});
 const env={CONTENT_FACTORY_DB:d},api=createOwnerPublicObservationApi({auth:async()=>200,now:()=>NOW});
 assert.equal((await createOwnerPublicObservationApi({auth:async()=>401,now:()=>NOW})({request:req(),env})).status,401);
 assert.equal((await api({request:req({},'https://evil.test'),env})).status,403);
 assert.equal((await api({request:req({channel:'@other'}),env})).status,400);
 assert.equal((await api({request:req({subscribers:-1}),env})).status,400);
 assert.equal((await api({request:req(),env})).status,200);
 const r=await readPublicTelegram(d,rangeFor(7,NOW),NOW);assert.equal(r.latest.source,'owner_browser_public_preview');assert.equal(r.latest.posts[1].views,null);assert.equal(r.lastCollector,null);
 d.db.close();
});
