import {buildMarketplaceCenter,renderMarketplaceCenter,marketCardEvidence} from './marketplace-center.mjs?v=20261230-center-prices';
import {financialAnalysis} from './ceh-finance-analysis.mjs?v=20261229-finance';
import {mountSocialMarketing,clearSocialMarketingCache} from './social-marketing.mjs?v=20261229-social';
import {channelEvidence} from './ceh-live-metrics.mjs?v=20261229-sad-partial';
const $=s=>document.querySelector(s);
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara'}).format(new Date());
const nice=d=>d?d.split('-').reverse().join('.'):'Без срока';
const rub=n=>Number.isSafeInteger(n)?(n/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽':'Нет данных';
const sum=(a,f)=>a.reduce((n,x)=>n+f(x),0),total=o=>o.count*o.unit;
const C='https://ceh63-overview.cpsautoru.chatgpt.site/?v=2',customerPath=location.origin+'/ceh-start.html',old='https://autosklad63-office.sunsetbear9.chatgpt.site/';
const stages=['Заявка','Принят','Раскрой','Пошив','ОТК','Упаковка','Готов','Отгружен','Отменён'];
const route=()=>location.hash.slice(1).split('/')[0]||'dashboard';
const titles={dashboard:'Обзор',cehAds:'Маркетинг',cehMarketplace:'Маркетплейсы',cehSales:'Продажи',cehPeople:'Клиенты',orders:'Заказы',cehStaff:'Сотрудники',cehDocs:'Документы',finance:'Финансы',analytics:'Аналитика'};
const pages={cehMap:'Карта компании',cehTasks:'Задачи',cehDirect:'Прямые заказы',...titles};
const links={production:'Производство',warehouse:'Склад',contentFactory:'Контент-завод',agents:'ИИ-команда',studio:'Контент-студия',connections:'Подключения',departments:'Отделы',workflow:'Путь заказа',ozonProfit:'Прибыль Ozon',wbFinance:'Wildberries',yandexFinance:'Яндекс Маркет',ozonFinance:'Начисления Ozon',orchestrator:'Георгий · WB и Ozon'};
const link=(r,t=pages[r]||links[r],hot=false)=>'<a class="'+(hot?'hot':'')+'" href="#'+r+'">'+e(t)+'</a>';
const ext=(url,t)=>'<a href="'+e(url)+'" target="_blank" rel="noopener noreferrer">'+e(t)+'</a>';
const btn=(t,a,hot=false)=>'<button type="button" class="'+(hot?'hot':'')+'" data-do="'+e(a)+'">'+e(t)+'</button>';
const buttons=(...a)=>'<div class="buttons">'+a.join('')+'</div>';
const spread=(a,b)=>'<div class="spread">'+a+b+'</div>';
const line=(t,b='',d='')=>'<div class="entry2">'+spread('<b>'+e(t)+'</b>',b)+(d?'<p>'+e(d)+'</p>':'')+'</div>';
const box=(t,b)=>'<section class="panel2"><h2>'+e(t)+'</h2>'+b+'</section>';
const pair=(a,b)=>'<div class="grid two">'+a+b+'</div>';
const tile=(r,t,n,h,c='')=>'<a class="tile '+c+'" href="#'+r+'">'+e(t)+'<strong>'+e(n)+'</strong><small>'+e(h)+'</small></a>';
const meter=n=>'<div class="meter"><i style="width:'+Math.max(0,Math.min(n,100))+'%"></i></div>';
const group=(k,a)=>Map.groupBy?Map.groupBy(a,x=>x[k]):a.reduce((m,x)=>m.set(x[k],[...(m.get(x[k])||[]),x]),new Map());
let journalComplete=false;
let data=[],state='Проверяем доступ…',ready=false,generation=0,inventory=null,orders=null,financial=null;
let search='',filter='',chartDays=7;
const register=()=>data.filter(x=>x.kind==='order'),active=o=>!['Отгружен','Отменён'].includes(o.stage),late=o=>active(o)&&o.deadline&&o.deadline<today();
const priorityScore=t=>t.deadline&&t.deadline<today()?0:t.priority==='Высокий'?1:t.deadline===today()?2:t.priority==='Низкий'?4:3;
const tasks=()=>data.filter(x=>x.kind==='task'&&x.stage!=='Готово').sort((a,b)=>priorityScore(a)-priorityScore(b)||(a.deadline||'9999').localeCompare(b.deadline||'9999'));
const waiting=()=>register().filter(late);
const d=document.createElement('dialog');d.id='cxDialog';d.className='cx';
const panel=document.createElement('div');panel.className='cx';panel.id='cxHome';
const header=document.createElement('div');header.id='cxHead';header.className='cx';
const shade=document.createElement('button');shade.id='cxShade';shade.hidden=true;shade.setAttribute('aria-label','Закрыть меню');
function modal(t,b){d.innerHTML=spread('<h2>'+e(t)+'</h2>',btn('Закрыть','close'))+b;if(!d.open)d.showModal();d.scrollTop=0}
function install(){
 const css=document.createElement('link');css.rel='stylesheet';css.href='/ceh-v2.css?v=20261229';
 css.onload=()=>{
  const dashboard=$('[data-section="dashboard"]'),auth=$('#officeAuth');
  if(!dashboard||!auth)return;
  const previous=document.createElement('details');previous.id='cxOld';previous.innerHTML='<summary>Подробная сводка, источники и карта прежнего офиса</summary>';
  previous.append(...dashboard.childNodes);dashboard.append(panel,previous);
  for(const r of Object.keys(pages).filter(r=>r.startsWith('ceh'))){const node=document.createElement('section');node.hidden=true;node.className='page cx';node.dataset.section=r;$('.content').append(node)}
  const foot=$('.content>footer');if(foot){foot.textContent='АвтоСклад63 · ЦЕХ AI 2.0';$('.content').append(foot)}
  header.innerHTML='<div class="spread"><a class="logo2" href="#dashboard"><i>Ц</i>ЦЕХ AI <b>2.0</b></a><div class="nav2">'+Object.keys(titles).map(r=>link(r)).join('')+'</div><div class="flex">'+btn('Георгий','geo',true)+btn('Меню','menu')+'</div></div><div class="spread lowbar"><div class="flex">'+link('production')+link('warehouse')+link('contentFactory')+link('cehTasks')+btn('Поделиться','share')+'</div></div>';
  header.querySelector('.lowbar').append(auth);
  document.body.prepend(header);document.body.append(shade,d);document.body.classList.add('ceh');
  $('meta[name="theme-color"]')?.setAttribute('content','#0b211e');
  const sidebar=$('#sidebar');sidebar.insertAdjacentHTML('afterbegin','<button type="button" class="button" id="cxClose">Закрыть меню</button>');
  const close=()=>{sidebar.classList.remove('open');shade.hidden=true};
  $('#cxClose').onclick=shade.onclick=close;
  document.addEventListener('keydown',ev=>{if(ev.key==='Escape')close()});
  sidebar.addEventListener('click',ev=>{if(ev.target.closest('a'))close()});
  const addBar=(r,html)=>{const x=$('[data-section="'+r+'"]');if(x)x.insertAdjacentHTML('afterbegin','<div class="cx" style="background:#143933;border-radius:16px;padding:13px;margin-bottom:18px"><div class="flex">'+html+'</div></div>')};
  addBar('orders',link('cehDirect','Прямые заказы',true)+link('production')+link('warehouse'));
  addBar('production',link('cehDirect','Этапы прямых заказов')+link('orders')+link('warehouse'));
  addBar('agents',link('cehStaff')+ext(old+'#vk','ВК-агент')+link('contentFactory'));
  addBar('finance',btn('Сверка прямых заказов','ledger')+link('cehDocs'));
  addBar('analytics',link('cehAds')+link('cehMarketplace','Центр маркетплейсов',true)+link('cehDirect'));
  const geo=$('[data-section="orchestrator"]');
  if(geo){geo.querySelector('h1').textContent='Георгий';geo.querySelector('h2').textContent='Спросить Георгия';$('#orchestratorAnswer')?.setAttribute('aria-label','Ответ Георгия')}
  document.addEventListener('click',handle);
  window.addEventListener('hashchange',()=>{close();d.close();search='';filter='';draw()});
  orders=$('#persistentOrdersTable')?.officeOrdersSnapshot;financial=$('#businessPnl')?.officePnlSnapshot;
  document.addEventListener('office:orders-rendered',ev=>{orders=ev.detail;repaint()});
  document.addEventListener('office:pnl-rendered',ev=>{financial=ev.detail;repaint()});
  window.addEventListener('ms:production-inventory-ready',ev=>{inventory=ev.detail;repaint()});
  const observer=new MutationObserver(()=>{if(!$('#officeAuthLogin').hidden){generation++;ready=false;journalComplete=false;state='Войдите через Google';data=[];orders=inventory=financial=null;marketingView=null;marketingLoadedAt=0;marketplaceCards={};marketplaceCardsAt=0;marketplaceCardsBusy=false;marketplaceCardsNote='';clearSocialMarketingCache();d.close();draw()}else if(!$('#officeAuthLogout').hidden&&!ready)load()});
  observer.observe(auth,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
  draw();if($('#officeAuthLogin').hidden)load();else{state='Войдите через Google';draw()}
 };
 document.head.append(css)
}
async function load(){
 const seq=++generation;let list=[],after='',pagesRead=0;
 try{
  do{
   const r=await fetch('/api/ceh/records'+(after?'?after='+encodeURIComponent(after):''),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(18000)});
   if(!r.ok)throw Error([401,403].includes(r.status)?'Нужен вход владельца через Google':'Журнал временно недоступен');
   const a=await r.json();if(!Array.isArray(a.items))throw Error('Нет подтверждения от журнала');list.push(...a.items);after=a.after;pagesRead++
  }while(after&&seq===generation&&pagesRead<5);
  if(seq!==generation)return;data=list.sort((a,b)=>b.created.localeCompare(a.created));ready=true;journalComplete=!after;state=journalComplete?'Журнал подключён':'Показано до 1000 записей; сводка журнала неполная'
 }catch(err){if(seq!==generation)return;ready=false;journalComplete=false;data=[];state=err.message.includes('Google')?err.message:'Не удалось загрузить журнал'}
 draw()
}
function status(){return '<div class="spread subtitle"><p>'+e(state)+'</p>'+btn('Обновить журнал','reload')+'</div>'}
function snapshot(){
 const rows=orders?.data?.orders,full=orders?.data?.coverageDiagnostics?.complete===true;
 const queue=Array.isArray(rows)?rows.filter(o=>['active','review'].includes(o.queue_bucket)):null;
 const need=queue?.filter(o=>o.queue_bucket==='review').length;
 const low=inventory?.lowMeterRows,stock=Number.isSafeInteger(low)&&low>=0;
 const pnl=financial?.pnl,financeEvidence=financialAnalysis(financial),valid=financeEvidence.profitVerified;
 const profit=financeEvidence.profitKopecks;
 return {queue,need,full,low,stock,pnl,valid,profit,financeEvidence}
}
function issues(){
 const {queue,need,full,low,stock,valid}=snapshot();
 const list=[];
 for(const x of waiting())list.push(line('Просрочен заказ · '+x.product,btn('Открыть','edit:'+x.id,true),x.customer+' · срок '+nice(x.deadline)));
 const appendTask=t=>list.push(line((priorityScore(t)===0?'Просрочено':t.priority||'Обычный')+' · '+t.product,btn('Задача','edit:'+t.id,priorityScore(t)<3),[t.person,nice(t.deadline)].filter(Boolean).join(' · ')));for(const t of tasks().filter(t=>priorityScore(t)<3))appendTask(t);
 if(!queue||!full||need)list.push(line('Очередь заказов',link('orders','Проверить',true),!queue?'Сохранённая очередь не загружена.':(need+' требуют уточнения. '+(!full?'Охват неполный.':''))));
 if(!stock||low>0||!inventory?.complete)list.push(line('Запас материалов',link('warehouse/low','Открыть склад'),stock?low+' строк с остатком ниже 40 м. '+(!inventory.complete?'Выборка неполная.':''):'Для проверки порога 40 м загрузите остатки.'));
 if(!valid)list.push(line('Финансовая сверка',link('finance','Сверить'),'Итог за выбранный период пока не подтверждён.'));
 for(const t of tasks().filter(t=>priorityScore(t)>=3))appendTask(t);
 return list
}
function chart(){
 const points=[],a=register().filter(o=>o.stage!=='Отменён');
 for(let i=chartDays-1;i>=0;i--){const date=new Date(Date.parse(today())-i*86400000).toISOString().slice(0,10);points.push([date,a.filter(o=>o.created===date).length])}
 const max=Math.max(1,...points.map(x=>x[1]));
 return box('Прямые обращения · журнал',spread('<p>По дате создания · без отмен</p>',buttons(...[7,14,30].map(x=>btn(x+' дн.','chart:'+x,x===chartDays))))+(ready?'<div class="amount">'+sum(points,x=>x[1])+'</div><div class="plot">'+points.map(([day,n])=>'<i class="'+(n?'':'empty')+'" style="height:'+(n?n/max*100:2)+'%" title="'+nice(day)+' · '+n+'"></i>').join('')+'</div>'+spread('<small>'+nice(points[0][0])+'</small>','<small>Сегодня</small>'):'<p>'+e(state)+'</p>')+buttons(link('cehSales','Открыть продажи'),btn('Новая заявка','new:order',true)))
}
function home(){
 const {queue,full,need,stock,low,pnl,valid,profit,financeEvidence}=snapshot(),known=Number.isSafeInteger(profit);
 const daily=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Samara',weekday:'long',day:'numeric',month:'long'}).format(new Date());
 const alerts=issues(),month=pnl?.month||$('#ceoMonth')?.value||'Выбранный месяц';
 const detail=ready?'Прямые заказы в работе — '+register().filter(active).length+'. Просрочено — '+waiting().length+'.':state+'.';
 const income='<section class="panel2 green">'+spread('<b>'+(valid?'Чистая прибыль':'Расчётная прибыль')+'</b>','<small>'+e(month)+'</small>')+'<div class="amount">'+rub(profit)+'</div><p>'+(valid?'Сверка завершена':known?'Предварительно · сверка не завершена':Number.isSafeInteger(financeEvidence.knownContributionKopecks)?'Известный вклад '+rub(financeEvidence.knownContributionKopecks)+' · '+financeEvidence.knownCount+' из 3 площадок, до общих расходов и АУСН':'Нужны данные финансовой сводки')+'</p>'+(known?meter(profit/500000)+'<small>Цель 500 000 ₽ · '+Math.round(profit/500000)+'%</small>':'')+buttons(link('finance'),btn('Период','period'))+'</section>';
 const channelRows=channelEvidence(financial,month);
 const channelPanel=box('Финансы по площадкам · '+month,(channelRows.length?channelRows.map(c=>line(c.name,'<strong>'+rub(c.value)+'</strong>',c.note)).join(''):'<p>Загружаем финансовые источники выбранного месяца…</p>')+'<p>Суммы разных типов не складываются. Чистая прибыль показывается только после общей сверки.</p>'+buttons(link('finance','Детальная сверка'),btn('Период','period')));
 const summary='<section class="panel2 main2"><small>АвтоСклад63 · '+e(daily)+'</small><h1>'+(ready?'Добрый день, Антон':'Рабочий кабинет')+'</h1><p>'+e(detail)+'</p>'+buttons(btn('Сводка Георгия','geo',true),btn('Утро руководителя','morning'),link('cehMarketplace','Центр маркетплейсов',true),link('cehMap'))+'<div class="line">'+link('cehSales','Заявки')+link('orders')+link('production','Цех')+link('warehouse')+link('finance')+'</div></section>';
 return '<div class="grid hero">'+summary+income+'</div>'+channelPanel+'<div class="grid four">'+tile('orders','Маркетплейсы и каналы',queue?.length??'—',queue?(full&&!orders?.data?.operationalQueueTruncated?'Оперативная выборка · не все продажи':'Оперативная выборка неполная'):'Очередь не загружена','teal')+tile('cehDirect','Прямые заказы',ready?register().filter(active).length:'—','Только новый журнал, не все каналы','blue')+tile('warehouse/low','Материалы ниже 40 м',stock?low:'—',stock?(inventory.complete?'Строк ниже порога':'Неполная выборка'):'Открыть остатки','pink')+tile('orders','Требуют уточнения',need??'—','В загруженной очереди')+'</div>'+pair(chart(),box('Решите сегодня',alerts.slice(0,4).join('')||'<p>По загруженным данным замечаний нет.</p>'))+departmentOverview()+buttons(link('cehTasks','Все задачи и проверки'),link('agents'),link('connections'),btn('Обновить журнал','reload'))
}
const mapItems=[
 ['cehAds','Расходы на рекламу','Обращения','Конверсия','Контент-завод'],
 ['cehSales','Принять заявку','Уточнить товар','Назначить срок','Оформить заказ'],
 ['cehPeople','Найти клиента','История заказов','Суммы и оплаты','Повторное обращение'],
 ['orders','Очередь каналов','Проверить склад','Раскрой и пошив','Отгрузка'],
 ['cehStaff','Ответственные','Загрузка','Сроки','Сдельный расчёт'],
 ['cehDocs','Предложение','Договор','Счёт','Накладная'],
 ['finance','Сверка каналов','Себестоимость','Налог','Итог периода'],
 ['analytics','Продажи по SKU','Возвраты','Расходы','План рекламы']
];
function departmentOverview(){
 const items=ready?register():[], accepted=items.filter(x=>!['Заявка','Отменён'].includes(x.stage)), people=ready?new Set(items.map(x=>x.customer).filter(Boolean)).size:'—', docs=ready?items.filter(activeDoc).length:'—';
 const {queue,need,valid,profit}=snapshot();
 const cards=[
  ['cehAds','Маркетинг','Прямые кампании','Расходы и обращения'],
  ['cehSales','Продажи',ready?items.filter(x=>x.stage==='Заявка').length:'—','Новые записи в журнале'],
  ['cehPeople','Клиенты',people,'Клиенты в новом журнале'],
  ['orders','Заказы',queue?.length??'—','Загруженная очередь площадок'],
  ['cehStaff','Сотрудники',ready?new Set(accepted.map(x=>x.person).filter(Boolean)).size:'—','Исполнители в прямом журнале'],
  ['cehDocs','Документы',docs,'Заказы для подготовки документов'],
  ['finance','Финансы',rub(profit),valid?'Сверено':'Итог пока не подтверждён'],
  ['analytics','Аналитика',need??'—','Заказы для уточнения']
 ];
 return box('Рабочие отделы','<div class="grid four">'+cards.map(([r,t,n,h])=>tile(r,t,n,h)).join('')+'</div>'+buttons(link('production','Производство'),link('warehouse','Склад'),link('contentFactory','Контент-завод'),ext(customerPath,'Клиентский сценарий')));
}
function map(){return '<div class="map2">'+mapItems.map(([r,...a],i)=>'<a class="tile" href="#'+r+'" style="--tone:'+['#ffa966','#ff938c','#c199ff','#6bdebb','#f797c5','#cfdae4','#e5d16e','#91cfff'][i]+'"><b>'+titles[r]+'</b>'+a.map(t=>'<small>'+t+'</small>').join('')+'</a>').join('')+'<button class="phone2 green" data-do="geo"><strong>Георгий</strong>Сводка и решения</button></div>'+buttons(link('production'),link('warehouse'),link('agents'),link('contentFactory'),link('connections'))}
const empty=t=>'<p>'+e(ready?t:state)+'</p>';
const directNote='<p>Заявки и продажи вне маркетплейсов. Записи этого журнала не изменяют МойСклад и финансовые отчёты каналов.</p>';
function orderLine(x){
 return '<div class="entry2">'+spread('<h3>'+e(x.product)+' · '+x.count+' шт.</h3>','<b class="'+(late(x)?'warn':'ok')+'">'+e(x.stage)+'</b>')+'<p>'+e([x.customer,x.channel,x.person,nice(x.deadline)].filter(Boolean).join(' · '))+'</p>'+meter((stages.indexOf(x.stage)+1)*12.5)+spread('<small>'+rub(total(x))+' · оплачено '+rub(x.paid)+'</small>',buttons(btn('Карточка','edit:'+x.id,true),btn('Документы','doc:'+x.id)))+'</div>'
}
function filtered(){return register().filter(x=>(!filter||x.stage===filter)&&[x.customer,x.product,x.channel,x.person].join(' ').toLowerCase().includes(search.toLowerCase()))}
function orderList(){return filtered().map(orderLine).join('')||empty('Нет подходящих записей.')}
function sales(){return directNote+buttons(btn('Новая заявка','new:order',true),link('orders','Заказы каналов'),link('production'),link('warehouse'))+'<br><section class="panel2"><div class="formgrid"><label>Поиск<input id="cxSearch" placeholder="Клиент, товар или канал" value="'+e(search)+'"></label><label>Этап<select id="cxStep"><option value="">Все этапы</option>'+stages.map(s=>'<option '+(s===filter?'selected':'')+'>'+s+'</option>').join('')+'</select></label></div><div id="cxList">'+orderList()+'</div></section>'}
function customers(){return box('История прямых заказов',buttons(btn('Добавить заявку','new:order',true))+([...group('customer',register())].map(([n,rows])=>{
 const activeRows=rows.filter(x=>!['Заявка','Отменён'].includes(x.stage));
 return '<details class="entry2"><summary>'+e(n)+' · '+rows.length+' зап. · '+rub(journalComplete?sum(activeRows,total):null)+' по принятым заказам</summary>'+buttons(btn('Повторная заявка','repeat:'+rows[0].id),btn('Черновик сообщения','message:'+rows[0].id))+rows.map(orderLine).join('')+'</details>'
 }).join('')||empty('Клиенты появятся после создания первой заявки.')))}
function staff(){
 const list=[...group('person',register().filter(x=>x.stage!=='Отменён'))].map(([n,rows])=>{
 const done=rows.filter(x=>x.stage==='Отгружен'),open=rows.filter(active),withRate=done.filter(x=>Number.isSafeInteger(x.rate)&&x.rate>0),missingRate=done.length-withRate.length;
 return '<details class="entry2"><summary>'+e(n||'Не назначено')+' · в работе '+open.length+' · просрочено '+open.filter(late).length+'</summary>'+line('По ставкам за отгруженные комплекты',rub(withRate.length?sum(withRate,x=>x.rate*x.count):null),'Все даты · без начисления зарплаты. Без ставки: '+missingRate+' заказов; итог неполный.')+rows.map(orderLine).join('')+'</details>'
 }).join('');
 return pair(box('Распределение прямых заказов',list||empty('В карточке заказа укажите исполнителя и ставку.')),box('Команда',buttons(link('agents','Сотрудники и ИИ-агенты',true),link('cehTasks'),link('departments'),link('workflow'),link('connections'))))
}

// Advertising sources remain separate from the manual order journal and from P&L.
let marketingMonth=today().slice(0,7),marketingLoading=false,marketingView=null,marketingLoadedAt=0,marketingError='';
const marketingCount=n=>Number.isSafeInteger(n)&&n>=0?n.toLocaleString('ru-RU'):'—';
const marketingRate=(a,b)=>Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&b>0?(a/b*100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' %':'—';
const marketingUnit=(a,b)=>Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&b>0?rub(Math.round(a/b)):'—';
const marketingState=s=>({CAMPAIGN_STATE_RUNNING:'Активна',CAMPAIGN_STATE_ACTIVE:'Активна',CAMPAIGN_STATE_INACTIVE:'Остановлена',CAMPAIGN_STATE_FINISHED:'Завершена',CAMPAIGN_STATE_ARCHIVED:'В архиве',CAMPAIGN_STATE_PLANNED:'Запланирована',CAMPAIGN_STATE_DRAFT:'Черновик'})[s]||s||'Статус неизвестен';
function marketRows(source,key){
 const t=source?.totals||{},conv=key==='direct'?t.conversions:t.orders;
 const cost=t.expenseKopecks;
 const fields=[['Показы',marketingCount(t.impressions)],['Клики',marketingCount(t.clicks)],['CTR',marketingRate(t.clicks,t.impressions)],[key==='direct'?'Конверсии по целям':'Рекламные заказы',marketingCount(conv)],['Конверсия из клика',marketingRate(conv,t.clicks)],['Средняя цена клика',marketingUnit(cost,t.clicks)],[key==='direct'?'Цена конверсии':'Цена рекламного заказа',marketingUnit(cost,conv)]];
 if(key!=='direct')fields.push(['Сумма рекламных заказов',rub(t.orderValueKopecks)],['ДРР по статистике',marketingRate(cost,t.orderValueKopecks)]);
 return fields.map(([label,val])=>line(label,'<strong>'+e(val)+'</strong>')).join('');
}
function marketingSource(name,key,source){
 const unavailable=!source||source.status==='unavailable';
 const subtitle=key==='direct'?'Снимок кабинета · отдельный API Директа пока не подключён':key==='wb'?'WB Promotion API · история списаний и статистика кампаний':'Ozon Performance API · расход по moneySpent, статистика оплаты за клик';
 let label=key==='wb'?'Списания за рекламу':key==='ozon'?'Расход в Performance API':'Расход в Директе';
 const campaigns=(source?.campaigns||[]).map(c=>line(c.name||('Кампания '+c.id),'<strong>'+rub(c.expenseKopecks??c.historyExpenseKopecks)+'</strong>',[marketingState(c.state),'№ '+c.id,marketingCount(c.impressions)+' показов',marketingCount(c.clicks)+' кликов',(key==='direct'?marketingCount(c.conversions)+' конверсий':marketingCount(c.orders)+' заказов')].join(' · '))).join('');
 const scope=key==='direct'?(source?.observedAt?'Сверено '+new Date(source.observedAt).toLocaleString('ru-RU',{timeZone:'Europe/Samara'})+' · '+source.dateFrom+' — '+source.dateTo:'Нет сохранённого снимка на выбранный период'):key==='wb'&&source?.statsCoverage?'Статистика: '+source.statsCoverage.requested+' из '+source.statsCoverage.eligible+' подходящих кампаний; строк по '+(source.statsCoverage.reported??'Н/Д')+' кампаниям.':'';
 return box(name,'<p>'+e(subtitle)+'</p>'+line(label,'<strong>'+rub(source?.expenseKopecks)+'</strong>',key==='ozon'?'Не вычитать повторно из финансовых начислений':key==='wb'?'Списания отдельно от показателей атрибуции':'Сумма из таблицы Директа; конверсия не равна продаже')+(source?.campaignCount!==undefined&&source.campaignCount!==null?line('Кампании всего',marketingCount(source.campaignCount)):'')+(source?.active!==undefined&&source.active!==null?line('Активно',marketingCount(source.active)):'')+(source?.paused!==undefined&&source.paused!==null?line('На паузе',marketingCount(source.paused)):'')+marketRows(source,key)+(scope?'<p>'+e(scope)+'</p>':'')+(unavailable?'<p class="warn">Источник пока недоступен: '+e(source?.reason||'данные не загружены')+'. Отсутствие данных не равно нулю.</p>':source?.status==='partial'?'<p class="warn">Получена неполная статистика. Неизвестные показатели не заменяются нулями.</p>':'')+(campaigns?'<details><summary>Кампании и показатели</summary>'+campaigns+'</details>':'')+buttons(ext(key==='direct'?'https://direct.yandex.ru/':key==='wb'?'https://cmp.wildberries.ru/':'https://seller.ozon.ru/app/promotion-info','В рекламный кабинет')));
}
function marketingLiveContent(){
 const v=marketingView?.month===marketingMonth?marketingView:null;
 return '<div class="spread"><h2>Реальное продвижение · '+e(marketingMonth)+'</h2>'+buttons(btn(marketingLoading?'Загружаем…':'Обновить статистику','marketing-refresh',true))+'</div><label>Месяц <input id="cehMarketingMonth" type="month" max="'+e(today().slice(0,7))+'" value="'+e(marketingMonth)+'"></label><p>'+(v?e(v.dateFrom+' — '+v.dateTo+(v.closed?' · закрытый месяц':' · текущий месяц, показатели могут меняться')+' · проверка '+new Date(v.checkedAt).toLocaleString('ru-RU',{timeZone:'Europe/Samara'})):marketingLoading?'Получаем данные непосредственно из источников…':e(marketingError||'Данные загружаются при открытии раздела.'))+'</p>'+ (marketingError?'<p class="warn">'+e(marketingError)+'</p>':'')+'<div class="grid two">'+marketingSource('Wildberries','wb',v?.wb)+marketingSource('Ozon','ozon',v?.ozon)+marketingSource('Яндекс.Директ','direct',v?.direct)+box('Как читать результат','<p>Расходы и рекламные заказы по данным площадок. Заказы WB/Ozon не являются выкупами, цели Директа не являются оплаченными продажами. ДРР рассчитывается только по сопоставимой статистике, расходы не суммируются повторно.</p>'+buttons(link('finance','Финансовая сверка'),link('analytics','Аналитика магазина'),link('contentFactory','Контент-завод')) )+'</div>';
}
function updateMarketingView(){const root=$('#cehMarketingLive');if(root){root.innerHTML=marketingLiveContent();const input=$('#cehMarketingMonth');if(input)input.onchange=()=>{if(input.value&&input.value!==marketingMonth){marketingMonth=input.value;marketingLoadedAt=0;marketingError='';updateMarketingView();void loadMarketing()}}}}
async function loadMarketing(force=false){
 if(!['cehAds','cehMarketplace'].includes(route())||(!ready&&$('#officeAuthLogout')?.hidden!==false)||marketingLoading||(!force&&marketingLoadedAt&&Date.now()-marketingLoadedAt<300000))return;
 const month=marketingMonth,requestGeneration=generation;marketingLoading=true;marketingError='';updateMarketingView();updateMarketplaceView();
 try{const r=await fetch('/api/marketing/summary?month='+encodeURIComponent(month),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(40000)});const data=await r.json();if(!r.ok||data.code!=='marketing_summary'||data.month!==month||data.readOnly!==true)throw Error(data.code||'source_unavailable');if(month===marketingMonth&&requestGeneration===generation&&$('#officeAuthLogout')?.hidden===false){marketingView=data;marketingLoadedAt=Date.now()}}
 catch(err){if(month===marketingMonth&&requestGeneration===generation){marketingError='Не удалось обновить данные источников. '+(err.message==='owner_access_unavailable'?'База офиса временно недоступна.':'Повторите позже.');marketingLoadedAt=Date.now()}}
 finally{marketingLoading=false;if(['cehAds','cehMarketplace'].includes(route())){updateMarketingView();updateMarketplaceView();if(month!==marketingMonth)void loadMarketing()}}
}

let marketplaceCards={},marketplaceCardsAt=0,marketplaceCardsBusy=false,marketplaceCardsNote='',marketplaceFilter='all',marketplaceModule='all';
const marketplaceOwner=()=>$('#officeAuthLogout')?.hidden===false;
function marketplaceContent(){
 if(!marketplaceOwner())return '<section class="panel2"><h2>Закрытый центр маркетплейсов</h2><p>Войдите в кабинет владельца. Финансовые данные не показаны.</p></section>';
 const v=marketingView?.month===marketingMonth?marketingView:null;
 const evidence=financial?.interim?.marketplaceEvidence||{};
 const model=buildMarketplaceCenter({marketing:v,finance:evidence,cards:marketplaceCards,inventory});
 const opt=(val,title,chosen)=>'<option value="'+e(val)+'"'+(val===chosen?' selected':'')+'>'+e(title)+'</option>';
 return '<section class="panel2"><h2>Центр управления Ozon и Wildberries</h2><p>8 навыков · 4 направления · только чтение. Расчёты выполняются на уже полученных данных без новых фоновых задач. Рекомендации не меняют цены, рекламу, карточки или склад.</p>'+
 '<div class="buttons"><label>Реклама <input type="month" id="cehCenterMonth" max="'+e(today().slice(0,7))+'" value="'+e(marketingMonth)+'"></label>'+btn(marketingLoading?'Загрузка…':'Обновить рекламу','marketing-refresh',true)+btn(marketplaceCardsBusy?'Загрузка карточек…':'Обновить карточки и цены','marketplace-cards',true)+link('finance','Период финансов и сверка')+link('warehouse','Остатки')+'</div>'+
 '<p>Период рекламы: '+e(model.marketingPeriod||'ожидаем источник')+' · финансы: '+e(financial?.pnl?.month||'ожидаем источник')+'. Периоды не смешиваются.</p>'+
 (marketingError?'<p class="warn">'+e(marketingError)+'</p>':'')+(marketplaceCardsNote?'<p>'+e(marketplaceCardsNote)+'</p>':'')+
 (model.inventory?'<p>МойСклад: '+e(model.inventory.low)+' строк материалов ниже 40 м'+(model.inventory.complete?'':' · выборка неполная')+'. Это не остаток готовых товаров по складам маркетплейсов.</p>':'<p>Остатки материалов пока не подтверждены.</p>')+
 '<div class="buttons"><label>Площадка <select id="cehMarketFilter">'+opt('all','Все',marketplaceFilter)+opt('ozon','Ozon',marketplaceFilter)+opt('wb','Wildberries',marketplaceFilter)+'</select></label><label>Раздел <select id="cehMarketModule">'+opt('all','Все навыки',marketplaceModule)+opt('ads','Реклама',marketplaceModule)+opt('price','Цены и акции',marketplaceModule)+opt('seo','SEO',marketplaceModule)+opt('supply','Поставки',marketplaceModule)+'</select></label></div><p>Для полного прогноза нужны подтверждённые дни наличия, остатки, товары в пути и условия каждой площадки. Недостающие цифры не заменяются нулём.</p></section>'+renderMarketplaceCenter(model,{market:marketplaceFilter,module:marketplaceModule});
}
function marketplace(){return '<div id="cehMarketplaceRoot">'+marketplaceContent()+'</div>'}
function updateMarketplaceView(){
 const root=$('#cehMarketplaceRoot');if(!root)return;root.innerHTML=marketplaceContent();
 const m=$('#cehCenterMonth');if(m)m.onchange=()=>{if(m.value&&m.value!==marketingMonth){marketingMonth=m.value;marketingLoadedAt=0;marketingError='';updateMarketplaceView();void loadMarketing()}};
 const f=$('#cehMarketFilter');if(f)f.onchange=()=>{marketplaceFilter=f.value;updateMarketplaceView()};
 const n=$('#cehMarketModule');if(n)n.onchange=()=>{marketplaceModule=n.value;updateMarketplaceView()};
}
async function loadMarketplaceCards(){
 if(route()!=='cehMarketplace'||!marketplaceOwner()||marketplaceCardsBusy)return;
 if(marketplaceCardsAt&&Date.now()-marketplaceCardsAt<1800000){marketplaceCardsNote='Карточки проверялись менее 30 минут назад; повторный запрос не нужен.';updateMarketplaceView();return}
 const seq=generation;const fm=financial?.pnl?.month;
 const month=/^20\d{2}-(0[1-9]|1[0-2])$/.test(fm||'')?fm:marketingMonth;
 marketplaceCardsBusy=true;marketplaceCardsNote='Проверяем карточки и цены через официальные API, без изменений магазина…';updateMarketplaceView();
 const paths=[['ozon','/api/finance/ozon-accrual-sku-cards?month='+encodeURIComponent(month)+'&all=1&include=price'],['wb','/api/finance/wb-content-cards?include=price']];
 const next={},notes=[];
 try{for(const [market,path] of paths){
 if(seq!==generation||!marketplaceOwner())return;
 try{const r=await fetch(path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(32000)});if(!r.ok)throw Error();const d=marketCardEvidence(market,await r.json(),new Date().toISOString());if(!d.source)throw Error();next[market]=d;notes.push(market+': '+d.items.length+' карточек; '+d.items.filter(x=>x.priceKopecks>0).length+' цен'+({price_scope_not_configured:' (нет подходящего действующего ключа цен)',scope_rejected:' (API цен отклонил доступ)',rate_limited:' (лимит API цен)',payment_required:' (API цен требует оплату; не подключено)',no_verified_prices:' (формат/валюта не подтверждены)',no_exact_product_ids:' (нет точных ID)',upstream_unavailable:' (API цен недоступен)'}[d.livePriceStatus]||''));}catch{notes.push(market+': карточки недоступны; не считаем это пустым каталогом')}
 }
 if(seq===generation&&marketplaceOwner()){marketplaceCards=next;marketplaceCardsAt=Date.now();marketplaceCardsNote=notes.join(' · ')}
 }finally{marketplaceCardsBusy=false;updateMarketplaceView()}
}
function marketing(){
 const ads=data.filter(x=>x.kind==='ad'),ord=register();
 const channels=new Set([...ord,...ads].map(x=>x.channel));
 const rows=[...channels].map(c=>{
  const spent=sum(ads.filter(x=>x.channel===c),x=>x.unit),leads=ord.filter(x=>x.channel===c),wins=leads.filter(x=>x.stage==='Отгружен').length;
  return line(c||'Канал не указан',rub(spent),'Заявок за всё время '+leads.length+' · отгружено '+wins+' · стоимость отгрузки '+(wins?rub(Math.round(spent/wins)):'не рассчитана'))
 }).join('');
 return '<section class="panel2" id="cehMarketingLive">'+marketingLiveContent()+'</section><section id="cxSocialMarketing" class="panel2"></section>'+pair(box('Прямые каналы · ручной журнал',buttons(btn('Учесть рекламу','new:ad',true),link('cehSales'))+(rows||empty('Добавьте расходы и укажите канал в заявке.'))+ads.map(a=>line(a.product,btn(rub(a.unit),'edit:'+a.id),a.channel+' · '+nice(a.created))).join('')),box('Продвижение',buttons(link('contentFactory','Контент-завод',true),link('studio'),link('analytics','Аналитика и ставки'),ext(old+'#vk','ВК-агент'),ext('https://autosklad63-instagram.cpsautoru.workers.dev/panel','Instagram'))))
}
function renderCustom(r){
 const views={cehMap:map,cehSales:sales,cehDirect:sales,cehPeople:customers,cehStaff:staff,cehAds:marketing,cehMarketplace:marketplace,
 cehDocs:()=>box('Документы по прямым заказам','<p>Черновики для проверки и печати. Заполните реквизиты сторон перед использованием.</p>'+buttons(btn('Новый заказ','new:order',true))+(register().filter(activeDoc).map(x=>line(x.customer,btn('Подготовить','doc:'+x.id,true),x.product+' · '+nice(x.created))).join('')||empty('Нет заказов.'))),
 cehTasks:()=>box('Приоритеты и поручения',buttons(btn('Добавить задачу','new:task',true))+issues().join('')+data.filter(x=>x.kind==='task'&&x.stage==='Готово').map(x=>line('Выполнено · '+x.product,btn('Открыть','edit:'+x.id))).join(''))};
 return spread('<h1>'+e(pages[r])+'</h1>',link('dashboard'))+status()+views[r]()
}
const activeDoc=x=>x.stage!=='Отменён';
function repaint(){panel.innerHTML=home();if(route()==='cehTasks')draw();if(route()==='cehMarketplace')updateMarketplaceView()}
function draw(){
 const r=route(),custom=r.startsWith('ceh')&&Object.hasOwn(pages,r),homePage=['overview','dashboard'].includes(r);
 for(const x of document.querySelectorAll('.content>.page[data-section^="ceh"]')){x.hidden=x.dataset.section!==r;if(!x.hidden)x.innerHTML=renderCustom(r);else x.replaceChildren()}
 if(custom)document.querySelectorAll('.content>.page:not([data-section^="ceh"])').forEach(x=>x.hidden=true);
 if(homePage)$('[data-section="dashboard"]').hidden=false;
 panel.innerHTML=home();
 const section=({cehDirect:'orders',overview:'dashboard',production:'orders',warehouse:'orders',ozonFinance:'finance',wbFinance:'finance',ozonProfit:'finance',yandexFinance:'finance',agents:'cehStaff',studio:'cehAds',contentFactory:'cehAds'})[r]||r;
 for(const a of header.querySelectorAll('.nav2 a')){
  if(a.hash==='#'+section){a.setAttribute('aria-current','page');const bar=a.parentElement;bar.scrollLeft+=a.getBoundingClientRect().left-bar.getBoundingClientRect().left-bar.clientWidth/2+a.clientWidth/2}
  else a.removeAttribute('aria-current')
 }
 document.title=(pages[r]||links[r]||'Обзор')+' · ЦЕХ AI 2.0';
 if(r==='cehAds'){updateMarketingView();void loadMarketing();if(ready&&$('#cxSocialMarketing'))mountSocialMarketing($('#cxSocialMarketing'))}
 if(r==='cehMarketplace'){updateMarketplaceView();void loadMarketing()}
 const q=$('#cxSearch'),s=$('#cxStep');if(q&&s){q.oninput=s.onchange=()=>{search=q.value;filter=s.value;$('#cxList').innerHTML=orderList()}}
}
const field=(name,title,value='',type='text',extra='')=>'<label>'+title+'<input name="'+name+'" type="'+type+'" value="'+e(value)+'" maxlength="180" '+extra+'></label>';
function edit(x){
 if(!ready){modal('Доступ к журналу','<p>'+e(state)+'</p>'+buttons(btn('Повторить','reload',true)));return}
 const is=x.kind==='order',ad=x.kind==='ad',steps=is?stages:['Открыто','Готово'];
 const num=(k,n,v)=>field(k,n,v/100,'number','min="0" max="1000000000" step="0.01" required');
 const html='<form id="cxForm"><div class="formgrid">'+(is?field('customer','Клиент или код',x.customer,'text','required'):'')+field('product',is?'Товар и комплектация':ad?'Кампания':'Задача',x.product,'text','required')+(!ad?field('person','Ответственный',x.person)+field('deadline','Срок',x.deadline,'date')+'<label>Этап<select name="stage">'+steps.map(s=>'<option '+(s===x.stage?'selected':'')+'>'+s+'</option>').join('')+'</select></label>':'')+(is||ad?field('channel','Канал',x.channel,'text',ad?'required':'')+num('unit',ad?'Расход, ₽':'Цена за штуку, ₽',x.unit):'')+(!is&&!ad?'<label>Приоритет<select name="priority">'+['Высокий','Обычный','Низкий'].map(t=>'<option '+(t===(x.priority||'Обычный')?'selected':'')+'>'+t+'</option>').join('')+'</select></label>':'')+(is?field('count','Количество',x.count,'number','required min="1" max="10000"')+num('paid','Получено, ₽',x.paid)+num('rate','Ставка за комплект, ₽',x.rate):'')+'<label class="full">Заметка<textarea name="note" maxlength="1200" rows="3">'+e(x.note)+'</textarea></label></div><p>Запись в закрытый журнал ЦЕХ AI. Без отправки сообщений, списаний и изменения отчётов.</p><p class="warn" role="status"></p><div class="buttons"><button class="hot" type="submit">Сохранить</button>'+(is&&x.rev?btn('Документы','doc:'+x.id):'')+'</div></form>';
 modal(is?'Прямой заказ':ad?'Затраты на рекламу':'Задача',html);
 const form=$('#cxForm');form.onsubmit=async ev=>{
  ev.preventDefault();const v={...x,...Object.fromEntries(new FormData(form))},msg=form.querySelector('[role=status]'),submit=form.querySelector('[type=submit]');
  for(const k of ['paid','unit','rate'])if(typeof v[k]==='string')v[k]=Math.round(Number(v[k])*100);
  v.count=Number(v.count);for(const k of ['channel','product','customer','person'])v[k]=v[k].trim();
  if(!v.product||(is&&!v.customer)||v.paid>total(v)){msg.textContent='Проверьте поля и сумму оплаты. Оплата не может превышать стоимость заказа.';return}
  submit.disabled=true;msg.textContent='Сохраняем…';
  try{
   const r=await fetch('/api/ceh/records',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Ceh-Action':'save'},body:JSON.stringify(v),signal:AbortSignal.timeout(18000)});
   if(!r.ok){msg.textContent=r.status===409?'Запись уже менялась. Закройте карточку и обновите журнал.':r.status===401?'Войдите повторно.':'Сохранение не подтверждено. Проверьте поля и доступ.';return}
   const {item}=await r.json();if(item?.id!==v.id||item.rev!==v.rev+1)throw Error();
   if(!ready)return;generation++;data=[item,...data.filter(y=>y.id!==item.id)];search=filter='';if(form.isConnected)d.close();draw()
  }catch{msg.textContent='Сохранение не подтверждено. Сначала обновите журнал.'}finally{submit.disabled=false}
 }
}
const fresh=kind=>({kind,id:crypto.randomUUID(),rev:0,customer:'',channel:'',product:'',person:'',note:'',stage:kind==='order'?'Заявка':'Открыто',deadline:'',created:today(),unit:0,paid:0,rate:0,count:1,...(kind==='task'?{priority:'Обычный'}:{})});
function documentFor(x){
 const types=['Коммерческое предложение','Договор поставки','Счёт','Накладная'];
 modal('Документы',buttons(...types.map((t,i)=>btn(t,'paper:'+i)))+'<div id="cxPaper" class="sheet2"></div><p>Можно отредактировать текст перед печатью. Правки остаются в этом окне.</p>'+buttons(btn('Печать или PDF','print',true)));
 const paper=$('#cxPaper');paper.contentEditable='plaintext-only';
 const fill=i=>{paper.innerText=[types[i]+' · '+x.id.slice(0,8).toUpperCase()+' · '+nice(today()),'','Поставщик ____________________','Заказчик — '+x.customer,'',['Предлагаем изготовить следующую продукцию.','Поставщик обязуется изготовить и передать продукцию, заказчик — принять и оплатить её.','Основание — заказ от '+nice(x.created),'Передача продукции по заказу от '+nice(x.created)][i],x.product+' · '+x.count+' шт. × '+rub(x.unit),'Итого '+rub(total(x)),i===2?'К оплате '+rub(total(x)-x.paid):'Срок — '+nice(x.deadline),'',i===3?'Передал __________  Получил __________':'Реквизиты, условия и подписи _____________________','','Черновик · проверить реквизиты и условия'].join('\n')};
 d.querySelectorAll('[data-do^="paper:"]').forEach((b,i)=>b.onclick=()=>fill(i));fill(0)
}
function geo(){
 const {need,low,profit,valid}=snapshot();
 modal('Георгий · Сводка','<p>По данным, загруженным в офис. Информация обновляется при чтении источников.</p>'+line('Прибыль',rub(profit),valid?'Подтверждено':'Финальная сверка не завершена')+line('Уточнить заказы',need??'—')+line('Материалы ниже 40 м',low??'—')+line('Прямые заказы с просрочкой',ready?waiting().length:'—')+issues().slice(0,3).join('')+buttons(btn('Спросить о WB и Ozon','ask',true),link('cehTasks','Все проверки')))
}
function morning(){
 const {queue,need,full,low,stock,profit,valid,pnl}=snapshot();
 const accepted=ready?register().filter(x=>!['Заявка','Отменён'].includes(x.stage)):[];
 const latest=ready?register().slice(0,4).map(x=>line(x.product,e(nice(x.created)),x.stage+' · '+x.channel)).join(''):'';
 modal('Утро руководителя · '+nice(today()),'<p>Фактическая сводка загруженных источников. Не подменяет банковскую выписку.</p>'+line('Прямой журнал: получено за всё время',rub(ready&&journalComplete?sum(accepted,x=>x.paid):null),'Только записи нового журнала; не поступления за сегодня')+line('Неоплаченная сумма прямых заказов',rub(ready&&journalComplete?sum(accepted,x=>total(x)-x.paid):null),'Только новый журнал')+line('Очередь площадок',queue?.length??'—',full?'Загруженный полный охват':'Охват неполный')+line('Требуют уточнения',need??'—')+line('Материалы ниже 40 м',stock?low:'—',inventory?.complete?'Строки ниже порога':'Остатки не полностью подтверждены')+line('Финансовый итог · '+(pnl?.month||'период'),rub(profit),valid?'Подтверждено':'Сверка ещё не завершена')+'<h3>Последние записи прямого журнала</h3>'+(latest||'<p>Нет доступных записей.</p>')+'<h3>Решения</h3>'+issues().slice(0,4).join('')+buttons(link('finance'),link('orders'),link('cehTasks')));
}
function handle(ev){
 const a=ev.target.closest('.cx a');if(a&&d.contains(a))d.close();
 const b=ev.target.closest('.cx [data-do]');if(!b)return;
 const [cmd,id]=b.dataset.do.split(':'),x=data.find(y=>y.id===id);
 if(cmd==='close')d.close();
 if(cmd==='reload'){d.close();load()}
 if(cmd==='geo')geo();
 if(cmd==='marketing-refresh')void loadMarketing(true);
 if(cmd==='marketplace-cards')void loadMarketplaceCards();
 if(cmd==='morning')morning();
 if(cmd==='ask'){d.close();location.hash='orchestrator'}
 if(cmd==='chart'){chartDays=Number(id);repaint()}
 if(cmd==='period'){const old=$('#cxOld');old.open=true;$('#ceoMonth')?.scrollIntoView({block:'center'});$('#ceoMonth')?.focus()}
 if(cmd==='menu')modal('ЦЕХ AI 2.0',buttons(...Object.keys(pages).map(r=>link(r)))+line('Инструменты')+buttons(...Object.keys(links).filter(r=>r!=='orchestrator').map(r=>link(r)),ext(old+'#vk','ВК-агент'),btn('Быстрые ссылки','sidebar'),btn('Поделиться демо','share',true),ext(customerPath,'Клиентский сценарий')));
 if(cmd==='sidebar'){d.close();$('#sidebar').classList.add('open');shade.hidden=false;$('#cxClose').focus()}
 if(cmd==='share')modal('Знакомство с ЦЕХ AI','<p>Эту ссылку можно пересылать. В ней только вымышленные примеры. Доступа к рабочему офису у посетителей нет.</p><label>Открытая демонстрация<input id="cxUrl" readonly value="'+e(C)+'"></label>'+buttons(btn('Копировать ссылку','copy',true),ext(C,'Посмотреть демо'),ext(customerPath,'Квиз и интерактивная экскурсия')));
 if(cmd==='copy'){navigator.clipboard?.writeText(C).then(()=>b.textContent='Скопировано').catch(()=>$('#cxUrl').select());$('#cxUrl').select()}
 if(cmd==='new')edit(fresh(id));
 if(cmd==='edit'&&x)edit(x);
 if(cmd==='repeat'&&x)edit({...fresh('order'),customer:x.customer,channel:x.channel,product:x.product});
 if(cmd==='doc'&&x)documentFor(x);
 if(cmd==='print'){document.body.classList.add('print2');window.print();document.body.classList.remove('print2')}
 if(cmd==='message'&&x)modal('Черновик для клиента','<label>Текст для проверки<textarea rows="5">'+e('Добрый день! Ранее вы заказывали у нас '+x.product+'. Как вам покупка? Если понадобятся ещё комплекты, подберём варианты.')+'</textarea></label><p>Сообщение не отправлено.</p>');
 if(cmd==='ledger'){const rows=register().filter(x=>!['Заявка','Отменён'].includes(x.stage));modal('Прямые заказы','<p>За всё время. Отдельно от отчётов маркетплейсов.</p>'+(ready?line('Стоимость заказов',rub(journalComplete?sum(rows,total):null))+line('Оплачено',rub(journalComplete?sum(rows,x=>x.paid):null))+line('Осталось получить',rub(journalComplete?sum(rows,x=>total(x)-x.paid):null))+rows.filter(x=>x.paid<total(x)).map(orderLine).join(''):empty('')))}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
