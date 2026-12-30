// Read-only Ozon/WB replenishment advice. Never places orders or reserves stock.
// Every row must refer to the SAME seller, SKU/variant, fulfillment scheme,
// warehouse/cluster and observation period. Do not assign aggregate sales to
// several warehouses or treat accounting balance/reserve as physical free stock.
// Counts are integer units; money is integer kopecks. Missing != zero.
//
// Item contract: {sku,name?,sellerAccount,scheme,warehouse,size?,periodDays,
// inStockDays,soldUnits,returnedUnits,stockUnits,inTransitUnits,leadDays,
// cycleDays,packSize,unitCostKopecks,unitProfitKopecks,stockAsOf?,demandFactor?,
// production?:{status:'verified',availableUnits,taskNumber?}}.
// stockUnits: physically/seller-verified sellable units, net of reservations;
// inTransitUnits: confirmed same-destination units, not assumed immediately
// available. leadDays = decision-to-saleable, incl. manufacture/acceptance.
// soldUnits, returnedUnits must be comparable and complete for the same scope.
// demandFactor is an explicit scenario, never inferred from seasons or ads.
// Production mapping is supplemental and does not reserve or allocate units.
const nn=n=>Number.isSafeInteger(n)&&n>=0;
const pos=n=>Number.isSafeInteger(n)&&n>0;
const str=s=>typeof s==='string'&&s.trim().length>0&&s.length<=200;
const money=n=>Number.isSafeInteger(n);
const date=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const t=Date.parse(s+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t:null;};
const dayAt=(s)=>{if(typeof s!=='string'||!s)return null;
 if(date(s)!==null)return s;
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)||date(s.slice(0,10))===null||!Number.isFinite(Date.parse(s)))return null;
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s));};
const fmt=n=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('ru-RU',{maximumFractionDigits:2}):'Нет данных';
const rub=n=>money(n)?fmt(n/100)+' ₽':'Нет данных';
const stockout=(day,coverage)=>{if(date(day)===null||!Number.isFinite(coverage)||coverage<0||coverage>3650)return null;
 const t=date(day)+Math.floor(coverage)*86400000;return Number.isFinite(t)?new Date(t).toISOString().slice(0,10):null;};
const mul=(a,b)=>{const v=a*b;return Number.isSafeInteger(v)?v:null;};
const clean=s=>str(s)?s.trim():'';
const keyOf=i=>str(i?.sku)&&str(i?.sellerAccount)&&str(i?.warehouse)&&str(i?.scheme)&&(i.size===undefined||i.size===null||i.size===''||str(i.size))?JSON.stringify([i.sellerAccount.trim(),i.sku.trim(),(i.size??'').trim(),i.scheme.trim(),i.warehouse.trim()]):null;
const validScheme=(market,scheme)=>market==='wb'?['FBS','FBO','FBW'].includes(scheme):['FBS','FBO'].includes(scheme);
const priorities={critical:0,warning:1,info:2};
const orderPriority={out_of_stock:0,shortage:1,replenish:2};
const clampSum=(items,prop)=>{let total=0,n=0;for(const item of items){const v=item.data[prop];if(!nn(v))continue;
 if(!nn(total+v))return {total:null,n:0};total+=v;n++;}return {total:n?total:null,n};};

