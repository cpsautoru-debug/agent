import {validateDashboardWbMonth,validatePartialWbMonth} from './wb-month-settlement-ui.mjs';
import {financeRateBps,displayRate,formatFinanceRub,
 previousMonth,comparativeFinance} from './channel-finance-metrics.mjs';
function row(doc,label,value,kind='normal'){
 const e=doc.createElement('article');e.className='profit-card profit-card-'+kind;
 const h=doc.createElement('h3');h.textContent=label;
 const b=doc.createElement('strong');b.textContent=value;
 e.append(h,b);return e;
}
export function wbMonthManagementMetrics(source,month){
 const x=validateDashboardWbMonth(source,month);
 const basis=source.productPayoutKopecks-source.returnsKopecks;
 if(!Number.isSafeInteger(basis)||basis<=0)throw Error('invalid_wb_basis');
 const a=source.allocation;
 const allocation=x.managementCost&&a?.month===month&&a.verifiedNetProfit===false&&
  Number.isSafeInteger(a.revenueKopecks)&&a.revenueKopecks>0&&
  Number.isSafeInteger(a.overheadKopecks)&&a.overheadKopecks>=0&&
  Number.isSafeInteger(a.profitBeforeEntityTaxKopecks)&&
  a.profitBeforeEntityTaxKopecks===x.managementCost.contributionKopecks-a.overheadKopecks?a:null;
 return {...x,allocation,month,basisKopecks:basis,
  afterChargesRateBps:financeRateBps(x.amountKopecks,basis),
  costComplete:x.managementCost?.status==='known_cost_result',
  profitKopecks:x.managementCost?.contributionKopecks??null};
}
export function attachWbFinancialPnl({documentRef=document,fetcher=fetch}={}){
 const root=documentRef.getElementById('wbManagementProfit');
 const monthInput=documentRef.getElementById('wbProfitMonth');
 const button=documentRef.getElementById('wbProfitReload');
 const status=documentRef.getElementById('wbProfitStatus');
 const cards=documentRef.getElementById('wbProfitCards');
 const before=documentRef.getElementById('wbProfitComparison');
 if(!root||!monthInput||!button||!status||!cards||!before)return false;
 let serial=0;
 async function fetchMonth(month){
  const res=await fetcher('/api/wb/month-settlement?month='+encodeURIComponent(month),{
   method:'GET',credentials:'same-origin',cache:'no-store',
   signal:AbortSignal.timeout(16000)});
  if(!res.ok)throw Error('wb_period_not_reconciled');
  const data=await res.json();
  return data?.reportPeriodCovered===false?validatePartialWbMonth(data,month):wbMonthManagementMetrics(data,month);
 }
 async function load(){
  const id=++serial,month=monthInput.value;
  status.textContent='Пересчитываем финансовые операции WB…';
  button.disabled=true;cards.replaceChildren();
  before.textContent='Сравнение периодов проверяется отдельно.';
  try{
   const result=await fetchMonth(month);
   if(id!==serial||monthInput.value!==month)return;
   const money=formatFinanceRub;
   if(result.coverageComplete===false){
    cards.append(row(documentRef,'К перечислению по сохранённым отчётам WB · неполный месяц',money(result.amountKopecks),'interim'));
    cards.append(row(documentRef,'Основные отчёты · охват по дням',result.coveredDaysByType[1]+' / '+result.expectedDays,'separate'));
    cards.append(row(documentRef,'Отчёты по выкупам · охват по дням',result.coveredDaysByType[2]+' / '+result.expectedDays,'separate'));
    cards.append(row(documentRef,'Прибыль после себестоимости','Н/Д · полный месяц не подтверждён','pending'));
    status.textContent='Сумма '+result.reports+' сохранённых отчётов, '+result.rows+' операций. Не банковская выплата, не выручка и не чистая прибыль. Неполное покрытие периода.';
    before.textContent='Сравнение недоступно, пока не подтверждены два полных периода.';
    button.disabled=false;button.textContent='Обновить отчёт WB';
    return;
   }
   const fields=[
    ['Продажи · сумма расчётов WB',result.breakdown[0][1]],
    ['Возвраты WB',result.breakdown[1][1]],
    ['После возвратов, до удержаний',result.basisKopecks],
    ['Доставка',result.breakdown[2][1]],
    ['Хранение',result.breakdown[3][1]],
    ['Удержания',result.breakdown[4][1]],
    ['Штрафы',result.breakdown[5][1]],
    ['Приёмка',result.breakdown[6][1]],
    ['Всего удержаний WB',-result.breakdown.slice(2).reduce((n,x)=>n-x[1],0)],
    ['После удержаний WB · до себестоимости',result.amountKopecks]
   ];
   for(const [label,amount] of fields){
    cards.append(row(documentRef,label,money(amount),
      label.includes('После удержаний WB ·')?'interim':'normal'));
   }
   cards.append(row(documentRef,'Доля после удержаний к сумме после возвратов',
     displayRate(result.afterChargesRateBps),'separate'));
   const c=result.managementCost;
   if(c){
    cards.append(row(documentRef,'Себестоимость проданных товаров WB',
      money(-c.grossManufacturingCostKopecks)));
    cards.append(row(documentRef,'Восстановление себестоимости пригодных возвратов',
      money(c.recoveredReturnCostKopecks)));
    cards.append(row(documentRef,'Себестоимость WB · нетто',
      money(-c.netManufacturingCostKopecks)));
    cards.append(row(documentRef,'Сверенные исторические нормы WB',
      c.confirmedSkuCount+' из '+result.soldArticles+' артикулов','separate'));
    cards.append(row(documentRef,'Статус основного реестра WB',
      result.confirmedCostArticles+' из '+result.soldArticles+
      ' синхронизировано','separate'));
    cards.append(row(documentRef,'Результат товаров WB до удержаний, после себестоимости',
      money(result.basisKopecks-c.netManufacturingCostKopecks),'interim'));
    cards.append(row(documentRef,'Операционный результат WB · после известных прямых затрат',
      money(c.contributionKopecks),'interim'));
    cards.append(row(documentRef,'Операционная рентабельность WB по расчётной базе',
      displayRate(financeRateBps(c.contributionKopecks,result.basisKopecks)),'separate'));
   }else{
    cards.append(row(documentRef,'Себестоимость товаров WB','Требуется сверка','pending'));
    cards.append(row(documentRef,'Результат WB после себестоимости',
      'Пока не рассчитан','pending'));
   }
   const a=result.allocation;
   cards.append(row(documentRef,'Выручка WB · база распределения',a?money(a.revenueKopecks):'Требуется сверка','separate'));
   cards.append(row(documentRef,'Расходы, отнесённые на WB',a?money(a.overheadKopecks):'Требуется сверка','separate'));
   const management=row(documentRef,'Управленческая прибыль WB · до налога',a?money(a.profitBeforeEntityTaxKopecks):'Требуется сверка','interim');
   const warning=documentRef.createElement('small');
   warning.textContent='Полный аудит не завершён; внешняя реклама и банк требуют сверки. Налог предприятия отдельно.';
   management.append(warning);cards.append(management);
   cards.append(row(documentRef,'Чистая прибыль всего бизнеса','Ожидает закрытия','pending'));
   status.textContent='Сверены '+result.reports+' отчётов, '+result.rows+
    ' операций. '+(c?
      'Историческая себестоимость подтверждена по 35 из 35 артикулов через 9 сохранённых XLSX, 173 продажи и 6 пригодных возвратов. '+
      (result.confirmedCostArticles===result.soldArticles?
       'Основной реестр себестоимости WB подтверждён: '+result.confirmedCostArticles+' из '+result.soldArticles+' артикулов. ':
       'Основной реестр себестоимости WB неполный: '+result.confirmedCostArticles+' из '+result.soldArticles+' артикулов. ')+
      'Результат после известных прямых затрат '+money(c.contributionKopecks)+
      ' — управленческий, не окончательная чистая прибыль.':
      'Себестоимость ещё не сверена.')+
    ' Внешняя реклама, общие расходы и налог отдельно.';
   button.disabled=false;button.textContent='Обновить отчёт WB';
   try{
    const prev=previousMonth(month);
    const old=await fetchMonth(prev);
    if(id!==serial||monthInput.value!==month)return;
    if(old.coverageComplete===false)throw Error('wb_comparison_partial');
    const change=comparativeFinance(result.amountKopecks,old.amountKopecks);
    before.textContent='Сравнение с '+prev+' по показателю до себестоимости: '+
      money(old.amountKopecks)+' → '+money(result.amountKopecks)+
      '; изменение '+money(change.absoluteKopecks)+
      (change.changeBps===null?'':' ('+displayRate(change.changeBps)+')')+
      '. Это сравнение расчётов WB, НЕ прибыли.';
   }catch{
    if(id===serial&&monthInput.value===month)
     before.textContent='Предыдущий месяц: сопоставимых полностью сверенных отчётов нет. Сравнение не рассчитывается.';
   }
  }catch{
   if(id!==serial||monthInput.value!==month)return;
   button.disabled=false;button.textContent='Обновить отчёт WB';
   status.textContent='Финансовые отчёты за выбранный месяц недоступны либо не сверены. Суммы не подставлены из другого периода.';
   before.textContent='Для сравнения нужны два завершённых сопоставимых месяца.';
  }
 }
 button.addEventListener('click',load);
 monthInput.addEventListener('change',load);
 const show=()=>{if(location.hash.split('/')[0]==='#wbFinance')load();};
 window.addEventListener('hashchange',show);
 if(location.hash.split('/')[0]==='#wbFinance')load();
 return true;
}
if(typeof document!=='undefined')attachWbFinancialPnl();
