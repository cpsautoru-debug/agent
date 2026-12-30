import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeSupply,supplyItem} from '../../web/office/marketplace-advice-supply.mjs';

const base={market:'ozon',source:'fixture',observedAt:'2026-12-30T09:00:00Z'};
const sample={sku:'VESTA-1',name:'Чехлы',sellerAccount:'seller1',scheme:'FBO',warehouse:'Кластер тест',periodDays:30,inStockDays:12,soldUnits:66,returnedUnits:6,stockUnits:30,inTransitUnits:10,leadDays:14,cycleDays:30,packSize:4,unitCostKopecks:420000,unitProfitKopecks:100000};
const run=(items,other={})=>analyzeSupply({...base,...other,items});
test('both skills: net sales corrected for actual days of stock, separate in-transit, ceil lot',()=>{
 for(const market of ['ozon','wb']){
  const r=run([sample],{market});assert.equal(r.status,'ready');const x=r.rows[0];
  assert.equal(x.status,'shortage');assert.equal(x.data.netSalesUnits,60);assert.equal(x.data.demandPerDay,5);
  assert.equal(x.data.currentCoverageDays,6);assert.equal(x.data.totalCoverageDays,8);
  assert.equal(x.data.stockoutDate,'2027-01-05');assert.equal(x.data.reorderPoint,87);
  assert.equal(x.data.targetUnits,250);assert.equal(x.data.recommendedUnits,212);
  assert.equal(x.data.fundingKopecks,89040000);assert.equal(x.data.lostContributionKopecks,3000000);
 }});
test('absent days not period default and absent in transit not zero',()=>{
 const r=run([{...sample,inStockDays:undefined,inTransitUnits:undefined}]);assert.equal(r.status,'partial');
 const d=r.rows[0].data;assert.equal(d.demandPerDay,null);assert.equal(d.inTransitUnits,null);assert.equal(d.recommendedUnits,null);
 assert.ok(r.missing.includes('inStockDays'));assert.ok(r.missing.includes('inTransitUnits'));
});
test('zero availability and zero sales differ',()=>{
 const r=run([{...sample,inStockDays:0,soldUnits:0,returnedUnits:0}]);
 assert.equal(r.rows[0].data.demandPerDay,null);assert.ok(r.missing.includes('historyShort'));
 const z=run([{...sample,inStockDays:30,soldUnits:0,returnedUnits:0,stockUnits:20,inTransitUnits:0}]);
 assert.equal(z.rows[0].status,'no_sales');assert.equal(z.rows[0].data.demandPerDay,0);assert.equal(z.rows[0].data.frozenKopecks,8400000);
 assert.equal(z.rows[0].data.recommendedUnits,0);
});
test('true zero stock is urgent even when demand unknown, not automatic purchase',()=>{
 const r=run([{...sample,stockUnits:0,inStockDays:null}]);assert.equal(r.rows[0].status,'out_of_stock');assert.equal(r.rows[0].data.recommendedUnits,null);
});
test('unknown cost or profit blocks purchase recommendation; negative margin blocks explicitly',()=>{
 const a=run([{...sample,unitProfitKopecks:undefined}]);assert.equal(a.rows[0].data.recommendedUnits,null);assert.ok(a.missing.includes('unitProfitKopecks'));
 const b=run([{...sample,unitCostKopecks:null}]);assert.equal(b.rows[0].data.fundingKopecks,null);
 const c=run([{...sample,unitProfitKopecks:-1}]);assert.equal(c.rows[0].data.recommendedUnits,0);assert.match(c.rows[0].action,/Не пополнять/);
});
test('different warehouses/variants never pool, duplicate scopes blocked',()=>{
 const a=run([sample,{...sample,warehouse:'Другой кластер',stockUnits:600}]);assert.equal(a.rows[0].data.stockUnits,30);assert.ok(a.rows.some(i=>i.status==='excess'));
 const b=run([sample,{...sample,stockUnits:12}]);assert.equal(b.status,'missing');assert.ok(b.missing.includes('duplicate_scope'));assert.equal(b.rows[0].data.recommendedUnits,null);
 const c=run([{...sample,warehouse:null}]);assert.equal(c.status,'missing');assert.equal(c.rows[0].data.demandPerDay,null);
 const d=run([sample,{...sample,warehouse:'Кластер тест '}]);assert.equal(d.status,'missing');assert.ok(d.missing.includes('duplicate_scope'));
});
test('stock shortage cannot be dismissed by in-transit without ETA, unknown date blocks recommendation',()=>{
 const a=run([{...sample,inTransitUnits:150}]);assert.equal(a.rows[0].status,'transit_risk');assert.match(a.rows[0].action,/дату прихода/);
 const b=run([{...sample,stockAsOf:'2026-02-31'}]);assert.equal(b.rows[0].data.stockoutDate,null);assert.equal(b.rows[0].data.recommendedUnits,null);
 const c=run([{...sample,stockAsOf:'2026-02-31T09:00:00Z'}]);assert.equal(c.rows[0].data.stockAsOf,null);
});
test('explicit budget respects pack and SKU-specific cost; no budget guessed',()=>{
 const a=run([sample,{...sample,sku:'B',unitProfitKopecks:200000}],{budgetKopecks:420000*9});
 const b=a.rows.find(x=>x.data.sku==='B');assert.equal(b.data.budgetUnits,8);
 const x=a.rows.find(x=>x.data.sku==='VESTA-1');assert.equal(x.data.budgetUnits,0);
 assert.equal(run([sample]).rows[0].data.budgetUnits,null);
});
test('short history, mismatched return cohort and valid zero in transit',()=>{
 const a=run([{...sample,inStockDays:5,inTransitUnits:0}]);assert.equal(a.rows[0].data.demandPerDay,null);assert.equal(a.rows[0].data.inTransitUnits,0);
 const b=run([{...sample,soldUnits:1,returnedUnits:2}]);assert.equal(b.rows[0].data.netSalesUnits,null);
 const c=run([{...sample,cycleDays:undefined}]);assert.equal(c.rows[0].data.recommendedUnits,null);
});
test('production evidence is supplemental and no fake linkage',()=>{
 const a=run([{...sample,scheme:'FBS',production:{status:'verified',availableUnits:3,taskNumber:'test'}}]);assert.equal(a.rows[0].data.productionAvailableUnits,3);assert.match(a.rows[0].action,/дефицит пошива/);
 const b=run([{...sample,scheme:'FBS',production:{status:'accounting_verified',availableUnits:999}}]);assert.equal(b.rows[0].data.productionAvailableUnits,null);
});
test('empty or malformed inputs show missing, not zero; partial money aggregates labelled',()=>{
 assert.equal(run([]).status,'missing');assert.equal(run([]).metrics[0].value,'Нет данных');
 const r=run([sample,{...sample,sku:'B',unitCostKopecks:null}]);assert.match(r.metrics[2].detail,/1 из 2/);
 assert.equal(run([{...sample,stockUnits:'30'}]).rows[0].data.stockUnits,null);
});