export function supplyItem(market,i,observedAt,duplicate=false){
 i=i&&typeof i==='object'?i:{};
 const msg=[];
 const sku=clean(i.sku)||'Артикул не указан', name=clean(i.name), size=clean(i.size), scheme=clean(i.scheme), warehouse=clean(i.warehouse);
 const title=[name||sku,name&&sku?sku:'',size,scheme,warehouse].filter(Boolean).join(' · ');
 const d={sku,sellerAccount:clean(i.sellerAccount)||null,scheme:scheme||null,warehouse:warehouse||null,variant:size||null,
  demandPerDay:null,stockUnits:nn(i.stockUnits)?i.stockUnits:null,inTransitUnits:nn(i.inTransitUnits)?i.inTransitUnits:null,
  currentCoverageDays:null,totalCoverageDays:null,stockoutDate:null,reorderPoint:null,targetUnits:null,candidateUnits:null,recommendedUnits:null,
  fundingKopecks:null,frozenKopecks:null,lostContributionKopecks:null,netSalesUnits:null,stockAsOf:null,productionAvailableUnits:null,
  scenario:typeof i.demandFactor==='number'&&i.demandFactor!==1,budgetUnits:null};
 const fail=(status,severity,action)=>({title,detail:msg.join(' · ')||'Нет подтверждённых данных',severity,action,status,missing:[],data:d});
 const missing=[];
 const add=(code,label)=>{missing.push(code);msg.push(label);};
 let scoped=!!keyOf(i)&&validScheme(market,i.scheme)&&!duplicate;
 if(!scoped)add(duplicate?'duplicate_scope':'scope',duplicate?'Дублирующаяся строка одного склада/артикула':'Не подтверждены продавец, точный артикул, схема и склад/кластер');
 const expected=nn(i.periodDays)&&i.periodDays>0&&i.periodDays<=366;
 if(!expected)add('periodDays','Не подтверждён период продаж');
 const history=expected&&nn(i.inStockDays)&&i.inStockDays<=i.periodDays;
 if(!history)add('inStockDays','Нет фактических дней наличия в этом периоде');
 const sold=nn(i.soldUnits)&&nn(i.returnedUnits)&&i.returnedUnits<=i.soldUnits;
 if(!sold)add('sales','Нет сопоставимых продаж и возвратов по этому складу');
 if(history&&i.inStockDays<7)add('historyShort',i.inStockDays===0?'Ни одного подтверждённого дня наличия: спрос неизвестен':'Меньше 7 дней в наличии: прогноз не строим');
 if(d.stockUnits===null)add('stockUnits','Не подтверждён свободный продаваемый остаток');
 if(d.inTransitUnits===null)add('inTransitUnits','Не подтверждён товар в пути');
 if(!pos(i.leadDays)||i.leadDays>730)add('leadDays','Нет срока от решения до появления товара в продаже');
 if(!pos(i.cycleDays)||i.cycleDays>730)add('cycleDays','Нет согласованного цикла пополнения');
 if(!pos(i.packSize))add('packSize','Не подтверждена кратность поставки');
 if(!nn(i.unitCostKopecks))add('unitCostKopecks','Нет проверенной полной себестоимости единицы');
 if(!money(i.unitProfitKopecks))add('unitProfitKopecks','Нет проверенной прибыли на единицу');
 const asOf=dayAt(i.stockAsOf===undefined?observedAt:i.stockAsOf);
 if(!asOf)add('stockAsOf','Не подтверждена дата снимка остатков');
 d.stockAsOf=asOf;
 const factor=i.demandFactor===undefined?1:i.demandFactor;
 const factorOK=typeof factor==='number'&&Number.isFinite(factor)&&factor>0&&factor<=20;
 if(!factorOK)add('demandFactor','Некорректный сценарный коэффициент спроса');
 if(scoped&&sold){d.netSalesUnits=i.soldUnits-i.returnedUnits;msg.push('Продажи: '+fmt(d.netSalesUnits)+' шт. за период после возвратов');}
 if(scoped&&history&&i.inStockDays>=7&&sold&&factorOK){
  d.demandPerDay=d.netSalesUnits/i.inStockDays*factor;
  msg.push('Спрос: '+fmt(d.demandPerDay)+' шт./день по '+i.inStockDays+' из '+i.periodDays+' дней наличия'+(d.scenario?' (сценарий ×'+fmt(factor)+')':''));
 }
 if(scoped&&d.stockUnits!==null)msg.push('Остаток '+fmt(d.stockUnits)+' шт.');
 if(scoped&&d.inTransitUnits!==null)msg.push('В пути '+fmt(d.inTransitUnits)+' шт.');
 const v=d.demandPerDay,st=d.stockUnits,way=d.inTransitUnits;
 const combined=st!==null&&way!==null&&nn(st+way)?st+way:null;
 if(scoped&&v!==null&&v>0&&st!==null){d.currentCoverageDays=st/v;d.stockoutDate=stockout(asOf,d.currentCoverageDays);msg.push('Хватит текущих остатков на '+fmt(d.currentCoverageDays)+' дн.'+(d.stockoutDate?' · оценка обнуления '+d.stockoutDate:''));}
 if(scoped&&v!==null&&v>0&&combined!==null)d.totalCoverageDays=combined/v;
 // A 90-day threshold is a labelled analytical convention, not a fact about
 // carrying cost, and does not claim stock value equals liquidity.
 if(scoped&&v!==null&&combined!==null&&nn(i.unitCostKopecks)){
  const excess=Math.max(0,Math.floor(combined-90*v));
  d.frozenKopecks=mul(excess,i.unitCostKopecks);
  if(d.frozenKopecks!==null&&d.frozenKopecks>0)msg.push('Запас сверх условных 90 дней: '+rub(d.frozenKopecks));
 }
 const leadOK=pos(i.leadDays)&&i.leadDays<=730,cycleOK=pos(i.cycleDays)&&i.cycleDays<=730;
 if(scoped&&v!==null&&v>0&&leadOK){
  d.reorderPoint=Math.ceil(v*i.leadDays+1.65*Math.sqrt(v*i.leadDays*1.5));
  if(!nn(d.reorderPoint))d.reorderPoint=null;
  if(cycleOK&&combined!==null&&pos(i.packSize)){
    const h=i.leadDays+i.cycleDays;
    // Skill safety stock approximation: 95% normal factor, variance uplift 1.5.
    d.targetUnits=Math.ceil(v*h+1.65*Math.sqrt(v*h*1.5));
    if(nn(d.targetUnits)){
     const q=Math.max(0,d.targetUnits-combined);
     d.candidateUnits=Math.ceil(q/i.packSize)*i.packSize;
     if(!nn(d.candidateUnits))d.candidateUnits=null;
    }else d.targetUnits=null;
  }
  if(combined!==null&&money(i.unitProfitKopecks)&&i.unitProfitKopecks>0&&d.totalCoverageDays!==null){
   d.lostContributionKopecks=mul(Math.ceil(Math.max(0,i.leadDays-d.totalCoverageDays)*v),i.unitProfitKopecks);
  }
 }
 let status='unverified',severity='warning',action='Сверить недостающие источники; решение о пополнении отложить.';
 if(scoped&&st===0){status='out_of_stock';severity='critical';action='Склад пуст по снимку. Проверить актуальный остаток, работающие предложения и срок прибытия; без автоматических изменений.';}
 else if(scoped&&v!==null&&v>0&&combined!==null&&leadOK&&combined<v*i.leadDays){
   status='shortage';severity='critical';action='Даже с подтверждённым товаром в пути запаса меньше расчётного срока поставки; проверить ускорение.';
 }else if(scoped&&v!==null&&v>0&&st!==null&&leadOK&&st<v*i.leadDays&&combined!==null&&combined>=v*i.leadDays){
   status='transit_risk';severity='warning';action='Текущего остатка до новой поставки мало; проверить дату прихода уже отправленного товара.';
 }else if(scoped&&v!==null&&v>0&&combined!==null&&d.reorderPoint!==null&&combined<=d.reorderPoint){
   status='replenish';severity='warning';action='Запас ниже расчётной точки заказа; проверить черновик пополнения.';
 }else if(scoped&&v!==null&&combined!==null&&combined>0&&(v===0||combined/v>90)){
   status=v===0?'no_sales':'excess';severity='warning';action='Проверить ликвидность и цену; не планировать пополнение без подтверждённого спроса.';
 }else if(scoped&&v===0&&st!==null&&way!==null){
   status='no_sales';severity='info';action='Продаж в доступные дни не было; проверить карточку и причины отсутствия спроса.';
 }else if(scoped&&v!==null&&st!==null&&way!==null&&leadOK&&cycleOK){
   status='normal';severity='info';action='Отслеживать запас; вне очередного цикла не пополнять.';
 }
 // No numeric recommendation without complete evidence incl. profitability,
 // stock date and scope. Zero contribution means no profit buffer.
 if(scoped&&asOf&&['out_of_stock','shortage','replenish','transit_risk'].includes(status)&&d.candidateUnits!==null&&nn(i.unitCostKopecks)&&money(i.unitProfitKopecks)&&i.unitProfitKopecks>0){
  d.recommendedUnits=d.candidateUnits;d.fundingKopecks=mul(d.recommendedUnits,i.unitCostKopecks);
  if(d.fundingKopecks===null)d.recommendedUnits=null;
  if(d.recommendedUnits!==null){
   msg.push('Расчётный черновик '+fmt(d.recommendedUnits)+' шт. · '+rub(d.fundingKopecks)+' · страховой коэффициент 1,65/1,5 (модель)');
   action+=(d.recommendedUnits>0?' Согласовать объём с бюджетом и возможностями производства.':' Дополнительный объём с учётом поставки в пути не требуется.');
  }
 }
 // A fully observed non-reorder state is a real zero immediate order, not missing.
 if(scoped&&missing.length===0&&['normal','no_sales','excess'].includes(status)&&i.unitProfitKopecks>0){d.recommendedUnits=0;d.fundingKopecks=0;}
 if(scoped&&money(i.unitProfitKopecks)&&i.unitProfitKopecks<=0){
  d.recommendedUnits=0;d.fundingKopecks=0;
  msg.push('Подтверждённая прибыль на единицу '+rub(i.unitProfitKopecks));action='Не пополнять до пересчёта прибыльности и согласования исключения.';severity=severity==='critical'?'critical':'warning';
 }
 if(scoped&&i.production?.status==='verified'&&nn(i.production.availableUnits)){
   d.productionAvailableUnits=i.production.availableUnits;
   msg.push('Производство: подтверждённый доступный объём '+fmt(i.production.availableUnits)+' шт.'+(str(i.production.taskNumber)?' · задание '+i.production.taskNumber:''));
   if(d.recommendedUnits>i.production.availableUnits)action+=' Согласовать дефицит пошива; объём не зарезервирован.';
 }else if(scoped&&scheme==='FBS'&&d.recommendedUnits>0)action+=' Проверить учётный/физический остаток и загрузку цеха отдельно.';
 return {...fail(status,severity,action),missing:[...new Set(missing)]};
}

