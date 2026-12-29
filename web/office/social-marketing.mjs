// Isolated owner-only Marketing section; one lazy request, never polling.
// All server text is inserted as textContent, never HTML.
const cache=new Map(),CACHE_MS=5*60000,ERROR_MS=60000;
let selectedDays=7;
const labels={reach:'Охват',clicks:'Переходы',leads:'Заявки'};
const publisherLabels={enabled:'Публикация включена',disabled:'Публикация выключена',not_configured:'Публикация не настроена',unverified:'Публикация не подтверждена',not_applicable:'Отдельный клиентский бот'};
const fmt=v=>Number.isSafeInteger(v)?v.toLocaleString('ru-RU'):'Нет данных';
const dt=v=>{const t=Date.parse(v||'');return Number.isFinite(t)?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Samara',dateStyle:'short',timeStyle:'short'}).format(t):'Нет данных'};
const day=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)?v.split('-').reverse().join('.'):v;
const element=(tag,text='',cls='')=>{const x=document.createElement(tag);if(text)x.textContent=text;if(cls)x.className=cls;return x};
const head=(text,tag='h3')=>element(tag,text);
const p=(text)=>element('p',text);
function link(url,title){try{const u=new URL(url);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&['t.me','vk.ru','vk.com'].includes(u.hostname)){const a=element('a',title);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a}}catch{}return element('span',title)}
function metricText(m,k,total=null){const v=m?.[k];return labels[k]+': '+fmt(v?.value)+(total!==null?' · '+(v?.known??0)+' из '+total+' записей':' · '+(v?.known??0)+' наблюдений')}
function row(title,value){const x=element('div','','entry2');x.append(head(title,'b'),p(value));return x}
function list(container,heading,items,render,empty){const box=element('details','','panel2');box.append(element('summary',heading));if(!items.length)box.append(p(empty));for(const item of items)box.append(render(item));container.append(box)}
async function load(days,{fetcher=fetch,force=false,now=Date.now}={}){
 const old=cache.get(days),t=now();
 if(old&&(old.pending||t-old.at<(old.error?ERROR_MS:force?ERROR_MS:CACHE_MS)))return old.promise;
 const entry={pending:true,at:t,error:false};
 entry.promise=(async()=>{
  try{
   const r=await fetcher('/api/marketing/social?days='+days,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
   const j=await r.json().catch(()=>null);
   if(!r.ok||j?.code!=='social_marketing_summary'||!Array.isArray(j.channels)||!Array.isArray(j.posts)||!Array.isArray(j.daily))throw Error(r.status===401||r.status===403?'owner_session_required':'social_summary_unavailable');
   return j;
  }catch(e){entry.error=true;throw e}
  finally{entry.pending=false;entry.at=now()}
 })();
 cache.set(days,entry);return entry.promise;
}
export function clearSocialMarketingCache(){cache.clear()}
function render(target,data){
 const cov=data.coverage||{},range=data.range||{},channels=data.channels||[];
 target.replaceChildren();
 target.append(p('Источник: закрытый журнал Контент-завода. '+day(range.fromDay)+' — '+day(new Date(Date.parse(range.toDay+'T00:00:00Z')-86400000).toISOString().slice(0,10))+' · Самара. Проверено '+dt(data.checkedAt)+'.'));
 target.append(p('Это подтверждённые записи публикаций и введённые измерения. Они не доказывают полный охват соцсетей. Дата публикации в журнале может быть датой ручного подтверждения. Сумма охватов разных постов не является уникальной аудиторией.'));
 if(cov.postsTruncated||cov.observationsTruncated)target.append(p('Выборка ограничена '+cov.maxPosts+' публикациями и '+cov.maxObservations+' наблюдениями. Итоги неполные; уменьшите период.'));
 if(!cov.historyAvailable)target.append(p('История по дням пока недоступна. Последние измерения в карточках сохранённых постов не подменяют историю.'));
 const cards=element('div','','grid two');
 for(const c of channels){
  const card=element('section','','panel2');
  card.append(head(c.label),p(publisherLabels[c.publication?.status]||'Статус подключения не подтверждён'));
  if(c.url)card.append(link(c.url,'Открыть канал / группу'));
  if(c.type==='telegram-bot'){
   card.append(p('Запуски / активные клиенты / переходы к заказу: Нет данных. Нужны агрегированные события из клиентского бота, не токен публикаций.'));
  }else{
   card.append(row('Подтверждённые публикации в выборке',fmt(c.posts)));
   for(const k of Object.keys(labels))card.append(p(metricText(c.metrics,k,c.posts)));
   if(c.type==='telegram-channel')card.append(p('Публичные просмотры/подписчики — отдельная выборка ниже; реакции, комментарии, репосты: Нет данных.'));
   else card.append(p('Просмотры, реакции, комментарии, репосты, подписчики: Нет данных — доступ к статистике не проверен.'));
  }
  card.append(p('Последнее измерение: '+dt(c.latestObservation)));
  cards.append(card);
 }
 target.append(cards);
 if((data.linkOnly||[]).length){const more=element('section','','panel2');more.append(head('Другие известные сообщества (ссылки)'));
 for(const c of data.linkOnly)more.append(link(c.url,c.label),p('Подключение аналитики и совпадение с числовым ID группы не подтверждены.'));
 target.append(more)}
 const pub=data.publicTelegram;
 if(pub){
  const box=element('section','','panel2');box.append(head('Telegram · открытые счётчики'));
  box.append(p('Только официальный публичный предпросмотр @autosklad63_tlt: подписчики и накопительные просмотры доступных постов. Это не уникальный охват, не дневной прирост и не весь канал.'));
  const source=s=>s==='telegram_public_preview'?'Официальный публичный предпросмотр (сервер)':'Официальный публичный предпросмотр (сведения владельца / браузер)';
  const latest=pub.latest,run=pub.lastCollector;
  const status={observed:'Снимок сохранён',started:'Проверка прервана или ещё выполняется',preview_unavailable:'Публичная страница недоступна, повтор не выполнялся',storage_failed:'Сохранение не подтверждено'};
  box.append(p('Ежедневная проверка сервера: '+(run?(status[run.status]||'Статус не подтверждён')+' · '+dt(run.checkedAt):'Не подтверждена')));
  if(!pub.available)box.append(p('Хранилище публичных наблюдений пока недоступно. Неизвестные данные не считаются нулём.'));
  else if(!latest)box.append(p('Нет сохранённых публичных наблюдений за выбранный период.'));
  else {
   box.append(row('Подписчики',fmt(latest.subscribers)+' · '+dt(latest.observedAt)),p(source(latest.source)));
   const known=latest.posts.filter(x=>Number.isSafeInteger(x.views)).length;
   box.append(p('Счётчики просмотров: '+known+' из '+latest.posts.length+' постов в снимке'+(latest.truncated?' · выборка ограничена':'')+'.'));
   list(box,'Последний снимок: просмотры отдельных постов',latest.posts,x=>{
    const item=element('article','','entry2');item.append(link('https://t.me/autosklad63_tlt/'+x.id,'Пост №'+x.id),p('Просмотры: '+fmt(x.views)+' · Дата поста: '+dt(x.publishedAt)));return item;
   },'Нет доступных постов.');
   list(box,'Дневные снимки подписчиков и просмотров',pub.snapshots||[],s=>{
    const item=element('article','','entry2');item.append(head(day(s.day)+' · '+source(s.source),'h4'),p('Подписчики: '+fmt(s.subscribers)+' · Измерено '+dt(s.observedAt)));
    const vals=s.posts.map(x=>{const l=link('https://t.me/autosklad63_tlt/'+x.id,'#'+x.id+' · '+fmt(x.views));return l});const wrap=element('div','','buttons');wrap.append(...vals);item.append(wrap);return item;
   },'Нет сохранённых дневных снимков.');
  }
  if(pub.truncated)box.append(p('Дневная история ограничена; неполный период.'));
  target.append(box);
 }
 const name=key=>channels.find(c=>c.key===key)?.label||key;
 list(target,'По дням — подтверждения и записанные измерения',data.daily,d=>{
  const x=element('article','','entry2');x.append(head(day(d.day)+' · '+name(d.channelKey),'h4'),p('Записи о публикации: '+fmt(d.receipts)+' · Постов с наблюдениями: '+fmt(d.observedPosts)));
  for(const k of Object.keys(labels))x.append(p(metricText(d.metrics,k)));
  return x;
 },'Нет подтверждённых записей за период. Это не означает нулевую активность.');
 target.append(p('Дневные измерения — накопительные значения на момент записи показателя, не суточный прирост и не новые просмотры. Дни без наблюдений не считаются нулевыми.'));
 list(target,'Публикации и последние записанные показатели',data.posts,d=>{
  const x=element('article','','entry2');x.append(head(d.title||'Публикация','h4'),link(d.url,name(d.channelKey)),p(dt(d.receiptAt)+' · '+(d.evidence==='provider_response'?'Квитанция API':'Ручное подтверждение')));
  x.append(p('Охват: '+fmt(d.reach)+' · Переходы: '+fmt(d.clicks)+' · Заявки: '+fmt(d.leads)),p('Измерение: '+dt(d.observedAt)+' · Источник: '+(d.source||'нет')));
  return x;
 },'Нет подтверждённых публикаций в журнале за период.');
 list(target,'Дневные наблюдения по отдельным постам',data.observations||[],d=>{
  const x=element('article','','entry2');x.append(link(d.url,name(d.channelKey)+' · '+day(d.day)),p('Охват: '+fmt(d.reach)+' · Переходы: '+fmt(d.clicks)+' · Заявки: '+fmt(d.leads)),p(dt(d.observedAt)+' · '+(d.source||'Источник не указан')));
  return x;
 },'Новые измерения появятся после записи подтверждённых показателей.');
 const foot=element('p','');const a=element('a','Контент-завод: расписание и запись фактических метрик');a.href='#contentFactory';foot.append(a);target.append(foot);
}
export function mountSocialMarketing(root,options={}){
 if(!root)return Promise.resolve();
 root.replaceChildren();
 const title=element('h2','Социальные сети и боты'),intro=p('Единый обзор Telegram-канала, клиентского бота и ВКонтакте. Дневная история строится по реальным наблюдениям. Открытые счётчики Telegram отделены от охвата и рекламы.');
 const actions=element('div','','buttons'),select=element('select');select.setAttribute('aria-label','Период социальных сетей');
 for(const n of [7,14,30]){const option=element('option',n+' дней');option.value=String(n);select.append(option)}select.value=String(selectedDays);
 const refresh=element('button','Обновить сводку');refresh.type='button';actions.append(select,refresh);
 const body=element('div');root.append(title,intro,actions,body);
 let generation=0;
 const refreshView=async(force=false)=>{
  const g=++generation;selectedDays=Number(select.value);refresh.disabled=true;body.replaceChildren(p('Загрузка сохранённой сводки…'));
  try{const data=await load(selectedDays,{...options,force});if(g!==generation||!root.isConnected)return;render(body,data)}
  catch(e){if(g!==generation||!root.isConnected)return;body.replaceChildren(p(e.message==='owner_session_required'?'Войдите как владелец.':'Сводка недоступна. Неизвестные показатели не считаются нулевыми.'))}
  finally{if(g===generation)refresh.disabled=false}
 };
 select.onchange=()=>refreshView();refresh.onclick=()=>refreshView(true);return refreshView();
}
