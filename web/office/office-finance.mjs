import {renderFinancialEvidence} from './ceh-finance-analysis.mjs?v=20261229';
// This view selects canonical amounts. It never sums settlement, costs or tax again.
export function financeOverview(pnl,management){
 const verified=pnl?.verified===true;
 return [
 {label:verified?'Чистая прибыль':'Расчётная прибыль',amount:verified?pnl.finalProfitKopecks:management?.profitKopecks??null,note:verified?'Источники закрыты':management?.provisional?'Предварительно · период и налог не закрыты':'Управленческий итог; не окончательное закрытие'},
 {label:'Результат маркетплейсов',amount:management?.visibleContributionKopecks??pnl?.knownChannelsTotalKopecks??null,note:pnl?((management?.visibleContributionProvisional?'Предварительно · ':'')+(management?.visibleChannelCount??pnl.knownChannelCount)+' из 3 каналов · до общих расходов и налога'):'Ожидаем данные'},
 {label:'Дополнительные расходы',amount:pnl?.sharedExpenseTotalKopecks??null,note:pnl?.sharedExpensesComplete===true?'Полнота регистра подтверждена':'Известный регистр; полнота расходов не подтверждена'},
 {label:'АУСН в расчёте',amount:management?.taxKopecks??null,note:management?.taxHint||'Источник не подтверждён'}
 ];
}
if(typeof document!=='undefined'){
 const root=document.getElementById('officeFinanceMetrics');if(root){
  const period=document.getElementById('officeFinanceMonth'),canonical=document.getElementById('ceoMonth');
  const sync=()=>{period.value=canonical.value};sync();
  const evidence=document.createElement('div');evidence.id='cehFinanceEvidence';evidence.className='ceh-evidence-charts';root.after(evidence);
  const analytics=document.createElement('div');analytics.id='cehAnalyticsFinanceCharts';analytics.className='ceh-evidence-charts';document.querySelector('[data-section="analytics"] .page-heading')?.after(analytics);
  const authLogin=document.getElementById('officeAuthLogin');
  const render=(pnl,management,interim)=>{if(authLogin&&!authLogin.hidden){pnl=null;management=null;interim=null;}root.replaceChildren(...financeOverview(pnl,management).map(x=>{const a=document.createElement('article');a.className='office-kpi';for(const [tag,text]of [['span',x.label],['strong',Number.isSafeInteger(x.amount)?new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(x.amount/100):'Нет подтверждения'],['small',x.note]]){const el=document.createElement(tag);el.textContent=text;a.append(el)}return a}));renderFinancialEvidence(evidence,{pnl,management,interim},{includeSummary:false});if(analytics.isConnected)renderFinancialEvidence(analytics,{pnl,management,interim});};
  const snapshot=document.getElementById('businessPnl')?.officePnlSnapshot;render(snapshot?.pnl||null,snapshot?.management,snapshot?.interim);document.addEventListener('office:pnl-rendered',e=>{sync();render(e.detail?.pnl,e.detail?.management,e.detail?.interim)});
  if(authLogin)new MutationObserver(()=>{if(!authLogin.hidden)render(null)}).observe(authLogin,{attributes:true,attributeFilter:['hidden']});
  canonical.addEventListener('change',()=>{sync();render(null)});period.addEventListener('change',()=>{canonical.value=period.value;canonical.dispatchEvent(new Event('change',{bubbles:true}))});
  document.getElementById('officeFinanceRefresh').addEventListener('click',()=>{render(null);document.getElementById('businessPnlRefresh').click()});
  const h=document.querySelector('#ceoBoard h1');if(h){const title=document.createElement('h2');title.textContent='Управленческий расчёт · после известных затрат';h.replaceWith(title)}
  const ozon=document.querySelector('[data-section="ozonProfit"]');if(ozon){const a=document.createElement('a');a.className='button light';a.href='#ozonFinance';a.textContent='Источники и сверка начислений Ozon';ozon.querySelector('.office-tabs')?.after(a)}
 }
}
