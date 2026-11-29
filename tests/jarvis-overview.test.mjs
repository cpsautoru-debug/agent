import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createJarvisOverview,readSewingDemand,identifyProblems} from '../functions/api/jarvis/overview.js';

const url='https://autosklad63-office-staging.pages.dev/api/jarvis/overview';
const secret='a'.repeat(43),now=Date.parse('2026-11-29T21:00:00Z'),stamp=String(now),nonce='b'.repeat(32);
const signature=(time=stamp,n=nonce)=>createHmac('sha256',secret).update(['GET',url,time,n].join('\n')).digest('hex');
function request({time=stamp,n=nonce,sig=signature(time,n),method='GET',target=url}={}){
 return new Request(target,{method,headers:{'X-Jarvis-Time':time,'X-Jarvis-Nonce':n,'X-Jarvis-Signature':sig}});
}
function fixture({broken=false}={}){
 const seen=new Set();let reads=0;
 const db={
  prepare(sql){return {bind(...args){return {sql,args}},async all(){reads++;return {results:[]}}}},
  async batch(ops){
   if(broken)throw Error('missing table');
   assert.match(ops[0].sql,/^DELETE FROM jarvis_overview_nonces/);
   assert.match(ops[1].sql,/^INSERT OR IGNORE INTO jarvis_overview_nonces/);
   const n=ops[1].args[0],changes=seen.has(n)?0:1;seen.add(n);
   return [{meta:{changes:0}},{meta:{changes}}];
  }
 };
 const env={JARVIS_OVERVIEW_SECRET:secret,OZON_FINANCE_DB:db};
 return {env,getReads:()=>reads,run:createJarvisOverview({now:()=>now})};
}
test('signed request returns partial evidence, Samara date, unknown not zero, no cache',async()=>{
 const {run,env}=fixture();
 const res=await run({request:request(),env});
 assert.equal(res.status,200);
 assert.equal(res.headers.get('cache-control'),'private, no-store');
 const body=await res.json();
 assert.equal(body.businessDate,'2026-11-30');
 assert.equal(body.changedBusinessRecords,0);
 for(const key of ['sales','stock','sewingQueue'])assert.equal(body[key].value,null);
 assert.equal(body.orders.complete,false);
 assert.equal(body.orders.sources.length,4);
});
test('rejects missing signature, invalid, expired, wrong method and scope before business read',async()=>{
 const {run,env,getReads}=fixture();
 for(const [req,status] of [
  [new Request(url),401],[request({sig:'c'.repeat(64)}),401],
  [request({time:String(now-60001)}),401],
  [request({method:'POST'}),405],[request({target:url+'?x=1'}),400]
 ])assert.equal((await run({request:req,env})).status,status);
 assert.equal(getReads(),0);
});
test('rejects replay and missing replay storage',async()=>{
 const {run,env,getReads}=fixture();
 assert.equal((await run({request:request(),env})).status,200);
 assert.equal((await run({request:request(),env})).status,401);
 assert.equal(getReads(),1);
 const failed=fixture({broken:true});
 assert.equal((await failed.run({request:request(),env:failed.env})).status,503);
 assert.equal(failed.getReads(),0);
});
test('disabled until separate credential configured',async()=>{
 const {run,env}=fixture();delete env.JARVIS_OVERVIEW_SECRET;
 assert.equal((await run({request:request(),env})).status,503);
});

test('unverified coverage prevents allocation queries and never reports zero',async()=>{
 const db={prepare(){throw Error('must not query allocation')}};
 const result=await readSewingDemand(db,[],now);
 assert.equal(result.value,null);
 assert.equal(result.reason,'marketplace_coverage_unverified');
});
const fullSync=[
 ['ozon','ALL_OPEN_OZON_FBS_VERIFIED'],['wb','ALL_OPEN_WB_FBS_VERIFIED'],
 ['yandex','ALL_OPEN_YANDEX_BOTH_CAMPAIGNS_VERIFIED'],['manual','ALL_OPEN_MANUAL_CUSTOMERORDERS_VERIFIED']
].map(([source,coverage])=>({source,coverage,last_success_at:new Date(now).toISOString(),rows_seen:0}));
test('empty complete operational queue is verified zero, truncated queue is unknown',async()=>{
 function db(n){return {prepare(sql){return {async all(){return {results:sql.includes('office_order_queue_sync')?fullSync:[]}},async first(){return {n}}}}}}
 assert.equal((await readSewingDemand(db(0),fullSync,now)).value,0);
 assert.equal((await readSewingDemand(db(1),fullSync,now)).value,null);
});
test('missing evidence produces at most three data-quality issues, not invented business losses',()=>{
 const result=identifyProblems({orders:{complete:false},production:{status:'stale'},sales:{value:null},stock:{value:null},sewingQueue:{value:null}});
 assert.equal(result.length,3);
 assert.ok(result.every(x=>x.kind==='data_quality'&&x.notConfirmedBusinessLoss));
});

import {readSalesEvidence,approvedStockScope,summarizeScopedStock,readStockEvidence} from '../functions/api/jarvis/evidence.mjs';
test('daily accrual is not sales and must be reconciled',async()=>{
 const day='2026-11-30';
 const data={source:'ozon_seller_api',currency:'RUB',periodStart:day,periodEnd:day,daily:[{operationDate:day,status:'complete',syncComplete:true,reconciled:true,recordCount:2,totalKopecks:12345}]};
 const env={OZON_FINANCE_SYNC:{async getAccrualDailyTotals(a,b){assert.equal(a,day);assert.equal(b,day);return data;}}};
 let out=await readSalesEvidence(env,day);
 assert.equal(out.value,null);assert.equal(out.ozonAccruals.value,12345);
 data.daily[0].reconciled=false;out=await readSalesEvidence(env,day);
 assert.equal(out.ozonAccruals.value,null);
});
test('stock scope is explicit; incomplete or mixed units never become a stock total',async()=>{
 const scope=approvedStockScope(JSON.stringify({store:'Test',catalogPaths:['Approved'],unit:'шт'}));
 assert.ok(scope);assert.equal(approvedStockScope('{}'),null);
 const lines=[{id:'a',stock:3},{id:'b',stock:-2},{id:'c',stock:100}];
 const names=new Map([['a',{name:'A',catalogPath:'Approved',uom:'шт'}],['b',{name:'B',catalogPath:'Approved',uom:'шт'}],['c',{name:'C',catalogPath:'Other',uom:'м'}]]);
 const out=summarizeScopedStock(lines,names,scope);
 assert.equal(out.value,null);assert.equal(out.positiveUnits,3);assert.equal(out.negativeUnits,2);
 assert.equal(out.notAvailableToPromise,true);
 names.get('b').uom='м';assert.equal(summarizeScopedStock(lines,names,scope).status,'unavailable');
 names.delete('a');assert.equal(summarizeScopedStock(lines,names,scope).status,'unavailable');
 const noScope=await readStockEvidence({},{fetcher(){throw Error('no network without approval')}});
 assert.equal(noScope.reason,'owner_approved_stock_scope_missing');
});
