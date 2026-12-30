// Read-only projection of the existing office evidence; no timers, no persistent data.
import {adaptOzon,adaptWb} from './sales-analytics-core.mjs';
import {ozonUnitEvidence} from './unit-sku-evidence.mjs';
import {analyzeAds} from './marketplace-advice-ads.mjs';
import {analyzePrices} from './marketplace-advice-price.mjs?v=20261230-pricecost';
import {analyzeSeo} from './marketplace-advice-seo.mjs';
import {analyzeSupply} from './marketplace-advice-supply.mjs';
const int=Number.isSafeInteger, nn=v=>int(v)&&v>=0, str=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=200;
const esc=v=>String(v??'Нет данных').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const textdate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Samara'}):'Время источника не подтверждено';
export const MARKET_LABEL={wb:'Wildberries',ozon:'Ozon'};
const statuses={ready:'Данные подтверждены в указанных границах',calculated:'Расчёт по заданным условиям',partial:'Частичные данные',unavailable:'Нет достаточных данных',missing:'Нет достаточных данных'};
const empty=()=>({items:[],source:null,observedAt:null,month:null,status:'unavailable'});
const safeRows=rows=>Array.isArray(rows)&&rows.length<=1200&&rows.every(r=>str(r?.sku)&&nn(r.sold)&&nn(r.returned))&&new Set(rows.map(r=>r.sku)).size===rows.length;
// Reuse the exact per-SKU costs already used by the reconciled finance engine.
 // These are retrospective averages, NOT new/current cost registry entries.
