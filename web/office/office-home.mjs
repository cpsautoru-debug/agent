// UI projection only. Canonical financial calculations remain in business-pnl.
export function homeFinance(pnl){
 return {month:pnl?.month||null,profit:pnl?.verified===true&&Number.isSafeInteger(pnl.finalProfitKopecks)?pnl.finalProfitKopecks:null,channels:(pnl?.channels||[]).map(c=>({id:c.id,amount:Number.isSafeInteger(c.profitKopecks)?c.profitKopecks:null})),missing:(pnl?.channels||[]).filter(c=>c.status==='unknown').length};
}
// Read-only assessment: incomplete evidence must never become a confirmed zero.
export function assessHomeEvidence({orders,inventory,financial}={}){
 const entries=orders?.data?.orders;
 const orderComplete=Array.isArray(entries)&&orders?.data?.coverageDiagnostics?.complete===true;
 const review=Array.isArray(entries)?entries.filter(o=>o.queue_bucket==='review').length:null;
 const low=Number.isSafeInteger(inventory?.lowMeterRows)&&inventory.lowMeterRows>=0?inventory.lowMeterRows:null;
 const stockComplete=low!==null&&inventory?.complete===true;
 const pnl=financial?.pnl;
 const financeComplete=pnl?.verified===true&&Number.isSafeInteger(pnl.finalProfitKopecks);
 const warnings=[];
 if(review>0)warnings.push({level:'action',title:'Заказы требуют уточнения',detail:review+' в загруженной очереди',href:'#orders'});
 if(!orderComplete)warnings.push({level:'unknown',title:'Охват заказов не подтверждён',detail:'Отсутствие заказов или проблем не доказано',href:'#orders'});
 if(low>0)warnings.push({level:'action',title:'Материалы ниже 40 м',detail:low+' строк в загруженной выборке',href:'#warehouse/low'});
 if(!stockComplete)warnings.push({level:'unknown',title:'Остатки не подтверждены полностью',detail:'Проверить полноту обхода складов',href:'#warehouse'});
 warnings.push({level:'unknown',title:'Сроки производства не подтверждены',detail:'Число просрочек неизвестно',href:'#production'});
 if(!financeComplete)warnings.push({level:'unknown',title:'Чистая прибыль не подтверждена',detail:'Не использовать предварительный результат как закрытый период',href:'#finance'});
 return {review,low,orderComplete,stockComplete,financeComplete,warnings};
}
if(typeof document!=='undefined'){
 const home=document.getElementById('officeHome'),finance=document.querySelector('[data-section="finance"]'),board=document.getElementById('ceoBoard');
 if(home&&finance&&board){
  finance.append(board);document.getElementById('officeFinanceSummary')?.remove();
  const controls=board.querySelector('.executive-controls');if(controls)home.querySelector('header').append(controls);
  for(const id of ['ceoOzonValue','ceoWbValue','ceoYandexValue','ceoOzonAuditValue']){const card=document.getElementById(id)?.closest('article');if(card)document.getElementById('officeHomeSources').append(card)}
  const names={ozon:'Ozon',wb:'Wildberries',yandex:'Яндекс Маркет'},links={ozon:'#ozonProfit',wb:'#wbFinance',yandex:'#yandexFinance'};
  const money=n=>Number.isSafeInteger(n)?new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n/100):'Н/Д';
  function card(title,value,note,href){const a=document.createElement('a');a.className='office-kpi';a.href=href;for(const [tag,text]of [['span',title],['strong',value],['small',note]]){const e=document.createElement(tag);e.textContent=text;a.append(e)}return a}
  function render(pnl,management){
   const x=homeFinance(pnl),confirmed=x.profit!==null;
   const amount=confirmed?x.profit:management?.profitKopecks;
   const valid=Number.isSafeInteger(amount);
   const goal=50000000;
   const hero=card(confirmed?'Чистая прибыль':'Расчётная прибыль',valid?money(amount):'Н/Д',confirmed?'Источники подтверждены':valid?'Управленческий расчёт · финальная сверка не завершена':'Ожидаем полный управленческий расчёт','#finance');
   hero.classList.add('office-home-profit');
   const goalText=document.createElement('small');
   goalText.textContent='Цель: '+money(goal)+(valid?' · '+Math.round(amount/goal*100)+'%'+(confirmed?'':' (предварительно)'):'');
   hero.append(goalText);
   document.getElementById('officeHomeMetrics').replaceChildren(hero,
    card('Результат каналов',money(pnl?.knownChannelsTotalKopecks),pnl?String(pnl.knownChannelCount)+' из 3 каналов · до общих расходов и налога':'Ожидаем данные','#finance'),
    card('Общие расходы',money(pnl?.sharedExpenseTotalKopecks),pnl?.sharedExpensesComplete===true?'Подтверждено':'Известные расходы · полнота не подтверждена','#finance'),
    card('Налог',money(management?.taxKopecks),management?.taxHint||'Ожидаем данные','#finance'));
   document.getElementById('officeHomeChannels').replaceChildren(...['ozon','wb','yandex'].map(id=>card(names[id],money(x.channels.find(c=>c.id===id)?.amount),'После известных прямых затрат',links[id])));
   const reconciliation=document.getElementById('officeHomeReconciliation');if(reconciliation)reconciliation.textContent=confirmed?'Период закрыт':pnl?'Финальная сверка не завершена':'Ожидаем источники';
  }
  window.addEventListener('ms:production-inventory-ready',event=>{const n=document.getElementById('officeHomeInventory'),d=event.detail;if(n)n.textContent=d&&Number.isSafeInteger(d.lowMeterRows)?d.lowMeterRows+' строк меньше 40 м · '+(d.complete?'обход завершён':'выборка неполная'):'Требуется проверка остатков'});
  const applyStockFilter=()=>{if(location.hash==='#warehouse/low'){const select=document.getElementById('msInventoryCategory');if(select){select.value='low';select.dispatchEvent(new Event('change',{bubbles:true}))}}};window.addEventListener('hashchange',applyStockFilter);applyStockFilter();

  // Daily actions: read-only projection of existing source snapshots.
  const daily=home.querySelector('.office-action-grid');
  if(daily?.parentElement&&daily.previousElementSibling){
   daily.previousElementSibling.textContent='Требует внимания сегодня';
   const panel=daily.parentElement;
   const list=daily;
   const note=document.createElement('p');note.textContent='Приоритеты — рекомендации; ответственные — предлагаемые роли. Неполная выборка не подтверждает отсутствие проблем.';
   panel.append(note);
   let orders=document.getElementById('persistentOrdersTable')?.officeOrdersSnapshot||null,inventory=null,financial=document.getElementById('businessPnl')?.officePnlSnapshot||null;
   const alerts=document.createElement('section');alerts.className='office-panel';
   const alertsTitle=document.createElement('h2');alertsTitle.textContent='Критические ситуации и ограничения данных';
   const alertsList=document.createElement('div');alertsList.className='office-action-grid';
   const evidence=document.createElement('p');alerts.append(alertsTitle,alertsList,evidence);panel.append(alerts);
   function dailyRender(){
    const status=assessHomeEvidence({orders,inventory,financial});
    alertsList.replaceChildren(...status.warnings.map(w=>{
     const a=document.createElement('a');a.href=w.href;
     const title=document.createElement('strong');title.textContent=(w.level==='action'?'Требует действия: ':'Не подтверждено: ')+w.title;
     const detail=document.createElement('small');detail.textContent=w.detail;a.append(title,detail);return a;
    }));
    evidence.textContent='Достоверность: заказы — '+(status.orderComplete?'охват подтверждён':'не подтверждён')+'; склад — '+(status.stockComplete?'обход подтверждён':'не подтверждён')+'; финансы — '+(status.financeComplete?'период подтверждён':'не подтверждён')+'; сроки производства — неизвестны.';
    const entries=orders?.data?.orders;
    const active=Array.isArray(entries)?entries.filter(o=>['active','review'].includes(o.queue_bucket)):null;
    const review=active?.filter(o=>o.queue_bucket==='review').length;
    const checks=new Map((orders?.data?.fulfillment||[]).map(c=>[c.orderKey,c]));
    const sewing=active?.filter(o=>o.items?.length&&checks.get(o.order_key)?.lines?.length===o.items.length&&checks.get(o.order_key).lines.some(l=>l.status==='sewing_required')).length;
    const sewingKnown=status.orderComplete&&active!==null&&active.every(o=>o.items?.length&&checks.get(o.order_key)?.lines?.length===o.items.length);
    const low=Number.isSafeInteger(inventory?.lowMeterRows)&&inventory.lowMeterRows>=0?inventory.lowMeterRows:null;
    const pnl=financial?.pnl;
    const rows=[
     [review>0?1:2,'Заказы: проверить очередь',active===null?'Очередь не загружена':active.length+' активных/на уточнении; '+review+' на уточнении; '+(sewingKnown?sewing+' с признаком потребности в пошиве. ':'Потребность в пошиве подтверждена не для всех заказов. ')+(orders?.data?.coverageDiagnostics?.complete===true?'Охват подтверждён':'Охват не доказан'),'Ольга','#orders'],
     [2,'Производство: проверить сроки','Общий источник сроков не подтверждён; число просрочек неизвестно. Проверить задания вручную.','Старшая швея','#production'],
     [low>0?1:2,'Материалы: проверить дефицит',low===null?'Остатки не загружены':low+' строк менее 40 м; '+(inventory.complete===true?'обход завершён':'выборка неполная')+'. Отрицательные остатки проверить отдельно.','Илья','#warehouse/low'],
     [status.financeComplete?3:2,'Финансы: проверить сверку',status.financeComplete?'Выбранный период подтверждён; проверить текущие обязательства.':pnl?'Финальная сверка не завершена; не считать прибыль подтверждённой.':'Финансовые источники не загружены.','Руководитель / Ольга','#finance']
    ];
    list.replaceChildren(...rows.sort((a,b)=>a[0]-b[0]).map(([priority,title,detail,owner,href])=>{const a=document.createElement('a');a.href=href;for(const [tag,value] of [['small','Приоритет '+priority+' · '+owner],['strong',title],['span',detail]]){const el=document.createElement(tag);el.textContent=value;a.append(el)}return a}));
   }
   document.addEventListener('office:orders-rendered',e=>{orders=e.detail;dailyRender()});
   window.addEventListener('ms:production-inventory-ready',e=>{inventory=e.detail;dailyRender()});
   document.addEventListener('office:pnl-rendered',e=>{financial=e.detail;dailyRender()});
   document.getElementById('ceoMonth')?.addEventListener('change',()=>{financial=null;dailyRender()});
   dailyRender();
  }
  const snapshot=document.getElementById('businessPnl')?.officePnlSnapshot;render(snapshot?.pnl||null,snapshot?.management);document.addEventListener('office:pnl-rendered',e=>render(e.detail.pnl,e.detail.management));
  document.getElementById('ceoMonth')?.addEventListener('change',()=>render(null));
 }
}
