import test from 'node:test';
import assert from 'node:assert/strict';
import {syncOzonFinance} from '../../functions/api/ozon/finance-sync.js';

function fixture({missing=false, reads=0, endless=false, reconciled=false}={}){
 const requests=[], writes=[];
 let pages=0;
 const db={
  prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){
   if(sql.includes('sync_lock'))return {lock_token:args[0]};
   if(sql.includes('SELECT status, last_id'))return reconciled?{status:'complete',page_complete:1,reconciled:1}:null;
   return null;
  },async run(){writes.push({sql,args});return {meta:{rows_read:0}}},async all(){return {results:[],meta:{rows_read:0}}}}},
  async batch(stmts){return stmts.map(()=>({meta:missing?{}:{rows_read:reads}}))}
 };
 const fetchImpl=async(url,options)=>{
 const body=JSON.parse(options.body);requests.push({url,body});
 return new Response(JSON.stringify(url.endsWith('/types')?{accrual_types:[{id:1,name:'test'}]}:{accruals:[],last_id:endless?String(++pages):''}),{status:200});
 };
 return {requests,writes,run:(extra={})=>syncOzonFinance({OZON_FINANCE_DB:db,OZON_CLIENT_ID:'test',OZON_API_KEY:'test'},{dates:['2026-11-29','2026-11-30','2026-12-01'],fetchImpl,minRequestIntervalMs:0,sleep:async()=>{},scheduledBudget:true,...extra})};
}
test('scheduled page cap stops before seventh page',async()=>{
 const f=fixture({endless:true});const r=await f.run();
 assert.equal(r.pageCount,6);assert.equal(r.errorCode,'scheduled_page_budget_reached');assert.equal(r.status,'partial');
 assert.equal(f.requests.filter(x=>x.url.endsWith('/by-day')).length,6);
});
test('read threshold prevents page fetch',async()=>{
 const f=fixture({reads:100000});const r=await f.run();
 assert.equal(r.errorCode,'d1_read_budget_reached');assert.equal(r.pageCount,0);
});
test('missing D1 metadata fails closed',async()=>{
 const f=fixture({missing:true});const r=await f.run();
 assert.equal(r.errorCode,'d1_read_metadata_missing');assert.equal(r.pageCount,0);
});
test('older reconciled dates skipped but newest fetched',async()=>{
 const f=fixture({reconciled:true});const r=await f.run();
 assert.equal(r.skippedReconciledDates,2);assert.equal(r.status,'complete');
 assert.deepEqual(f.requests.filter(x=>x.url.endsWith('/by-day')).map(x=>x.body.date),['2026-12-01']);
});
test('manual refresh retains previous behavior',async()=>{
 const f=fixture({reconciled:true});const r=await f.run({scheduledBudget:false});
 assert.equal(r.status,'complete');assert.equal(r.pageCount,3);
});
