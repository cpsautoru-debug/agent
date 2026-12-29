const $=id=>document.getElementById(id),stages=['Заявка','Принят','Раскрой','Пошив','ОТК','Упаковка','Готов','Отгружен','Отменён'],methods=['','Телефон','Telegram','WhatsApp','VK','Max','SMS','Email','Не указан'];
const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const button=(label,fn)=>{const b=node('button',label);b.type='button';b.onclick=fn;return b};
function link(label,url){const a=node('a',label);try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)return node('span',label);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a}catch{return node('span',label)}}
const money=x=>Number.isSafeInteger(x)?(x/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽':'Не указано';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara'}).format(new Date());
for(const item of stages){$('stage').append(new Option(item));$('card').elements.stage.append(new Option(item))}
for(const item of methods)$('card').elements.contactMethod.append(new Option(item||'Не выбран',item));
let rows=[],cursor='',current=null,requestId=0;
async function api(path,body){
 const req={credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)};
 if(body){req.method='POST';req.headers={'Content-Type':'application/json','X-Ceh-Action':'save'};req.body=JSON.stringify(body)}
 const r=await fetch(path,req);
 if(!r.ok)throw Object.assign(Error('HTTP '+r.status),{status:r.status});
 return await r.json()
}
function clearPrivate(){rows=[];cursor='';current=null;$('orders').replaceChildren();$('managers').replaceChildren();$('workspace').hidden=true;$('access').hidden=true;$('logout').hidden=true;$('editor').close();$('card').reset();$('history').replaceChildren()}
function render(){
 const query=$('search').value.toLowerCase().trim(),stage=$('stage').value;
 const visible=rows.filter(x=>(!stage||x.stage===stage)&&[x.customer,x.phone,x.product,x.channel,x.person].some(s=>String(s||'').toLowerCase().includes(query)));
 $('orders').replaceChildren(...visible.map(x=>{
  const card=node('article'),h=node('h3',x.product),info=node('p',[x.customer,x.phone,x.contactMethod,x.contactHandle,x.email&&x.email!==x.contactHandle?x.email:''].filter(Boolean).join(' · ')),details=node('p',[x.channel,x.vehicleModel,x.person||'Не назначен',x.created,x.deadline?'Срок '+x.deadline:''].filter(Boolean).join(' · ')),bar=node('div');
  const price=x.priceKnown===false?'Цена уточняется':money(x.unit*x.count)+' · получено '+money(x.paid);
  bar.append(node('span',x.stage,'tag'),node('strong',price),button('Карточка',()=>edit(x)));
  if(x.productUrl)bar.append(link('Товар',x.productUrl));else if(x.sourcePageUrl)bar.append(link('Страница заявки',x.sourcePageUrl));
  const phone=String(x.phone||'').replace(/[^+\d]/g,'');if(/^\+?\d{7,15}$/.test(phone)){const a=node('a','Позвонить');a.href='tel:'+phone;bar.append(a);if(x.contactMethod==='WhatsApp')bar.append(link('WhatsApp','https://wa.me/'+phone.replace('+','')))}
  const tg=String(x.contactHandle||'').replace(/^@/,'');if(x.contactMethod==='Telegram'&&/^[A-Za-z0-9_]{5,32}$/.test(tg))bar.append(link('Telegram','https://t.me/'+tg));
  for(const [kind,hosts] of [['Telegram',['t.me']],['VK',['vk.com','vk.ru']],['Max',['max.ru']]])if(x.contactMethod===kind){try{const u=new URL(x.contactHandle||'');if(u.protocol==='https:'&&hosts.includes(u.hostname)&&!u.username&&!u.password)bar.append(link(kind,u.href))}catch{}}
  if(x.contactMethod==='Email'&&/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(x.email||x.contactHandle||'')){const a=node('a','Email');a.href='mailto:'+(x.email||x.contactHandle);bar.append(a)}
  card.append(h,info,details,bar);return card
 }));
 if(!visible.length)$('orders').append(node('p','На этой странице нет подходящих заявок.'))
}
async function load(after=''){
 const id=++requestId;$('notice').textContent='Загружаем CRM…';
 try{
  const v=await api('/api/ceh/crm'+(after?'?after='+encodeURIComponent(after):''));
  if(id!==requestId)return;
  if(!Array.isArray(v.items))throw Error('invalid');
  rows=v.items;cursor=v.after||'';$('workspace').hidden=false;$('login').hidden=true;$('logout').hidden=false;$('more').hidden=!cursor;
  $('scope').textContent='Прямые заказы; на этой странице '+rows.length+'. Поиск действует на текущую страницу. Журнал не подменяет заказы маркетплейсов.';$('notice').textContent='Доступ подтверждён';render();
  if(!after)void loadAccess(id)
 }catch(err){
  if(id!==requestId)return;clearPrivate();$('login').hidden=![401,403].includes(err.status);$('notice').textContent=[401,403].includes(err.status)?'Войдите с разрешённым Google-аккаунтом.':'CRM временно недоступна. Данные не считаются нулём.'
 }
}
async function loadAccess(id=requestId){
 try{const v=await api('/api/ceh/crm-access');if(id!==requestId)return;$('access').hidden=false;$('managers').replaceChildren(...v.items.map(x=>{
  const d=node('div',undefined,'actions');d.append(node('span',x.email+' · '+(x.active?(x.joined?'Подключён':'Ожидает входа'):'Доступ закрыт')),button(x.active?'Отозвать':'Разрешить',()=>changeAccess(x.email,x.active?'revoke':'invite')));return d
 }));if(v.truncated)$('managers').append(node('p','Показаны первые 100 записей.'))
 }catch(err){$('access').hidden=true;$('managers').replaceChildren()}
}
async function changeAccess(email,action){
 if(action==='revoke'&&!confirm('Закрыть доступ этому сотруднику?'))return;
 try{await api('/api/ceh/crm-access',{email,action});$('accessNotice').textContent='Изменение сохранено.';await loadAccess()}
 catch{$('accessNotice').textContent='Не удалось подтвердить изменение доступа.'}
}
$('invite').onsubmit=ev=>{ev.preventDefault();void changeAccess(new FormData(ev.currentTarget).get('email'),'invite')};
async function edit(x){
 current=x||{kind:'order',id:crypto.randomUUID(),rev:0,customer:'',product:'',created:today(),stage:'Заявка',deadline:'',phone:'',contactHandle:'',contactMethod:'',productUrl:'',channel:'',person:'',note:'',count:1,unit:0,paid:0,rate:0,priceKnown:false};
 const card=$('card');for(const name of ['customer','phone','contactMethod','contactHandle','product','productUrl','channel','person','stage','deadline','note','count'])card.elements[name].value=current[name]??'';
 card.elements.unit.value=current.priceKnown===false?'':current.unit/100;card.elements.paid.value=current.paid/100;
 $('evidence').textContent=current.source?'Источник: '+current.source+' · ID '+current.externalId+(current.sourceFormId?' · '+current.sourceFormId:'')+(current.vehicleModel?' · '+current.vehicleModel:'')+' · согласие: '+({yes:'получен положительный ответ',no:'нет',not_provided:'поле отсутствует',unrecognized:'проверить ответ'}[current.consentStatus]||'не подтверждено'):'Ручная запись';
 $('saveNotice').textContent='';$('history').replaceChildren();$('editor').showModal();
 if(current.rev>0){const target=current.id;try{const v=await api('/api/ceh/crm-history?id='+encodeURIComponent(target));if(current?.id!==target||!$('editor').open)return;$('history').append(node('h3','История изменений с подключения CRM'),...v.items.map(h=>node('p',[h.changed_at,h.stage,h.person,money(h.paid)].filter(Boolean).join(' · '))),...(v.truncated?[node('p','Показаны последние 50 изменений.')]:[]))}catch{if(current?.id===target)$('history').append(node('p','История пока недоступна.'))}}
}
$('card').onsubmit=async ev=>{
 ev.preventDefault();const f=ev.currentTarget,values=Object.fromEntries(new FormData(f)),item={...current,...values};
 item.count=Number(values.count);item.unit=values.unit===''?0:Math.round(Number(values.unit)*100);item.priceKnown=values.unit!=='';item.paid=Math.round(Number(values.paid)*100);
 if(item.paid>item.unit*item.count){$('saveNotice').textContent='Оплата больше суммы заказа. Проверьте данные.';return}
 const submit=f.querySelector('button[type=submit]');submit.disabled=true;
 try{const v=await api('/api/ceh/crm',item);if(v.item?.id!==item.id||v.item.rev!==item.rev+1)throw Error('unverified');
  $('editor').close();current=null;await load()
 }catch(err){$('saveNotice').textContent=err.status===409?'Запись уже изменена. Закройте карточку и обновите журнал.':err.status===401||err.status===403?'Доступ закрыт. Откройте CRM снова.':'Сохранение не подтверждено. Проверьте поля.'}finally{submit.disabled=false}
};
$('cancel').onclick=()=>$('editor').close();$('editor').addEventListener('close',()=>{current=null;$('card').reset();$('history').replaceChildren()});
$('create').onclick=()=>void edit();$('refresh').onclick=()=>void load();$('more').onclick=()=>void load(cursor);$('search').oninput=render;$('stage').onchange=render;
$('logout').onclick=async()=>{try{const r=await fetch('/api/ceh/crm-logout',{method:'POST',credentials:'same-origin'});if(!r.ok)throw Error();clearPrivate();location.reload()}catch{$('notice').textContent='Не удалось выйти. Повторите.'}};
window.addEventListener('pagehide',()=>{requestId++;clearPrivate()});window.addEventListener('pageshow',ev=>{if(ev.persisted)void load()});void load();
