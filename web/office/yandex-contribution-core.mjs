import {buildYandexMonthlyEvidence} from './yandex-month-evidence.mjs';
import {reconcileYandexRealizationCosts} from './yandex-realization-cost-evidence.mjs';
// Source-only preliminary contribution, not statutory net profit. Does not
// re-subtract summaryCommission or the overlapping service report.
export function buildYandexPreliminaryContribution(sources,costAudit,realizationReports){
 const sourceTypes=['orders','services','payments'];
 const verifiedSources=sourceTypes.every(type=>
  sources?.[type]?.code==='yandex_report_archive_audited'&&
  sources[type].readOnly===true&&
  sources[type].changedRecords===0&&
  sources[type].financeProfitVerified===false);
 const finance=buildYandexMonthlyEvidence(sources);
 if(costAudit?.month>='2026-10'){
  // Only SAD delivery cohort; exclude cancelled, unredeemed and other shops.
  // This is an intermediate result, not all-service or return closeout.
  const sheet=sources?.orders?.sheets?.find(s=>s.sheet==='services_and_orders_margin.json');
  const d=realizationReports?.[149082506]?.sheets?.find(s=>s.sheet==='delivered.json');
  const ledger=sheet?.marginOrderLedger,delivery=d?.deliveryOrderLedger;
  let amount=null;
  if(verifiedSources&&Array.isArray(ledger)&&Array.isArray(delivery)&&ledger.length===sheet.rows&&delivery.length===d.rows&&sheet.duplicateOrderIds===0&&sheet.ordersWithIds===sheet.rows){
   const byId=new Map(ledger.map(x=>[String(x.orderId),x]));
   const ids=new Set(delivery.map(x=>String(x.orderId)));
   const matched=[...ids].map(id=>byId.get(id));
   if(ids.size>0&&matched.every(x=>x&&Number.isSafeInteger(x.incomeKopecks)&&Number.isSafeInteger(x.grossKopecks))&&
      matched.reduce((n,x)=>n+x.grossKopecks,0)===d.sumFields?.deliveredPriceSumWithVatAndNoDiscounts?.totalKopecks){
    const sum=matched.reduce((n,x)=>n+x.incomeKopecks,0);
    if(Number.isSafeInteger(sum))amount=sum;
   }
  }
  const costs=reconcileYandexRealizationCosts(costAudit,realizationReports);
  const ready=amount!==null&&costs.status==='active_shops_cost_verified'&&Number.isSafeInteger(costs.totalDeliveredCostKopecks);
  return {status:'incomplete',preliminaryContributionKopecks:null,orderAfterServicesKopecks:amount,
   deliveredManufacturingCostKopecks:costs.totalDeliveredCostKopecks,returnsIndicativeCostKopecks:costs.totalReturnedValueKopecks,
   reviewContributionBeforeReturnsKopecks:ready?amount-costs.totalDeliveredCostKopecks:null,
   netProfitKopecks:null,missing:costs.missing,byShop:costs.byShop,costStatus:costs.status,
   blockers:[...(amount===null?['delivery_order_income_unreconciled']:[]),...(costs.status!=='active_shops_cost_verified'?['active_shop_delivery_return_cost_incomplete']:[]),'returns_and_separate_services_closeout_required'],
   note:'САД: только доставленные заказы, до возвратов и отдельных услуг.'};
 }
 const result={status:'incomplete',preliminaryContributionKopecks:null,
  orderAfterServicesKopecks:finance.preliminaryOrderAfterServiceKopecks,
  deliveredManufacturingCostKopecks:null,
  returnsIndicativeCostKopecks:null,
  reviewContributionBeforeReturnsKopecks:null,netProfitKopecks:null,
  missing:[],blockers:[],note:'Ориентир: доход по заказам после услуг минус себестоимость доставленных. Периоды заказов и реализации могут различаться: сверка по orderId не выполнена. НЕ чистая прибыль; возвраты, налоги и общие расходы требуют отдельного учёта.'};
 if(!verifiedSources)result.blockers.push('financial_sources_not_verified');
 if(!Number.isSafeInteger(finance.preliminaryOrderAfterServiceKopecks)){
  result.blockers.push('order_income_not_verified');
 }
 if(finance.missing.length)result.blockers.push('three_reports_not_verified');
 for(const b of finance.blocks){
  if(['service_amount_coverage_incomplete',
   'payment_coverage_incomplete'].includes(b))result.blockers.push(b);
 }
 if(!costAudit||!Array.isArray(costAudit.rows)||!realizationReports){
  result.blockers.push('realization_cost_source_missing');
  return result;
 }
 const costs=reconcileYandexRealizationCosts(costAudit,realizationReports);
 result.costStatus=costs.status;
 result.missing=costs.missing;
 result.byShop=costs.byShop;
 result.deliveredManufacturingCostKopecks=costs.totalDeliveredCostKopecks;
 result.returnsIndicativeCostKopecks=costs.totalReturnedValueKopecks;
 const costsVerified=['active_shops_cost_verified','two_shops_cost_verified']
  .includes(costs.status);
 if(!costsVerified)
  result.blockers.push('active_shop_delivery_return_cost_incomplete');
 // A separate, explicitly preliminary KPI may be derived from the audited
 // order-after-services field and all delivered manufacturing COGS.
 // The independent service file is for cross-check, not a second deduction.
 // Returned manufacturing costs are NOT credited back without recovery proof.
 if(costsVerified&&Number.isSafeInteger(finance.preliminaryOrderAfterServiceKopecks)&&
    Number.isSafeInteger(costs.totalDeliveredCostKopecks)){
  const review=finance.preliminaryOrderAfterServiceKopecks-
   costs.totalDeliveredCostKopecks;
  if(Number.isSafeInteger(review))
   result.reviewContributionBeforeReturnsKopecks=review;
 }
 if(result.blockers.length)return result;
 const preliminary=finance.preliminaryOrderAfterServiceKopecks-
  costs.totalDeliveredCostKopecks;
 if(!Number.isSafeInteger(preliminary)){
  result.blockers.push('amount_overflow');return result;
 }
 result.preliminaryContributionKopecks=preliminary;
 result.status='preliminary_contribution_ready';
 return result;
}