function historicalAppliedCosts(market,month,raw,rows){
 const out=new Map(),a=raw?.apiContribution;
 if(!Array.isArray(a?.skuAnalytics))return out;
 const by=new Map(a.skuAnalytics.map(x=>[String(x.sku),x]));
 if(by.size!==a.skuAnalytics.length)return out;
 for(const x of rows){
  const r=by.get(x.sku);
  if(!r||r.costComplete!==true||r.soldUnits!==x.sold||x.sold<=0||
     !nn(r.knownSoldCostKopecks)||r.knownSoldCostKopecks<=0)continue;
  const avg=Math.round(r.knownSoldCostKopecks/x.sold);
  if(!nn(avg)||avg===0)continue;
  let evidence;
  if(market==='ozon'){
    if(a.source!=='OZON_SELLER_API'||a.month!==month||!Array.isArray(a.carriedCostSkus))continue;
    evidence='Средняя себестоимость, применённая финансовым расчётом Ozon за '+month+
     (a.carriedCostSkus.map(String).includes(x.sku)?'; перенесённая историческая оценка, актуальность не подтверждена':'; датированный реестр / согласованный справочник, не текущая себестоимость');
  }else{
    if(a.source!=='WB_API_AND_OWNER_COST_REFERENCES'||!Array.isArray(a.costLines))continue;
    const lines=a.costLines.filter(l=>l.vendorCode===x.sku);
    if(!lines.length||lines.some(l=>!nn(l.soldUnits)||!nn(l.unitCostKopecks)||!['dated_confirmed','october_reference','owner_model_reference'].includes(l.source))||
       lines.reduce((v,l)=>v+l.soldUnits,0)!==x.sold||
       lines.reduce((v,l)=>v+l.soldUnits*l.unitCostKopecks,0)!==r.knownSoldCostKopecks)continue;
    const dates=lines.every(l=>l.source==='dated_confirmed');
    evidence='Средняя себестоимость, применённая финансовым расчётом WB за '+month+
     (dates?'; датированный реестр, не текущая себестоимость':'; включает справочную оценку, актуальность не подтверждена');
  }
  out.set(x.sku,{historicalAppliedCostKopecks:avg,historicalAppliedCostEvidence:evidence});
 }
 return out;
}
/** Only period-matched source facts. Selling price is not inferred from payout or revenue. */
export function marketFinanceEvidence(market,month,raw,observedAt=null){
 if(!MARKET_LABEL[market]||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||''))return empty();
 const a=market==='ozon'?adaptOzon(month,raw):adaptWb(month,raw);
 if(market==='ozon'&&raw?.target==='ce9dd331-929d-4c3e-9073-368de3346bc9'&&raw?.configuration?.month?.month===month&&(!a.rows?.length||a.status==='unavailable')){const f=ownerOzonReportEvidence(raw.configuration.month,observedAt);if(f.control)return f;}
 if(a.status==='unavailable'||!safeRows(a.rows))return empty();
 const applied=historicalAppliedCosts(market,month,raw,a.rows);
 let historical=new Map();
 if(market==='ozon')historical=new Map(ozonUnitEvidence(month,raw).map(x=>[x.sku,x]));
 const source=(market==='ozon'?'Ozon: начисления/финансовый API':'WB: сохранённые отчёты')+' · '+month+' · '+(a.status==='api_partial'?'неполный период':a.status==='source_report'?'по отчёту':'по API');
 return {month,source,observedAt,status:a.status,items:a.rows.map(x=>{
 const c=historical.get(x.sku),contribution=int(x.margin)&&str(x.basis)?x.margin:null;
 return {sku:x.sku,name:typeof x.name==='string'?x.name:'',...applied.get(x.sku),soldUnits:x.sold,returnedUnits:x.returned,contributionKopecks:contribution,
 contributionEvidence:contribution===null?null:x.basis+' · '+month+'; '+(a.status==='api_partial'?'неполный период':'исторический расчёт')+'; до итоговой налоговой сверки',
 costKopecks:nn(c?.historicalCostKopecks)?c.historicalCostKopecks:null,
 costEvidence:nn(c?.historicalCostKopecks)?'Датированная себестоимость в сверенном XLSX · '+month:null};
 })};
}
/** Actual local report evidence: recognize the new realization labels; do not count partner credits or points as extra units. */
export function ownerOzonReportEvidence(doc,observedAt=null){
 const out=empty();if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(doc?.month||'')||!Array.isArray(doc.rows)||!doc.rows.length||doc.rows.length>100000)return out;
 const seen=new Set(),by=new Map();let net=0,unassigned=0,sold=0,returned=0,ads=0;
 for(const r of doc.rows){
 if(!int(r?.row)||seen.has(r.row)||!int(r.amountKopecks)||typeof r.date!=='string'||!r.date.startsWith(doc.month+'-'))return out;
 seen.add(r.row);net+=r.amountKopecks;if(!int(net))return out;
 if(['Оплата за клик','Продвижение с оплатой за заказ'].includes(r.service)){ads-=r.amountKopecks;if(!int(ads))return out;}
 const sale=r.group==='Продажи'&&['Сумма реализации','Выручка'].includes(r.service);
 const ret=r.group==='Возвраты'&&['Возврат суммы реализации','Возврат выручки'].includes(r.service);
 if((sale||ret)&&(!str(r.sku)||!nn(r.quantity)||r.quantity===0))return out;
 if(!str(r.sku)){unassigned+=r.amountKopecks;continue;}
 const x=by.get(r.sku)||{sku:r.sku,name:'',soldUnits:0,returnedUnits:0,assignedKopecks:0};
 if(typeof r.name==='string'&&r.name.trim()&&!x.name)x.name=r.name;
 x.assignedKopecks+=r.amountKopecks;if(sale){x.soldUnits+=r.quantity;sold+=r.quantity}if(ret){x.returnedUnits+=r.quantity;returned+=r.quantity}
 if(![x.assignedKopecks,x.soldUnits,x.returnedUnits,sold,returned,unassigned].every(int))return out;
 by.set(r.sku,x);
 }
 if(!sold||!int(unassigned)||by.size>1200||[...by.values()].reduce((s,x)=>s+x.assignedKopecks,unassigned)!==net)return out;
 return {month:doc.month,source:'Предоставленный XLSX начислений Ozon · '+doc.month+'; без сверки банка/API',observedAt,status:'source_report',items:[...by.values()].filter(x=>x.soldUnits||x.returnedUnits),control:{rows:doc.rows.length,netKopecks:net,unassignedKopecks:unassigned,soldUnits:sold,returnedUnits:returned,adsExpenseKopecks:ads}};
}
/** Read-only current official title: exact IDs, verified response and scope; not historical physical identity. */
export function marketCardEvidence(market,raw,observedAt=null){
 const failure={items:[],source:null,observedAt:null};
 if(raw?.readOnly!==true||raw.changedRecords!==0||!Array.isArray(raw.items)||raw.items.length>300)return failure;
 const valid=market==='wb'?raw.code==='wb_content_card_lookup'&&raw.source==='wb_content_api_live'&&raw.accountScope==='connected_wb_content_token_only':market==='ozon'&&raw.code==='ozon_accrual_sku_cards'&&raw.source==='OZON_SELLER_API_CURRENT';
 if(!valid)return failure;
 const items=raw.items.map(x=>({id:market==='wb'?x.vendorCode:String(x.sku??''),title:market==='wb'?x.title:x.name,titleVerified:true,...(market==='wb'&&x.fieldsVerified===true?{fieldsVerified:true,
 description:x.description,characteristics:x.characteristics}:{}),
 ...(nn(x.priceKopecks)&&x.priceKopecks>0&&typeof x.priceEvidence==='string'?{priceKopecks:x.priceKopecks,priceEvidence:x.priceEvidence}:{})})).filter(x=>str(x.id)&&typeof x.title==='string'&&x.title.trim());
 if(items.length!==raw.items.length||new Set(items.map(x=>x.id)).size!==items.length)return failure;
 return {items,livePriceStatus:typeof raw.livePriceStatus==='string'?raw.livePriceStatus:null,source:market==='wb'?'WB Content API · карточки финансовых артикулов, выборка':'Ozon Seller API · текущие названия SKU из выбранного отчёта, не весь каталог',observedAt:market==='ozon'&&Number.isFinite(raw.asOfMs)?new Date(raw.asOfMs).toISOString():observedAt};
}
export function buildMarketplaceCenter({marketing,finance,cards,inventory}={}){
 const by={};
 for(const market of ['ozon','wb']){
 const f=finance?.[market]||empty(),c=cards?.[market]||{items:[]},a=marketing?.[market];
 const cardNames=new Map(c.items?.map(x=>[String(x.id),x])||[]);
 const items=(f.items||[]).map(x=>{const card=cardNames.get(x.sku);return {...x,name:card?.title||x.name,
 ...(nn(card?.priceKopecks)&&card.priceKopecks>0&&card.priceEvidence?{priceKopecks:card.priceKopecks,priceEvidence:card.priceEvidence+'; '+(c.observedAt||'дата не предоставлена')}:{})};});
 // SKU sales by channel are not sales by warehouse. No inferred FBS/FBO or availability days.
 const supply=analyzeSupply({market,items:items.map(x=>({sku:x.sku,name:x.name,soldUnits:x.soldUnits,returnedUnits:x.returnedUnits})),source:f.source,observedAt:f.observedAt});
 by[market]={ads:analyzeAds({...a,market,observedAt:marketing?.checkedAt}),price:analyzePrices({market,items,source:f.source,observedAt:f.observedAt}),
 seo:analyzeSeo({market,...c}),supply,history:items,financeStatus:f.status,financeSource:f.source,financeMonth:f.month,control:f.control||null};
 }
 return {markets:by,inventory:nn(inventory?.lowMeterRows)?{low:inventory.lowMeterRows,complete:inventory.complete===true}:null,
 marketingPeriod:marketing?.dateFrom&&marketing?.dateTo?marketing.dateFrom+' — '+marketing.dateTo:null};
}
const missingLabel={scope:'кабинет + схема + склад',duplicate_scope:'повтор складского SKU',inStockDays:'дни наличия',stockUnits:'фактический запас',inTransitUnits:'товар в пути',leadDays:'срок поставки',cycleDays:'цикл поставки',packSize:'кратность',unitCostKopecks:'себестоимость',unitProfitKopecks:'прибыль на единицу',periodDays:'период',stockAsOf:'дата остатков'};
const labels={ads:'Реклама',price:'Цены и акции',seo:'SEO и карточки',supply:'Поставки и пошив'};
/** Render only escaped evidence strings. No actions that mutate marketplace data. */
export function renderMarketplaceCenter(model,{market='all',module='all'}={}){
 const html=[];
 for(const m of ['ozon','wb']){
 if(market!=='all'&&market!==m)continue;
 const p=model?.markets?.[m];if(!p)continue;
 html.push('<section class="panel2"><div class="spread"><h2>'+MARKET_LABEL[m]+'</h2><small>'+esc(p.financeMonth||'Финансовый период не загружен')+'</small></div>');
 if(p.control){const money=x=>int(x)?(x/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽':'Н/Д';html.push('<div class="entry2"><b>Контроль отчёта начислений · '+esc(p.financeMonth)+'</b><p>'+esc(p.control.rows)+' операций · '+esc(p.control.soldUnits)+' реализаций (шт.) · '+esc(p.control.returnedUnits)+' возвратов (шт.)</p><p>Начисления после удержаний: '+esc(money(p.control.netKopecks))+' · без SKU: '+esc(money(p.control.unassignedKopecks))+' · расходы по двум видам продвижения: '+esc(money(p.control.adsExpenseKopecks))+'. Расход уже в начислениях, повторно не вычитается; это не чистая прибыль и не сверка банка.</p></div>')}
 html.push('<div class="grid two">');
 for(const k of Object.keys(labels)){
 if(module!=='all'&&module!==k)continue;
 const v=p[k];if(!v)continue;
 const rows=(v.rows||[]).slice(0,40),missing=(v.missing||[]).map(x=>missingLabel[x]||x);
 html.push('<article class="panel2" style="min-width:0"><h3>'+labels[k]+'</h3><p class="subtitle">'+esc(statuses[v.status]||'Требуется проверка')+'</p><small>'+esc(v.source||'Источник не загружен')+' · '+esc(textdate(v.observedAt))+'</small><div class="grid two">'+(v.metrics||[]).map(x=>'<div class="entry2"><small>'+esc(x.label)+'</small><br><strong>'+esc(x.value)+'</strong><p>'+esc(x.detail)+'</p></div>').join('')+'</div>');
 if(k==='supply'&&p.history.length){html.push('<details><summary>История продаж по SKU · без распределения по складам ('+p.history.length+')</summary>'+p.history.slice(0,80).map(x=>'<div class="entry2"><b>'+esc(x.name||x.sku)+'</b><p>Продано '+esc(x.soldUnits)+' · возвраты '+esc(x.returnedUnits)+'</p></div>').join('')+'</details>')}
 if(rows.length)html.push('<details open><summary>Проверки и рекомендации ('+esc(v.rows.length)+')</summary>'+rows.map(x=>'<div class="entry2"><b>'+esc(x.title)+'</b><p>'+esc(x.detail)+'</p><p class="'+(['critical','danger','warning'].includes(x.severity)?'warn':'')+'">'+esc(x.action)+'</p></div>').join('')+(v.rows.length>rows.length?'<p>Показано до 40 замечаний. Полный источник — в профильном разделе.</p>':'')+'</details>');
 if(missing.length)html.push('<details><summary>Недостающие данные ('+missing.length+')</summary><ul>'+missing.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>');
 html.push('</article>');
 }
 html.push('</div></section>');
 }
 return html.join('')||'<p>Источник не загружен.</p>';
}
