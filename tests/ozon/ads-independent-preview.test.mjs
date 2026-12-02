import test from 'node:test';
import assert from 'node:assert/strict';
import {createSession} from '../../functions/api/auth/session.js';
import {createOzonAdsExpenseHandler} from '../../functions/api/ozon/ads-expense.js';
import {describeOzonAdsEvidence,attachOzonAdsEvidence} from '../../web/office/ozon-ads-evidence.mjs';
const month='2026-11', secret='test-only-session-secret', token='a'.repeat(40);
const handler=createOzonAdsExpenseHandler({now:()=>Date.UTC(2026,11,2)});
const upstream={code:'ozon_expense_source_preview',source:'OZON_PERFORMANCE_API',month,readOnly:true,changedRecords:0,recordCount:2,fieldNames:['moneySpent'],monetaryTotalsVerified:false,reconciledToFinance:false,totalExpenseKopecks:null,columnAudit:['moneySpent','bonusSpent','prepaymentSpent'].map(field=>({field,validRows:2,missingRows:0,invalidRows:0,invalidFormats:{object:0,array:0,boolean:0,decimalPrecision:0,other:0},rawColumnSumKopecks:field==='moneySpent'?12345:0,sourceReconciled:false}))};
async function setup({owner=true,session=true,dbError=false,finance='throw',payload=upstream}={}){
 let calls=0;
 const env={OFFICE_SESSION_SECRET:secret,OFFICE_ALLOWED_EMAIL:'owner@example.test',ADS_READ_TOKEN:token,OZON_FINANCE_DB:{prepare(){return {bind(){return {async first(){if(dbError)throw Error('quota');return {allowed:owner?1:0}}}}}}},OZON_ADS_WORKER:{async expensePreview(m,t){calls++;assert.equal(m,month);assert.equal(t,token);return {status:200,body:payload}}}};
 if(finance==='throw')env.OZON_FINANCE_SYNC={async getProfitData(){throw Error('D1 quota')}};
 if(finance==='wrong')env.OZON_FINANCE_SYNC={async getProfitData(){return {target:'wrong'}}};
 const cookie=session?(await createSession('test-owner',secret)).split(';')[0]:'';
 const request=new Request('https://office.example.test/api/ozon/ads-expense?month='+month,{headers:{cookie}});
 const response=await handler({request,env});
 return {status:response.status,body:await response.json(),calls};
}
test('owner gets Performance evidence despite failed finance RPC',async()=>{const r=await setup();assert.equal(r.status,200);assert.equal(r.calls,1);assert.equal(r.body.financeAudit,null);assert.equal(r.body.financeStatus,'unavailable');assert.equal(r.body.performanceSourceAvailable,true);assert.equal(r.body.totalExpenseKopecks,null);assert.equal(r.body.reconciledToFinance,false);assert.equal(r.body.changedRecords,0);assert.match(describeOzonAdsEvidence(r.body,month),/Финансовая сверка недоступна/);assert.match(describeOzonAdsEvidence(r.body,month),/moneySpent/)});
test('missing or wrong finance binding preserves evidence without trusting source',async()=>{for(const finance of ['missing','wrong']){const r=await setup({finance});assert.equal(r.status,200);assert.equal(r.body.financeAudit,null)}});
test('no session, wrong role, failed owner check deny before ads request',async()=>{for(const [opts,status] of [[{session:false},401],[{owner:false},403],[{dbError:true},503]]){const r=await setup(opts);assert.equal(r.status,status);assert.equal(r.calls,0)}});
test('invalid upstream money diagnostics fail closed',async()=>{const payload=structuredClone(upstream);payload.columnAudit[0].validRows=1;const r=await setup({payload});assert.equal(r.status,503);assert.equal(r.body.code,'ozon_ads_column_audit_unrecognized')});
test('UI never treats absent or empty amount as zero',async()=>{const r=await setup();r.body.columnAudit=null;assert.match(describeOzonAdsEvidence(r.body,month),/Сумма расходов не подтверждена/);r.body.performanceSourceAvailable=false;assert.throws(()=>describeOzonAdsEvidence(r.body,month));});
test('UI click shows separate diagnostic and re-enables button',async()=>{const r=await setup();const status={textContent:''},button={disabled:false,addEventListener(_,fn){this.click=fn}},input={value:month};const documentRef={getElementById(id){return {profitOzonAdsApiStatus:status,profitOzonAdsApiRefresh:button,profitMonth:input}[id]}};assert.equal(attachOzonAdsEvidence({documentRef,locationRef:{},fetcher:async()=>new Response(JSON.stringify(r.body),{status:200})}),true);await button.click();assert.match(status.textContent,/Ozon Performance API ответил/);assert.match(status.textContent,/Финансовая сверка недоступна/);assert.equal(button.disabled,false)});
