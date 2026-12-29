const sourceLabels={ozon:'Ozon FBS',ozon_fbo:'Ozon FBO',wb:'Wildberries',yandex:'Яндекс Маркет',avito:'Авито',plamya:'Пламя',dealer_ruslan:'Дилер Руслан',dealer_irina:'Дилер Ирина',manual:'МойСклад · прямые каналы'};
const buckets={active:'Активный',review:'Уточнение',transit:'В доставке',history:'Закрыт / отменён'};
const fmt=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleDateString('ru-RU',{timeZone:'Europe/Samara'}):'Не передана';
const short=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Samara'}):'Не передана';
export function describeCoverage(s){
 const c=s?.coverage||'';
 if(c.includes('SINCE_2026_10_01'))return 'Заказы с 01.10.2026, охват открытых обязательств отдельно проверяется';
 if(c.includes('LAST_7_DAYS'))return 'Последние 7 дней на дату снимка; не вся история';
 if(c.includes('LAST_30_DAYS'))return 'Последние 30 дней на дату снимка';
 if(c==='WB_NEW_FBS_ORDERS_API_SNAPSHOT')return 'Новые FBS на момент снимка; не все продажи за период';
 if(c==='MANUAL_MARKED_CUSTOMERORDERS_COMPLETE')return 'Помеченные заказы МойСклад; не все розничные чеки';
 return 'Период источником не подтверждён';
}
export function orderCreated(o){return o?.items?.[0]?.orderTransaction?.createdAt||null;}
export function visibleDateRange(entries){
 const dates=entries.map(e=>orderCreated(e.order||e)).filter(x=>x&&Number.isFinite(Date.parse(x))).sort();
 return {from:dates[0]||null,to:dates.at(-1)||null,unknown:entries.length-dates.length};
}
const make=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x};
export function mountSavedOrderHistory(root){
 if(!root||root.querySelector('[data-saved-history]'))return;
 const card=make('section');card.className='office-panel';card.dataset.savedHistory='';
 const details=make('details'),title=make('summary','История всех сохранённых заказов · по каналам и датам');details.append(title);
 details.append(make('p','Здесь можно листать сохранённые заказы без ограничения общей выборки в 150 строк. Период фильтруется по фактической дате заказа, если источник её передал. Записи без даты доступны без фильтра. Это не подтверждение полноты всех продаж.'));
 const filters=make('div');filters.className='office-tabs';const source=make('select');source.setAttribute('aria-label','Источник заказов');
 source.append(new Option('Все источники',''),...Object.entries(sourceLabels).filter(([k])=>k!=='manual').map(([k,v])=>new Option(v,k)));
 const from=make('input'),to=make('input');from.type=to.type='date';from.setAttribute('aria-label','Дата заказа с');to.setAttribute('aria-label','Дата заказа по');
 const label=(t,x)=>{const z=make('label',t+' ');z.append(x);return z};
 const apply=make('button','Показать'),next=make('button','Следующие 50');apply.type=next.type='button';next.hidden=true;
 filters.append(label('Канал',source),label('С',from),label('По',to),apply);
 const note=make('p','Выберите канал и период или оставьте все поля пустыми.');note.setAttribute('role','status');
 const scroll=make('div');scroll.className='ms-production-scroll';const table=make('table');table.className='office-table';const head=make('thead'),tr=make('tr');for(const t of ['Канал / заказ','Дата заказа','Товар / количество','Статус источника','Последняя проверка'])tr.append(make('th',t));head.append(tr);const body=make('tbody');table.append(head,body);scroll.append(table);scroll.hidden=true;
 details.append(filters,note,scroll,next);card.append(details);root.after(card);
 let cursor=null,active=null,busy=false,loaded=0;
 const load=async(append=false)=>{
  if(busy)return;
  if(!append){active={source:source.value,from:from.value,to:to.value};cursor=null;loaded=0;body.replaceChildren();scroll.hidden=true;}
  if(!active)return;
  if(active.from&&active.to&&active.from>active.to){note.textContent='Начальная дата позже конечной.';return}
  const p=new URLSearchParams(Object.entries(active).filter(([,v])=>v));
  if(append&&cursor)for(const [k,v] of Object.entries(cursor))p.set(k,v);
  busy=true;apply.disabled=next.disabled=true;note.textContent='Читаем сохранённую историю…';
  try{
   const r=await fetch('/api/orders/saved-history?'+p,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});
   const data=await r.json();if(!r.ok||data.code!=='saved_order_history'||!Array.isArray(data.orders))throw Error();
   for(const o of data.orders){const row=make('tr');for(const t of [(sourceLabels[o.source]||o.source)+' · '+o.externalId,fmt(o.createdAt),o.items.map(i=>i.name+' × '+i.quantity).join('; '), (buckets[o.bucket]||'Уточнение')+' · '+o.status,short(o.checkedAt)])row.append(make('td',t));body.append(row)}
   loaded+=data.orders.length;cursor=data.next;next.hidden=!cursor;scroll.hidden=!loaded;
   note.textContent='Показано '+loaded+' сохранённых заказов'+(cursor?' · есть следующая страница': ' · конец сохранённой выборки')+'. '+(active.from||active.to?'Период по дате заказа; без даты строки исключены.':'Записи без даты не считаются новыми.')+' Полнота продаж всех каналов не подтверждена.';
  }catch{note.textContent='История недоступна. Данные не считаются нулевыми; проверьте доступ и базу.';next.hidden=!cursor;}
  finally{busy=false;apply.disabled=next.disabled=false;}
 };
 apply.onclick=()=>load();next.onclick=()=>load(true);
}
export {sourceLabels,fmt,short};
