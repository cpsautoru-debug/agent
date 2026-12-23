import {allocateEntityTotal} from './entity-allocation.mjs';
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
  const gross=d?.sumFields?.deliveredPriceSumWithVatAndNoDiscounts;
  const sadDeliveryScope=Number.isSafeInteger(d?.rows)&&d.rows>0&&
   d.recognizedShopRows===d.rows&&Array.isArray(d.shops)&&
   d.shops.length===1&&d.shops[0].partnerId===149082506&&d.shops[0].rows===d.rows;
  if(verifiedSources&&sadDeliveryScope&&gross?.present===d.rows&&gross.invalid===0&&
   Number.isSafeInteger(gross.totalKopecks)&&Array.isArray(ledger)&&Array.isArray(delivery)&&
   ledger.length===sheet.rows&&delivery.length===d.rows&&sheet.duplicateOrderIds===0&&sheet.ordersWithIds===sheet.rows&&
   delivery.every(x=>typeof x.orderId==='string'&&/^\d{1,20}$/.test(x.orderId))){
   const byId=new Map(ledger.map(x=>[String(x.orderId),x]));
   const ids=new Set(delivery.map(x=>String(x.orderId)));
   const matched=[...ids].map(id=>byId.get(id));
   if(ids.size>0&&matched.every(x=>x&&x.partnerId===149082506&&Number.isSafeInteger(x.incomeKopecks)&&Number.isSafeInteger(x.grossKopecks))&&
      matched.reduce((n,x)=>n+x.grossKopecks,0)===gross.totalKopecks){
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


/** Monthly management P&L: realization revenue, calendar-month service and
 * promo operations, conservative COGS (no unconfirmed return recovery).
 * Expense basis must come from the owner-confirmed canonical register. */
export function buildSadManagementProfit(month,sources,realizations,allocationDoc,costAudit){
 const fail=reason=>({status:'incomplete',reason,profitBeforeEntityTaxKopecks:null,verifiedNetProfit:false});
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||month<'2026-10')return fail('month_not_reconciled');
 const historical=month==='2026-10';
 const monthOf=v=>typeof v==='string'?(/^\d{2}\.\d{2}\.\d{4}$/.test(v)?v.slice(6,10)+'-'+v.slice(3,5):/^\d{4}-\d{2}-\d{2}$/.test(v)?v.slice(0,7):null):null;
 const verified=x=>x?.code==='yandex_report_archive_audited'&&x.readOnly===true&&x.changedRecords===0;
 const real=realizations?.[149082506];
 if(![real,sources?.services,sources?.payments].every(verified))return fail('archives_missing');
 const d=real.sheets.find(x=>x.sheet==='delivered.json'),ret=real.sheets.find(x=>x.sheet==='returned.json');
 const total=(s,k)=>s?.sumFields?.[k]?.present===s?.rows&&s?.sumFields?.[k]?.invalid===0&&Number.isSafeInteger(s.sumFields[k].totalKopecks)?s.sumFields[k].totalKopecks:null;
 const gross=total(d,'deliveredPriceSumWithVatAndNoDiscounts'),returned=total(ret,'returnPriceSumWithVatAndNoDiscounts');
 if(![gross,returned].every(v=>Number.isSafeInteger(v)&&v>=0))return fail('realization_amount_missing');
 if(historical&&(gross!==31844200||returned!==859200||d?.quantityTotals?.deliveredCount?.total!==35||ret?.quantityTotals?.returnedCount?.total!==1))return fail('realization_changed');
 if(!historical){
  if(!Array.isArray(d.deliveryOrderLedger)||d.deliveryOrderLedger.length!==d.rows||d.deliveryOrderLedger.some(x=>monthOf(x.deliveryDate)!==month))return fail('delivery_period_incomplete');
  if(ret.rows>0&&(!Array.isArray(ret.returnOrderLedger)||ret.returnOrderLedger.length!==ret.rows||ret.returnOrderLedger.some(x=>monthOf(x.returnDate)!==month)))return fail('return_period_incomplete');
  if([d,ret].some(s=>s.rows>0&&(!Array.isArray(s.shops)||s.shops.reduce((n,x)=>n+x.rows,0)!==s.rows||s.shops.some(x=>x.partnerId!==149082506))))return fail('realization_scope_incomplete');
  if(costAudit?.month!==month)return fail('cost_period_mismatch');
 }
 const costs=reconcileYandexRealizationCosts(costAudit,realizations);
 if(costs.status!=='active_shops_cost_verified'||!Number.isSafeInteger(costs.totalDeliveredCostKopecks)||(historical&&costs.totalDeliveredCostKopecks!==9786600))return fail('costs_unconfirmed');
 const allowed=['placement.json','boost.json','cpm-boost.json','delivery.json','crossregional_delivery.json','payment_accepting.json','payment_transfer.json','order_processing.json','storage_of_returns.json'];
 const sheets=sources.services.sheets.filter(x=>x.rows>0);
 if((historical&&sheets.length!==allowed.length)||new Set(sheets.map(x=>x.sheet)).size!==sheets.length||sheets.some(x=>!allowed.includes(x.sheet)||(!historical&&(x.shops||[]).some(y=>y.partnerId!==149082506))))return fail('service_scope_changed');
 const vals=sheets.map(s=>total(s,s.sheet==='placement.json'?'totalAmount':'servicePrice'));
 if(vals.some(v=>v===null))return fail('service_amount_missing');
 const services=vals.reduce((a,b)=>a+b,0);
 const ps=sources.payments.sheets.find(x=>x.sheet==='transaction_date.json'),rows=ps?.paymentOrderLedger;
 if(!Array.isArray(rows)||rows.length!==ps.rows||rows.some(x=>x.partnerId!==149082506||!Number.isSafeInteger(x.amountKopecks)||!monthOf(x.transactionDate)))return fail('payment_scope_incomplete');
 const period=rows.filter(x=>monthOf(x.transactionDate)===month);
 if(!historical){
  const canonicalLabel=v=>typeof v==='string'?v.normalize('NFKC').replace(/ё/g,'е').replace(/Ё/g,'Е').replace(/\s+/g,' ').trim().toLocaleLowerCase('ru-RU'):'';
  const recognized=new Set(['Оплата услуг Маркета','Скидка за участие в совместных акциях','Возврат скидки за участие в совместных акциях','Досрочная выплата','Платёж покупателя','Возврат платежа покупателя','Баллы за скидку Маркета','Возврат баллов за скидку Маркета','Баллы за скидку Яндекс Плюс','Возврат баллов за скидку Яндекс Плюс'].map(canonicalLabel));
  const unknown=new Map();
  for(const row of period){
   if(recognized.has(canonicalLabel(row.source)))continue;
   const label=String(row.source??'(без названия)').slice(0,120);
   const entry=unknown.get(label)||{label,rows:0,amountKopecks:0};
   entry.rows++;entry.amountKopecks+=row.amountKopecks;unknown.set(label,entry);
  }
  const ledgerTotal=rows.reduce((n,x)=>n+x.amountKopecks,0),archiveTotal=total(ps,'transactionSum');
  if(!Number.isSafeInteger(ledgerTotal)||archiveTotal!==ledgerTotal)return {...fail('payment_total_mismatch'),diagnostics:{archiveTotalKopecks:archiveTotal,ledgerTotalKopecks:ledgerTotal}};
  if(unknown.size)return {...fail('payment_classification_incomplete'),diagnostics:{unknownOperations:[...unknown.values()].slice(0,30)}};
 }
 const normalize=v=>String(v??'').normalize('NFKC').replace(/ё/g,'е').replace(/Ё/g,'Е').replace(/\s+/g,' ').trim().toLocaleLowerCase('ru-RU');
 const sum=names=>period.filter(x=>historical?names.includes(x.source):names.some(n=>normalize(n)===normalize(x.source))).reduce((a,b)=>a+b.amountKopecks,0);
 const paidServices=-sum(['Оплата услуг Маркета']);
 const promo=-sum(['Скидка за участие в совместных акциях','Возврат скидки за участие в совместных акциях']);
 const earlyPayoutKopecks=sum(['Досрочная выплата']);
 if((historical&&(services!==5277580||promo!==13012944))||(historical&&paidServices!==services)||earlyPayoutKopecks!==0)return {...fail('service_or_promo_mismatch'),diagnostics:{servicesKopecks:services,paidServicesKopecks:paidServices,serviceDifferenceKopecks:services-paidServices,promotionKopecks:promo,earlyPayoutKopecks,revenueKopecks:gross-returned,costKopecks:costs.totalDeliveredCostKopecks}};
 // Plus compensation reversals belong to the payment reconciliation, not a second service expense.
 const plusReversalKopecks=sum(['Возврат баллов за скидку Яндекс Плюс']);
 const operating=gross-returned-services-promo-costs.totalDeliveredCostKopecks;
 if(!Number.isSafeInteger(operating))return fail('amount_overflow');
 const serviceDifferenceKopecks=services-paidServices;
 if(!Number.isSafeInteger(serviceDifferenceKopecks))return fail('amount_overflow');
 const reconciled=serviceDifferenceKopecks===0;
 const direct={status:reconciled?'management_direct_calculated':'management_direct_provisional',month,plusReversalKopecks,paidServicesKopecks:paidServices,serviceDifferenceKopecks,serviceReconciled:reconciled,revenueKopecks:gross-returned,servicesKopecks:services,promotionKopecks:promo,costKopecks:costs.totalDeliveredCostKopecks,returnedValueKopecks:costs.totalReturnedValueKopecks,operatingProfitKopecks:operating,overheadKopecks:null,profitBeforeEntityTaxKopecks:null,verifiedNetProfit:false,warning:'Управленческий расчёт по реализации и операциям месяца; возврат без восстановления себестоимости. Общие расходы и налог отдельно. Возврат компенсации Плюса отражён в сверке платежей; связь с периодом реализации требует проверки.'};
 if(!historical)return reconciled?direct:{...direct,warning:direct.warning+' Начисленные услуги вычтены один раз; удержания показаны отдельно. Разница не подтверждена как задолженность. Сальдо и акции требуют сверки по периодам. Результат предварительный.'};
 const e=allocationDoc,a=e?.allocation;
 if(a?.month!==month||a.method!=='revenue'||a.revenue?.yandex!==gross-returned||a.revenue?.avito!==0||a.revenue?.offline!==0||!Array.isArray(e.items)||e.items.length!==3||!e.items.every(x=>x.scope==='business'&&x.validFrom<=month+'-01'&&(x.validTo===null||x.validTo>=month+'-31')&&Number.isSafeInteger(x.amountKopecks)&&x.amountKopecks>=0)||e.items.reduce((n,x)=>n+x.amountKopecks,0)!==5400000)return fail('allocation_missing');
 const split=allocateEntityTotal({totalKopecks:5400000,amounts:a.revenue,eligibleChannels:['ozon','wb','yandex'],source:a.source});
 if(split.status!=='allocated_management_only')return fail('allocation_incomplete');
 const overhead=split.allocations.yandex;
 return {...direct,status:'management_calculated',month,revenueKopecks:gross-returned,servicesKopecks:services,promotionKopecks:promo,costKopecks:costs.totalDeliveredCostKopecks,overheadKopecks:overhead,profitBeforeEntityTaxKopecks:gross-returned-services-promo-costs.totalDeliveredCostKopecks-overhead,verifiedNetProfit:false,warning:'Управленческий расчёт: возврат без восстановления себестоимости; полный аудит, банк и налог отдельно.'};
}
