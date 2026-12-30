import {marketFinanceEvidence} from './marketplace-center.mjs?v=20261230-center-evidence';
import {consolidateBusinessPnl,calculateMarketplaceManagementScenario} from './consolidated-pnl-core.mjs?v=20261125-accounted-scenario';
import {summarizeOzonProvisionalProfit} from './ozon-provisional-profit.mjs';
import {validateDashboardWbMonth} from './wb-month-settlement-ui.mjs';
import {financeRateBps,displayRate} from './channel-finance-metrics.mjs';
import {loadYandexDashboardEvidence,deriveYandexDashboardEvidence}
 from './yandex-dashboard-evidence.mjs?v=20261229-sad-partial';
import {yandexPnlCardMetric} from './yandex-pnl-card.mjs?v=20261124-margin-first';
import {loadYandexCostSnapshot} from './yandex-snapshot-dashboard.mjs?v=20261125-order-id-delivery-cohort';
import {applyYandexCostToChannels} from './marketplace-channel-scope.mjs?v=20261125-order-id-delivery-cohort';
import {readOctoberBusinessOverhead} from './business-overhead-core.mjs';
import {buildSadManagementProfit} from './yandex-contribution-core.mjs?v=20261201-sad-accrual';
import {reconcileYandexSharedCosts} from './yandex-cost-crosswalk-core.mjs';
import {collectYandexRealizationCandidates} from './yandex-realization-cost-evidence.mjs';
import {ownerFnsTaxReference} from './owner-fns-tax-reference.mjs';
import {allocateEntityTotal} from './entity-allocation.mjs';
const labels={ozon:'Ozon',wb:'Wildberries',yandex:'Яндекс Маркет'};
const money=x=>Number.isSafeInteger(x)?new Intl.NumberFormat('ru-RU',
 {style:'currency',currency:'RUB'}).format(x/100):'Нет данных';
