const TZ=4*3600000;
export const samaraInput=t=>new Date(Date.parse(t)+TZ).toISOString().slice(0,16);
export function samaraIso(value){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value||''))throw Error('invalid_schedule');
 const x=Date.parse(value+':00Z')-TZ;if(!Number.isFinite(x))throw Error('invalid_schedule');const out=new Date(x).toISOString();
 if(samaraInput(out)!==value)throw Error('invalid_schedule');return out;
}
export function monthRange(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))throw Error('invalid_range');
 const [y,m]=month.split('-').map(Number),next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7);
 return {from:samaraIso(month+'-01T00:00'),to:samaraIso(next+'-01T00:00')}
}
export function summary(posts){
 const out={draft:0,scheduled:0,published:0,review:0,reach:null,reachCount:0,clicks:null,clickCount:0,leads:null,leadCount:0};
 for(const p of posts){if(p.state==='draft')out.draft++;if(['scheduled','external_scheduled'].includes(p.state))out.scheduled++;
 if(p.state==='review_required')out.review++;if(p.state==='published'){out.published++;
 for(const [k,n] of [['reach','reachCount'],['clicks','clickCount'],['leads','leadCount']])if(Number.isSafeInteger(p[k])&&p[k]>=0){out[k]=(out[k]??0)+p[k];out[n]++}
 }}return out
}
export function templateFor(category){
 const phrases={covers:'Как меняется салон с модельными чехлами?\n[Модель автомобиля, материал, дизайн и реальные фотографии.]',mats:'EVA-коврики под ваш автомобиль.\n[Покажите посадку, борт и кант. Укажите только подтверждённую цену и условия.]',materials:'Как выбрать материал для салона?\n[Покажите фактуру, назовите точный артикул и свойства.]',installation:'Установка авточехлов.\n[Реальный пример посадки, адрес и условия после проверки.]',measurement:'Нет готовых лекал ковриков?\n[Уточните модель, кузов, год и доступность замера.]',process:'Из мастерской в ваш автомобиль.\n[Реальные этапы процесса и видео без персональных данных.]',reviews:'Опыт покупателя.\n[Только подтверждённый отзыв и фото с разрешённым использованием.]',other:'[Полезная тема, подтверждённые факты и следующий шаг.]'};
 return (phrases[category]||phrases.other)+'\n\nПодобрать для своего авто: https://t.me/autosklad63_bot'
}
const labels={draft:'Черновик',scheduled:'Запланировано',external_scheduled:'Запланировано вручную',publishing:'Отправляется',published:'Опубликовано',review_required:'Нужна сверка',cancelled:'Отменено'};
const methods={telegram:'Telegram',vk:'ВКонтакте'};
const errors={owner_session_required:'Войдите в онлайн-офис как владелец.',content_storage_unavailable:'Хранилище отдела ещё не подключено или недоступно. Данные не изменены.',conflict:'Запись уже изменилась. Обновите календарь.',checks_required:'Подтвердите факты и права на медиа.',template_incomplete:'Замените подсказки в квадратных скобках на реальные проверенные данные.',invalid_schedule:'Укажите будущую дату и время Самары.',invalid_media:'Проверьте формат медиа: фото/видео с autosklad63.ru для Telegram или ID вложения целевого сообщества VK.',invalid_receipt:'Укажите прямую ссылку на опубликованный пост нужного канала.',vk_group_unverified:'ID сообщества VK ещё не подтверждён.',invalid_text:'Проверьте длину и обязательные поля.',invalid_metrics:'Укажите хотя бы один показатель и источник.',invalid_id:'Не выбрана запись.',invalid_topic:'Напишите тему без телефонов, адресов электронной почты и секретов (4–320 символов).',ai_disabled:'ИИ ещё не подключён. Черновик не изменён.',ai_daily_limit:'Дневной лимит ИИ исчерпан. Попробуйте завтра.',ai_invalid_output:'Ответ ИИ не прошёл проверку; черновик не изменён.',ai_unavailable:'ИИ временно недоступен. Повторить можно позже.'};
const assetUrl=(type,asset)=>{try{const u=new URL(asset);if(u.protocol==='https:'&&u.hostname==='autosklad63.ru'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&(type==='photo'&&/\.(jpg|jpeg|png|webp)$/i.test(u.pathname)||type==='video'&&/\.mp4$/i.test(u.pathname)))return u.href}catch{}return null};
const receiptUrl=(p)=>{try{const u=new URL(p.external_url);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&((p.channel==='telegram'&&u.hostname==='t.me'&&/^\/autosklad63_tlt\/\d+$/.test(u.pathname))||(p.channel==='vk'&&['vk.com','vk.ru'].includes(u.hostname)&&/^\/wall-\d+_\d+$/.test(u.pathname))))return u.href}catch{}return null};
if(typeof document!=='undefined'){
const root=document.querySelector('[data-section="contentFactory"]');
if(root){
 const q=id=>root.querySelector('#'+id),form=q('cfForm'),field=n=>form.elements.namedItem(n);
 const message=t=>q('cfStatus').textContent=t;
 const node=(tag,text='',cls='')=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e};
 const button=(title,fn,cls='cf-secondary')=>{const b=node('button',title,cls);b.type='button';b.addEventListener('click',fn);return b};
 let posts=[],post=null,day=null,busy=false,loaded=false,seq=0,editMode=false,dirty=false,connection=null,aiEnabled=false,aiBusy=false,aiSeq=0;
 q('cfMonth').value=samaraInput(new Date().toISOString()).slice(0,7);
 async function api(body,query=''){
  const r=await fetch('/api/content-factory/'+query,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json','Accept':'application/json'}:{Accept:'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(body?.action==='generate'?45000:15000)});
  let data;try{data=await r.json()}catch{throw Error(r.status===401?'owner_session_required':'content_storage_unavailable')}
  if(!r.ok)throw Error(data.code||'content_storage_unavailable');return data
 }
 function showError(e){message(errors[e?.message]||'Не удалось выполнить действие. Проверьте подключение и состояние записи.')}
 function formatDate(t){return t?new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Samara'}).format(new Date(t)):'—'}
 function displayStats(list){
  const s=summary(list);const values=[['Черновики',s.draft,'В текущем фильтре'],['В календаре',s.scheduled,'Включая ручное расписание'],['Опубликованы',s.published,'Есть ID или ручная сверка'],['Нужна сверка',s.review,'Проверить вручную'],['Охват',s.reach,'Данные: '+s.reachCount+' из '+s.published],['Переходы',s.clicks,'Данные: '+s.clickCount+' из '+s.published],['Заявки',s.leads,'Данные: '+s.leadCount+' из '+s.published]];
  q('cfKpis').replaceChildren(...values.map(([name,value,note])=>{const card=node('div','','cf-kpi');card.append(node('span',name),node('strong',value===null?'Н/Д':String(value)),node('small',note));return card}))
 }
 function renderConnections(){
  const stamp=connection?.fresh?formatDate(connection.checkedAt):'нет свежего отчёта';
  q('cfChannels').replaceChildren(...Object.entries(methods).map(([ch,name])=>{
   const card=node('article','','cf-channel'),state=connection?.channels?.[ch];
   card.append(node('strong',name),node('p',state?.enabled?'Автоотправка разрешена настройками (доступ API ещё проверяется по ответу)':state?.configured?'Настроен ключ · отправка выключена':'Автоматическая отправка не подключена'),node('small','Планировщик: '+stamp));
   return card
  }))
 }
 function renderCalendar(){
  const month=q('cfMonth').value,[y,m]=month.split('-').map(Number);
  const days=new Date(Date.UTC(y,m,0)).getUTCDate(),start=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7;
  const cal=q('cfCalendar');cal.replaceChildren(...['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>node('span',x,'cf-day-none')));
  for(let i=0;i<start;i++)cal.append(node('span','','cf-day-none'));
  for(let i=1;i<=days;i++){
   const date=month+'-'+String(i).padStart(2,'0'),count=posts.filter(p=>samaraInput(p.scheduled_at).slice(0,10)===date).length,b=button(String(i),()=>{day=day===date?null:date;renderCalendar();renderQueue()},'cf-day');
   if(count){b.classList.add('has-posts');b.append(node('small',String(count)+' пост.'))}
   b.setAttribute('aria-label',date+(count?' · '+count+' пост.':''));b.setAttribute('aria-pressed',String(day===date));cal.append(b)
  }
 }
 function renderQueue(){
  const list=posts.filter(p=>(!day||samaraInput(p.scheduled_at).slice(0,10)===day)&&(q('cfChannelFilter').value==='all'||p.channel===q('cfChannelFilter').value)&&(q('cfStateFilter').value==='all'||p.state===q('cfStateFilter').value));
  displayStats(list);const queue=q('cfQueue');queue.replaceChildren();
  if(day)queue.append(button('Показать весь месяц',()=>{day=null;renderCalendar();renderQueue()}));
  if(!list.length)queue.append(node('p','Нет материалов по этому фильтру. Создайте бриф.','cf-hint'));
  for(const p of list){
   const c=node('article','','cf-card');c.dataset.state=p.state;
   c.append(node('span',labels[p.state]||'Неизвестный статус','cf-pill'),node('h3',p.title),node('p',methods[p.channel]+' · '+formatDate(p.scheduled_at)),node('p',p.text.slice(0,100)+(p.text.length>100?'…':'')));
   const link=receiptUrl(p);if(link){const a=node('a','Открыть публикацию ↗');a.href=link;a.target='_blank';a.rel='noopener noreferrer';c.append(a)}
   c.append(button('Открыть материал',()=>select(p)));queue.append(c)
  }
 }
 function updatePreview(){
  const type=field('assetType').value,ch=field('channel').value,asset=field('asset').value.trim();
  q('cfAssetLabel').hidden=type==='text';field('asset').required=type!=='text';field('text').maxLength=(ch==='telegram'&&type!=='text')?1024:4096;
  q('cfAssetHint').textContent=type==='text'?'Для товара лучше показать реальное фото.':ch==='telegram'?'Публичная HTTPS-ссылка JPG/PNG/WebP/MP4 с autosklad63.ru. caption до 1024 символов.':'ID ранее загруженного фото/видео из целевого сообщества (например photo-123_456).';
  q('cfPreviewText').textContent=field('text').value||'Здесь будет текст.';
  const media=q('cfPreviewMedia');const url=ch==='telegram'?assetUrl(type,asset):null;
  if(media.dataset.url===(url||'')&&media.dataset.type===type)return;
  media.replaceChildren();media.dataset.url=url||'';media.dataset.type=type;
  if(url){const e=node(type==='photo'?'img':'video');e.src=url;if(type==='photo'){e.alt='Фото поста';e.loading='lazy'}else{e.controls=true;e.preload='none'}media.append(e)}
  else if(type!=='text')media.append(node('small',asset?'Вложение требует проверки на платформе.':'Добавьте медиа.'))
 }
 function setDisabled(v){for(const e of form.querySelectorAll('input,textarea,select,button'))e.disabled=v;if(v)q('cfCopy').disabled=false;q('cfGenerate').disabled=v||!aiEnabled||aiBusy;}
 function fill(p){
  ++aiSeq;q('cfAiMedia').replaceChildren();post=p;dirty=false;editMode=!p||p.state==='draft';form.reset();
  field('channel').value=p?.channel||'telegram';field('category').value=p?.category||'covers';field('title').value=p?.title||'';
  field('text').value=p?.text||'';field('assetType').value=p?.asset_type||'text';field('asset').value=p?.asset||'';
  field('factsSource').value=p?.facts_source||'';field('scheduled').value=p?samaraInput(p.scheduled_at):samaraInput(new Date(Date.now()+86400000).toISOString()).slice(0,10)+'T19:00';
  q('cfEditorTitle').textContent=p?p.title:'Новый бриф';q('cfEditorMeta').textContent=p?(labels[p.state]||p.state)+' · версия '+p.revision:'Черновик не публикуется автоматически.';
  setDisabled(!editMode);updatePreview();renderActions();q('cfHistory').replaceChildren()
 }
 async function select(p){fill(p);const id=p.id;try{const result=await api(null,'?id='+encodeURIComponent(id));if(post?.id!==id)return;const ul=node('ul','','cf-history');for(const ev of result.events||[])ul.append(node('li',formatDate(ev.happened_at)+' · '+(labels[ev.event]||({draft_created:'Создан черновик',edited:'Изменено',metrics_recorded:'Записаны метрики'}[ev.event]||ev.event))+' · версия '+ev.revision));q('cfHistory').replaceChildren(node('h3','Журнал'),ul)}catch(e){showError(e)}}
 function checks(parent){const make=text=>{const l=node('label','','cf-check'),i=node('input');i.type='checkbox';l.append(i,document.createTextNode(text));parent.append(l);return i};const f=make('Товар, цена, сроки и условия подтверждены источником.');const r=make('Фото/видео и права на их использование проверены; для текста проверен сам материал.');return ()=>({facts:f.checked,rights:r.checked})}
 function renderActions(){
  const el=q('cfPostActions');el.replaceChildren();if(!post)return;
  const panel=node('div','','cf-operation'),p=post;
  if(dirty){panel.append(node('small','Есть несохранённые изменения. Сохраните черновик перед согласованием.'));el.append(panel);return}
  if(p.state==='draft'){
   panel.append(node('strong','Согласование сохранённой версии'));
   const checked=checks(panel);
   panel.append(button('Поставить в очередь автоотправки',()=>mutate({action:'schedule',id:p.id,revision:p.revision,checks:checked()}),'cf-primary'),button('Уже запланировано вручную',()=>mutate({action:'external',id:p.id,revision:p.revision,checks:checked()})),node('small','При выключенной интеграции ничего не отправляется. Ручная запись не попадает в автоочередь.'));
  }else if(p.state==='scheduled'){
   panel.append(node('p','Правка текста отменит старое согласование. Сначала откройте редактирование.'));
   panel.append(button('Редактировать с повторной проверкой',()=>{editMode=true;setDisabled(false);message('Сохранение изменений вернёт запись в черновик.')}));
  }
  if(['draft','scheduled'].includes(p.state))panel.append(button('Отменить запись',()=>mutate({action:'cancel',id:p.id,revision:p.revision})));
  if(['external_scheduled','review_required'].includes(p.state)){
   if(p.state==='review_required')panel.append(node('p','Не повторяйте отправку: сначала проверьте фактический пост в социальной сети.'));
   const label=node('label','Ссылка на фактически опубликованный пост'),input=node('input');input.type='url';input.placeholder='https://t.me/autosklad63_tlt/…';label.append(input);panel.append(label,button('Подтвердить по ссылке',()=>mutate({action:'confirm',id:p.id,revision:p.revision,url:input.value.trim()})));
  }
  if(p.state==='published'){
   panel.append(node('strong','Фактические показатели'),node('small',p.delivery_evidence==='provider_response'?'Публикация подтверждена ответом API.':'Публикация отмечена по ручной сверке владельца.'));
   const link=receiptUrl(p);if(link){const a=node('a','Открыть опубликованный пост ↗');a.href=link;a.target='_blank';a.rel='noopener noreferrer';panel.append(a)}
   const inputs={};for(const [id,title]of [['reach','Охват'],['clicks','Переходы'],['leads','Заявки']]){const l=node('label',title),i=node('input');i.type='number';i.min='0';i.step='1';i.placeholder='Нет данных';i.value=p[id]??'';l.append(i);panel.append(l);inputs[id]=i}
   const label=node('label','Источник данных (ссылка или отчёт)'),src=node('input');src.value=p.metrics_source||'';label.append(src);panel.append(label,button('Записать подтверждённые показатели',()=>{const metrics={source:src.value.trim(),observedAt:new Date().toISOString()};for(const k of Object.keys(inputs))metrics[k]=inputs[k].value===''?null:Number(inputs[k].value);return mutate({action:'metrics',id:p.id,metrics})},'cf-primary'))
  }
  el.append(panel)
 }
 async function refresh(keep=true){
  const ticket=++seq;
  try{
   const range=monthRange(q('cfMonth').value),data=await api(null,'?'+new URLSearchParams(range));
   if(ticket!==seq)return;posts=data.posts||[];connection=data.connection;aiEnabled=data.aiEnabled===true;q('cfAiState').textContent=aiEnabled?'Введи тему, ИИ напишет готовый пост и подберёт фото. Не вводи личные данные.':'ИИ пока не подключён. Редактор работает вручную.';loaded=true;q('cfPrivate').hidden=false;
   renderConnections();renderCalendar();renderQueue();if(!keep)fill(null);message(posts.length>=data.limit?'Показаны первые 100 позиций месяца; уточните календарь.':'Календарь загружен. Отправленные посты не дублируются.');
  }catch(e){if(ticket!==seq)return;loaded=false;q('cfPrivate').hidden=true;posts=[];post=null;connection=null;q('cfQueue').replaceChildren();q('cfHistory').replaceChildren();form.reset();showError(e)}
 }
 async function mutate(body){
  if(busy||!loaded)return;if(body.checks&&(body.checks.facts!==true||body.checks.rights!==true)){showError(Error('checks_required'));return}
  busy=true;
  try{const data=await api(body);q('cfMonth').value=samaraInput(data.post.scheduled_at).slice(0,7);day=null;await refresh();if(!loaded)return;await select(data.post);message('Сохранено: '+(labels[data.post.state]||data.post.state)+'.')}
  catch(e){showError(e)}finally{busy=false}
 }
 form.addEventListener('submit',e=>{e.preventDefault();if(!editMode)return;try{const draft={id:post?.id||crypto.randomUUID(),channel:field('channel').value,category:field('category').value,title:field('title').value,text:field('text').value,assetType:field('assetType').value,asset:field('assetType').value==='text'?'':field('asset').value.trim(),factsSource:field('factsSource').value,date:samaraIso(field('scheduled').value)};if(post)mutate({action:'edit',id:post.id,revision:post.revision,draft});else mutate({action:'create',draft})}catch(e){showError(e)}});
 function changed(){if(editMode&&post&&!dirty){dirty=true;renderActions()}updatePreview()}
 form.addEventListener('input',changed);form.addEventListener('change',changed);
 q('cfGenerate').addEventListener('click',async()=>{
 if(!editMode||!loaded||!aiEnabled||aiBusy||busy)return;
 const topic=field('aiTopic').value.trim();if(topic.length<4)return showError(Error('invalid_topic'));
 if(field('text').value.trim()||field('title').value.trim())return message('Чтобы не затереть работу, откройте новый бриф или очистите заголовок и текст.');
 const ticket=++aiSeq;const channel=field('channel').value;aiBusy=true;q('cfGenerate').disabled=true;message('ИИ готовит материал…');
 try{
  const {draft}=await api({action:'generate',topic,category:field('category').value,channel});
  if(ticket!==aiSeq||!editMode||!loaded||field('channel').value!==channel||field('aiTopic').value.trim()!==topic||field('title').value.trim()||field('text').value.trim())return message('Бриф изменился, результат не перезаписал ваши поля.');
  field('title').value=draft.title;field('text').value=draft.text;field('category').value=draft.category;field('factsSource').value=draft.factsSource;
  const area=q('cfAiMedia');area.replaceChildren();
  function choose(m){if(field('channel').value==='telegram'){field('assetType').value='photo';field('asset').value=m.url;field('factsSource').value=m.source;changed()}else{field('factsSource').value=m.source;message('Фото подобрано. Для ВКонтакте сначала загрузите его в сообщество.');}}
  for(const m of draft.media||[]){if(!assetUrl('photo',m.url))continue;const b=button(m.label,()=>choose(m),'cf-secondary cf-ai-photo');const image=node('img');image.src=m.url;image.alt=m.label;image.loading='lazy';b.prepend(image);area.append(b)}
  if(draft.media?.length)choose(draft.media[0]);
  changed();message('Готовый черновик ИИ. '+(channel==='vk'&&draft.media?.length?'Фото предложено, но ещё не загружено в ВК. ':draft.media?.length?'Фото подобрано из каталога. ':'Точного фото не найдено. ')+'Проверьте соответствие модели и факты перед публикацией. Осталось '+draft.remaining+' генераций сегодня.');
 }catch(e){if(ticket===aiSeq)showError(e)}finally{aiBusy=false;q('cfGenerate').disabled=!editMode||!aiEnabled}
 });
 q('cfTemplate').addEventListener('click',()=>{if(field('text').value.trim())return message('Текст уже заполнен. Шаблон можно вставить, очистив поле.');field('text').value=templateFor(field('category').value);changed();message('Это незаполненный шаблон, проверьте и замените факты перед согласованием.')});
 q('cfCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(field('text').value);message('Текст скопирован.')}catch{message('Выделите текст для копирования.')}});
 q('cfNew').addEventListener('click',()=>{fill(null);field('title').focus()});
 q('cfRefresh').addEventListener('click',()=>refresh());q('cfMonth').addEventListener('change',()=>{day=null;refresh(false)});q('cfChannelFilter').addEventListener('change',renderQueue);q('cfStateFilter').addEventListener('change',renderQueue);
 function onRoute(){if(location.hash.slice(1).split('/')[0]==='contentFactory'){refresh(false)}else{++seq;++aiSeq;loaded=false}}
 window.addEventListener('hashchange',onRoute);window.addEventListener('pageshow',e=>{if(e.persisted)onRoute()});onRoute();
}
}
