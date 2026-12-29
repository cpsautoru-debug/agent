// Owner-only workspace roster and saved document drafts. No account provisioning or payments.
const endpoint='/api/ceh/workspace-records';
const types=['Коммерческое предложение','Договор поставки','Счёт','Накладная'];
const financial=t=>['Счёт','Накладная'].includes(t);
const confirmedPrice=o=>o?.priceKnown!==false&&Number.isSafeInteger(o?.unit)&&o.unit>=0&&(o.unit>0||o.priceKnown===true);
const priceWarning='Сумма не согласована. Уточните цену в карточке заказа перед подготовкой счёта или накладной.';
let dialog=null,printNode=null;
const make=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el};
const button=(text,fn,hot=false)=>{const b=make('button',text,hot?'hot':'');b.type='button';b.addEventListener('click',fn);return b};
const status=(kind,s)=>kind==='employee'?(s==='active'?'Работает':'Архив'):(s==='draft'?'Черновик':'Архив');
const authorized=()=>document.querySelector('#officeAuthLogin')?.hidden===true;
const money=n=>Number.isSafeInteger(n)?(n/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽':'Уточнить';
const date=d=>d?String(d).slice(0,10).split('-').reverse().join('.'):'Уточнить';
const shownError=r=>r.status===409?'Запись уже изменена. Закройте карточку и обновите список.':
 [401,403].includes(r.status)?'Войдите как владелец офиса.':r.status===422?'Связанный заказ не найден.':
 r.status===400||r.status===413?'Проверьте поля и длину текста.':'Хранилище временно недоступно. Запись не подтверждена.';
async function responseError(r){
 const info=await r.json().catch(()=>({}));
 if(info.code==='local_storage_required')return 'Справочник и документы доступны после подключения защищённого хранилища в России. Здесь персональные данные не сохраняются.';
 if(info.code==='price_unconfirmed')return priceWarning;
 return shownError(r)
}
function ensureStyles(){
 if(document.querySelector('#cxWorkspaceStyles'))return;
 const css=make('style');css.id='cxWorkspaceStyles';css.textContent='#cxWorkspaceDialog{background:#132e2a;color:#f2fbf8;border:1px solid #52736d;border-radius:20px;width:min(720px,95vw);max-width:95vw;padding:22px;margin:auto;max-height:89dvh;overflow:auto}#cxWorkspaceDialog::backdrop{background:#001310bb;backdrop-filter:blur(5px)}#cxWorkspacePrint{display:none}@media print{body.workspace-print>*:not(#cxWorkspacePrint){display:none!important}body.workspace-print #cxWorkspacePrint{display:block!important;background:#fff;color:#000;font:12pt Arial;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;line-height:1.5}body.workspace-print #cxWorkspaceDialog::backdrop{display:none!important}}';
 document.head.append(css);
}
export function closeWorkspaceRecordsDialog(){if(dialog?.open)dialog.close();dialog?.remove();dialog=null}
function open(title){
 ensureStyles();closeWorkspaceRecordsDialog();
 dialog=make('dialog',undefined,'cx');dialog.id='cxWorkspaceDialog';
 const top=make('div',undefined,'spread');top.append(make('h2',title),button('Закрыть',closeWorkspaceRecordsDialog));dialog.append(top);
 dialog.addEventListener('cancel',ev=>{ev.preventDefault();closeWorkspaceRecordsDialog()});
 document.body.append(dialog);dialog.showModal();return dialog
}
function addField(form,name,label,value,{options,multiline=false,type='text',required=false,max=180}={}){
 const wrap=make('label',label,multiline?'full':'');let control;
 if(options){control=make('select');for(const [key,title] of options){const option=make('option',title);option.value=key;control.append(option)}}
 else if(multiline){control=make('textarea');control.rows=name==='body'?12:3;control.maxLength=max}
 else{control=make('input');control.type=type;control.maxLength=max}
 control.name=name;control.value=value??'';control.required=required;wrap.append(control);form.append(wrap);return control
}
async function fetchPage(kind,after=''){
 const res=await fetch(endpoint+'?kind='+encodeURIComponent(kind)+(after?'&after='+encodeURIComponent(after):''),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(18000)});
 if(!res.ok)throw Error(await responseError(res));const v=await res.json();if(!Array.isArray(v.items))throw Error('Ответ хранилища не подтверждён.');return v
}
async function save(v){
 const res=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Ceh-Action':'save'},body:JSON.stringify(v),signal:AbortSignal.timeout(18000)});
 if(!res.ok)throw Error(await responseError(res));
 const {item}=await res.json();if(item?.id!==v.id||item.kind!==v.kind||item.rev!==v.rev+1)throw Error('Сохранение не подтверждено.');return item
}
const freshEmployee=()=>({kind:'employee',id:crypto.randomUUID(),rev:0,name:'',position:'',department:'',phone:'',email:'',status:'active',note:''});
function orderBody(order,type){
 const title=type+' · '+String(order.id).slice(0,8).toUpperCase();
 const qty=Number.isSafeInteger(order.count)&&order.count>=1?order.count:null;
 const known=confirmedPrice(order),cost=qty&&known?qty*order.unit:null;
 return [title,'','Дата: '+date(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara'}).format(new Date())),'Поставщик: ____________________','Заказчик: '+(order.customer||'Уточнить'),'','Товар: '+(order.product||'Уточнить'),'Количество: '+(qty??'Уточнить'),'Цена за единицу: '+(known?money(order.unit):'не согласована'),'Итого: '+(known?money(cost):'Сумма не согласована'),type==='Счёт'&&Number.isSafeInteger(cost)&&Number.isSafeInteger(order.paid)?'К оплате: '+money(cost-order.paid):'Срок: '+date(order.deadline),'','Реквизиты, условия и подписи: ____________________','','Черновик. Перед использованием проверьте реквизиты и условия.'].join('\n')
}
function printSaved(item){
 ensureStyles();printNode?.remove();printNode=make('pre',item.body);printNode.id='cxWorkspacePrint';document.body.append(printNode);
 const cleanup=()=>{document.body.classList.remove('workspace-print');printNode?.remove();printNode=null};
 window.addEventListener('afterprint',cleanup,{once:true});document.body.classList.add('workspace-print');
 try{window.print()}finally{cleanup();window.removeEventListener('afterprint',cleanup)}
}
function editor(item,reload=()=>{},order=null){
 if(!authorized())return;
 const employee=item.kind==='employee';
 const dlg=open(employee?'Карточка сотрудника':'Черновик документа');
 const form=make('form'),fields=make('div',undefined,'formgrid');form.append(fields);
 let currentBody,bodyControl,titleControl;
 if(employee){
  addField(fields,'name','ФИО',item.name,{required:true,max:120});addField(fields,'position','Должность',item.position,{required:true,max:100});addField(fields,'department','Отдел',item.department,{max:100});addField(fields,'phone','Рабочий телефон',item.phone,{type:'tel',max:40});addField(fields,'email','Рабочая почта',item.email,{type:'email'});
  addField(fields,'status','Статус',item.status,{options:[['active','Работает'],['archived','Архив']]});addField(fields,'note','Примечание',item.note,{multiline:true,max:1200});
  form.append(make('p','Справочник сотрудников. Сохранение карточки не выдаёт доступ к офису и не начисляет зарплату.'));
 }else{
  const docType=addField(fields,'type','Тип документа',item.type,{options:types.map(t=>[t,t])});titleControl=addField(fields,'title','Название',item.title,{required:true});
  if(order&&!confirmedPrice(order)){for(const o of docType.options)if(financial(o.value)&&o.value!==item.type)o.disabled=true;form.append(make('p',priceWarning,'warn'))}
  addField(fields,'status','Статус',item.status,{options:[['draft','Черновик'],['archived','Архив']]});
  bodyControl=addField(fields,'body','Текст',item.body,{multiline:true,required:true,max:6000});currentBody=item.body;
  docType.addEventListener('change',()=>{if(!item.rev&&order&&bodyControl.value===currentBody){currentBody=orderBody(order,docType.value);bodyControl.value=currentBody;titleControl.value=docType.value+' · '+String(order.id).slice(0,8).toUpperCase()}});
  form.append(make('p','Связан с прямым заказом '+item.orderId.slice(0,8)+'. Это редактируемый черновик, не фискальный чек и не отправка клиенту.'));
 }
 const note=make('p',item.rev?'Сохранённая версия '+item.rev:'', 'warn');note.setAttribute('role','status');form.append(note);
 const actions=make('div',undefined,'buttons'),submit=make('button','Сохранить','hot');submit.type='submit';actions.append(submit);
 if(!employee&&item.rev&&(!financial(item.type)||confirmedPrice(order)))actions.append(button('Печать сохранённой версии',()=>printSaved(item)));
 form.append(actions);dlg.append(form);
 form.addEventListener('submit',async ev=>{
  ev.preventDefault();if(!authorized())return;
  submit.disabled=true;note.textContent='Сохраняем…';
  const {updatedAt,...base}=item;
  const values=Object.fromEntries(new FormData(form));for(const k of Object.keys(values))values[k]=String(values[k]).trim();
  try{if(!employee&&values.status==='draft'&&financial(values.type)&&order&&!confirmedPrice(order))throw Error(priceWarning);const saved=await save({...base,...values});if(!dlg.isConnected||!authorized())return;closeWorkspaceRecordsDialog();reload(saved)}
  catch(err){note.textContent=err?.message||'Сохранение не подтверждено.'}
  finally{submit.disabled=false}
 })
}
export async function openWorkspaceDocument(order,reload=null){
 if(!authorized()||order?.kind!=='order'||typeof order.id!=='string')return;
 const route=location.hash;
 try{
  const res=await fetch(endpoint+'?capability=1',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(18000)});
  if(!res.ok)throw Error(await responseError(res));if((await res.json()).enabled!==true)throw Error('Хранилище не подтвердило доступ.');
 }catch(err){if(authorized()&&location.hash===route){const dlg=open('Документы');dlg.append(make('p',err?.message||'Хранилище временно недоступно.'))}return}
 if(!authorized()||location.hash!==route)return;
 const type=types[0];
 editor({kind:'document',id:crypto.randomUUID(),rev:0,orderId:order.id,type,title:type+' · '+order.id.slice(0,8).toUpperCase(),body:orderBody(order,type),status:'draft'},reload||((saved)=>editor(saved,undefined,order)),order)
}
function renderItem(item,reload,order){
 const row=make('div',undefined,'entry2'),top=make('div',undefined,'spread');
 top.append(make('strong',item.kind==='employee'?item.name:item.title),make('small',status(item.kind,item.status)));row.append(top);
 const info=item.kind==='employee'?[item.position,item.department,item.phone,item.email]:[item.type,'Заказ '+item.orderId.slice(0,8),item.updatedAt?'Обновлено '+date(item.updatedAt):''];
 row.append(make('p',info.filter(Boolean).join(' · ')));
 const actions=make('div',undefined,'buttons');actions.append(button('Открыть',()=>editor(item,reload,order),true));
 if(item.kind==='document'&&(!financial(item.type)||confirmedPrice(order)))actions.append(button('Печать',()=>printSaved(item)));
 row.append(actions);return row
}
export function mountWorkspaceRecords(section,kind,orders=[]){
 if(!section||!['employee','document'].includes(kind)||section.querySelector('[data-workspace-records]'))return;
 ensureStyles();const host=make('section',undefined,'panel2');host.dataset.workspaceRecords=kind;
 section.append(host);const staff=kind==='employee';
 host.append(make('h2',staff?'Справочник сотрудников':'Сохранённые документы'),make('p',staff?'Карточки сохраняются в закрытом офисе, доступны после повторного входа.':'Черновики по прямым заказам остаются в журнале после закрытия окна.'));
 const actions=make('div',undefined,'buttons'),message=make('p','Проверяем доступ…'),list=make('div');message.setAttribute('role','status');host.append(actions,message,list);
 let cursor='',busy=false;
 const reload=()=>{cursor='';list.replaceChildren();void load(false)};
 const create=staff?button('Добавить сотрудника',()=>editor(freshEmployee(),reload),true):null;
 if(create){create.disabled=true;actions.append(create)}
 if(!staff){
  const select=make('select');select.setAttribute('aria-label','Прямой заказ для документа');
  const initial=make('option','Выберите прямой заказ');initial.value='';select.append(initial);
  for(const order of orders.filter(o=>o.kind==='order'&&o.stage!=='Отменён')){const option=make('option',(order.customer||'Клиент')+' · '+order.product);option.value=order.id;select.append(option)}
  const doc=button('Создать документ',()=>{const order=orders.find(o=>o.id===select.value);if(order)openWorkspaceDocument(order,reload)},true);doc.disabled=true;
  let loaded=false;select.addEventListener('change',()=>doc.disabled=!loaded||!select.value);
  select.disabled=true;actions.append(select,doc);
  host.addEventListener('workspace-loaded',()=>{loaded=true;select.disabled=false;doc.disabled=!select.value});
  if(orders.length===0)host.append(make('p','Сначала создайте прямой заказ в разделе «Продажи».'))
 }
 const refresh=button('Обновить список',reload),more=button('Показать ещё',()=>void load(true));more.hidden=true;actions.append(refresh);host.append(more);
 async function load(append){
  if(busy||!host.isConnected)return;busy=true;refresh.disabled=true;more.disabled=true;message.textContent='Загрузка…';
  try{
   if(!authorized())throw Error('Войдите как владелец офиса.');
   const page=await fetchPage(kind,append?cursor:'');
   if(!host.isConnected||!authorized())return;
   if(!append)list.replaceChildren();
   for(const item of page.items)list.append(renderItem(item,reload,orders.find(o=>o.id===item.orderId)));
   cursor=page.after||'';more.hidden=!cursor;
   message.textContent=list.childElementCount?'Загружено '+list.childElementCount+' записей.':staff?'Сотрудников пока нет.':'Документов пока нет.';
   if(create)create.disabled=false;host.dispatchEvent(new Event('workspace-loaded'));
  }catch(err){if(host.isConnected)message.textContent=err?.message||'Не удалось загрузить список.'}
  finally{busy=false;refresh.disabled=false;more.disabled=false}
 }
 void load(false)
}
