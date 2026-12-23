import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({load(url,ctx,next){if(url.includes('/functions/api/')&&url.endsWith('.js'))return {...next(url,{...ctx,format:'module'}),format:'module'};return next(url,ctx)}});
const {createFinanceCheckHandler,summarizeFinanceCheck}=await import('../../functions/api/wb/diagnostic.js');
const {createSession}=await import('../../functions/api/auth/session.js');
const env={OFFICE_SESSION_SECRET:'synthetic-only',OFFICE_ALLOWED_EMAIL:'owner@example.invalid',WB_REPORT_ACCOUNT_ID:'4271851',WB_REPORT_SAVE_MODE:'test-only',WB_API_TOKEN:'synthetic-token',OZON_FINANCE_DB:{prepare(sql){assert.match(sql,/^SELECT 1 AS allowed/);return {bind(sub){return {async first(){return sub==='synthetic-owner'?{allowed:1}:null}}}}}}};
async function req(sub='synthetic-owner',body='{}'){const headers={Origin:'https://autosklad63-office-staging.pages.dev','Content-Type':'application/json','X-WB-Finance-Check':'865265818'};if(sub)headers.Cookie=(await createSession(sub,'synthetic-only')).split(';')[0];return new Request('https://autosklad63-office-staging.pages.dev/api/wb/diagnostic',{method:'POST',headers,body})}
const rows=Array.from({length:23},(_,i)=>({reportId:865265818,rrdId:i+1,sellerOperName:i===22?'Возврат':'Продажа',currency:'RUB',quantity:1,forPay:i===0?'79226.33':'0',deliveryService:'0',paidStorage:'0',deduction:'0',penalty:'0'}));
test('synthetic Finance aggregation uses exact kopecks, not WB-supplied COGS',()=>{const r=summarizeFinanceCheck(JSON.stringify(rows));assert.equal(r.operations,23);assert.equal(r.sales,22);assert.equal(r.returns,1);assert.equal(r.payoutKop,'7922633');assert.deepEqual(r.comparison,{payoutMatches:true,salesMatch:true,returnsMatch:true});assert.equal(r.d1Writes,0)});
test('owner sends exactly one fixed read-only WB request; token never returned',async()=>{let calls=0;const fn=createFinanceCheckHandler(async(url,options)=>{calls++;assert.equal(url,'https://finance-api.wildberries.ru/api/finance/v1/sales-reports/detailed/865265818');assert.equal(options.redirect,'manual');assert.equal(new Headers(options.headers).get('Authorization'),'synthetic-token');return new Response(JSON.stringify(rows),{status:200})});const r=await fn({request:await req(),env});assert.equal(r.status,200);assert.equal(calls,1);assert.doesNotMatch(await r.text(),/synthetic-token/)});
test('anonymous, staff, wrong report body and origin denied before WB',async()=>{let calls=0;const fn=createFinanceCheckHandler(()=>{calls++;throw Error('must not run')});for(const [sub,status]of [[null,401],['synthetic-staff',403]])assert.equal((await fn({request:await req(sub),env})).status,status);assert.equal((await fn({request:await req('synthetic-owner','{"reportId":"883087726"}'),env})).status,400);assert.equal(calls,0)});
test('Finance permission failure is fixed safe code with no retry',async()=>{let calls=0;const fn=createFinanceCheckHandler(async()=>{calls++;return new Response('synthetic-private-body',{status:403})});const r=await fn({request:await req(),env});const out=await r.json();assert.equal(calls,1);assert.equal(out.code,'finance_permission_denied');assert.equal(out.retry,false);assert.doesNotMatch(JSON.stringify(out),/private-body/)});

test('transport diagnostic returns only fixed stage/type/code and never exception text',async()=>{let calls=0;const fn=createFinanceCheckHandler(async()=>{calls++;throw Object.assign(new TypeError('SYNTHETIC_SECRET_PAYLOAD'),{cause:{code:'ENOTFOUND',message:'SYNTHETIC_SECRET_CAUSE'}})});const r=await fn({request:await req(),env});const out=await r.json();assert.equal(out.stage,'upstream_fetch');assert.equal(out.exceptionType,'TypeError');assert.equal(out.transportCode,'transport_dns_failure');assert.equal(out.fetchAttempts,1);assert.equal(calls,1);assert.equal(out.retry,false);assert.doesNotMatch(JSON.stringify(out),/SYNTHETIC_SECRET|ENOTFOUND/)});
test('request-construction failure is distinct and performs zero fetch calls',async()=>{let calls=0;const fn=createFinanceCheckHandler(async()=>{calls++;throw Error('must not run')});const r=await fn({request:await req(),env:{...env,WB_API_TOKEN:'synthetic-кириллица'}});const out=await r.json();assert.equal(out.stage,'request_build');assert.equal(out.exceptionType,'TypeError');assert.equal(out.transportCode,'transport_request_invalid');assert.equal(out.fetchAttempts,0);assert.equal(calls,0);assert.doesNotMatch(JSON.stringify(out),/кириллица/)});

test('upstream redirect is rejected without forwarding token or following location',async()=>{
 let calls=0;const fn=createFinanceCheckHandler(async(url,options)=>{
  calls++;assert.equal(options.redirect,'manual');
  assert.equal(url,'https://finance-api.wildberries.ru/api/finance/v1/sales-reports/detailed/865265818');
  return new Response(null,{status:302,headers:{Location:'https://example.invalid/redirect'}});
 });const r=await fn({request:await req(),env});const out=await r.json();
 assert.equal(calls,1);assert.equal(r.status,422);assert.equal(out.code,'finance_upstream_failure');
 assert.equal(out.upstreamHttp,302);assert.equal(out.retry,false);
 assert.doesNotMatch(JSON.stringify(out),/synthetic-token|example\.invalid/);
});
