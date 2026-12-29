import test from 'node:test';
import assert from 'node:assert/strict';
import {querySpec,historyPayload,onRequestGet} from '../../functions/api/orders/saved-history.js';
import {describeCoverage,visibleDateRange} from '../../web/office/saved-order-history.mjs';
test('history period is based on order date in Samara, inclusive through end date',()=>{
 const spec=querySpec(new URLSearchParams('source=ozon&from=2026-12-01&to=2026-12-31'));
 assert.deepEqual(spec.args,['ozon','2026-11-30T20:00:00.000Z','','2026-12-31T20:00:00.000Z']);
 assert.match(spec.sql,/LIMIT 51$/);
 assert.match(spec.sql,/orderTransaction.createdAt/);
});
test('reject invalid date, source, duplicate parameter and cursor',()=>{
 for(const q of ['source=test','from=2026-02-31','to=2026-12-01&from=2026-12-02','source=wb&source=ozon','cursorDate=abc&cursorKey=AS63:wb:abc:xyz','cursorDate='])assert.throws(()=>querySpec(new URLSearchParams(q)));
});
test('keyset page preserves unknown dates and returns only 50 rows',()=>{
 const params=new URLSearchParams('cursorDate=&cursorKey=AS63:wb:1:2');
 assert.deepEqual(querySpec(params).args,['','','AS63:wb:1:2']);
 const rows=Array.from({length:51},(_,i)=>({order_key:'AS63:wb:1:'+i,source:'wb',source_status:'delivered',external_id:String(i),created_at:'',items_json:'[{"sku":"Example","quantity":1}]'}));
 const result=historyPayload(rows,{});
 assert.equal(result.orders.length,50);assert.equal(result.orders[0].createdAt,null);assert.equal(result.orders[0].bucket,'history');assert.equal(result.next.cursorKey,'AS63:wb:1:49');
 assert.equal(historyPayload(rows.slice(0,1),{}).next,null);
});
test('unknown date and new-FBS scope never masquerade as all sales',()=>{
 assert.equal(visibleDateRange([{items:[{orderTransaction:{createdAt:'2026-12-01T01:02:00Z'}}]},{items:[]}]).unknown,1);
 assert.match(describeCoverage({coverage:'WB_NEW_FBS_ORDERS_API_SNAPSHOT'}),/не все продажи/);
});
test('history rejects requests with no owner session before accessing data',async()=>{
 const response=await onRequestGet({request:new Request('https://autosklad63-office-staging.pages.dev/api/orders/saved-history'),env:{OFFICE_SESSION_SECRET:'fake',OFFICE_ALLOWED_EMAIL:'test@example.com',OZON_FINANCE_DB:{prepare(){throw Error('must not read')}}}});
 assert.equal(response.status,401);
});
