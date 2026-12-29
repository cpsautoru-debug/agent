// CEH AI owner-only projection of already-loaded data; no fetch, storage, or writes.
// All monetary amounts are integer kopecks. Unknown data is not converted to zero.
const integer=Number.isSafeInteger;
const nonnegative=n=>integer(n)&&n>=0;
const amount=n=>integer(n)?n:null;
const sumSafe=values=>{
 if(!values.length||values.some(v=>!integer(v)))return null;
 let sum=0;for(const v of values){sum+=v;if(!integer(sum))return null;}return sum;
};
const labels={ozon:'Ozon',wb:'Wildberries',yandex:'Яндекс Маркет · САД'};
const colors=['#62cbb1','#b69aff','#f0ca70','#66aaff','#f18a92'];
const money=n=>integer(n)?new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n/100):'Нет данных';
const count=n=>nonnegative(n)?new Intl.NumberFormat('ru-RU').format(n)+' шт.':'Нет данных';
const rate8=n=>nonnegative(n)?Number((BigInt(n)*800n+5000n)/10000n):null;
function taxPart(basis,tax,note){
 const ok=nonnegative(basis)&&nonnegative(tax)&&rate8(basis)===tax;
 return {basisKopecks:ok?basis:null,taxKopecks:ok?tax:null,note:ok?note:'Нет пригодной базы для оценки'};
}
export function financialAnalysis(snapshot){
 const pnl=snapshot?.pnl, month=pnl?.month;
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||''))return {month:null,channels:[],knownContributionKopecks:null,knownTaxScenarioKopecks:null,knownTaxCount:0,sharedExpensesKopecks:null,taxKopecks:null,profitKopecks:null,profitVerified:false,missing:[],blockers:['Выберите период и дождитесь источников.']};
 const i=snapshot.interim||{},m=snapshot.management||{};
 const oz=i.ozonApi?.month===month?i.ozonApi:null;
 const wb=i.wbApi?.month===month?i.wbApi:null;
 const ya=i.sadManagement?.month===month?i.sadManagement:null;
 const ws=i.wbSettlement?.month===month?i.wbSettlement:null;
 const ys=i.yandex?.month===month?i.yandex:null;
 const tax=i.tax?.month===month&&i.tax.code==='marketplace_tax_management_estimate'&&i.tax.officialTaxVerified===false?i.tax:null;
 const taxParts={
  ozon:tax?.ozon?.status==='estimate_sales_less_returns_only'?taxPart(tax.ozon.incomeKopecks,tax.ozon.taxEstimateKopecks,'Продажи за вычетом возвратов · оценка'):taxPart(oz&&integer(oz.salesKopecks)&&integer(oz.returnsKopecks)?sumSafe([oz.salesKopecks,oz.returnsKopecks]):null,oz?.estimatedTaxKopecks,'Продажи за вычетом возвратов по начислениям · оценка'),
  wb:tax?.wb?.retailReportAudit?.status==='report_retail_amounts_matched'?taxPart(tax.wb.retailReportAudit.grossRetailKopecks,tax.wb.retailReportAudit.grossRetailTaxScenarioKopecks,'Розничные продажи доступных отчётов · сценарий до налоговой сверки'):taxPart(null,null),
  yandex:tax?.yandex?.status==='delivered_orders_gross_scenario_before_cash_recognition'?taxPart(tax.yandex.grossOrderValueKopecks,tax.yandex.taxEstimateKopecks,'Валовая стоимость доставленных заказов · сценарий до налоговой сверки'):taxPart(null,null)
 };
 const candidates={ozon:oz?.contributionBeforeReturnRecoveryKopecks,wb:wb?.contributionKopecks,yandex:['management_direct_provisional','management_calculated','management_direct_calculated'].includes(ya?.status)?ya.operatingProfitKopecks:null};
 const channels=Object.keys(labels).map((id,index)=>{
  const canonical=pnl.channels?.find(c=>c.id===id);
  const c=amount(canonical?.profitKopecks), provisional=c===null;
  const contribution=c??amount(candidates[id]);
  const settlement=contribution===null?(id==='wb'?amount(ws?.amountKopecks):id==='yandex'?amount(ys?.incomeKopecks):null):null;
  return {id,label:labels[id],color:colors[index],contributionKopecks:contribution,provisional:contribution!==null&&provisional,
   settlementKopecks:settlement,settlementNote:id==='wb'?'После удержаний, до себестоимости':id==='yandex'?'После включённых услуг, до полной сверки расходов':'',
   note:contribution===null?'Нет результата после прямых затрат':provisional?(id==='wb'&&i.wbFullPeriod!==true?'Неполный период / справочная себестоимость':'Предварительный результат после прямых затрат'):'После известных прямых затрат',
   basisKopecks:taxParts[id].basisKopecks,taxKopecks:taxParts[id].taxKopecks,taxNote:taxParts[id].note};
 });
 const known=channels.filter(x=>integer(x.contributionKopecks));
 const missing=channels.filter(x=>x.contributionKopecks===null).map(x=>x.label);
 const knownTaxes=channels.filter(x=>integer(x.taxKopecks));
 const profitVerified=pnl.verified===true&&integer(pnl.finalProfitKopecks);
 // The authoritative total stays with business-pnl; this view NEVER subtracts
 // the marketplace taxes or shared overhead again. A subtotal is not net profit.
 const profit=profitVerified?pnl.finalProfitKopecks:(known.length===3?amount(m.profitKopecks):null);
 const blockers=[];
 if(missing.length)blockers.push('Нет результата после прямых затрат: '+missing.join(', ')+'.');
 if(known.some(c=>c.provisional))blockers.push('Часть результатов предварительна.');
 if(pnl.sharedExpensesComplete!==true)blockers.push('Полнота общих расходов не подтверждена.');
 if(pnl.taxesComplete!==true)blockers.push('Начисление ФНС не подтверждено; оценки считаются отдельно.');
 if(!profitVerified&&profit===null&&!blockers.length)blockers.push('Итоговая сверка периода не завершена.');
 return {month,channels,knownContributionKopecks:sumSafe(known.map(c=>c.contributionKopecks)),knownCount:known.length,
  knownTaxScenarioKopecks:sumSafe(knownTaxes.map(c=>c.taxKopecks)),knownTaxCount:knownTaxes.length,
  sharedExpensesKopecks:amount(pnl.sharedExpenseTotalKopecks),taxKopecks:nonnegative(m.taxKopecks)?m.taxKopecks:pnl.taxesComplete===true&&nonnegative(pnl.taxTotalKopecks)?pnl.taxTotalKopecks:null,
  taxHint:m.taxHint||'Нет консолидированной суммы',profitKopecks:profit,profitVerified,profitHint:m.profitHint||'',missing,blockers};
}
// Unit comparison only, never compare unlike channel monetary meanings.
export function salesChartData(channels){
 const rows=(Array.isArray(channels)?channels:[]).filter(x=>typeof x?.channel==='string').map((x,index)=>({label:x.channel,color:colors[index%colors.length],
  sold:nonnegative(x.sold)?x.sold:null,returned:nonnegative(x.returned)?x.returned:null,partial:!['api_period','source_report'].includes(x.status)}));
 const known=rows.filter(x=>x.sold!==null);
 const total=sumSafe(known.map(x=>x.sold));
 return {rows,total,knownCount:known.length,partial:rows.length<3||rows.some(r=>r.sold===null||r.partial)};
}
const node=(doc,tag,content,cls)=>{const n=doc.createElement(tag);if(content!==undefined)n.textContent=String(content);if(cls)n.className=cls;return n;};
const svg=(doc,tag,attrs={})=>{const n=doc.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
function css(doc){
 if(doc.getElementById('cehFinanceChartsStyle'))return;
 const s=node(doc,'style',undefined);s.id='cehFinanceChartsStyle';
 s.textContent='.ceh-evidence-charts{display:grid;gap:16px;margin:18px 0}.ceh-evidence-chart-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:16px}.ceh-evidence-chart{padding:16px;border:1px solid #698b874d;border-radius:18px;min-width:0;background:#58766f12}.ceh-evidence-chart h3{margin:0 0 10px}.ceh-evidence-chart p{font-size:.9rem;line-height:1.45;margin:8px 0}.ceh-evidence-chart small{display:block;line-height:1.4;opacity:.85}.ceh-evidence-row{padding:9px 0;border-bottom:1px solid #698b8733}.ceh-evidence-row strong{display:block;font-size:1.08rem}.ceh-evidence-track{height:13px;border-radius:4px;display:flex;margin:6px 0;background:#698b8724;overflow:hidden}.ceh-evidence-track span{display:block;width:var(--pct);min-width:0;background:var(--bar);border-radius:4px}.ceh-evidence-signed{position:relative}.ceh-evidence-signed:after{content:"";background:#698b8777;width:1px;height:13px;position:absolute;left:50%}.ceh-evidence-signed span{position:absolute;left:var(--left)}.ceh-evidence-donut{display:block;width:170px;height:auto;margin:10px auto;color:inherit}.ceh-evidence-legend{display:grid;gap:5px;padding:0;list-style:none;margin:8px 0}.ceh-evidence-legend li{display:flex;gap:8px;align-items:baseline}.ceh-evidence-dot{width:10px;height:10px;border-radius:50%;background:var(--dot);flex:none}.ceh-evidence-daily{display:flex;gap:3px;align-items:end;min-height:130px;border-bottom:1px solid #698b8755;padding:10px 0 0;overflow:auto}.ceh-evidence-day{display:flex;align-items:end;justify-content:center;gap:2px;flex:1 0 8px;height:120px}.ceh-evidence-day i{width:44%;display:block;background:var(--bar);height:var(--pct);border-radius:2px 2px 0 0}.ceh-evidence-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px}.ceh-evidence-kpis article{border:1px solid #698b874d;border-radius:12px;padding:12px}.ceh-evidence-kpis strong{display:block;font-size:1.35rem;margin:7px 0}';
 doc.head.append(s);
}
function card(doc,title,description){
 const box=node(doc,'section',undefined,'ceh-evidence-chart');box.append(node(doc,'h3',title));
 if(description)box.append(node(doc,'p',description));return box;
}
function bars(doc,rows,{format=money,signed=false}={}){
 const wrap=node(doc,'div'),max=Math.max(1,...rows.filter(x=>integer(x.value)).map(x=>Math.abs(x.value)));
 for(const r of rows){
  const line=node(doc,'div',undefined,'ceh-evidence-row');line.append(node(doc,'span',r.label),node(doc,'strong',format(r.value)));
  if(integer(r.value)){
   const track=node(doc,'div',undefined,'ceh-evidence-track'+(signed?' ceh-evidence-signed':''));
   const fill=node(doc,'span');const pct=Math.abs(r.value)*100/max/(signed?2:1);
   fill.style.setProperty('--pct',pct+'%');fill.style.setProperty('--bar',r.color||colors[0]);
   if(signed)fill.style.setProperty('--left',(r.value<0?50-pct:50)+'%');
   track.setAttribute('aria-hidden','true');track.append(fill);line.append(track);
  }
  if(r.note)line.append(node(doc,'small',r.note));wrap.append(line);
 }return wrap;
}
function donut(doc,rows,total,format){
 const chart=svg(doc,'svg',{viewBox:'0 0 120 120','aria-hidden':'true',class:'ceh-evidence-donut'});
 chart.append(svg(doc,'circle',{cx:60,cy:60,r:45,fill:'none',stroke:'#698b8733','stroke-width':18}));
 let offset=0;
 if(integer(total)&&total>0)for(const r of rows){
  if(!nonnegative(r.value)||r.value===0)continue;
  const pct=r.value/total*100;
  chart.append(svg(doc,'circle',{cx:60,cy:60,r:45,fill:'none',stroke:r.color,'stroke-width':18,pathLength:100,'stroke-dasharray':pct+' '+(100-pct),'stroke-dashoffset':-offset,transform:'rotate(-90 60 60)'}));
  offset+=pct;
 }
 const center=svg(doc,'text',{x:60,y:60,'text-anchor':'middle','dominant-baseline':'middle',fill:'currentColor','font-size':11,'font-weight':700});
 center.textContent=integer(total)?new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1}).format(total):'Н/Д';chart.append(center);
 const legend=node(doc,'ul',undefined,'ceh-evidence-legend');
 for(const r of rows){const li=node(doc,'li');const dot=node(doc,'span',undefined,'ceh-evidence-dot');dot.style.setProperty('--dot',r.color);li.append(dot,node(doc,'span',r.label+' · '+format(r.value)+(integer(total)&&total>0&&nonnegative(r.value)?' · '+(r.value/total*100).toFixed(1)+'%':'')+(r.note?' · '+r.note:'')));legend.append(li);}
 const wrap=node(doc,'div');wrap.append(chart,legend);return wrap;
}
export function renderFinancialEvidence(root,snapshot,{includeSummary=true}={}){
 const doc=root.ownerDocument;css(doc);const data=financialAnalysis(snapshot);
 const head=card(doc,'Финансовые данные · '+(data.month||'выбранный период'),'Источники: Ozon, WB и САД. Авито и «Пламя» не включены. АУСН из полной сводки вычитается один раз; налоговые сценарии ниже не вычитаются повторно.');
 const grid=node(doc,'div',undefined,'ceh-evidence-kpis');
 for(const [label,value,note] of [
  ['Вклад известных каналов',data.knownContributionKopecks,(data.knownCount??0)+' из 3 · до общих расходов и налога'],
  ['Общие известные расходы',data.sharedExpensesKopecks,'По регистру; отсутствие данных — не ноль'],
  ['АУСН · сводный расчёт',data.taxKopecks,data.taxHint||'Сводный налог ещё не рассчитан'],
  [data.profitVerified?'Чистая прибыль':'Расчётная прибыль',data.profitKopecks,data.profitVerified?'Период подтверждён':data.profitKopecks===null?'Нет полного расчёта':data.profitHint||'Предварительный итог']
 ]){
  const a=node(doc,'article');a.append(node(doc,'small',label),node(doc,'strong',money(value)),node(doc,'small',note));grid.append(a);
 }
 if(includeSummary)head.append(grid);
 for(const b of data.blockers)head.append(node(doc,'p',b));
 if(!data.month){root.replaceChildren(head);return;}
 const charts=node(doc,'div',undefined,'ceh-evidence-chart-grid');
 const c=card(doc,'Результат по площадкам','Сопоставимый вклад после известных прямых затрат. Отрицательное значение показано слева.');
 c.append(bars(doc,data.channels.map(x=>({label:x.label,value:x.contributionKopecks,color:x.color,note:x.contributionKopecks===null&&x.settlementKopecks!==null?x.settlementNote+': '+money(x.settlementKopecks)+' · НЕ прибыль':x.note})),{signed:true}));
 const t=card(doc,'АУСН 8% · источники оценки','Показываем только пригодные показатели продаж до удержаний. Это не начисление ФНС и не дополнительный вычет из прибыли.');
 t.append(bars(doc,data.channels.map(x=>({label:x.label,value:x.taxKopecks,color:x.color,note:x.basisKopecks!==null?'База: '+money(x.basisKopecks)+' · '+x.taxNote:x.taxNote}))));
 t.append(node(doc,'p','Сумма доступных сценариев: '+money(data.knownTaxScenarioKopecks)+' · '+data.knownTaxCount+' из 3. Не является полной суммой налога.'));
 charts.append(c,t);root.replaceChildren(head,charts);
}
export function renderSalesCharts(root,channels,month){
 const doc=root.ownerDocument;css(doc);const data=salesChartData(channels);const grid=node(doc,'div',undefined,'ceh-evidence-chart-grid');
 const d=card(doc,'Распределение продаж · '+month,'Доля от известных продаж, в штуках. '+(data.partial?'Неполный охват: доли не означают долю всех продаж компании.':'Три доступных источника.'));
 d.append(donut(doc,data.rows.map(x=>({label:x.label,color:x.color,value:x.sold,note:x.partial?'неполная выборка':''})),data.total,count));grid.append(d);
 const b=card(doc,'Возвраты и продажи','Штуки из источников выбранного месяца, не выручка.');
 b.append(bars(doc,data.rows.flatMap(r=>[{label:r.label+' · продажи',value:r.sold,color:r.color},{label:r.label+' · возвраты',value:r.returned,color:'#f18a92',note:r.partial?'Неполная выборка':''}]),{format:count}));grid.append(b);
 const daily=channels?.find(x=>x.channel==='Ozon')?.daily;
 if(Array.isArray(daily)&&daily.length>0&&daily.length<=31&&daily.every(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.date||'')&&nonnegative(r.sold)&&nonnegative(r.returned))){
  const graph=card(doc,'Ozon · динамика по дням','Дата начисления, не дата заказа. Зелёный — продажи, розовый — возвраты.');
  const max=Math.max(1,...daily.flatMap(r=>[r.sold,r.returned]));
  const plot=node(doc,'div',undefined,'ceh-evidence-daily');
  for(const day of daily){
   const e=node(doc,'div',undefined,'ceh-evidence-day');e.title=day.date+' · продажи '+day.sold+' · возвраты '+day.returned;
   e.setAttribute('role','img');e.setAttribute('aria-label',e.title);
   for(const [value,color] of [[day.sold,colors[0]],[day.returned,'#f18a92']]){
    const f=node(doc,'i');f.style.setProperty('--pct',value/max*100+'%');f.style.setProperty('--bar',color);e.append(f);
   }plot.append(e);
  }
  graph.append(plot,node(doc,'small',daily[0].date+' — '+daily[daily.length-1].date));grid.append(graph);
 }
 root.replaceChildren(grid);
}
