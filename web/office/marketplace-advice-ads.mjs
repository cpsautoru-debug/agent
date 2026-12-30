/** Ozon/WB advertising analysis adapts the installed wb-reklama/ozon-reklama skills.
 * Pure, deterministic and read-only: no API, storage, mutation or campaign actions.
 * Monetary inputs are integer kopecks, buyoutFraction is 0..1 (never defaulted).
 * Campaign statistics/attributions and account expense are separate observations.
 * totalSalesKopecks: realized revenue from the same period/shop/channel scope only.
 * coverage: explicit totalSpendComplete + salesPeriodMatches to calculate overall DRR;
 * WB summary statsCoverage fields requested/eligible/reported are also supported.
 * skuEvidence: by explicit campaign ID, only confirmed single-SKU, same-period,
 * comparable and matured attribution permits economics. Never infer a SKU by name.
 */
const money = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
const signedMoney = v => Number.isSafeInteger(v) ? v : null;
const count = money;
const ratio = (a,b) => a !== null && b !== null && b > 0 ? a / b : null;
const rounded = v => Number.isFinite(v) && Number.isSafeInteger(Math.round(v)) ? Math.round(v) : null;
const rub = v => v === null ? 'Нет данных' : (v/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽';
const num = v => v === null ? 'Нет данных' : v.toLocaleString('ru-RU');
const pct = v => v === null ? 'Нет данных' : (v*100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' %';
const metric=(label,value,detail='')=>({label,value,detail});
const row=(title,detail,severity,action)=>({title,detail,severity,action});
const solidId=x=>(typeof x==='string'&&x.trim().length>0)||Number.isSafeInteger(x);
const phase = s => {
  switch(s){
    case 'На паузе': case 'Остановлена': case 'CAMPAIGN_STATE_INACTIVE': case 'CAMPAIGN_STATE_PAUSED': case 11: return 'paused';
    case 'Завершена': case 'В архиве': case 'CAMPAIGN_STATE_FINISHED': case 'CAMPAIGN_STATE_ARCHIVED': case 7: return 'ended';
    case 'Активна': case 'CAMPAIGN_STATE_ACTIVE': case 'CAMPAIGN_STATE_RUNNING': case 9: return 'active';
    case 'Черновик': case 'Запланирована': case 'CAMPAIGN_STATE_DRAFT': case 'CAMPAIGN_STATE_PLANNED': return 'planned';
    default: return 'unknown';
  }
};
const marketName = m=>m==='wb'?'Wildberries':m==='ozon'?'Ozon':null;
function campaignEvidence(evidence,id){
  if(!evidence||typeof evidence!=='object'||!solidId(id))return null;
  const key=String(id);
  const raw=evidence instanceof Map?evidence.get(key):(Object.hasOwn(evidence,key)?evidence[key]:null);
  if(!raw||typeof raw!=='object'||raw.confirmed!==true||raw.singleSku!==true||raw.periodMatches!==true||raw.attributionComparable!==true)return null;
  const margin=signedMoney(raw.marginBeforeAdsKopecks),price=money(raw.priceKopecks),buyout=raw.buyoutFraction;
  if(margin===null||price===null||price===0||typeof buyout!=='number'||!Number.isFinite(buyout)||buyout<0||buyout>1)return null;
  return {...raw,margin,price,buyout,breakEven:rounded(margin*buyout)};
}
function campaignRow(c, market, skuEvidence){
  const state=phase(c.state),name=typeof c.name==='string'&&c.name.trim()?c.name.trim().slice(0,160):'Кампания '+String(c.id);
  const statSpend=money(c.expenseKopecks),historySpend=money(c.historyExpenseKopecks),orders=count(c.orders),clicks=count(c.clicks),impressions=count(c.impressions);
  const ordered=money(c.orderValueKopecks),cpo=rounded(ratio(statSpend,orders)),cpc=rounded(ratio(statSpend,clicks));
  const comparison=ratio(statSpend,ordered),e=campaignEvidence(skuEvidence,c.id);
  const label=state==='paused'?'На паузе':state==='ended'?'Завершена':state==='active'?'Активна':state==='planned'?'Не запущена':'Статус не подтверждён';
  const parts=[label,'Статистический расход: '+rub(statSpend),'Заказы: '+num(orders),'Сумма заказов: '+rub(ordered),'Цена заказа: '+rub(cpo),'Цена клика: '+rub(cpc),'ДРР по заказам: '+pct(comparison)];
  if(historySpend!==null)parts.push('История списаний: '+rub(historySpend)+' (не прибавляем)');
  if(e){
    parts.push('Предельный CPO с учётом выкупа: '+rub(e.breakEven),'Предельный ДРР: '+pct(ratio(e.breakEven,e.price)));
    // Unsmoothed observed order/click ratio is only meaningful for matched attribution.
    const cr=ratio(orders,clicks),ctr=ratio(clicks,impressions);
    if(e.attributionMature===true&&e.breakEven!==null&&e.breakEven>0&&cr!==null&&cr>0&&cr<=1&&orders>=10){
      const maxCpc=rounded(e.breakEven*cr);
      parts.push('Расчётный потолок CPC: '+rub(maxCpc));
      if(market==='wb'&&ctr!==null&&ctr<=1)parts.push('Расчётный потолок CPM: '+rub(rounded(maxCpc*ctr*1000)));
    }
  }else{parts.push('Предельная ставка: нет подтверждённой связки SKU, маржи и выкупа');}
  if(state==='paused'||state==='ended'||state==='planned')return row(name,parts.join(' · '),'info','Сохранять текущий статус. Анализировать исторический период; не возобновлять автоматически.');
  if(state!=='active')return row(name,parts.join(' · '),'warning','Сначала сверить статус и период в отчёте продвижения.');
  if(!e)return row(name,parts.join(' · '),'warning','Сопоставить кампанию с SKU, подтвердить прибыль до рекламы и фактический выкуп. Без них ставки не оценивать.');
  if(e.breakEven===null)return row(name,parts.join(' · '),'warning','Проверить расчёт предельной цены заказа.');
  if(e.breakEven<=0)return row(name,parts.join(' · '),'critical','Подтвердить экономику SKU и рассмотреть ограничение рекламы. Не менять кампанию автоматически.');
  if(e.stockDays!==undefined&&typeof e.stockDays==='number'&&Number.isFinite(e.stockDays)&&e.stockDays>=0&&e.stockDays<14)return row(name,parts.join(' · '),'warning','Запас меньше 14 дней. Сначала сверить пополнение; рост расходов не рекомендован.');
  if(statSpend===null||orders===null||e.attributionMature!==true)return row(name,parts.join(' · '),'warning','Дождаться полной атрибуции и сопоставить расходы с заказами; не делать вывод о прибыли по незавершённым данным.');
  if(orders===0&&statSpend>2.3*e.breakEven)return row(name,parts.join(' · '),'critical','Расход с нулём рекламных заказов выше расчётного порога 2,3 × CPO. Проверить атрибуцию, карточку и органические заказы; рассмотреть снижение расходов.');
  if(orders>0&&cpo>e.breakEven)return row(name,parts.join(' · '),'warning','Наблюдаемый CPO выше расчётного предела. Подтвердить выкупы и эффект на органику; рассмотреть постепенное снижение ставки.');
  if(orders<10)return row(name,parts.join(' · '),'info','Данных мало. Не увеличивать ставку до накопления сопоставимых заказов.');
  return row(name,parts.join(' · '),'info','CPO не выше расчётного предела. Уточнить запас, общий ДРР и органику перед решением о росте.');
}
export function analyzeAds({market,campaigns,totals,expenseKopecks,totalSalesKopecks,source,observedAt,coverage,statsCoverage,skuEvidence,active,paused,status:sourceStatus}={}){
  const title=marketName(market),missing=[];
  const t=totals&&typeof totals==='object'?totals:{};
  const spend=money(t.expenseKopecks),accountSpend=money(expenseKopecks),sales=money(totalSalesKopecks),ordered=money(t.orderValueKopecks);
  const clicks=count(t.clicks),views=count(t.impressions),orders=count(t.orders),activeNum=count(active),pausedNum=count(paused);
  const scope=coverage&&typeof coverage==='object'?coverage:(statsCoverage&&typeof statsCoverage==='object'?statsCoverage:{});
  const campaignCoverage=[scope.requested,scope.eligible,scope.reported].map(count);
  const completeBudget=scope.totalSpendComplete===true&&scope.salesPeriodMatches===true;
  const general=completeBudget?ratio(accountSpend,sales):null;
  const advisoryTarget=general===null?null:rounded(sales*0.05);
  const measures=[
    metric('Расход по источнику',rub(accountSpend),'Отдельно от статистики кампаний; не прибавляем к ней и не вычитаем повторно из финансов.'),
    metric('Расход в статистике',rub(spend),'Используется для расчёта рекламных показателей в пределах доступного отчёта.'),
    metric('Показы',num(views)),metric('Клики',num(clicks)),metric('CTR (клики / показы)',pct(ratio(clicks,views))),
    metric('Рекламные заказы',num(orders),'Не выкупы и не подтверждённые продажи.'),
    metric('Сумма рекламных заказов',rub(ordered),'Атрибутированная сумма заказов, не денежная выручка.'),
    metric('Стоимость клика (CPC)',rub(rounded(ratio(spend,clicks)))),
    metric('Стоимость заказа (CPO)',rub(rounded(ratio(spend,orders)))),
    metric('Заказов на клик',pct(ratio(orders,clicks)),'Соотношение отчётных заказов и кликов; не обязательно конверсия уникальных покупателей.'),
    metric('Рекламный ДРР',pct(ratio(spend,ordered)),'Расход / сумма рекламных заказов. Не прибыль и не ДРР по выкупам.'),
    metric('Общий ДРР',pct(general),'Расход / подтверждённая реализованная выручка той же области и периода; нужен полный расход.'),
    metric('Бюджет при ориентире 5 %',rub(advisoryTarget),'Ориентир из навыка для общего ДРР, не жёсткая цель и не ставка площадки.'),
    metric('Кампаний активно',num(activeNum)),metric('На паузе',num(pausedNum))
  ];
  if(!title)return {status:'unavailable',metrics:[],rows:[],missing:['Неизвестная площадка'],source:source??null,observedAt:observedAt??null};
  if(accountSpend===null)missing.push('Подтверждённый расход по источнику');
  if(spend===null||ordered===null||orders===null||views===null||clicks===null)missing.push('Сопоставимый отчёт статистики кампаний: расход, показы, клики, заказы и сумма заказов');
  if(!completeBudget||sales===null||sales===0)missing.push('Полный расход и реализованная выручка с одинаковым периодом, магазином и охватом');
  if(campaignCoverage.every(v=>v!==null)&&(campaignCoverage[0]!==campaignCoverage[1]||campaignCoverage[2]!==campaignCoverage[1]))missing.push('Полный охват статистики: '+campaignCoverage[2]+' из '+campaignCoverage[1]+' кампаний');
  if(!Array.isArray(campaigns))missing.push('Список кампаний');
  const list=Array.isArray(campaigns)?campaigns.filter(c=>c&&typeof c==='object'&&solidId(c.id)):[];
  const seen=new Set(),clean=[];let duplicate=false;
  for(const c of list){const id=String(c.id);if(seen.has(id)){duplicate=true;continue;}seen.add(id);clean.push(c);}
  if(duplicate||Array.isArray(campaigns)&&campaigns.length!==list.length)missing.push('Однозначные идентификаторы кампаний');
  const sorted=[...clean].sort((a,b)=>(money(b.expenseKopecks)??-1)-(money(a.expenseKopecks)??-1));
  const rows=sorted.slice(0,100).map(c=>campaignRow(c,market,skuEvidence));
  if(sorted.length>100)missing.push('Показаны первые 100 кампаний по расходу; сводка не пересчитана по этому срезу');
  if(clean.some(c=>phase(c.state)==='active'&&!campaignEvidence(skuEvidence,c.id)))missing.push('Подтверждённая маржа до рекламы, цена, выкуп и связь кампании с SKU');
  if(clean.some(c=>phase(c.state)==='active'&&campaignEvidence(skuEvidence,c.id)?.attributionMature!==true))missing.push('Завершённая атрибуция рекламных заказов');
  if(activeNum===0&&(pausedNum>0||clean.some(c=>phase(c.state)==='paused')))rows.unshift(row('Активных кампаний нет','Подтверждено источником. Исторический расход и заказы могут быть ненулевыми.','info','Оставить паузу; не запускать кампании без решения владельца.'));
  if(clean.length===0)rows.push(row('Кампании', 'В источнике нет доступных строк; это не доказательство отсутствия кампаний.', 'info','Сверить охват и дату отчёта.'));
  if(duplicate)rows.unshift(row('Повторяющиеся идентификаторы','Один идентификатор встретился несколько раз. Сводка источника не суммирована повторно.','warning','Сверить агрегацию отчёта перед выводами.'));
  if(general!==null&&general>0.05)rows.push(row('Общий ДРР выше ориентира', 'Фактическое отношение расходов к реализованной выручке выше ориентировочных 5 %. Это не доказательство убытка.', 'warning','Проверить товарную прибыльность, динамику органических продаж и стоимость привлечения.'));
  rows.push(row('Поисковые запросы','В доступной сводке нет релевантности запросов и кластеров.','info',market==='wb'?'Получить отчёт по кластерам; исключение или снижение ставки зависит от инструмента и семантики.':'Получить отчёт по запросам. Проверить характеристики карточки и доступные настройки инструмента, не переносить правила исключения WB на Ozon.'));
  const observed=accountSpend!==null||spend!==null||views!==null||clicks!==null||orders!==null||ordered!==null||activeNum!==null||pausedNum!==null||clean.length>0;
  const resultStatus=sourceStatus==='unavailable'&&!observed||!observed?'unavailable':missing.length||sourceStatus==='partial'?'partial':'ready';
  return {status:resultStatus,metrics:measures,rows,missing,source:source??null,observedAt:observedAt??null};
}