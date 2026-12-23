import test from 'node:test';
import assert from 'node:assert/strict';
import {describeYandexReportSheets} from '../../web/office/yandex-report-archive.mjs';
import {buildYandexPreliminaryContribution} from '../../web/office/yandex-contribution-core.mjs';
const SAD=149082506, OTHER=149106500;
const archive=files=>({code:'yandex_report_archive_audited',readOnly:true,changedRecords:0,financeProfitVerified:false,sheets:describeYandexReportSheets(files).sheets});
const fixture=({marginPartner=SAD,deliveryPartner=SAD,partialGross=false}={})=>{
 const sources={
  orders:archive({'services_and_orders_margin.json':[
   {orderId:123,partnerId:marginPartner,incomeWithoutServices:8000,sumBillingPriceOfItems:10000},
   {orderId:456,partnerId:OTHER,incomeWithoutServices:7000,sumBillingPriceOfItems:9000}
  ]}),
  services:archive({'delivery.json':[{partnerId:SAD,servicePrice:100}]}),
  payments:archive({'transaction_date.json':[{partnerId:SAD,transactionSum:8000}]})
 };
 const delivery={orderId:123,partnerId:deliveryPartner,yourSku:'SYNTHETIC',deliveredCount:1,deliveredPriceSumWithVatAndNoDiscounts:10000};
 const delivered=partialGross?[delivery,{...delivery,deliveredPriceSumWithVatAndNoDiscounts:undefined}]:[delivery];
 const reports={[SAD]:archive({'delivered.json':delivered,'returned.json':[]})};
 const costs={month:'2026-11',rows:[{partnerId:SAD,shopSku:'SYNTHETIC',costKopecks:400000,status:'matched_exact'}]};
 return buildYandexPreliminaryContribution(sources,costs,reports);
};
test('SAD matched delivery cohort excludes other shop and is not net profit',()=>{
 const v=fixture();
 assert.equal(v.orderAfterServicesKopecks,800000);
 assert.equal(v.reviewContributionBeforeReturnsKopecks,400000);
 assert.equal(v.netProfitKopecks,null);
 assert.equal(v.preliminaryContributionKopecks,null);
});
test('same order ID and gross cannot make another shop SAD revenue',()=>{
 const v=fixture({marginPartner:OTHER});
 assert.equal(v.orderAfterServicesKopecks,null);
 assert.equal(v.reviewContributionBeforeReturnsKopecks,null);
});
test('a delivery archive containing another shop does not certify SAD revenue',()=>{
 const v=fixture({deliveryPartner:OTHER});
 assert.equal(v.reviewContributionBeforeReturnsKopecks,null);
});
test('partial delivery gross coverage cannot certify a matched cohort',()=>{
 const v=fixture({partialGross:true});
 assert.equal(v.reviewContributionBeforeReturnsKopecks,null);
});
