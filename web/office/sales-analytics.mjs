import {renderSalesCharts} from './ceh-finance-analysis.mjs?v=20261229';
import {monthValid,previousClosedMonth,adaptOzon,adaptWb,adaptYandex,compareAmounts,attachWbSku,rankSalesRows,volumeAbc,ozonDailyUnits,attachSadSku,returnRatio,salesSignal,unifiedOfferRanking,rankMarginWithinChannel,promotionSummary} from './sales-analytics-core.mjs';
const by=id=>document.getElementById(id);
const month=by('salesAnalyticsMonth'),button=by('salesAnalyticsLoad'),body=by('salesAnalyticsRows'),skuBody=by('salesAnalyticsSkuRows'),status=by('salesAnalyticsStatus');
const money=n=>Number.isSafeInteger(n)?new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n/100):'Н/Д';
const number=n=>Number.isSafeInteger(n)?String(n):'Н/Д';
const sources=[['/api/ozon/profit',adaptOzon],['/api/wb/month-settlement',adaptWb],['/api/yandex/evidence-snapshot',adaptYandex]];
async function load(path,adapt,m){try{const r=await fetch(path+'?month='+encodeURIComponent(m),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(25000)});const data=r.ok?await r.json():null;const result=adapt(m,data);return adapt===adaptOzon?{...result,daily:ozonDailyUnits(m,data)}:result;}catch{return adapt(m,null);}}
function row(target,values){const tr=document.createElement('tr');for(const v of values){const td=document.createElement('td');td.textContent=String(v);tr.append(td);}target.append(tr);}
if(month&&button&&body&&skuBody&&status){
 let generation=0;
 const currentMonth=()=>new Date().toISOString().slice(0,7);
 month.value=previousClosedMonth(currentMonth());month.max=month.value;
 const daily=by('salesAnalyticsDailyRows');
 const ranking=document.createElement('section');ranking.id='salesUnifiedRanking';const technical=skuBody.closest('details')||skuBody.closest('table');technical?.before(ranking);
 const clear=()=>{ranking.replaceChildren();generation++;daily?.replaceChildren();body.replaceChildren();skuBody.replaceChildren();button.disabled=false;status.textContent='Выберите закрытый месяц и нажмите «Загрузить аналитику».';};
 month.addEventListener('change',clear);window.addEventListener('hashchange',clear);
 button.addEventListener('click',async()=>{
  clear();const m=month.value,g=generation;if(!monthValid(m)||m>=currentMonth()){status.textContent='Выберите закрытый месяц.';return;}
  button.disabled=true;status.textContent='Загрузка сохранённых отчётов…';
  try{const prev=previousClosedMonth(m),channels=[];
   const wbAdsPromise=fetch('/api/wb/ads-expense?month='+encodeURIComponent(m),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)}).then(r=>r.json()).catch(()=>null);
   for(const [path,adapt] of sources){
    let [a,b]=await Promise.all([load(path,adapt,m),load(path,adapt,prev)]);if(g!==generation)return;
    if(adapt===adaptWb&&a.sold===null){a=await load('/api/wb/sales-sku',(m,d)=>attachWbSku(m,a,d),m);if(g!==generation)return;}
    if(adapt===adaptYandex){a=await load('/api/yandex/sales-sku',(m,d)=>attachSadSku(m,a,d),m);if(g!==generation)return;}
    if(adapt===adaptOzon&&a.rows.length){
     try{const response=await fetch('/api/finance/ozon-accrual-sku-cards?month='+encodeURIComponent(m)+'&all=1',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)});const data=await response.json();if(response.ok&&data.code==='ozon_accrual_sku_cards'&&data.source==='OZON_SELLER_API_CURRENT'&&Array.isArray(data.items)){const names=new Map(data.items.map(x=>[String(x.sku),x.name]));a={...a,rows:a.rows.map(x=>({...x,name:names.get(x.sku)||x.name}))};}}catch{}
     if(g!==generation)return;
    }
    channels.push(a);
    const c=compareAmounts(a,b);
    row(body,[a.channel,a.meaning,money(a.amount),money(b.amount),c?money(c.delta):'Н/Д',c?.bps!=null?(c.bps/100).toFixed(1)+'%':'Н/Д',number(a.sold),number(a.returned),returnRatio(a.sold,a.returned)===null?'Н/Д':(100*returnRatio(a.sold,a.returned)).toFixed(1)+'%']);
    const abc=new Map(volumeAbc(a.rows).map(s=>[s.sku,s]));
    for(const s of rankSalesRows(a.rows)){const v=abc.get(s.sku);row(skuBody,[a.channel,s.sku,s.name,number(s.sold),number(s.returned),v?.group||'Н/Д',v?(v.share*100).toFixed(1)+'%':'Н/Д',returnRatio(s.sold,s.returned)===null?'Н/Д':(100*returnRatio(s.sold,s.returned)).toFixed(1)+'%',salesSignal({...s,group:v?.group})]);}
    if(daily&&adapt===adaptOzon){if(a.daily)for(const day of a.daily)row(daily,[day.date,day.sold,day.returned]);else row(daily,['Нет подтверждённой динамики','Н/Д','Н/Д']);}
   }
   const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
   ranking.className='sales-compact-ranking';
   const kpis=node('div');kpis.className='sales-kpi-grid';
   const known=channels.filter(a=>Number.isSafeInteger(a.sold)&&Number.isSafeInteger(a.returned));
   for(const [label,value] of [['Продано',known.length?known.reduce((n,a)=>n+a.sold,0)+' шт.':'Н/Д'],['Возвраты',known.length?known.reduce((n,a)=>n+a.returned,0)+' шт.':'Н/Д'],['Источники',known.length+' из 3']]){
    const card=node('div');card.className='sales-kpi';card.append(node('small',label),node('strong',value));kpis.append(card);
   }
   ranking.append(kpis);
   const salesCharts=node('div');salesCharts.className='ceh-evidence-charts';ranking.append(salesCharts);renderSalesCharts(salesCharts,channels,m);
   const ads=node('section');ads.className='sales-compact-ranking';
   ads.append(node('h3','Расходы на продвижение'));
   const adGrid=node('div');adGrid.className='sales-kpi-grid';ads.append(adGrid);
   const adNote=node('p','Загрузка рекламных данных…');ads.append(adNote);
   const adAdvice=node('div');ads.append(adAdvice);ranking.append(ads,node('h3','Рейтинг товаров'));
   function renderAds(wb){
    if(g!==generation)return;
    const sad=channels.find(a=>a.channel==='Яндекс Маркет · Сад')?.promotion;
    const validWb=wb?.month===m&&wb?.changedRecords===0?wb:null;
    const summaries=promotionSummary(channels,sad?.month===m?sad:null,validWb);
    adGrid.replaceChildren();adAdvice.replaceChildren();
    for(const a of summaries){
     const card=node('div');card.className='sales-kpi';
     card.append(node('small',a.channel),node('strong',money(a.expense)));
     if(Number.isSafeInteger(a.ratio))card.append(node('small','Доля оборота: '+(a.ratio/100).toFixed(2)+'%'));
     if(a.channel==='Яндекс Маркет · Сад'){
      card.append(node('small','Скидки по акциям: '+money(a.discounts)));
      for(const part of sad?.byType||[]){
       const label=part.type==='boost.json'?'Буст продаж':'Буст показов';
       card.append(node('small',label+': '+money(part.expenseKopecks)));
       if(Number.isSafeInteger(part.confirmedSadKopecks))card.append(node('small','Из них подтверждено для Сад: '+money(part.confirmedSadKopecks)));
       if(Number.isSafeInteger(part.unassignedKopecks))card.append(node('small','Без привязки к магазину: '+money(part.unassignedKopecks)));
      }
     }
     card.append(node('small',a.description));adGrid.append(card);
    }
    adNote.textContent='Расходы Ozon и Яндекс уже учитываются в финансовых отчётах; списания WB требуют сверки перед учётом. ДРР кампаний, ROAS и CTR — Н/Д: нет проверенных рекламных продаж и показов.';
    if(wb?.code==='wb_ads_scope_required')adAdvice.append(node('p','WB: требуется токен с категорией «Продвижение» (WB_ADS_API_TOKEN).'));
    else if(!validWb||validWb.code!=='wb_ads_expense'){
     const errors={wb_ads_token_missing:'отсутствует токен',wb_ads_rate_limited:'лимит запросов WB',wb_ads_upstream_unavailable:'ошибка ответа WB',wb_ads_source_unavailable:'ошибка получения или обработки ответа',wb_ads_invalid_rows:'формат строк не прошёл проверку',unauthorized:'требуется вход',forbidden:'нет прав владельца'};
     adAdvice.append(node('p','WB: '+(errors[wb?.code]||'рекламный источник пока недоступен')+'. Не считать расходы нулевыми.'));
    }
    const reasons={services_archive_unavailable:'архив услуг недоступен',sheet_absent:'лист отсутствует в отчёте',duplicate_sheet:'дублирование листа',money_incomplete:'неполные денежные данные',shop_scope_incomplete:'не подтверждена принадлежность всех строк магазину Сад'};
    for(const part of sad?.byType||[]){
     const label=part.type==='boost.json'?'Буст продаж':'Буст показов';
     adAdvice.append(node('p','Сад · '+label+': '+money(part.expenseKopecks)+(part.reason?' — '+(reasons[part.reason]||'источник не подтверждён'):'')+'.'));
    }
    if(!Number.isSafeInteger(summaries[2].expense))adAdvice.append(node('p','Сад: общий расход на буст не подтверждён. Скидки не заменяют платное продвижение.'));
    const oz=channels.find(a=>a.channel==='Ozon'),e=oz?.promotion;
    if(e?.complete===true&&e.source==='OZON_FINANCE_ACCRUALS'&&Array.isArray(e.bySku)){
     const map=new Map(oz.rows.map(x=>[x.sku,x]));
     const targets=e.bySku.filter(x=>Number.isSafeInteger(x.expenseKopecks)&&x.expenseKopecks>0).map(x=>({...x,product:map.get(String(x.sku))})).filter(x=>x.product&&Number.isSafeInteger(x.product.margin)&&x.expenseKopecks>=x.product.margin).sort((a,b)=>b.expenseKopecks-a.expenseKopecks).slice(0,5);
     if(targets.length){
      adAdvice.append(node('h4','Приоритет проверки Ozon'));
      for(const x of targets)adAdvice.append(node('p',(x.product.name||x.sku)+': продвижение '+money(x.expenseKopecks)+'; результат после комиссии, до прочих удержаний '+money(x.product.margin)+'. Проверить ставку, карточку и полную себестоимость; бюджет автоматически не менять.'));
     }
    }
    adAdvice.append(node('p','Перед увеличением бюджета: проверить наличие товаров A, фактические рекламные заказы и прибыль после всех расходов. Не отключать кампании только по доле оборота.'));
   }
   renderAds(null);void wbAdsPromise.then(renderAds);
   const controls=node('div');controls.className='sales-ranking-controls';
   const select=(label,options)=>{const wrap=node('label',label),s=node('select');for(const [v,t] of options){const o=node('option',t);o.value=v;s.append(o);}wrap.append(s);controls.append(wrap);return s;};
   const channel=select('Площадка',[['all','Все площадки'],...channels.map(a=>[a.channel,a.channel])]);
   const sort=select('Сортировка',[['sold','По продажам'],['margin','По марже'],['returns','По возвратам']]);
   const abc=select('Группа ABC',[['all','Все группы'],['A','A'],['B','B'],['C','C']]);
   const search=node('input');search.type='search';search.placeholder='Название или артикул';search.setAttribute('aria-label','Поиск товара');controls.append(search);ranking.append(controls);
   const info=node('p');ranking.append(info);
   const viewport=node('div');viewport.className='sales-ranking-scroll';const table=node('table'),head=node('thead'),tr=node('tr');for(const t of ['Товар / площадка','Продано','Возвраты','ABC','Маржа, ₽'])tr.append(node('th',t));head.append(tr);const tbody=node('tbody');table.append(head,tbody);viewport.append(table);ranking.append(viewport);
   const more=node('button','Показать ещё');more.type='button';more.className='button light';ranking.append(more);
   const all=unifiedOfferRanking(channels);let limit=10;
   function draw(){
    if(sort.value==='margin'&&channel.value==='all'){channel.value=channels.find(a=>a.rows.some(x=>Number.isSafeInteger(x.margin)))?.channel||'all';}
    const q=search.value.trim().toLocaleLowerCase('ru');
    let rows=all.filter(x=>(channel.value==='all'||x.channel===channel.value)&&(abc.value==='all'||x.group===abc.value)&&(!q||(x.name+' '+x.sku).toLocaleLowerCase('ru').includes(q)));
    if(sort.value==='margin')rows=rankMarginWithinChannel(rows);else if(sort.value==='returns')rows.sort((a,b)=>b.returned-a.returned||b.sold-a.sold);
    tbody.replaceChildren();
    for(const x of rows.slice(0,limit)){
     const tr=node('tr'),product=node('td');product.append(node('strong',x.name||x.sku.slice(x.channel.length+2)),node('small',x.sku));tr.append(product);
     for(const v of [number(x.sold),number(x.returned),x.group,money(x.margin)])tr.append(node('td',v));tbody.append(tr);
    }
    more.hidden=rows.length<=limit;
    info.textContent='Показано '+Math.min(limit,rows.length)+' из '+rows.length+'. ABC по штукам среди доступных предложений. '+(sort.value==='margin'?'Маржа только внутри одной площадки: '+(rows[0]?.basis||'нет данных')+'. ':'')+'WB: неполный период, если отчёт ещё не закрыт. Названия Ozon — текущие карточки.';
   }
   for(const control of [channel,sort,abc,search])control.addEventListener(control===search?'input':'change',()=>{limit=10;draw();});
   more.addEventListener('click',()=>{limit+=10;draw();});draw();
   status.textContent='Показаны доступные данные за '+m+' и '+prev+'. Н/Д — нет подтверждённого значения. Суммы разных каналов не складываются. Н/Д за предыдущий месяц — нет подтверждённого сопоставимого отчёта. Возвраты относятся к периоду, не к когорте продаж.';
  }finally{if(g===generation)button.disabled=false;}
 });
}