export function analyzeSupply({market,items,source=null,observedAt=null,budgetKopecks}={}){
 const validMarket=['wb','ozon'].includes(market), validList=Array.isArray(items)&&items.length>0&&items.length<=5000;
 const validBudget=budgetKopecks===undefined||budgetKopecks===null||nn(budgetKopecks);
 if(!validMarket||!validList){
  return {status:'missing',metrics:[{label:'Риск обнуления',value:'Нет данных',detail:'Нет проверенного снимка по складам и артикулам'},{label:'Потребность в пополнении',value:'Нет данных',detail:'Нужны продажи, дни наличия, остатки, сроки и маржа'},{label:'Запас сверх 90 дней',value:'Нет данных',detail:'Нужна себестоимость и фактический спрос'}],
    rows:[],missing:['items'],source,observedAt};
 }
 const dup=new Map();
 for(const i of items){const k=keyOf(i);if(k)dup.set(k,(dup.get(k)||0)+1);}
 const rows=items.map((i,j)=>({i,j,...supplyItem(market,i,observedAt,dup.get(keyOf(i))>1)}));
 if(nn(budgetKopecks)){
  let left=budgetKopecks;
  // One budget for the explicitly scoped set, sorted by risk then expected
  // profit per ruble. Keep pack multiple and don't allocate unknown costs.
  const candidates=rows.filter(r=>pos(r.data.recommendedUnits)&&pos(r.i.unitCostKopecks)&&pos(r.i.packSize)&&money(r.i.unitProfitKopecks)&&r.i.unitProfitKopecks>0);
  candidates.sort((a,b)=>(orderPriority[a.status]??3)-(orderPriority[b.status]??3)||b.i.unitProfitKopecks/b.i.unitCostKopecks-a.i.unitProfitKopecks/a.i.unitCostKopecks||a.j-b.j);
  for(const r of candidates){
   const packs=Math.floor(left/r.i.unitCostKopecks/r.i.packSize);
   const units=Math.min(r.data.recommendedUnits,packs*r.i.packSize);
   r.data.budgetUnits=units;
   left-=units*r.i.unitCostKopecks;
   r.detail+=' · В рамках явно заданного бюджета: '+fmt(units)+' шт.';
  }
 }
 const eligible=rows.filter(r=>r.missing.includes('scope')===false&&r.missing.includes('duplicate_scope')===false);
 const risk=eligible.filter(r=>['out_of_stock','shortage','transit_risk','replenish'].includes(r.status)).length;
 const riskKnown=eligible.filter(r=>r.data.stockUnits===0||(r.data.demandPerDay!==null&&r.data.stockUnits!==null&&r.data.inTransitUnits!==null&&pos(r.i.leadDays)&&r.i.leadDays<=730)).length;
 const funds=clampSum(eligible,'fundingKopecks'),frozen=clampSum(eligible,'frozenKopecks'),units=clampSum(eligible,'recommendedUnits');
 const coverage=n=>n+' из '+rows.length+' строк; остальные не считаем нулём';
 const metrics=[{label:'Риск обнуления / пополнение',value:riskKnown?fmt(risk):'Нет данных',detail:coverage(riskKnown)},
  {label:'Расчётный объём',value:units.total===null?'Нет данных':fmt(units.total)+' шт.',detail:coverage(units.n)},
  {label:'Средства на пополнение',value:rub(funds.total),detail:coverage(funds.n)},
  {label:'Запас сверх условных 90 дней',value:rub(frozen.total),detail:coverage(frozen.n)}];
 const missing=[...new Set(rows.flatMap(r=>r.missing))];if(!validBudget)missing.push('budgetKopecks');
 if(nn(budgetKopecks))metrics.push({label:'Лимит сценария',value:rub(budgetKopecks),detail:'Распределение без создания закупок; суммы по строкам с проверенной себестоимостью'});
 rows.sort((a,b)=>priorities[a.severity]-priorities[b.severity]||(orderPriority[a.status]??3)-(orderPriority[b.status]??3)||(b.data.demandPerDay??-1)-(a.data.demandPerDay??-1)||a.j-b.j);
 const status=!eligible.length?'missing':missing.length?'partial':'ready';
 return {status,metrics,rows:rows.map(({i,j,...r})=>r),missing,source,observedAt};
}
