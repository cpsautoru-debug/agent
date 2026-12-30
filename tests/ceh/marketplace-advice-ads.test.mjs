import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeAds} from '../../web/office/marketplace-advice-ads.mjs';
const get=(r,l)=>r.metrics.find(m=>m.label===l)?.value;
const camp=(plus={})=>({id:'1',name:'Тестовая кампания',state:'Активна',impressions:1000,clicks:100,orders:10,expenseKopecks:10000,historyExpenseKopecks:12000,orderValueKopecks:200000,...plus});
const stats={impressions:1000,clicks:100,orders:10,expenseKopecks:10000,orderValueKopecks:200000};
const ev={confirmed:true,singleSku:true,periodMatches:true,attributionComparable:true,attributionMature:true,priceKopecks:20000,marginBeforeAdsKopecks:5000,buyoutFraction:.6,stockDays:30};
const prep=(over={})=>analyzeAds({market:'wb',campaigns:[camp()],totals:stats,expenseKopecks:12000,source:'TEST_FIXTURE',observedAt:'2026-12-30',...over});
const norm=s=>s.replace(/\s/g,'');
test('zero denominators and absent fields are unknown, not NaN, no invented spend',()=>{
 const r=analyzeAds({market:'wb',totals:{impressions:0,clicks:0,orders:0,expenseKopecks:0,orderValueKopecks:0}});
 assert.equal(r.status,'partial'); assert.equal(get(r,'Расход в статистике'),'0 ₽');
 assert.equal(get(r,'Рекламные заказы'),'0'); assert.equal(get(r,'Рекламный ДРР'),'Нет данных');
 assert.equal(get(r,'Стоимость заказа (CPO)'),'Нет данных'); assert.equal(get(r,'Расход по источнику'),'Нет данных');
 assert.doesNotMatch(JSON.stringify(r),/NaN|Infinity/);
});
test('empty disconnected summary reports unavailable, not zero',()=>{
 const r=analyzeAds({market:'ozon',status:'unavailable',reason:'token_missing',source:'OZON_PERFORMANCE_API'});
 assert.equal(r.status,'unavailable');assert.equal(get(r,'Рекламные заказы'),'Нет данных');assert.ok(r.missing.length);
});
test('WB statistics and debits kept distinct, order value not realized revenue',()=>{
 const r=prep({totalSalesKopecks:400000,coverage:{reported:1,requested:1,eligible:3}});
 assert.equal(get(r,'Расход в статистике'),'100 ₽');assert.equal(get(r,'Расход по источнику'),'120 ₽');
 assert.equal(get(r,'Рекламный ДРР'),'5 %');assert.equal(get(r,'Общий ДРР'),'Нет данных');
 assert.ok(r.missing.some(m=>m.includes('1 из 3')));
 assert.match(r.rows.find(x=>x.title==='Тестовая кампания').detail,/История списаний: 120 ₽ \(не прибавляем\)/);
 assert.match(r.metrics.find(x=>x.label==='Сумма рекламных заказов').detail,/не денежная выручка/);
});
test('overall DRR only when coverage and same period explicitly confirmed',()=>{
 const r=prep({totalSalesKopecks:400000,coverage:{totalSpendComplete:true,salesPeriodMatches:true},skuEvidence:{1:ev}});
 assert.equal(get(r,'Общий ДРР'),'3 %'); assert.equal(get(r,'Бюджет при ориентире 5 %'),'200 ₽');assert.equal(r.status,'ready');
});
test('paused holiday and zero active stays paused regardless of historical expenses',()=>{
 const r=prep({active:0,paused:1,campaigns:[camp({state:'На паузе'})],skuEvidence:{1:{...ev,marginBeforeAdsKopecks:-1}}});
 assert.ok(r.rows.some(x=>x.title==='Активных кампаний нет'));
 assert.match(r.rows.find(x=>x.title==='Тестовая кампания').action,/не возобновлять автоматически/);
 assert.ok(!r.rows.some(x=>x.severity==='critical'));
 const o=prep({market:'ozon',active:0,campaigns:[camp({state:'CAMPAIGN_STATE_INACTIVE'})]});
 assert.match(o.rows.find(x=>x.title==='Тестовая кампания').detail,/На паузе/);
});
test('unverified, partial or mixed SKU evidence never gives ceiling or assumes 100% buyout',()=>{
 for(const evidence of [undefined,{...ev,buyoutFraction:undefined},{...ev,singleSku:false},{...ev,periodMatches:false},{...ev,attributionComparable:false},{...ev,buyoutFraction:1.1}]){
  const r=prep({skuEvidence:{1:evidence}}), c=r.rows.find(x=>x.title==='Тестовая кампания');
  assert.match(c.detail,/нет подтверждённой связки/); assert.match(c.action,/Без них ставки не оценивать/);
  assert.doesNotMatch(c.detail,/Расчётный потолок CPC/);
 }
});
test('confirmed matched single SKU and mature attribution uses actual buyout to set CPC/CPM',()=>{
 const r=prep({skuEvidence:{1:ev}}),c=r.rows.find(x=>x.title==='Тестовая кампания');
 assert.match(c.detail,/Предельный CPO с учётом выкупа: 30 ₽/);assert.match(c.detail,/Расчётный потолок CPC: 3 ₽/);assert.match(c.detail,/Расчётный потолок CPM: 300 ₽/);
 const o=prep({market:'ozon',skuEvidence:{1:ev},campaigns:[camp({state:'CAMPAIGN_STATE_RUNNING'})]});
 assert.doesNotMatch(o.rows[0].detail,/потолок CPM/);assert.match(o.rows.at(-1).action,/не переносить правила исключения WB/);
});
test('zero actual buyout is not replaced by one, immature attribution blocks decisions',()=>{
 const zero=prep({skuEvidence:{1:{...ev,buyoutFraction:0}}}).rows[0];
 assert.match(zero.detail,/Предельный CPO с учётом выкупа: 0 ₽/);assert.equal(zero.severity,'critical');
 const immature=prep({skuEvidence:{1:{...ev,attributionMature:false}},campaigns:[camp({orders:0,expenseKopecks:100000})]}).rows[0];
 assert.equal(immature.severity,'warning');assert.match(immature.action,/Дождаться полной атрибуции/);
});
test('no-order threshold is an advisory hypothesis, no causal loss/auto-op',()=>{
 const noOrders=prep({skuEvidence:{1:ev},campaigns:[camp({orders:0,expenseKopecks:7000})]}).rows[0];
 assert.equal(noOrders.severity,'critical');assert.match(noOrders.action,/2,3 × CPO/);assert.doesNotMatch(noOrders.action,/убыток доказан|выключить автоматически/);
});
test('duplicate ids are flagged and no double sum of records',()=>{
 const r=prep({campaigns:[camp(),camp({expenseKopecks:90000})]});
 assert.equal(r.rows.filter(x=>x.title==='Тестовая кампания').length,1);assert.equal(get(r,'Расход в статистике'),'100 ₽');assert.ok(r.missing.some(m=>m.includes('идентификаторы')));
});
test('ratio of attributed order units to clicks never used as conversion if above 1',()=>{
 const r=prep({skuEvidence:{1:ev},campaigns:[camp({orders:20,clicks:10})]});
 assert.doesNotMatch(r.rows[0].detail,/Расчётный потолок CPC/);
});