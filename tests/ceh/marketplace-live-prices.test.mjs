import test from 'node:test';
import assert from 'node:assert/strict';
import {wbPriceToken,wbLivePrices,ozonLivePrices} from '../../web/office/marketplace-live-prices.mjs';
const make=(sid,s,exp=3000000000)=>'header.'+Buffer.from(JSON.stringify({sid,s,exp})).toString('base64url')+'.signature';
test('price scope and same seller only; no guessing token category',()=>{
 const sid='12345678-1234-1234-1234-123456789012',other='22345678-1234-1234-1234-123456789012';
 const content=make(sid,2),price=make(sid,8);
 assert.equal(wbPriceToken(content,[make(other,8),make(sid,2),price],0),price);
 assert.equal(wbPriceToken(content,[make(other,8),make(sid,2),make(sid,8,0)],1000),null);
});
test('WB exact ids, RUB and same size prices, no Club discount',()=>{
 const card={nmID:15,vendorCode:'mat'},base={nmID:15,vendorCode:'mat',currencyIsoCode4217:'RUB',sizes:[{discountedPrice:700,clubDiscountedPrice:665}]};
 const get=(...rows)=>wbLivePrices([card],{error:false,data:{listGoods:rows}}).get(15);
 assert.equal(get(base).priceKopecks,70000);
 assert.equal(get({...base,vendorCode:'other'}),undefined);
 assert.equal(get({...base,currencyIsoCode4217:'USD'}),undefined);
 assert.equal(get({...base,sizes:[{discountedPrice:700},{discountedPrice:750}]}),undefined);
 assert.equal(get(base,base),undefined);
});
test('Ozon exact product and seller article, explicit currency, not buyer promotion',()=>{
 const card={productId:20,offerId:'cover'},base={product_id:20,offer_id:'cover',price:{price:'7900.01',currency_code:'RUB',marketing_price:'6900'}};
 const get=(...items)=>ozonLivePrices([card],{items}).get(20);
 assert.equal(get(base).priceKopecks,790001);
 assert.equal(get({...base,offer_id:'other'}),undefined);
 assert.equal(get({...base,price:{price:'7900'}}),undefined);
 assert.equal(get(base,base),undefined);
});
import {registerHooks} from 'node:module';
registerHooks({load(url,context,next){if(url.includes('/functions/api/')&&url.endsWith('.js'))return {...next(url,{...context,format:'module'}),format:'module'};return next(url,context);}});
const {createSession}=await import('../../functions/api/auth/session.js');
const {createWbContentCardLookupHandler}=await import('../../functions/api/finance/wb-content-cards.js');
const {createOzonAccrualSkuLookup}=await import('../../functions/api/finance/ozon-accrual-sku-cards.js');
const secret='mock-owner-session-secret',target='ce9dd331-929d-4c3e-9073-368de3346bc9';
const request=async(path,authorized=true)=>new Request('https://office.example.invalid'+path,{headers:authorized?{Cookie:(await createSession('owner',secret)).split(';')[0]}:{}});
const ownerDb={prepare(sql){assert.match(sql,/SELECT 1 AS allowed/);return {bind(){return {async first(){return {allowed:1}}}}}}};
test('Ozon explicit enrichment uses fixed read-only filter; unauthorized cannot access',async()=>{
 const calls=[],env={OZON_FINANCE_DB:ownerDb,OFFICE_SESSION_SECRET:secret,OFFICE_ALLOWED_EMAIL:'owner@example.invalid',OZON_CLIENT_ID:'mock',OZON_API_KEY:'mock',OZON_FINANCE_SYNC:{
  async getPostingSaleSkuRows(month){return {target,month,results:[{sku:'123',article:'cover'}]}},
  async getProfitDocument(){return {target,key:'costs',version:1,value:{entries:[]}}}
 }};
 const handler=createOzonAccrualSkuLookup({fetchUpstream:async(url,args)=>{
  calls.push({url,body:JSON.parse(args.body)});
  return {ok:true,status:200,json:async()=>url.endsWith('/list')?{items:[{sku:123,id:20,name:'Cover',offer_id:'cover'}]}:{items:[{product_id:20,offer_id:'cover',price:{currency_code:'RUB',price:'7900'}}]}};
 }});
 const path='/api/finance/ozon-accrual-sku-cards?month=2026-11&all=1&include=price';
 assert.equal((await handler({request:await request(path,false),env})).status,401);
 assert.equal(calls.length,0);
 const res=await handler({request:await request(path),env});
 assert.equal(res.status,200);const body=await res.json();
 assert.equal(body.items[0].priceKopecks,790000);assert.equal(body.livePriceStatus,'received');
 assert.equal(calls.length,2);assert.match(calls[1].url,/v5\/product\/info\/prices$/);
 assert.deepEqual(calls[1].body.filter.product_id,[20]);
 assert.equal(body.changedRecords,0);
});
test('WB bounded read-only lookup, existing matching scope only, no fallback read on missing token',async()=>{
 const sid='12345678-1234-1234-1234-123456789012',calls=[],env={
  OFFICE_SESSION_SECRET:secret,OFFICE_ALLOWED_EMAIL:'owner@example.invalid',OZON_FINANCE_DB:ownerDb,
  WB_REPORT_SNAPSHOT_DB:{prepare(sql){assert.match(sql,/SELECT DISTINCT/);return {bind(){return {async all(){return {results:[{vendorCode:'mat'}]}}}}}}},
  WB_REPORT_ACCOUNT_ID:'4271851',WB_CONTENT_API_TOKEN:make(sid,2),WB_API_TOKEN:make(sid,8)
 };
 const handler=createWbContentCardLookupHandler({fetchUpstream:async(url,args)=>{
  calls.push({url,body:JSON.parse(args.body)});
  return {ok:true,status:200,json:async()=>url.includes('content-api')?{cards:[{vendorCode:'mat',title:'Mat',nmID:15}],cursor:{total:1}}:{error:false,data:{listGoods:[{nmID:15,vendorCode:'mat',currencyIsoCode4217:'RUB',sizes:[{discountedPrice:700}]}]}}};
 }});
 const path='/api/finance/wb-content-cards?include=price';
 const result=await handler({request:await request(path),env});const body=await result.json();
 assert.equal(body.items[0].priceKopecks,70000);assert.equal(body.livePriceStatus,'received');
 assert.equal(calls.length,2);assert.deepEqual(calls[1].body,{nmList:[15]});assert.equal(body.changedRecords,0);
 const result2=await handler({request:await request(path),env:{...env,WB_API_TOKEN:make(sid,2)}});
 assert.equal((await result2.json()).livePriceStatus,'price_scope_not_configured');assert.equal(calls.length,3);
});
