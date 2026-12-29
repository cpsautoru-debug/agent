import {mountSavedOrderHistory, describeCoverage, orderCreated, visibleDateRange, sourceLabels, fmt, short} from './saved-order-history.mjs';
import {manualItemReason} from './manual-item-policy.mjs';
export function compactOrders(data){
 const checks=new Map((data?.fulfillment||[]).map(c=>[c.orderKey,c]));
 return (data?.orders||[]).filter(o=>o.queue_bucket==='active'||o.queue_bucket==='review').map(o=>{
  const check=checks.get(o.order_key),lines=check?.lines||[],known=lines.length===o.items.length&&lines.length>0;
  const manual=o.items.some(i=>manualItemReason(o.source,i.sku));
  const need=!manual&&known&&lines.some(l=>l.status==='sewing_required');
  const planned=known&&lines.every(l=>['production_covered','warehouse_covered'].includes(l.status));
  return {order:o,check,need,status:manual?'Ручная обработка':need?'Требуется пошив':planned?'Обеспеченность учётно проверена':'Требует уточнения',action:manual?'Пламя1: обработать вручную, без задания и списания':need?'Открыть потребность и проверить распределение':planned?'Проверить физическую готовность к отгрузке':'Подтвердить SKU, склад, остаток и резерв'};
 });
}
if(typeof document!=='undefined'){
 const root=document.getElementById('officeOrders'),board=document.getElementById('ordersIntakeBoard');
 if(root&&board){
  mountSavedOrderHistory(root);
  const coveragePanel=document.createElement('details');coveragePanel.className='office-panel';root.prepend(coveragePanel);
  const coverageTitle=document.createElement('summary');coverageTitle.textContent='Периоды и охват источников';const coverageList=document.createElement('ul');coveragePanel.append(coverageTitle,coverageList);
  const detail=document.createElement('details');detail.className='office-panel';detail.id='officeOrderOperations';const summary=document.createElement('summary');summary.textContent='Проверки склада, резервы и действия с заказами';detail.append(summary);board.before(detail);detail.append(board);
  for(const event of ['as63:focus-sku','as63:focus-route'])document.addEventListener(event,()=>{detail.open=true});
  const manualPanel=document.createElement('section');manualPanel.className='office-panel';const manualTitle=document.createElement('h2');manualTitle.textContent='Wildberries · ручная обработка';const manualNote=document.createElement('p');const manualList=document.createElement('ul');manualPanel.append(manualTitle,manualNote,manualList);root.after(manualPanel);
  let latest=document.getElementById('persistentOrdersTable')?.officeOrdersSnapshot||null,channel='';const rows=document.getElementById('officeOrderRows'),note=document.getElementById('officeOrdersNote');
  function render(){
   const entries=compactOrders(latest?.data),filtered=entries.filter(e=>!channel||(channel==='ozon'?['ozon','ozon_fbo'].includes(e.order.source):e.order.source===channel));
   const header=root.querySelector('thead th:nth-child(4)');if(header)header.textContent='Дата заказа';
   const kpis=[['Не рассмотрены',latest?.workflowReady?String(entries.filter(e=>!latest.workflow.some(w=>w.order_key===e.order.order_key&&w.workflow_state!=='pending_review')).length):'Нет данных','В текущей сохранённой выборке; это не новые продажи за период'],['Нужно произвести',latest?String(entries.filter(e=>e.need).length):'Нет данных','Заказы с подтверждённой потребностью; охват может быть неполным'],['В производстве','Не подтверждено','План задания не доказывает фактическое начало пошива'],['Готово к отгрузке','Не подтверждено','Учётное наличие не заменяет физическую проверку']];
   document.getElementById('officeOrderKpis').replaceChildren(...kpis.map(([title,value,caption])=>{const a=document.createElement('a');a.href='#orders/'+(title==='Нужно произвести'?'need-production':'all');a.className='office-kpi';for(const [tag,text]of [['span',title],['strong',value],['small',caption]]){const el=document.createElement(tag);el.textContent=text;a.append(el)}return a}));
   const manualByKey=new Map([...(latest?.data?.manualExceptions||[]),...(latest?.data?.orders||[])].filter(o=>o.source==='wb'&&o.items.some(i=>manualItemReason(o.source,i.sku))).map(o=>[o.order_key,o]));
   manualList.replaceChildren(...[...manualByKey.values()].map(o=>{const li=document.createElement('li');li.textContent=o.external_id+' · '+o.items.filter(i=>manualItemReason(o.source,i.sku)).map(i=>i.sku+' × '+i.quantity).join('; ')+' · статус источника '+o.source_status+' · '+({history:'история',transit:'доставка',active:'активный',review:'уточнение'}[o.queue_bucket]||'статус не подтверждён')+' · без производственного задания и списания';return li}));
   manualNote.textContent=latest?.data?.manualExceptionsComplete===true?'Пламя1 отсутствует в МойСклад. Обработать вручную; исторический заказ не считается новым.':'Выборка ручных исключений ещё не подтверждена или неполная; отсутствие строк не означает отсутствие заказа.';
   rows.replaceChildren();const needOnly=location.hash.split('/')[1]==='need-production';
   for(const e of filtered.filter(e=>!needOnly||e.need)){const o=e.order,tr=document.createElement('tr');for(const value of [o.external_id+' · '+({ozon:'Ozon',ozon_fbo:'Ozon FBO',wb:'WB',yandex:'Яндекс'}[o.source]||o.source),o.items.map(i=>i.name||i.sku||i.itemId).join('; '),o.items.map(i=>i.quantity).join('; '),fmt(orderCreated(o))]){const td=document.createElement('td');td.textContent=value;tr.append(td)}const td=document.createElement('td'),d=document.createElement('details'),s=document.createElement('summary');s.textContent=e.status;d.append(s);for(const text of [e.action,'Статус источника: '+o.source_status,'Дата заказа: '+fmt(orderCreated(o)),'Снимок: '+short(o.source_checked_at)]){const p=document.createElement('p');p.textContent=text;d.append(p)}const b=document.createElement('button');b.type='button';b.textContent='Открыть проверки и действия';b.addEventListener('click',()=>{detail.open=true;document.getElementById('persistentOrdersRefresh')?.scrollIntoView({block:'center'})});d.append(b);td.append(d);tr.append(td);rows.append(tr)}
   const range=visibleDateRange(filtered);coverageList.replaceChildren(...(latest?.data?.sources||[]).map(s=>{const li=document.createElement('li');li.textContent=(sourceLabels[s.source]||s.source)+' · '+describeCoverage(s)+' · последний снимок '+short(s.last_success_at)+' · строк '+s.rows_seen;return li}));if(!coverageList.childNodes.length){const li=document.createElement('li');li.textContent='Источники ещё не загружены';coverageList.append(li)}
   note.textContent=latest?'Показано '+rows.children.length+' активных или требующих уточнения заказов из оперативной выборки (до 150). '+(range.from?'Даты в загруженном канале: '+fmt(range.from)+' — '+fmt(range.to)+'. ':'')+'Без даты заказа: '+range.unknown+'. Полнота источников: '+(latest.data.coverageDiagnostics?.complete===true?'подтверждена для оперативной очереди':'не доказана')+'. Для закрытых заказов и остальных страниц откройте историю ниже.':'Нет загруженных данных. Откройте проверки и нажмите «Показать сохранённую очередь»; доступность не считается нулевой.';
   const waiting=document.getElementById('officeHomeWaiting');if(waiting)waiting.textContent=latest?entries.filter(e=>e.need).length+' заказов в проверенной выборке':'Нужно проверить очередь';
   document.querySelectorAll('[data-channel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.channel===channel)));
  }
  document.addEventListener('office:orders-rendered',e=>{latest=e.detail;render()});document.getElementById('officeOrderFilters').addEventListener('click',e=>{const b=e.target.closest('[data-channel]');if(b){channel=b.dataset.channel;render()}});window.addEventListener('hashchange',render);render();
 }
}