const el=(tag,cls,value)=>{
 const node=document.createElement(tag);
 if(cls)node.className=cls;
 if(value!==undefined)node.textContent=value;
 return node;
};
function renderCloseoutStatus(root,pnl,interim){
 const section=el('section','business-pnl-closeout-status');
 section.id='marketplaceCloseoutStatus';
 const known=pnl.channels.filter(x=>x.status!=='unknown');
 const yandex=pnl.channels.find(x=>x.id==='yandex');
 section.append(el('h3','','Готовность управленческого учёта · '+pnl.month),
  el('p','','Финансовый результат после прямых затрат подтверждён источниками: '+
   known.length+' из 3 маркетплейсов. Отсутствующий канал не считается нулевым.'));
 if(Number.isSafeInteger(pnl.knownChannelsTotalKopecks))
  section.append(el('p','','Известный промежуточный результат ('+
   known.map(x=>labels[x.id]).join(' + ')+'): '+
   money(pnl.knownChannelsTotalKopecks)+
   ' · до АУСН, общих расходов и неполных источников. НЕ чистая прибыль.'));
 const blockers=[];
 if(yandex?.status==='unknown'){
  const cost=interim.yandexCost;
  const why=cost?.status==='incomplete_cost_coverage'?
   (cost.missingCount===0?
    'все распознанные товары имеют себестоимость, но не хватает подтверждения полноты реализаций/возвратов':
    'есть товары с неизвестной себестоимостью')+
    (Number.isSafeInteger(cost.missingCount)?
     ' (неопознанных товаров: '+cost.missingCount+')':'')+
    (Number.isSafeInteger(cost.issues)?
     ', проблем источников: '+cost.issues:''):
   cost?.status==='unavailable'?
    'официальный расчёт прямых затрат пока не получен':
    'отчёты доходов и датированная себестоимость ещё не сведены';
  blockers.push('Яндекс: '+why);
 }
 if(interim.tax?.code==='marketplace_tax_management_estimate'){
  if(interim.tax.wb?.complete!==true)
   blockers.push('АУСН WB: отсутствует полная валовая выручка с возвратами и взаимозачётами; оценки налога не подтверждают базу ('+
    (interim.tax.wb?.savedReports??'?')+' XLSX / '+
    (interim.tax.wb?.apiReports??'?')+' API-отчётов)');
  if(interim.tax.ozon?.status!=='tax_base_reconciled')
   blockers.push('АУСН Ozon: бонусы, компенсации и даты признания доходов ещё не классифицированы');
  if(interim.tax.yandex?.status!=='tax_base_reconciled')
   blockers.push('АУСН Яндекса: оценка валовых заказов не учитывает все возвраты и даты поступлений');
 }else blockers.push('Единый налог АУСН: источник полной базы ещё не загружен');
 if(!interim.overhead)
  blockers.push('Общие расходы: регистр за этот месяц не подтверждён');
 else if(interim.overhead.freightOverlapPossible)
  blockers.push('Доставка материалов: возможное пересечение с производственной себестоимостью');
 if(!blockers.length&&pnl.finalProfitKopecks===null)
  blockers.push('Финальный статус требует проверки состава расходов и источников доходов');
 const list=el('ul','business-pnl-open-items');
 for(const item of blockers)list.append(el('li','',item));
 section.append(el('p','','Незакрытые источники ('+blockers.length+'):'));
 section.append(list);
 section.append(el('p','business-pnl-disclaimer',
  'Оперативный финансовый экран, а не декларация ФНС. '+
  'Ожидаемые или неизвестные суммы не приравниваются к 0 ₽.'));
 root.append(section);
}
function renderDetailedPnl(root,pnl,sourceNotes={},interim={}){
 root.replaceChildren();
 const summary=el('div','business-pnl-heading');
 summary.append(el('h2','','Финансовые показатели трёх маркетплейсов'),
  el('p','','В расчёте только Ozon, Wildberries и Яндекс Маркет. Сначала результат после комиссий и себестоимости каждого канала, затем дополнительные расходы и налог ИП — по одному разу. Авито и «Пламя» исключены.'));
 root.append(summary);
 renderCloseoutStatus(root,pnl,interim);
 const cards=el('div','business-pnl-cards');
 for(const ch of pnl.channels){
  const card=el('article','business-pnl-card');
  // This selects a display amount only; pnl.channels/knownChannelsTotal
  // remain unchanged, so income is never added as channel profit.
  const metric=yandexPnlCardMetric(ch,interim,pnl.month);
  card.append(el('h3','',labels[ch.id]),
   el('strong','',money(metric.primaryKopecks)),
   el('small','',metric.meaning));
  if(ch.id==='wb'&&interim.wb){
   const detail=interim.wb;
   // Show one primary management result. Keep the *pre-COGS* settlement
   // inside details, so it cannot look like a second channel profit.
   const fold=el('details','business-pnl-wb-details');
   fold.append(el('summary','','Удержания и детализация WB'));
   fold.append(el('small','business-pnl-subhead',
     'После удержаний WB, ДО себестоимости'),
    el('strong','business-pnl-interim-value',
      money(detail.amountKopecks)),
    el('small','business-pnl-interim-warning',detail.label));
   for(const [label,amount] of detail.breakdown){
    const row=el('div','business-pnl-wb-line');
    row.append(el('span','',label),el('strong','',money(amount)));
    fold.append(row);
   }
   card.append(fold);
  }
  if(metric.showIncome)
   card.append(el('small','business-pnl-interim-warning',metric.note));
  if(Number.isSafeInteger(metric.incomeKopecks))
   card.append(el('small','business-pnl-subhead',
    'Доход по всем заказам отчёта, включая отмены и невыкупы (НЕ прибыль): '+
    money(metric.incomeKopecks)));
  if(ch.id==='yandex'&&interim.yandexCost?.month===pnl.month){
   const x=interim.yandexCost;
   if(x.status==='preliminary_cost_reconciled'){
    card.append(el('small','business-pnl-subhead',
     'Себестоимость доставленных: '+money(x.cogsKopecks)));
    if(x.orderRealizationMatched===true&&
       Number.isSafeInteger(x.cohortIncomeKopecks)&&
       Number.isSafeInteger(x.preliminaryContributionKopecks))
     card.append(el('small','business-pnl-subhead',
      'Доход после услуг только по '+x.cohortOrderCount+
      ' доставленным в октябре заказам: '+money(x.cohortIncomeKopecks)+
      '; результат после их себестоимости: '+
      money(x.preliminaryContributionKopecks)+
      ' (ОЦЕНКА, до возвратов, отдельной рекламы и АУСН). '+
      'Исключено строк других заказов: '+x.cohortExcludedOrderRows+'.'));
    else card.append(el('small','business-pnl-interim-warning',
     'Доход по заказам и себестоимость доставок не сопоставлены по одной группе продаж.'));
    if(Number.isSafeInteger(x.deliveredUnits))
     card.append(el('small','business-pnl-subhead',
      'Доставлено товаров: '+x.deliveredUnits+
      (Number.isSafeInteger(x.returnedUnits)?
       '; возвращено: '+x.returnedUnits:'')+
      '. Скидки Маркета и денежные компенсации проверяются отдельно.'));
   }else if(x.status==='incomplete_cost_coverage'){
    if(Number.isSafeInteger(x.reviewContributionBeforeReturnsKopecks)){
     card.append(el('small','business-pnl-subhead',
      'Ориентир Яндекса после себестоимости: '+
      money(x.reviewContributionBeforeReturnsKopecks)+
      ' · до проверки возвратов, отдельных услуг, рекламы и АУСН; НЕ чистая прибыль.'));
    }
    card.append(el('small','business-pnl-interim-warning',
     (x.missingCount===0?
      'Цены всех распознанных товаров Яндекса подтверждены, но нельзя подтвердить полноту себестоимости без всех отчётов реализации и возвратов.':
      'Себестоимость Яндекса не закрыта: товаров без подтверждённой цены '+x.missingCount+'.')+
      ' Проблем покрытия отчётов: '+x.issues+'.'));
    if(Array.isArray(x.missingProducts)&&x.missingProducts.length){
     const fold=el('details','business-pnl-wb-details');
     fold.append(el('summary','','Товары без подтверждённой себестоимости · '+
      x.missingProducts.length));
     fold.open=true;
     const list=el('ol','');
     for(const item of x.missingProducts){
      list.append(el('li','',
       (item.name||'Без названия')+' · артикул '+item.shopSku+
       (item.partnerId?' · магазин '+item.partnerId:'')+
       (Number.isSafeInteger(item.deliveredUnits)?
        ' · доставлено '+item.deliveredUnits+' шт.':'')+
       ' · себестоимость 1 шт. не подтверждена'));
     }
     fold.append(list);
    fold.append(el('p','business-pnl-interim-warning',
     'Не вводите произвольную цену: требуется фактическая стоимость '+
     'материала и пошива именно этой комплектации. Отсутствующие '+
     'товары не считаются бесплатными.'));
    card.append(fold);
    }
    if(Array.isArray(x.blockers)&&x.blockers.length){
     const hints={
      service_amount_coverage_incomplete:'Неполное покрытие сумм отчёта услуг',
      payment_coverage_incomplete:'Не все платежи имеют проверенную сумму',
      both_shops_delivery_return_cost_incomplete:'Нет подтверждения реализаций и возвратов обоих магазинов',
      financial_sources_not_verified:'Проверка финансовых архивов не завершена',
      three_reports_not_verified:'Не совпадают необходимые финансовые отчёты',
      order_income_not_verified:'Не подтверждён доход по заказам'
     };
     const distinct=[...new Set(x.blockers)];
     const items=el('div','business-pnl-interim-warning');
     items.append(el('small','','Дополнительные блокеры расчёта:'));
     for(const key of distinct)
      items.append(el('small','',hints[key]||key));
     card.append(items);
    }
    if(Array.isArray(x.issueDetails)&&x.issueDetails.length){
     const names={149082506:'САД',149106500:'автосклад'};
     const explanations={
      source_no_data:'API Яндекса не вернул данные реализации для этого магазина',
      source_missing:'Не получен официальный отчёт реализации',
      delivered_sheet_missing:'В архиве отсутствует лист доставленных товаров',
      returned_sheet_missing:'В архиве отсутствует лист возвращённых товаров',
      delivered_sku_coverage_incomplete:'В отчёте доставок есть неопознанные SKU',
      returned_sku_coverage_incomplete:'В отчёте возвратов есть неопознанные SKU'
     };
     const details=el('div','business-pnl-interim-warning');
     details.append(el('small','','Проблемы исходных отчётов:'));
     for(const issue of x.issueDetails)
      details.append(el('small','',
       (names[issue.partnerId]||'Магазин '+issue.partnerId)+
       ': '+(explanations[issue.reason]||issue.reason)));
     card.append(details);
    }
   }
  }
  if(ch.id==='ozon'||ch.id==='wb'||ch.id==='yandex'){
   const link=el('a','business-pnl-detail-link',
     ch.id==='ozon'?'Подробная прибыль Ozon →':
     ch.id==='wb'?'Подробная экономика WB →':
      'Финансы Яндекс Маркета →');
   link.href=ch.id==='ozon'?'#ozonProfit':
    ch.id==='wb'?'#wbFinance':'#yandexFinance';
   card.append(link);
  }
    const evidence=sourceNotes[ch.id];
  if(evidence)card.append(el('small','business-pnl-evidence',evidence));
  cards.append(card);
 }
 root.append(cards);
 const sheet=el('div','business-pnl-sheet');
 const rows=[
  ['Результат после известных затрат ('+pnl.knownChannelCount+' из '+
   pnl.channels.length+' каналов: '+pnl.channels.filter(c=>c.status!=='unknown')
    .map(c=>labels[c.id]).join(' + ')+') — до общих расходов и налога',
   pnl.knownChannelsTotalKopecks],
  ['Сумма результатов трёх маркетплейсов после прямых затрат',pnl.channelsTotalKopecks],
  ...pnl.sharedExpenses.map(x=>[x.label,-x.amountKopecks]),
  ...pnl.taxes.map(x=>[x.label,-x.amountKopecks]),
  // This number is an arithmetic difference over only visible known
  // contributions minus the shown shared costs and the WHOLE-IP tax. It
  // cannot be interpreted as the profit of those specific channels.
  ...(pnl.channelsTotalKopecks===null?
   [['Остаток известных строк (без неподтверждённых каналов) — НЕ прибыль',
     pnl.visibleRowsRemainderKopecks]]:
   [['Предварительный итог после дополнительных расходов и налога ИП — НЕ чистая прибыль',
     pnl.provisionalAfterExpensesKopecks]]),
  ['ЧИСТАЯ ПРИБЫЛЬ ТРЁХ МАРКЕТПЛЕЙСОВ · ПОСЛЕ СВЕРКИ',
    pnl.finalProfitKopecks]
 ];
 for(const [label,value] of rows){
  const row=el('div','business-pnl-row');
  row.append(el('span','',label),el('strong','',money(value)));
  sheet.append(row);
 }
 root.append(sheet);
 // Display three marketplace tax scenarios as evidence only; the canonical
 // consolidated P&L keeps taxes null until all three sources are complete.
 if(interim.tax?.code==='marketplace_tax_management_estimate'&&
    interim.tax.month===pnl.month){
  const t=interim.tax;
  const section=el('section','business-pnl-tax-evidence');
  section.append(el('h3','','АУСН 8% · оценка по данным маркетплейсов'));
  const fnsReference=ownerFnsTaxReference(pnl.month);
  if(fnsReference)section.append(el('p','business-pnl-subhead',
   'Для расчётной прибыли использован АУСН по кабинету ФНС: '+
   money(fnsReference.taxKopecks)+
   ' · октябрь 2026 · документ №'+fnsReference.documentNumber+
   '. Это общий налог ИП; нижние API-сценарии не прибавляются к нему.'));

  const wbRetailReady=t.wb?.retailReportAudit?.status===
   'report_retail_amounts_matched';
  const wbTaxScenario=wbRetailReady?
   t.wb.retailReportAudit.grossRetailTaxScenarioKopecks:
   t.wb?.savedTaxEstimateKopecks;
  for(const [name,obj,amount] of [
   ['Ozon',t.ozon,t.ozon?.taxEstimateKopecks],
   ['Wildberries',wbRetailReady?t.wb.retailReportAudit:t.wb,wbTaxScenario],
   ['Яндекс Маркет',t.yandex,t.yandex?.taxEstimateKopecks]]){
   const row=el('p','',''+name+': '+money(amount)+
    ' · источник '+String(obj?.status||'не определён'));
   section.append(row);
  }
  if(t.wb?.retailReportAudit?.status==='report_retail_amounts_matched'){
   const retail=t.wb.retailReportAudit;
   section.append(el('p','business-pnl-subhead',
    'Wildberries · розничные продажи по официальному API: '+
    money(retail.grossRetailKopecks)+
    ' · 8% до корректировок: '+money(retail.grossRetailTaxScenarioKopecks)+
    ' · сверено отчётов: '+retail.reports+'. '+
    'Это источник валовых продаж, но не итоговая база АУСН.'));
  }else if(t.wb?.retailReportAudit?.status){
   section.append(el('p','business-pnl-disclaimer',
    'Wildberries · отдельная проверка валовых продаж API: '+
    String(t.wb.retailReportAudit.status)+'. Сценарий налога не уточнён.'));
  }
  section.append(el('p','business-pnl-disclaimer',
   'Это три предварительные оценки одного ИП. Wildberries основан на '+
   (t.wb?.savedReports??'?')+' XLSX из '+(t.wb?.apiReports??'?')+
   ' API-отчётов; Яндекс — до подтверждения возвратов; Ozon — до '+
   'классификации бонусов. Итог АУСН и чистая прибыль не вычитаются '+
   'из сводного P&L, пока налоговая база не сверена. Комиссии не '+
   'уменьшают доходы АУСН.'));
  root.append(section);
 }
 if(interim.overhead)
  root.append(el('p','business-pnl-subhead',
   'Дополнительные расходы: подтверждённый реестр Ozon Profit D1, версия '+
   interim.overhead.version+
   '. Показаны только расходы бизнеса, не удержания маркетплейсов.'+
   (interim.overhead.freightOverlapPossible?
    ' Возможное повторное включение доставки материала в себестоимость требует сверки.':'')));
 root.append(el('p','business-pnl-disclaimer',
  pnl.finalProfitKopecks===null?
   'Чистая прибыль трёх маркетплейсов пока не подтверждена. '+
   (pnl.missingChannels.length?
    'Не завершена себестоимость и/или прямые расходы: '+
     pnl.missingChannels.map(x=>labels[x]).join(', ')+'. ':
    'Результаты после прямых затрат предварительные. ')+
   'Общие расходы и налог АУСН вычитаются однократно; налог относится ко всему ИП и может включать деятельность вне этих трёх каналов. Неизвестные расходы не заменяются нулями.':
   pnl.verified?'Все источники подтверждены.':'Управленческая оценка: имеются неподтверждённые источники.'));
}
// Executive summary reads the canonical P&L; it does not calculate a second profit.
export function renderExecutivePnl(root,pnl,sourceNotes={},interim={}){
 const wasOpen=(root.querySelector?.('#businessPnlDetails')?.open??root._detailsOpen)===true;
 root._detailsOpen=wasOpen;
 const legacy=root._technicalDetails||document.getElementById('businessPnlTechnicalDetails');
 if(legacy)root._technicalDetails=legacy;
 root.replaceChildren();
 const cards=el('div','executive-pnl-cards');
 // The executive screen presents the measured amount, not repetitive
 // coloured estimate badges. Only missing data needs an explicit status.
 // A non-missing contribution is still NOT certified net profit.
 function card(title,amount,caption,status){
  const node=el('article','executive-pnl-card');
  node.append(el('h2','',title),el('strong','executive-pnl-amount',executiveMoney(amount)),
   el('span','executive-pnl-caption',caption));
  if(status==='Не закрыто'||status==='Предварительно'){
   const flag=el('span','executive-pnl-status',status);
   flag.dataset.status='incomplete';
   node.append(flag);
  }
  return node;
 }
 const shown=pnl.channels.map(ch=>{
  if(Number.isSafeInteger(ch.profitKopecks))return {id:ch.id,amount:ch.profitKopecks,provisional:false};
  const oz=interim.ozonApi,ya=interim.sadManagement,wb=interim.wbApi;
  const candidate=ch.id==='ozon'&&oz?.month===pnl.month?oz.contributionBeforeReturnRecoveryKopecks:
   ch.id==='yandex'&&ya?.month===pnl.month&&ya.status==='management_direct_provisional'?ya.operatingProfitKopecks:
   ch.id==='wb'&&wb?.month===pnl.month?wb.contributionKopecks:null;
  return {id:ch.id,amount:Number.isSafeInteger(candidate)?candidate:null,provisional:Number.isSafeInteger(candidate)};
 });
 for(const ch of shown)cards.append(card(labels[ch.id],ch.amount,
   ch.provisional?'Предварительно · после известных прямых затрат':
   Number.isSafeInteger(ch.amount)?'После известных прямых затрат':'Нет полного расчёта',
   ch.provisional?'Предварительно':Number.isSafeInteger(ch.amount)?'':'Не закрыто'));
 const visible=shown.filter(ch=>Number.isSafeInteger(ch.amount));
 const shownTotal=visible.length?visible.reduce((n,ch)=>n+ch.amount,0):null;
 cards.append(card('Итого',shownTotal,
  visible.length+' из 3 каналов · до общих расходов и АУСН',
  visible.length<3?'Не закрыто':visible.some(ch=>ch.provisional)?'Предварительно':''));
 root.append(cards);
 if(interim.ozonApi?.month===pnl.month){
  const a=interim.ozonApi;
  const panel=el('section','executive-pnl-summary');
  panel.append(el('h3','','Ozon · предварительный расчёт из API'));
  for(const [label,value] of [
    ['После себестоимости, до общих расходов и АУСН',a.contributionBeforeReturnRecoveryKopecks],
    ['Расчётный АУСН 8% от продаж за вычетом возвратов',-a.estimatedTaxKopecks],
    ['После расчётного АУСН, до общих расходов',a.afterEstimatedTaxBeforeAllocationKopecks]
  ]){
    const row=el('div','executive-pnl-row');
    row.append(el('span','',label),el('strong','',money(value)));panel.append(row);
  }
  // Provisional allocation deliberately kept outside canonical P&L.
  const wb=interim.tax?.wb?.retailReportAudit;
  const ya=interim.sadManagement;
  const revenue={ozon:a.salesKopecks+a.returnsKopecks,wb:wb?.grossRetailKopecks,yandex:ya?.revenueKopecks};
  if(wb?.status==='report_retail_amounts_matched'&&ya?.month===pnl.month&&
     Object.values(revenue).every(v=>Number.isSafeInteger(v)&&v>=0)&&
     Number.isSafeInteger(interim.ozonApiOverheadKopecks??pnl.sharedExpenseTotalKopecks)){
    try{
      const estimate=allocateEntityTotal({totalKopecks:interim.ozonApiOverheadKopecks??pnl.sharedExpenseTotalKopecks,amounts:revenue,eligibleChannels:['ozon','wb','yandex'],source:'November provisional mixed sales basis'});
      const share=estimate.allocations?.ozon;
      if(Number.isSafeInteger(share)){
        for(const [label,value] of [['Предварительная доля общих расходов',-share],['Расчётная прибыль Ozon',a.afterEstimatedTaxBeforeAllocationKopecks-share]]){
          const row=el('div','executive-pnl-row');
          row.append(el('span','',label),el('strong','',money(value)));panel.append(row);
        }
        panel.append(el('small','','Распределение предварительное: WB — розничная сумма доступных отчётов, САД — выручка доступных реализаций. Период и возвраты WB не закрыты.'));
      }
    }catch{}
  }
  panel.append(el('small','','Возвраты без восстановления себестоимости. Налог — оценка, не начисление ФНС. Не прибавляется к подтверждённой сводке.'));
  root.append(panel);
 }
 const allocationPanel=el('section','executive-pnl-summary');
 allocationPanel.append(el('h3','','Распределение общих расходов по выручке'));
 const basis={...interim.revenueBasis};
 const tax=interim.tax,retail=tax?.wb?.retailReportAudit;
 if(tax?.month===pnl.month&&tax.ozon?.status==='estimate_sales_less_returns_only'&&Number.isSafeInteger(tax.ozon.incomeKopecks)&&tax.ozon.incomeKopecks>=0)basis.ozon=tax.ozon.incomeKopecks;
 if(tax?.month===pnl.month&&interim.wbFullPeriod===true&&retail?.status==='report_retail_amounts_matched'&&retail.reports===tax.wb.apiReports&&Number.isSafeInteger(retail.grossRetailKopecks)&&retail.grossRetailKopecks>=0)basis.wb=retail.grossRetailKopecks;
 const historical=interim.historicalAllocation;
 if(pnl.month==='2026-10'&&historical?.month===pnl.month)Object.assign(basis,historical.revenue);
 let split=null;
 if(Number.isSafeInteger(pnl.sharedExpenseTotalKopecks))try{split=allocateEntityTotal({totalKopecks:pnl.sharedExpenseTotalKopecks,amounts:basis,eligibleChannels:['ozon','wb','yandex'],source:pnl.month==='2026-10'?'historical_owner_allocation':'monthly_sales_report_basis'});}catch{}
 for(const ch of pnl.channels){
  const row=el('div','executive-pnl-row');
  const share=split?.allocations?.[ch.id];
  row.append(el('span','',labels[ch.id]+' · выручка '+money(basis[ch.id])),el('strong','',money(share)));
  allocationPanel.append(row);
  if(Number.isSafeInteger(share)&&Number.isSafeInteger(ch.profitKopecks))allocationPanel.append(el('small','','После доли общих расходов, до АУСН: '+money(ch.profitKopecks-share)));
 }
 allocationPanel.append(el('p','',split?.status==='allocated_management_only'?'Управленческое распределение; общие расходы в итоговой прибыли вычитаются только один раз. Не налоговая база.':'Распределение не выполнено: '+(split?.missingChannels?.map(k=>labels[k]).join(', ')||'нет полного регистра расходов или положительной выручки')+'. Неполные источники не заменяются нулём.'));
 root.append(allocationPanel);
 const summary=el('section','executive-pnl-summary');
 summary.setAttribute('aria-label','Итог бизнеса');
 const taxKnown=pnl.taxesComplete===true&&Number.isSafeInteger(pnl.taxTotalKopecks);
 const retailAudit=interim.tax?.wb?.retailReportAudit;
 const wbScenario=retailAudit?.status==='report_retail_amounts_matched'?
  retailAudit.grossRetailTaxScenarioKopecks:null;
 const estimateParts=[interim.tax?.ozon?.taxEstimateKopecks,
  wbScenario,interim.tax?.yandex?.taxEstimateKopecks];
 // Only show a consolidated management estimate if all three official
 // marketplace evidence sources are present, rather than fallback XLSX
 // assumptions or Yandex's 79 mixed-status order gross.
 const trustedEstimateSource=
  interim.tax?.ozon?.status==='estimate_sales_less_returns_only'&&
  retailAudit?.status==='report_retail_amounts_matched'&&
  interim.tax?.yandex?.status===
   'delivered_orders_gross_scenario_before_cash_recognition';
 const provisionalAll=visible.length===3&&visible.some(ch=>ch.provisional)&&interim.tax?.month===pnl.month&&trustedEstimateSource&&estimateParts.every(v=>Number.isSafeInteger(v)&&v>=0)&&Number.isSafeInteger(pnl.sharedExpenseTotalKopecks);
 const provisionalTax=provisionalAll?estimateParts.reduce((s,v)=>s+v,0):null;
 const provisionalProfit=provisionalAll?shownTotal-pnl.sharedExpenseTotalKopecks-provisionalTax:null;
 const estimate=trustedEstimateSource?
  calculateMarketplaceManagementScenario(pnl,estimateParts):null;
 const estimatedTaxTotal=estimate?.taxEstimateKopecks??provisionalTax;
 // October-only owner's FNS payable takes priority over marketplace
 // proxy scenarios, but remains a planning figure for the whole IP.
 const ownerFns=ownerFnsTaxReference(pnl.month);
 const taxForManagement=taxKnown?pnl.taxTotalKopecks:
  ownerFns?.taxKopecks??estimatedTaxTotal;
 const completeChannels=pnl.knownChannelCount===3&&
  pnl.channels.every(ch=>Number.isSafeInteger(ch.profitKopecks));
 const scopedRemainder=completeChannels&&
  Number.isSafeInteger(pnl.sharedExpenseTotalKopecks)&&
  Number.isSafeInteger(taxForManagement)?
  pnl.knownChannelsTotalKopecks-pnl.sharedExpenseTotalKopecks-
  taxForManagement:null;
 const managementRemainder=pnl.verified===true?
  pnl.finalProfitKopecks:
  Number.isSafeInteger(scopedRemainder)?scopedRemainder:provisionalProfit;
 const taxHint=taxKnown?'Подтверждено':
  ownerFns?'По данным владельца · ФНС, октябрь 2026':
  Number.isSafeInteger(estimatedTaxTotal)?
   'Оценка по отчётам · даты признания дохода не сверены':'Не закрыто';
 const profitEstimateHint=pnl.verified===true?'Подтверждено':
  Number.isSafeInteger(provisionalProfit)?'Предварительно · неполный период WB, оценка налога, возможны другие расходы':
  Number.isSafeInteger(managementRemainder)?
   'После АУСН · управленческий расчёт, возможны другие расходы':
   'Не закрыто';
 for(const [label,value,kind,hint] of [
  ['Общие расходы',Number.isSafeInteger(pnl.sharedExpenseTotalKopecks)?
    -pnl.sharedExpenseTotalKopecks:null,'expenses',''],
  ['АУСН 8%',Number.isSafeInteger(taxForManagement)?
    -taxForManagement:null,'tax',taxHint],
  [pnl.verified===true?'ЧИСТАЯ ПРИБЫЛЬ':'РАСЧЁТНАЯ ПРИБЫЛЬ',
    pnl.verified===true?pnl.finalProfitKopecks:managementRemainder,
    'profit',profitEstimateHint]
 ]){
  const row=el('div','executive-pnl-row executive-pnl-'+kind);
  row.append(el('span','',label));
  const values=el('div','executive-pnl-values');
  values.append(el('strong','',executiveMoney(value)));
  if(hint)values.append(el('small','',hint));
  row.append(values);summary.append(row);
 }
 root.append(summary);
 const details=el('details','executive-pnl-details');
 details.id='businessPnlDetails';details.open=wasOpen;
 const toggle=el('summary','executive-pnl-toggle',wasOpen?'Скрыть детали':'Показать детали');
 details.append(toggle);
 details.addEventListener('toggle',()=>{toggle.textContent=details.open?'Скрыть детали':'Показать детали';});
 const content=el('div','executive-pnl-detail-content');
 renderDetailedPnl(content,pnl,sourceNotes,interim);
 if(legacy){legacy.hidden=false;content.append(legacy);}
 details.append(content);root.append(details);
 const management={profitKopecks:managementRemainder,taxKopecks:taxForManagement,taxHint,provisional:provisionalAll,profitHint:profitEstimateHint,visibleContributionKopecks:shownTotal,visibleChannelCount:visible.length,visibleContributionProvisional:visible.some(ch=>ch.provisional)};
 root.officePnlSnapshot={pnl,interim,management};
 root.dispatchEvent(new CustomEvent('office:pnl-rendered',{bubbles:true,detail:{pnl,interim,management}}));
}
const executiveMoney=value=>Number.isSafeInteger(value)?
 new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',
  minimumFractionDigits:2,maximumFractionDigits:2}).format(value/100):'Н/Д';
