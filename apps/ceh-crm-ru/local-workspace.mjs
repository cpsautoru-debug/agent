// This page uses the same private workspace module after owner role confirmation.
const target=document.getElementById('workspaceOwner'),tabs=document.getElementById('workspaceTabs');
let closeDialog=()=>{};
async function openWorkspace(){
 if(!target||!tabs)return;
 try{
  const role=await fetch('/api/ceh/local-role',{cache:'no-store',credentials:'same-origin'});if(!role.ok||(await role.json()).role!=='owner')return;
  target.hidden=false;
  // The shared workspace module checks this owner marker before any request.
  const authMarker=document.createElement('span');authMarker.id='officeAuthLogin';authMarker.hidden=true;target.append(authMarker);
  const status=document.createElement('p');status.textContent='Проверяем подключение сотрудников и документов…';tabs.replaceChildren(status);
  const available=await fetch('/api/ceh/workspace-records?capability=1',{cache:'no-store',credentials:'same-origin'});
  if(!available.ok){status.textContent='Модуль сотрудников и документов ещё не установлен.';return}
  const module=await import('/ceh-workspace-records.mjs');closeDialog=module.closeWorkspaceRecordsDialog;
  const r=await fetch('/api/ceh/crm',{cache:'no-store',credentials:'same-origin'}),data=r.ok?await r.json():{items:[]};
  status.textContent=data.after?'Для выбора документа загружена первая страница CRM (до 200 заказов).':'Справочник сотрудников и сохранённые документы.';
  const staff=document.createElement('div'),docs=document.createElement('div');tabs.append(staff,docs);
  module.mountWorkspaceRecords(staff,'employee');module.mountWorkspaceRecords(docs,'document',Array.isArray(data.items)?data.items:[]);
 }catch{if(target&&!target.hidden)tabs.textContent='Раздел временно недоступен.'}
}
window.addEventListener('pagehide',()=>{closeDialog();tabs?.replaceChildren();target?.querySelector('#officeAuthLogin')?.remove();if(target)target.hidden=true});
window.addEventListener('pageshow',ev=>{if(ev.persisted)void openWorkspace()});
void openWorkspace();
