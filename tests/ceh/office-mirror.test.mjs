import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {initDb,sqliteD1} from '../../apps/ceh-crm-ru/sqlite-d1.mjs';
import {createOwner} from '../../apps/ceh-crm-ru/local-auth.mjs';
import {createSession,createCrmSession} from '../../functions/api/auth/session.js';
import {createOfficeMirror,readOnlyBinding} from '../../apps/ceh-crm-ru/office-mirror.mjs';
const root=new URL('../../',import.meta.url);
const origin='https://crm.example.invalid',secret='x'.repeat(64);
const crm=initDb(':memory:'),sub=createOwner(crm,'owner','synthetic-owner-very-long-pass');
const cookie=(await createSession(sub,secret)).split(';')[0];
const unusedManager=(await createCrmSession('unassigned',secret)).split(';')[0];
const db=new DatabaseSync(':memory:');
const content=new DatabaseSync(':memory:');
for(const path of ['migrations/content/001_content_factory.sql','migrations/content/002_content_ai.sql','migrations/content/003_social_daily_observations.sql','migrations/content/004_telegram_public_observations.sql']){
 try{content.exec(readFileSync(new URL(path,root),'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
}
db.exec("CREATE TABLE office_marketing_snapshots(source TEXT,month TEXT,observed_at TEXT,payload TEXT)");
db.exec(readFileSync(new URL('migrations/20261125_persistent_order_queue.sql',root),'utf8'));
db.exec(readFileSync(new URL('migrations/office/0004_order_history_indexes.sql',root),'utf8'));
const mirror=createOfficeMirror({db:crm,config:{origin,secret,locationConfirmed:true},snapshots:{finance:db,content}});
const request=(path,opts={})=>new Request(origin+path,{...opts,headers:{...(opts.headers||{}),...(opts.auth===false?{}:{cookie:opts.cookie||cookie})}});
test('owner only static office and data, guest and manager cannot see assets',async()=>{
 assert.equal((await mirror(request('/office.html',{auth:false}))).status,302);
 assert.equal((await mirror(request('/office.html',{cookie:unusedManager}))).status,403);
 assert.equal((await mirror(request('/ceh-v2.mjs',{auth:false}))).status,401);
 const r=await mirror(request('/office.html'));assert.equal(r.status,200);
 assert.match(await r.text(),/<html/);assert.match(r.headers.get('cache-control'),/no-store/);
 assert.equal((await mirror(request('/README.md'))),null);
});
test('local auth only, no Cloudflare login redirect',async()=>{
 assert.equal((await mirror(request('/api/auth/me',{auth:false}))).status,401);
 assert.equal((await mirror(request('/api/auth/me'))).status,200);
 assert.equal((await mirror(request('/api/auth/google/start'))).headers.get('location'),'/local-login.html');
});
test('missing snapshots hard-fail and exact GET-only routes',async()=>{
 const noData=createOfficeMirror({db:crm,config:{origin,secret,locationConfirmed:true},snapshots:{}});
 assert.equal((await noData(request('/api/orders/saved-history'))).status,503);
 assert.equal((await mirror(request('/api/orders/saved-history',{method:'POST'}))).status,405);
 assert.equal((await mirror(request('/api/ozon/manual-sync',{method:'POST'}))).status,405);
 assert.equal((await mirror(request('/api/unknown'))).status,503);
});
test('saved history runs against local SQLite and explicit scope, no external API',async()=>{
 const r=await mirror(request('/api/orders/saved-history'));assert.equal(r.status,200);
 const b=await r.json();assert.equal(b.code,'saved_order_history');assert.equal(b.scope,'saved_mirror_not_all_sales');assert.deepEqual(b.orders,[]);
});
test('snapshot binding routes only exact owner lookup and rejects mutations',async()=>{
 const view=readOnlyBinding(db,crm);
 assert.equal((await view.prepare("SELECT 1 AS allowed FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1").bind(sub,'owner@local.invalid').first()).allowed,1);
 assert.throws(()=>view.prepare('DELETE FROM office_marketing_snapshots'));
 assert.throws(()=>view.prepare('SELECT * FROM office_authorized_users'));
 assert.throws(()=>view.prepare('SELECT * FROM office_marketing_snapshots; DELETE FROM office_marketing_snapshots'));
 assert.equal((await view.prepare('SELECT COUNT(*) AS n FROM office_marketing_snapshots').first()).n,0);
});
test('Ozon financial RPC runs source SQL locally and never enables sync or confirm',async()=>{
 const {createReadOnlyLocalRpc}=await import('../../apps/ceh-crm-ru/office-rpc.mjs');
 for(const path of ['migrations/0001_ozon_finance_api_sync.sql','migrations/0003_ozon_finance_controls.sql','migrations/0004_ozon_profit.sql']){
   db.exec(readFileSync(new URL(path,root),'utf8'));
 }
 db.exec("INSERT INTO ozon_api_accruals(accrual_id,operation_date,period,accrued_category,total_kopecks,currency) VALUES('fixture-accrual','2026-10-28','2026-10','fixture',123456,'RUB'); INSERT INTO ozon_api_sync_state(sync_date,status,last_started_at,page_count,record_count,page_complete) VALUES('2026-10-28','complete','2026-10-28T00:00:00Z',1,1,1)");
 const rpc=await createReadOnlyLocalRpc({OZON_FINANCE_DB:readOnlyBinding(db,crm),OZON_PROFIT_TARGET_ID:'ce9dd331-929d-4c3e-9073-368de3346bc9'});
 const d=await rpc.finance.getProfitData('2026-10');
 assert.equal(d.api.totalKopecks,123456);assert.equal(d.api.coveredDays,1);
 assert.equal(d.api.netVerified,false);assert.equal(d.api.detailVerified,false);
 assert.equal(rpc.finance.startRecentSync,undefined);
 assert.throws(()=>rpc.finance.confirmProfitDocument({}));
 const r=await mirror(request('/api/ozon/profit?month=2026-10'));assert.equal(r.status,200);
});
test('content and social are local-only and read-only',async()=>{
 const r=await mirror(request('/api/marketing/social?days=7'));assert.equal(r.status,200);
 const b=await r.json();assert.equal(b.publicTelegram.latest,null);assert.deepEqual(b.publicTelegram.snapshots,[]);
 const c=await mirror(request('/api/content-factory'));assert.equal(c.status,200);
 const denied=await mirror(request('/api/content-factory',{method:'POST'}));assert.equal(denied.status,405);
});
test('integrated CRM + office uses same local owner cookie and keeps CRM operational',async()=>{
 const {createRuApplication}=await import('../../apps/ceh-crm-ru/app.mjs');
 const app=createRuApplication({db:crm,config:{origin,secret,locationConfirmed:true,officeMirror:true,officeSnapshots:{finance:db,content}}});
 assert.equal((await app(request('/office.html',{auth:false}))).status,302);
 assert.equal((await app(request('/office.html'))).status,200);
 assert.equal((await app(request('/api/ceh/local-role'))).status,200);
 const page=await app(request('/crm-manager.html'));assert.match(await page.text(),/href="\/office.html#cehSales"/);
 const fin=await app(request('/api/ozon/profit?month=2026-10'));assert.equal(fin.status,200);
 const denied=await app(request('/api/ozon/profit',{method:'POST'}));assert.equal(denied.status,405);
});
