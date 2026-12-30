import test from 'node:test';import assert from 'node:assert/strict';
import {marketFinanceEvidence,ownerOzonReportEvidence,marketCardEvidence,buildMarketplaceCenter,renderMarketplaceCenter} from '../../web/office/marketplace-center.mjs';
test('unknown sources never imply zeros or recommendations',()=>{const d=buildMarketplaceCenter();assert.equal(d.markets.ozon.ads.status,'unavailable');assert.equal(d.markets.wb.price.status,'unavailable');assert.equal(d.markets.wb.seo.status,'unavailable');assert.equal(d.markets.ozon.supply.status,'missing');});
test('modern Ozon realization, cashback credits and refunds not double counted',()=>{const d=ownerOzonReportEvidence({month:'2026-11',rows:[
{row:1,date:'2026-11-01',group:'Продажи',service:'Сумма реализации',sku:'a',quantity:2,amountKopecks:1000},
{row:2,date:'2026-11-01',group:'Продажи',service:'Баллы за скидки',sku:'a',quantity:2,amountKopecks:200},
{row:3,date:'2026-11-02',group:'Возвраты',service:'Возврат суммы реализации',sku:'a',quantity:1,amountKopecks:-500},
{row:4,date:'2026-11-02',group:'Услуги маркетплейса и штрафы',service:'Оплата за клик',sku:null,amountKopecks:-100}]});assert.equal(d.control.soldUnits,2);assert.equal(d.control.returnedUnits,1);assert.equal(d.control.netKopecks,600);assert.equal(d.control.adsExpenseKopecks,100);assert.equal(d.items[0].contributionKopecks,undefined);});
test('official verified title required, no title inference',()=>{assert.equal(marketCardEvidence('wb',{items:[{vendorCode:'a',title:'x'}]}).items.length,0);const d=marketCardEvidence('wb',{readOnly:true,changedRecords:0,code:'wb_content_card_lookup',source:'wb_content_api_live',accountScope:'connected_wb_content_token_only',items:[{vendorCode:'a',title:'<img src=x>'}]});assert.equal(d.items[0].titleVerified,true);const view=renderMarketplaceCenter(buildMarketplaceCenter({cards:{wb:d}}));assert.ok(!view.includes('<img src=x>'));});
test('period mismatch fails closed',()=>assert.equal(marketFinanceEvidence('ozon','2026-11',{result:{month:'2026-10'}}).items.length,0));
test('financial rows never establish warehouse scope',()=>{const d=buildMarketplaceCenter({finance:{ozon:{month:'2026-11',items:[{sku:'a',soldUnits:10,returnedUnits:1}],source:'report'}}});assert.equal(d.markets.ozon.supply.status,'missing');assert.equal(d.markets.ozon.history[0].soldUnits,10);});

test('actual verified fields and prices are projected without a price scenario',()=>{
 const oz=marketCardEvidence('ozon',{readOnly:true,changedRecords:0,code:'ozon_accrual_sku_cards',source:'OZON_SELLER_API_CURRENT',asOfMs:1798000000000,items:[{sku:'123',name:'Cover',priceKopecks:790000,priceEvidence:'api RUB'}]});
 const wb=marketCardEvidence('wb',{readOnly:true,changedRecords:0,code:'wb_content_card_lookup',source:'wb_content_api_live',accountScope:'connected_wb_content_token_only',items:[{vendorCode:'a',title:'Mat',fieldsVerified:true,description:'',characteristics:{color:['red']}}]});
 const d=buildMarketplaceCenter({cards:{ozon:oz,wb},finance:{ozon:{month:'2026-11',items:[{sku:'123',soldUnits:10,returnedUnits:1}],source:'report'}}});
 assert.equal(d.markets.ozon.history[0].priceKopecks,790000);
 assert.ok(d.markets.ozon.price.rows[0].detail.includes('api RUB'));
 assert.equal(wb.items[0].description,'');assert.equal(wb.items[0].fieldsVerified,true);
 assert.equal(d.markets.ozon.supply.status,'missing');
});