const render=renderExecutivePnl;
export function attachBusinessPnl({documentRef=document,fetcher=fetch}={}){
 const root=documentRef.getElementById('businessPnl');
 const monthInput=documentRef.getElementById('ceoMonth');
 const refresh=documentRef.getElementById('businessPnlRefresh');
 if(!root||!monthInput||!refresh)return false;
 let serial=0,lastRender=null;
 function yandexInterim(evidence,sourceNotes,interim){
  if(!['order_income_verified','order_income_partial'].includes(evidence?.status)||
     evidence.month!==monthInput.value)return;
  if(interim.yandex?.partial===false&&evidence.status==='order_income_partial')return;
  interim.yandex={month:evidence.month,
   incomeKopecks:evidence.incomeKopecks,orders:evidence.orders,partial:evidence.status==='order_income_partial'};
  if(interim.yandex.partial){sourceNotes.yandex='По единственному сверённому архиву заказов САД, после включённых услуг. Платежи, прочие услуги и себестоимость не сверены; не прибыль.';return;}
  sourceNotes.yandex=(evidence.serviceAuditComplete&&
   evidence.paymentAuditComplete?
    'Три финансовых архива проверены. ':
    'Услуги и платежи требуют сверки. ')+
   'Себестоимость, возвраты, налог ИП и внешние расходы — отдельно.';
 }
 function refreshYandexPanel(evidence){
  if(!lastRender||lastRender.month!==evidence?.month)return;
  yandexInterim(evidence,lastRender.sourceNotes,lastRender.interim);
  render(root,lastRender.pnl,lastRender.sourceNotes,lastRender.interim);
 }
 async function load(){
  const id=++serial,month=monthInput.value;
  refresh.disabled=true;
  refresh.textContent='Пересчитываем…';
  root._detailsOpen=root.querySelector?.('#businessPnlDetails')?.open??root._detailsOpen;
  root._technicalDetails=root._technicalDetails||documentRef.getElementById('businessPnlTechnicalDetails');
  root.officePnlSnapshot=null;
  root.dispatchEvent(new CustomEvent('office:pnl-rendered',{bubbles:true,detail:{pnl:null}}));
  root.replaceChildren(el('p','executive-load-status','Загружаем показатели за '+month+'…'));
  lastRender=null;
  root.setAttribute('aria-busy','true');
  let notice=documentRef.getElementById('businessPnlLoadStatus');
  if(notice)notice.textContent='Обновляем Ozon, Wildberries и Яндекс за '+month+'…';
  const base={month,channels:{},sharedExpenses:[],taxes:[],
    completeSources:false};
  const interim={revenueBasis:{},marketplaceEvidence:{}};
  const sourceNotes={
    ozon:'Ожидает расчёт по сверенным данным.',
    wb:'Данные прибыли пока не подтверждены.',
    yandex:'Доход после услуг подтверждён отдельно; себестоимость и расходы проверяются.'
  };
  let error=null,wbError=null;
  async function readSadCloseout(){
   if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||month<'2026-10')return;
   const get=async(path)=>{const res=await fetcher(path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(30000)});if(!res.ok)throw Error('source_unavailable');return res.json();};
   try{
    const jobs=await get('/api/yandex/report-jobs?month='+month);
    if(jobs.code!=='yandex_report_jobs_saved'||jobs.readOnly!==true||!Array.isArray(jobs.jobs))return;
    const report=(scope,type)=>{const found=jobs.jobs.filter(x=>x.month===month&&x.scope===scope&&x.reportType===type&&x.status==='DONE');if(found.length!==1)throw Error('report_missing');return get('/api/yandex/report-audit?reportId='+encodeURIComponent(found[0].reportId));};
    const [real,services,payments,audit,ozon]=await Promise.all([report('149082506','realization'),report('all','services'),report('all','payments'),get('/api/finance/cost-audit?month='+month),month==='2026-10'?get('/api/ozon/profit?month='+month):Promise.resolve(null)]);
    if(month==='2026-10'&&(ozon?.target!=='ce9dd331-929d-4c3e-9073-368de3346bc9'||ozon.result?.month!==month))return;
    const realizations={149082506:real};
    const costs=reconcileYandexSharedCosts(collectYandexRealizationCandidates(realizations,month),audit,month);
    const sad=buildSadManagementProfit(month,{services,payments},realizations,ozon?.configuration?.expenses,costs);
    if(id!==serial||monthInput.value!==month)return;
    interim.sadManagement=sad;
    if(['management_calculated','management_direct_calculated','management_direct_provisional'].includes(sad.status)&&Number.isSafeInteger(sad.revenueKopecks)&&sad.revenueKopecks>=0)interim.revenueBasis.yandex=sad.revenueKopecks;
    if(sad.status==='management_direct_provisional'&&Number.isSafeInteger(sad.operatingProfitKopecks)){
     base.channels.yandex={status:'unknown',profitKopecks:null};
     sourceNotes.yandex='САД: предварительный операционный результат '+money(sad.operatingProfitKopecks)+'. Несверенная разница услуг '+money(sad.serviceDifferenceKopecks)+'. Не включено в подтверждённую сводную прибыль.';
     return;
    }
    if(!['management_calculated','management_direct_calculated'].includes(sad.status)||!Number.isSafeInteger(sad.operatingProfitKopecks)){delete base.channels.yandex;sourceNotes.yandex='САД: '+(sad.reason||'incomplete');return;}
    base.channels.yandex={status:'known_cost_result',profitKopecks:sad.operatingProfitKopecks};
    sourceNotes.yandex='САД: услуги и акции учтены однократно, возврат без восстановления себестоимости. Операционный результат до общих расходов: '+money(sad.operatingProfitKopecks)+'. Полный аудит не завершён.';
   }catch{sourceNotes.yandex='САД: источники окончательного управленческого расчёта недоступны.';}
  }
  const yandexRead=loadYandexDashboardEvidence({month,fetcher}).then(
   evidence=>{yandexInterim(evidence,sourceNotes,interim);return evidence;});
  const taxRead=(async()=>{
   try{
    const r=await fetcher('/api/finance/marketplace-tax-estimate?month='+
     encodeURIComponent(month),{method:'GET',credentials:'same-origin',
     cache:'no-store',signal:AbortSignal.timeout(28000)});
    if(!r.ok)return;
    const data=await r.json();
    if(data?.code==='marketplace_tax_management_estimate'&&
       data.month===month&&data.officialTaxVerified===false&&
       data.totalTaxKopecks===null&&id===serial){
     interim.tax=data;
     if(lastRender?.base===base&&lastRender.month===month){
      lastRender.pnl=consolidateBusinessPnl(base);
      render(root,lastRender.pnl,sourceNotes,interim);
     }
    }
   }catch{/* The tax panel remains explicitly incomplete. */}
  })();
  const overheadRead=(async()=>{
   try{
    const response=await fetcher('/api/finance/cost-audit?month='+
     encodeURIComponent(month),{method:'GET',
      credentials:'same-origin',cache:'no-store',
      signal:AbortSignal.timeout(16000)});
    if(!response.ok)return;
    const ledger=readOctoberBusinessOverhead(month,await response.json());
    if(ledger&&id===serial&&monthInput.value===month){
     base.sharedExpenses=ledger.items;
     interim.overhead=ledger;
    }
   }catch{/* Missing register remains unknown; never substitute a fixed amount. */}
  })();
  const yandexCosts=loadYandexCostSnapshot(month,fetcher).then(x=>{
   if(serial!==id||monthInput.value!==month)return x;
   interim.yandexCost=x;
   if(month<'2026-10')applyYandexCostToChannels(base.channels,month,x);
   if(x.status==='preliminary_cost_reconciled')
    sourceNotes.yandex='Сопоставлены доставленные SKU с заказами октября и их себестоимостью. До возвратов, внешней рекламы, компенсаций скидок и АУСН.';
   else if(x.status==='incomplete_cost_coverage')
    sourceNotes.yandex='Сверка себестоимости Яндекса ещё не завершена. Неизвестные товары не считаются нулевыми затратами.';
   else if(x.status==='unavailable')
    sourceNotes.yandex='Серверная сверка себестоимости Яндекса пока недоступна. Доход после услуг не считается прибылью без фактических SKU и расходов.';
   if(lastRender?.base===base&&lastRender.month===month){
    lastRender.pnl=consolidateBusinessPnl(base);
    render(root,lastRender.pnl,sourceNotes,interim);
   }
   return x;
  });
  {
   // Both APIs are independent. Parallel reads eliminate an unnecessary
   // extra wait and keep the refresh visibly responsive.
   await Promise.all([yandexRead,yandexCosts,overheadRead,taxRead,
    (async()=>{
     try{
      const response=await fetcher('/api/ozon/profit?month='+encodeURIComponent(month),{
       method:'GET',credentials:'same-origin',cache:'no-store',
       signal:AbortSignal.timeout(16000)});
      if(!response.ok)throw Error('source_unavailable');
      const data=await response.json();
      interim.marketplaceEvidence.ozon=marketFinanceEvidence('ozon',month,data,new Date().toISOString());
      const api=data.apiContribution;
      if(month>='2026-11'&&api?.month===month&&api.source==='OZON_SELLER_API'&&
        api.target==='ce9dd331-929d-4c3e-9073-368de3346bc9'&&api.periodClosed===true&&api.expectedDays===new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate()&&api.coveredDays===api.expectedDays&&
        api.mismatchedOperations===0&&api.missingSkus?.length===0&&api.soldSkuCount===api.matchedSkuCount&&
        api.finalProfitVerified===false&&api.returnRecoveryPolicy==='owner_approved_conservative_2026-12-01'&&
        [api.netKopecks,api.knownSoldCostKopecks,api.salesKopecks,api.returnsKopecks,
        api.contributionBeforeReturnRecoveryKopecks,api.estimatedTaxKopecks,api.afterEstimatedTaxBeforeAllocationKopecks].every(Number.isSafeInteger)&&
        api.netKopecks-api.knownSoldCostKopecks===api.contributionBeforeReturnRecoveryKopecks&&
        api.contributionBeforeReturnRecoveryKopecks-api.estimatedTaxKopecks===api.afterEstimatedTaxBeforeAllocationKopecks){
        interim.ozonApi=api;
        const expenseRows=data.configuration?.expenses?.items;
        if(Array.isArray(expenseRows)&&expenseRows.length===3&&expenseRows.every(e=>e.scope==='business'&&e.validFrom<=month+'-01'&&(e.validTo===null||e.validTo>=month+'-30')&&Number.isSafeInteger(e.amountKopecks)&&e.amountKopecks>=0)&&new Set(expenseRows.map(e=>e.id)).size===3&&expenseRows.map(e=>e.id).sort().join(',')==='leather-delivery,remote-ilya-salary,waste')interim.ozonApiOverheadKopecks=expenseRows.reduce((s,e)=>s+e.amountKopecks,0);
        interim.revenueBasis.ozon=api.salesKopecks+api.returnsKopecks;
        sourceNotes.ozon='Ноябрь: API, все проданные SKU сопоставлены, возвраты без восстановления. Предварительный результат '+money(api.contributionBeforeReturnRecoveryKopecks)+'. Не включён в подтверждённую сводку.';
        return;
      }
      const ozon=summarizeOzonProvisionalProfit(month,data);
       const saved=data.configuration?.expenses?.allocation;
       if(month==='2026-10'&&saved?.month===month&&saved.method==='revenue'&&saved.revenue?.avito===0&&saved.revenue?.offline===0)interim.historicalAllocation=saved;
      if(ozon.status==='provisional_known_cost_result'){
       base.channels.ozon={status:'known_cost_result',
         profitKopecks:ozon.beforeAllocationKopecks};
       const gr=data.result?.report?.groups;
       const sales=Array.isArray(gr)?gr.find(x=>x.name==='Продажи')?.amountKopecks:null;
       const returns=Array.isArray(gr)?gr.find(x=>x.name==='Возвраты')?.amountKopecks:null;
       const basis=Number.isSafeInteger(sales)&&Number.isSafeInteger(returns)?
         sales+returns:null;
       sourceNotes.ozon='Рентабельность после прямых затрат: '+
         displayRate(financeRateBps(ozon.beforeAllocationKopecks,basis))+'. '+
         (ozon.reviewWarnings?.length?
           'Совпадающие строки услуг требуют детальной проверки. ':
           'Начисления и себестоимость сверены. ')+
         'Итоговая прибыль всего бизнеса отдельно.';
      }else sourceNotes.ozon='Недостаточно подтверждений: '+
        (ozon.missingEvidence?.join(', ')||'источники пока не сверены')+'.';
     }catch(e){error=e;}
    })(),
    (async()=>{
     try{
      const response=await fetcher('/api/wb/month-settlement?month='+encodeURIComponent(month),{
       method:'GET',credentials:'same-origin',cache:'no-store',
       signal:AbortSignal.timeout(16000)});
      if(!response.ok)throw Error('wb_month_settlement_unavailable');
      const raw=await response.json();
      interim.marketplaceEvidence.wb=marketFinanceEvidence('wb',month,raw,new Date().toISOString());
      if(raw.code==='wb_month_settlement'&&raw.month===month&&raw.readOnly===true&&Number.isSafeInteger(raw.partialAfterWbChargesKopecks))interim.wbSettlement={month,amountKopecks:raw.partialAfterWbChargesKopecks,covered:raw.reportPeriodCovered===true&&raw.settlementReconciled===true};
      if(raw.month===month&&raw.apiContribution?.finalProfitVerified===false&&raw.apiContribution?.status==='provisional'&&raw.apiContribution?.missingArticles?.length===0&&Number.isSafeInteger(raw.apiContribution.contributionKopecks))interim.wbApi={...raw.apiContribution,month};
      interim.wbFullPeriod=raw.month===month&&raw.reportPeriodCovered===true&&raw.settlementReconciled===true;
      const wb=validateDashboardWbMonth(raw,month);
      interim.wb=wb;
      if(wb.managementCost?.status==='known_cost_result'){
       base.channels.wb={
        status:'known_cost_result',
        profitKopecks:wb.managementCost.contributionKopecks
       };
      }
      const basis=wb.breakdown[0][1]+wb.breakdown[1][1];
      sourceNotes.wb=wb.managementCost?
       'Себестоимость: '+wb.managementCost.confirmedSkuCount+
       ' артикулов; 6 подтверждённых возвратов. '+wb.reports+
       ' отчётов, '+wb.rows+
       ' операций. До внешней рекламы, общих расходов и налога ИП.':
       'Не полностью сверена себестоимость: '+wb.confirmedCostArticles+
       ' из '+wb.soldArticles+' артикулов. '+wb.reports+
       ' отчётов, '+wb.rows+' операций.';
     }catch(e){wbError=e;sourceNotes.wb='Нет полной сверенной расчётной суммы WB за выбранный период.';}
    })()
   ]);
  }
  await readSadCloseout();
  if(serial!==id||monthInput.value!==month)return;
  refresh.disabled=false;
  refresh.textContent='Пересчитать сводку';
  root.removeAttribute('aria-busy');
  if(notice)notice.textContent='Пересчёт завершён · '+month;
  let pnl;
  try{pnl=consolidateBusinessPnl(base);}
  catch{root.textContent='Невозможно сформировать сводный отчёт: неверный период или данные.';return;}
  render(root,pnl,sourceNotes,interim);
  lastRender={month,pnl,sourceNotes,interim,base};
  if(error)root.querySelector('.executive-pnl-detail-content').append(el('p','business-pnl-disclaimer',
   'Источник Ozon недоступен. Показатели не подставляются из предыдущих периодов.'));
  if(wbError)root.querySelector('.executive-pnl-detail-content').append(el('p','business-pnl-disclaimer',
   'Расчётный источник WB недоступен. Выручка и прибыль WB не подставляются из других периодов.'));
 }
 window.addEventListener('yandex-financial-sources-audited',event=>{
  const d=event?.detail;
  if(d?.month!==monthInput.value)return;
  refreshYandexPanel(deriveYandexDashboardEvidence(d.month,d.sources));
 });
 window.addEventListener('yandex-month-evidence-saved',()=>{
  const month=monthInput.value;
  if(!lastRender||lastRender.month!==month)return;
  void loadYandexCostSnapshot(month,fetcher).then(x=>{
   if(lastRender?.month!==month||x.status==='unavailable')return;
   lastRender.interim.yandexCost=x;
   if(month<'2026-10')applyYandexCostToChannels(lastRender.base.channels,month,x);
   lastRender.pnl=consolidateBusinessPnl(lastRender.base);
   render(root,lastRender.pnl,lastRender.sourceNotes,lastRender.interim);
  });
 });
 window.addEventListener('yandex-finance-ready',()=>{
  // Re-read the complete closed-month calculation once the regenerated archives are ready.
  if(!refresh.disabled)void load();
 });
 window.addEventListener('yandex-auto-jobs-updated',()=>{
  const month=monthInput.value;
  if(!lastRender||lastRender.month!==month||lastRender.interim.yandex?.partial===false)return;
  void loadYandexDashboardEvidence({month,fetcher}).then(refreshYandexPanel);
 });
 refresh.addEventListener('click',load);
 monthInput.addEventListener('change',load);
 load();
 return true;
}
if(typeof document!=='undefined')attachBusinessPnl();
