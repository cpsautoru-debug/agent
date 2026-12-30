// Price and promotion advice: deterministic, read-only; no marketplace writes.
// Money is integer kopecks. All scenario rates are EFFECTIVE basis points of the
// seller's price, not buyer price after subsidised discounts. Include each fee once.
const validMarket=m=>m==='ozon'||m==='wb';
const int=n=>Number.isSafeInteger(n);
const money=n=>int(n)&&n>=0;
const positive=n=>money(n)&&n>0;
const bps=n=>money(n)&&n<=10000;
const text=v=>typeof v==='string'&&v.trim().length>0;
const fmt=n=>int(n)?new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n/100):'Нет данных';
const asSafe=n=>n<=BigInt(Number.MAX_SAFE_INTEGER)&&n>=BigInt(Number.MIN_SAFE_INTEGER)?Number(n):null;
const divUp=(n,d)=>(n+d-1n)/d;
const fixedFields=[
 ['unitCostKopecks','себестоимость'],['outboundLogisticsKopecks','логистика к покупателю'],
 ['returnLogisticsKopecks','обратная логистика'],['storageKopecks','хранение'],
 ['packagingKopecks','упаковка вне себестоимости'],['otherFixedKopecks','прочие затраты на выкуп']
];
const rateFields=[
 ['commissionBps','комиссия'],['acquiringBps','эквайринг'],['adBps','ДРР от выкупленной выручки'],
 ['taxBps','эффективная ставка налога'],['vatBps','эффективная доля НДС']
];
function scenarioMissing(s){
 const missing=[];
 if(!positive(s?.priceKopecks))missing.push('цена продавца');
 for(const [key,label] of fixedFields)if(!money(s?.[key]))missing.push(label);
 for(const [key,label] of rateFields)if(!bps(s?.[key]))missing.push(label);
 if(!positive(s?.buyoutBps)||!bps(s.buyoutBps))missing.push('доля выкупа больше нуля');
 if(!text(s?.evidence))missing.push('источник и период параметров');
 return missing;
}
/** Explicit scenario only: no guessed values, including tax, promotion fees or buyout. */
export function simulatePrice(s){
 const missing=scenarioMissing(s);
 if(missing.length)return {status:'unavailable',kind:'scenario',missing};
 const B=10000n, q=BigInt(s.buyoutBps), p=BigInt(s.priceKopecks);
 // Each dispatch incurs forward logistics; non-buyouts incur reverse logistics.
 // Use a conservative kopeck rounding for expected expenses.
 const logistics=divUp(BigInt(s.outboundLogisticsKopecks)*B+(B-q)*BigInt(s.returnLogisticsKopecks),q);
 const fixed=logistics+BigInt(s.unitCostKopecks)+BigInt(s.storageKopecks)+BigInt(s.packagingKopecks)+BigInt(s.otherFixedKopecks);
 const rate=rateFields.reduce((a,[key])=>a+BigInt(s[key]),0n);
 const expense=divUp(p*rate,B), profit=p-expense-fixed;
 const breakEven=rate<B?divUp(fixed*B,B-rate):null;
 const targetSupplied=s.targetMarginBps!==undefined&&s.targetMarginBps!==null;
 if(targetSupplied&&!bps(s.targetMarginBps))return {status:'unavailable',kind:'scenario',missing:['целевая маржа вне диапазона']};
 const targetRate=targetSupplied?rate+BigInt(s.targetMarginBps):null;
 const targetPrice=targetRate!==null&&targetRate<B?divUp(fixed*B,B-targetRate):null;
 const beforeAd=p-divUp(p*(rate-BigInt(s.adBps)),B)-fixed;
 // Returns bounded ratios (basis points) rather than floating point money.
 const maxAdBps=beforeAd>0n?asSafe(beforeAd*B/p):0;
 const marginBps=asSafe(profit*B/p);
 const logisticsKopecks=asSafe(logistics),fixedKopecks=asSafe(fixed),profitKopecks=asSafe(profit),variableKopecks=asSafe(expense);
 const breakEvenKopecks=breakEven===null?null:asSafe(breakEven),targetPriceKopecks=targetPrice===null?null:asSafe(targetPrice);
 if([logisticsKopecks,fixedKopecks,profitKopecks,variableKopecks,marginBps,maxAdBps].some(v=>v===null)||
    (breakEven!==null&&breakEvenKopecks===null)||(targetPrice!==null&&targetPriceKopecks===null))return {status:'unavailable',kind:'scenario',missing:['сумма выходит за безопасный диапазон']};
 return {status:'calculated',kind:'scenario',priceKopecks:s.priceKopecks,profitKopecks,breakEvenKopecks,marginBps,maxAdBps,
   logisticsKopecks,fixedKopecks,variableKopecks,totalRateBps:Number(rate),targetMarginBps:targetSupplied?s.targetMarginBps:null,targetPriceKopecks,evidence:s.evidence,missing:[]};
}
const hasExactSku=i=>text(i?.sku)&&i.sku.trim()===i.sku&&i.sku.length<=180;
const row=(title,detail,severity,action)=>({title,detail,severity,action});
function adviceForPromotion(base,promo,soldUnits){
 if(promo.status!=='calculated')return {detail:'Промо-сценарий неполон: '+promo.missing.join(', ')+'.',severity:'warning',action:'Уточнить условия акции'};
 if(base.status!=='calculated')return {detail:'До акции нет полного сценария; сравнение не подтверждено.',severity:'warning',action:'Уточнить исходные условия'};
 if(promo.profitKopecks<=0)return {detail:'Сценарий акции: '+fmt(promo.profitKopecks)+' на выкуп. Прибыль неположительная.',severity:'danger',action:'Рекомендация: не входить в акцию'};
 if(base.profitKopecks<=0)return {detail:'Исходный сценарий уже в минусе или в ноль; промо не сравнимо по рентабельности.',severity:'warning',action:'Проверить текущую цену и расходы'};
 const ratio=base.profitKopecks/promo.profitKopecks;
 const count=money(soldUnits)?asSafe(divUp(BigInt(soldUnits)*BigInt(base.profitKopecks),BigInt(promo.profitKopecks))):null;
 const change=(ratio-1)*100;
 const detail='Сценарий акции: цена '+fmt(promo.priceKopecks)+', вклад '+fmt(promo.profitKopecks)+' на выкуп; для сохранения вклада продажи должны быть не ниже '+ratio.toLocaleString('ru-RU',{maximumFractionDigits:2})+'×'+
   (count!==null?' (при '+soldUnits+' выкупах — не менее '+count+' шт.)':'')+'. '+(change>0?'Потребуется рост на '+change.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%.':'Рост продаж не требуется при заданных условиях.');
 if(ratio>2)return {detail,severity:'danger',action:'Рекомендация: не входить без подтверждённой экономики роста'};
 if(ratio>1.3)return {detail,severity:'warning',action:'Проверить эффект прошлых акций и наличие'};
 return {detail,severity:'neutral',action:'Проверить запасы и актуальные тарифы перед решением'};
}
/**
 * items: exact unique source SKU IDs (not guessed from names).
 * Actual optional fields: name, soldUnits, returnedUnits, contributionKopecks
 * (signed, scope in contributionEvidence), priceKopecks (seller price +
 * priceEvidence), costKopecks (unit cost + costEvidence). Historical subtotal
 * never treated as net profit, nor converted into current seller price.
 * Optional complete scenario & promotion objects follow simulatePrice contract.
 */
export function analyzePrices({market,items,source,observedAt}={}){
 const result={status:'unavailable',metrics:[],rows:[],missing:[],source:source??null,observedAt:observedAt??null};
 if(!validMarket(market)||!Array.isArray(items)||!items.length){result.missing.push('Точные артикулы, начисления, себестоимость и условия цены');return result;}
 const unique=new Map();
 for(const i of items)if(hasExactSku(i))unique.set(i.sku,(unique.get(i.sku)||0)+1);
 let valid=0,actual=0,scenarios=0,negative=0,knownFactRows=0,promoCount=0,actualPrices=0,appliedCosts=0;
 const missing=new Set();
 for(const i of items){
  if(!hasExactSku(i)||unique.get(i.sku)!==1){missing.add('Отсутствующий либо повторяющийся точный SKU: требуется сверка идентичности');continue;}
  valid++;
  const title=(text(i.name)?i.name+' · ':'')+'SKU '+i.sku;
  const cost=money(i.costKopecks)&&text(i.costEvidence)?i.costKopecks:null;
  const price=positive(i.priceKopecks)&&text(i.priceEvidence)?i.priceKopecks:null;
  const contribution=int(i.contributionKopecks)&&text(i.contributionEvidence)?i.contributionKopecks:null;
  const facts=[];
  if(price!==null){actualPrices++;facts.push('Цена продавца: '+fmt(price)+' ('+i.priceEvidence+')');}
  else missing.add('Цена продавца с источником по SKU');
  if(money(i.historicalAppliedCostKopecks)&&i.historicalAppliedCostKopecks>0&&text(i.historicalAppliedCostEvidence)){appliedCosts++;facts.push('Средняя себестоимость в отчёте: '+fmt(i.historicalAppliedCostKopecks)+' ('+i.historicalAppliedCostEvidence+')');}
  if(cost!==null)facts.push('Себестоимость за штуку: '+fmt(cost)+' ('+i.costEvidence+')');
  else missing.add('Точная себестоимость с подтверждённой привязкой SKU');
  if(money(i.soldUnits))facts.push('Выкупы за период: '+i.soldUnits);
  if(money(i.returnedUnits))facts.push('Возвраты за период: '+i.returnedUnits);
  if(contribution!==null){
   actual++;if(contribution<0)negative++;
   facts.push('Исторический вклад: '+fmt(contribution)+' ('+i.contributionEvidence+'); НЕ чистая прибыль');
  }else missing.add('Исторический вклад с источником и областью учёта');
  if(facts.length)knownFactRows++;
  if(facts.length)result.rows.push(row(title,facts.join(' · '),contribution!==null&&contribution<0?'danger':'neutral',contribution!==null&&contribution<0?'Сверить удержания, цены и расходы':'Исторические и фактические данные; не менять цену автоматически'));
  const base=simulatePrice(i.scenario);
  // Do not promote a scenario to an actual recommendation even if its data match current price.
  if(base.status!=='calculated'){
   base.missing.forEach(k=>missing.add('Сценарий: '+k));
   if(!facts.length)result.rows.push(row(title,'Нет подтверждённых фактических данных по SKU.', 'warning','Сопоставить точный SKU и источники'));
  }else{
   scenarios++;
   const breakEven=base.breakEvenKopecks===null?'Недостижима при данных ставках':fmt(base.breakEvenKopecks);
   const target=base.targetMarginBps===null?'':', цена для целевой маржи '+(base.targetMarginBps/100).toLocaleString('ru-RU')+'%: '+(base.targetPriceKopecks===null?'недостижима':fmt(base.targetPriceKopecks));
   result.rows.push(row(title+' — оценка цены (сценарий)','Цена '+fmt(base.priceKopecks)+', вклад на выкуп '+fmt(base.profitKopecks)+', цена безубыточности '+breakEven+target+', предельный ДРР '+(base.maxAdBps/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%. Источник: '+base.evidence+'.',base.profitKopecks<=0?'danger':'neutral','Проверить актуальность условий; цена не изменяется'));
  }
  if(i.promotion!==undefined&&i.promotion!==null){
   const promo=simulatePrice(i.promotion);
   if(promo.status==='calculated')promoCount++;else promo.missing.forEach(k=>missing.add('Акция: '+k));
   const a=adviceForPromotion(base,promo,i.soldUnits);
   result.rows.push(row(title+' — акция (сценарий)',a.detail+(promo.status==='calculated'?' Сценарий: '+promo.evidence+'.':''),a.severity,a.action));
  }
 }
 result.status=valid===0?'unavailable':scenarios===valid&&missing.size===0?'calculated':knownFactRows||scenarios||promoCount?'partial':'unavailable';
 result.metrics=[
  {label:'Артикулы',value:valid,detail:'Точное совпадение по источнику'},
  {label:'Исторический вклад известен',value:actual,detail:'Не чистая прибыль; область расходов указана в строке'},
  {label:'Отрицательный вклад',value:negative,detail:'Только позиции с известным историческим вкладом'},
  {label:'Расчёты цены',value:scenarios,detail:'Явные сценарии, не фактическая прибыль'},
  {label:'Расчёты акций',value:promoCount,detail:'Без изменения акций в кабинете'},
  {label:'Текущая цена известна',value:actualPrices,detail:'Подтверждённая цена предложения, не выплата'},
  {label:'Себестоимость из отчёта',value:appliedCosts,detail:'Уже применённая, историческая; не новая запись в реестре'}
 ];
 result.missing=[...missing];return result;
}
