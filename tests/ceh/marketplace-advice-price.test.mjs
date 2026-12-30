import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulatePrice,analyzePrices} from '../../web/office/marketplace-advice-price.mjs';
const model={priceKopecks:100000,unitCostKopecks:20000,outboundLogisticsKopecks:4000,returnLogisticsKopecks:2000,buyoutBps:5000,storageKopecks:1000,packagingKopecks:0,otherFixedKopecks:0,commissionBps:2000,acquiringBps:100,adBps:500,taxBps:800,vatBps:0,evidence:'Synthetic scenario; all fields specified'};
test('exact arithmetic; conservative break-even and verified zero fees',()=>{
 const r=simulatePrice(model);
 assert.equal(r.status,'calculated');
 assert.equal(r.logisticsKopecks,10000);
 assert.equal(r.fixedKopecks,31000);
 assert.equal(r.variableKopecks,34000);
 assert.equal(r.profitKopecks,35000);
 assert.equal(r.breakEvenKopecks,46970);
 assert.equal(r.maxAdBps,4000);
 assert.ok(simulatePrice({...model,priceKopecks:r.breakEvenKopecks}).profitKopecks>=0);
 assert.ok(simulatePrice({...model,priceKopecks:r.breakEvenKopecks-1}).profitKopecks<0);
});
test('missing commission, buyout, VAT, cost or tax never assumed',()=>{
 for(const key of ['buyoutBps','commissionBps','vatBps','unitCostKopecks','taxBps','evidence'])
  assert.equal(simulatePrice({...model,[key]:undefined}).status,'unavailable');
 assert.equal(simulatePrice({...model,buyoutBps:0}).status,'unavailable');
 assert.equal(simulatePrice({...model,taxBps:'800'}).status,'unavailable');
 assert.equal(simulatePrice({...model,commissionBps:10000}).breakEvenKopecks,null);
});
test('fee percentages and money out of domain are rejected or safely blocked',()=>{
 assert.equal(simulatePrice({...model,adBps:10001}).status,'unavailable');
 assert.equal(simulatePrice({...model,returnLogisticsKopecks:Number.MAX_SAFE_INTEGER,unitCostKopecks:Number.MAX_SAFE_INTEGER}).status,'unavailable');
 assert.equal(simulatePrice({...model,priceKopecks:0}).status,'unavailable');
});
test('historical evidence does not infer current price or clean profit; zero is known',()=>{
 const r=analyzePrices({market:'wb',items:[{sku:'source-id',soldUnits:5,returnedUnits:0,contributionKopecks:0,contributionEvidence:'Verified report before ads/tax/overhead'}],source:'wb',observedAt:42});
 assert.equal(r.status,'partial');
 assert.equal(r.metrics[1].value,1);
 assert.equal(r.metrics[2].value,0);
 assert.equal(r.metrics[3].value,0);
 assert.ok(r.rows[0].detail.includes('НЕ чистая прибыль'));
 assert.ok(r.missing.some(m=>m.includes('Цена продавца')));
 assert.equal(r.source,'wb');
 assert.equal(r.observedAt,42);
});
test('duplicates, missing SKU, and title alone are rejected',()=>{
 const r=analyzePrices({market:'ozon',items:[{sku:'x',scenario:model},{sku:'x',scenario:model},{name:'Vesta',scenario:model}]});
 assert.equal(r.status,'unavailable');assert.equal(r.metrics[0].value,0);assert.equal(r.rows.length,0);
});
test('explicit promotion scenario compares contributions but does not place promotion',()=>{
 const item={sku:'x',priceKopecks:100000,priceEvidence:'seller price',costKopecks:20000,costEvidence:'sku-specific cost',soldUnits:100,contributionKopecks:5000,contributionEvidence:'report',scenario:model,promotion:{...model,priceKopecks:40000}};
 const r=analyzePrices({market:'ozon',items:[item]});
 assert.equal(r.status,'calculated');
 assert.equal(r.rows.at(-1).severity,'danger');
 assert.match(r.rows.at(-1).action,/не входить/);
 const p=analyzePrices({market:'wb',items:[{...item,promotion:{...model,priceKopecks:80000,taxBps:undefined}}]});
 assert.equal(p.status,'partial');assert.match(p.rows.at(-1).detail,/неполон/);
});
test('a scenario without historical data does not claim actual net profit',()=>{
 const r=analyzePrices({market:'wb',items:[{sku:'x',scenario:model}]});
 assert.equal(r.status,'partial');assert.equal(r.metrics[1].value,0);assert.match(r.rows.at(-1).title,/сценарий/);
});

test('target margin price is optional and exact; unavailable actual rows stay unavailable',()=>{const r=simulatePrice({...model,targetMarginBps:2000});assert.equal(r.targetPriceKopecks,67392);assert.equal(simulatePrice({...model,targetMarginBps:9000}).targetPriceKopecks,null);assert.equal(simulatePrice({...model,targetMarginBps:-1}).status,'unavailable');assert.equal(analyzePrices({market:'ozon',items:[{sku:'x'}]}).status,'unavailable');});
