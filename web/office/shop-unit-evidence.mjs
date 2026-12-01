// Read-only SKU evidence. Never attribute all-shop monetary totals to SAD.
import {monthValid,adaptYandex} from './sales-analytics-core.mjs';
const int=Number.isSafeInteger;
export function sadUnitEvidence(month,d){
 if(!monthValid(month)||d?.evidence?.netProfitKopecks!==null)return null;
 const a=adaptYandex(month,d);
 if(a.status!=='saved_summary'||a.sold===null||a.returned===null||!a.rows.length)return null;
 const raw=d.evidence.skus.filter(x=>x.partnerId===149082506);
 return raw.map(x=>{
  const cost=['matched_exact','matched_owner'].includes(x.costStatus)&&int(x.costKopecks)&&x.costKopecks>0&&x.costKopecks<=100000000?x.costKopecks:null;
  const total=cost!==null&&int(cost*x.deliveredUnits)?cost*x.deliveredUnits:null;
  return {sku:x.shopSku,name:String(x.name||''),sold:x.deliveredUnits,returned:x.returnedUnits,cost,total,payout:null,contribution:null,netProfit:null,approvedBudget:null,review:cost===null?'Уточнить себестоимость':x.returnedUnits>=3&&x.deliveredUnits>0&&x.returnedUnits/x.deliveredUnits>=0.1?'Проверить возвраты':'Нужен доход по SKU'};
 }).sort((a,b)=>b.sold-a.sold||a.sku.localeCompare(b.sku));
}
// Rank only comparable, confirmed contribution within one WB report cohort.
// Unknown values stay outside the ranking. Never rank mixed periods or call it net profit.
export function wbContributionRanking(rows){
 if(!Array.isArray(rows))return [];
 return rows.filter(x=>int(x.contribution)&&int(x.sold)&&x.sold>0).slice().sort((a,b)=>b.contribution-a.contribution||a.sku.localeCompare(b.sku)).map(x=>({...x,signal:x.contribution<0?'Отрицательный вклад: проверить расходы и цену':x.contribution>0?'Положительный вклад: проверить полную прибыль':'Нулевой вклад',netProfit:null,approvedBudget:null}));
}

export function sadQuantityEvidence(month,d){
 if(!monthValid(month)||d?.code!=='sad_sales_sku'||d.month!==month||d.campaignId!==149082506||d.readOnly!==true||d.changedRecords!==0||d.coverageComplete!==true||!Array.isArray(d.rows)||d.rows.length>500)return null;
 const seen=new Set(),rows=[];
 for(const x of d.rows){if(!x||typeof x.sku!=='string'||!x.sku||seen.has(x.sku)||!int(x.sold)||x.sold<0||!int(x.returned)||x.returned<0)return null;seen.add(x.sku);const total=x.sold>0&&int(x.costKopecks)&&x.costKopecks>0&&x.costKopecks%x.sold===0&&x.costKopecks/x.sold<=100000000?x.costKopecks:null;const cost=total===null?null:total/x.sold;rows.push({sku:x.sku,name:String(x.name||''),sold:x.sold,returned:x.returned,cost,total,payout:null,contribution:null,netProfit:null,approvedBudget:null,review:cost===null?'Нужна сверка себестоимости и дохода':'Себестоимость из расчёта Сад; нужен доход после услуг'});}
 return rows.sort((a,b)=>b.sold-a.sold||a.sku.localeCompare(b.sku));
}

// Historical WB article matches are review evidence, not physical identity
// attestations. No automatic transfer to a confirmed cost ledger.
export function attachSadWbCostReview(month,rows,audit){
 if(!monthValid(month)||!Array.isArray(rows)||audit?.code!=='unified_finance_source_audit'||audit.month!==month||audit.readOnly!==true||audit.changedRecords!==0||audit.wb?.status!=='ready'||!Array.isArray(audit.wb.entries)||audit.wb.entries.length>2000)return rows;
 const [y,m]=month.split('-').map(Number),start=month+'-01',end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
 return rows.map(x=>{
  if(x.cost!==null)return x;
  const overlap=audit.wb.entries.filter(c=>c?.vendorCode===x.sku&&typeof c.validFrom==='string'&&c.validFrom<=end&&(c.validTo===null||typeof c.validTo==='string'&&c.validTo>=start));
  if(overlap.length!==1)return {...x,review:overlap.length?'Конфликт версий WB — проверить':'Нет точной нормы WB за период'};
  const c=overlap[0];
  if(c.status!=='confirmed'||c.validFrom>start||(c.validTo!==null&&c.validTo<end)||!int(c.costKopecks)||c.costKopecks<=0||c.costKopecks>100000000)return {...x,review:'Норма WB не подтверждена на весь период'};
  const estimate=int(c.costKopecks*x.sold)?c.costKopecks*x.sold:null;
  return {...x,candidateCost:c.costKopecks,candidateTotal:estimate,candidateSource:'WB_EXACT_ARTICLE_FULL_MONTH',review:'Точный артикул WB: подтвердить идентичность изделия и вид себестоимости'};
 });
}

export function sadOrderReview(month,jobs,orders,realization){
 if(!monthValid(month)||jobs?.code!=='yandex_report_jobs_saved'||jobs.readOnly!==true||!Array.isArray(jobs.jobs))return null;
 const matches=(scope,type)=>jobs.jobs.filter(x=>x.month===month&&x.scope===scope&&x.reportType===type&&x.status==='DONE');
 if(matches('all','orders').length!==1||matches('149082506','realization').length!==1)return null;
 const verified=x=>x?.code==='yandex_report_archive_audited'&&x.readOnly===true&&x.changedRecords===0&&Array.isArray(x.sheets);
 if(!verified(orders)||!verified(realization))return null;
 const o=orders.sheets.find(x=>x.sheet==='services_and_orders_margin.json'),r=realization.sheets.find(x=>x.sheet==='delivered.json');
 if(!o||!r||!Array.isArray(o.marginOrderLedger)||!Array.isArray(r.deliveryOrderLedger)||o.rows!==o.marginOrderLedger.length||r.rows!==r.deliveryOrderLedger.length||o.rows>2000||r.rows>2000||o.duplicateOrderIds!==0||o.ordersWithIds!==o.rows)return null;
 const id=x=>typeof x==='string'&&/^\d{1,20}$/.test(x);
 const map=new Map(),delivered=new Map();
 for(const x of o.marginOrderLedger){if(!id(x.orderId)||map.has(x.orderId)||!int(x.incomeKopecks))return null;map.set(x.orderId,x.incomeKopecks);}
 for(const x of r.deliveryOrderLedger){if(!id(x.orderId)||typeof x.shopSku!=='string'||!x.shopSku||!int(x.units)||x.units<0)return null;const set=delivered.get(x.orderId)||new Set();set.add(x.shopSku);delivered.set(x.orderId,set);}
 let matched=0,multi=0;for(const [key,skus] of delivered){if(map.has(key))matched++;if(skus.size>1)multi++;}
 // A realization row does not establish full order composition. Never assign
 // order-level income to a SKU simply because it is the sole delivered SKU.
 return {orders:delivered.size,matched,unmatched:delivered.size-matched,multiSku:multi,skuIncomeVerified:false,netProfit:null};
}

// Income from delivered orders only. No allocation of multi-SKU order income,
// no inference of sale units from payment rows, and no second service deduction.
export function sadSkuIncomeEvidence(month,orders,realization,quantityRows){
 const verified=x=>x?.code==='yandex_report_archive_audited'&&x.readOnly===true&&x.changedRecords===0&&Array.isArray(x.sheets);
 if(!monthValid(month)||!verified(orders)||!verified(realization)||!Array.isArray(quantityRows)||quantityRows.length>500)return null;
 const t=orders.sheets.find(x=>x.sheet==='orders_and_offers_transactions.json'),o=orders.sheets.find(x=>x.sheet==='services_and_orders_margin.json'),r=realization.sheets.find(x=>x.sheet==='delivered.json');
 const ledger=(s,k)=>s&&int(s.rows)&&s.rows>=0&&s.rows<=2000&&Array.isArray(s[k])&&s[k].length===s.rows;
 if(!ledger(t,'orderCompositionLedger')||!ledger(o,'marginOrderLedger')||!ledger(r,'deliveryOrderLedger')||o.duplicateOrderIds!==0||o.ordersWithIds!==o.rows)return null;
 const id=x=>typeof x==='string'&&/^\d{1,20}$/.test(x);
 const sku=x=>typeof x==='string'&&x.length>0&&x.length<=150;
 const transactions=new Map(),margin=new Map(),delivered=new Map(),qty=new Map();
 for(const x of t.orderCompositionLedger){if(!id(x?.orderId))return null;const a=transactions.get(x.orderId)||[];a.push(x);transactions.set(x.orderId,a);}
 for(const x of o.marginOrderLedger){if(!id(x?.orderId)||margin.has(x.orderId))return null;margin.set(x.orderId,x);}
 for(const x of quantityRows){if(!sku(x?.shopSku)||qty.has(x.shopSku)||x.partnerId!==149082506||!int(x.deliveredUnits)||x.deliveredUnits<0||!int(x.returnedUnits)||x.returnedUnits<0)return null;qty.set(x.shopSku,{sku:x.shopSku,name:String(x.name||''),sold:x.deliveredUnits,returned:x.returnedUnits,coveredUnits:0,deliveryUnits:0,income:0,blockedOrders:0});}
 for(const x of r.deliveryOrderLedger){if(!id(x?.orderId)||!sku(x.shopSku)||!int(x.units)||x.units<=0||!qty.has(x.shopSku))return null;const a=delivered.get(x.orderId)||[];a.push(x);delivered.set(x.orderId,a);const q=qty.get(x.shopSku);q.deliveryUnits+=x.units;if(!int(q.deliveryUnits))return null;}
 let matchedOrders=0,unmatchedOrders=0,matchedIncome=0;
 const blockedReasons={composition:0,shop:0,quantity:0,margin:0,returns:0};
 for(const [key,lines] of delivered){
  const codes=new Set(lines.map(x=>x.shopSku)),tx=transactions.get(key)||[],m=margin.get(key);
  const x=lines[0],q=qty.get(x.shopSku);
  // One transaction item row and one delivered item row: do not deduplicate
  // repeated payment rows or infer full order composition from delivery alone.
  const reason=lines.length!==1||tx.length!==1||tx[0].shopSku!==x.shopSku?'composition':tx[0].partnerId!==149082506||m?.partnerId!==149082506?'shop':tx[0].units!==x.units||tx[0].transferred!==x.units?'quantity':!int(m.incomeKopecks)?'margin':q.returned!==0?'returns':null;
  if(reason){blockedReasons[reason]++;unmatchedOrders++;for(const code of codes)qty.get(code).blockedOrders++;continue;}
  q.coveredUnits+=x.units;q.income+=m.incomeKopecks;matchedIncome+=m.incomeKopecks;matchedOrders++;
  if(![q.coveredUnits,q.income,matchedIncome].every(int))return null;
 }
 const rows=[...qty.values()].map(q=>{
  if(q.deliveryUnits!==q.sold)return null;
  const complete=q.sold>0&&q.returned===0&&q.coveredUnits===q.sold&&q.blockedOrders===0;
  return {sku:q.sku,name:q.name,sold:q.sold,returned:q.returned,coveredUnits:q.coveredUnits,income:complete?q.income:null};
 }).sort((a,b)=>b.sold-a.sold||a.sku.localeCompare(b.sku));
 if(rows.some(x=>x===null))return null;
 return {source:'SAD_DELIVERED_ORDER_AFTER_SERVICES',rows,matchedOrders,unmatchedOrders,matchedIncome,blockedReasons,verifiedSkuCount:rows.filter(x=>x.income!==null).length,netProfit:null};
}

export function sadFinancialRows(month,d){
 if(!monthValid(month)||d?.code!=='sad_order_review'||d.month!==month||d.campaignId!==149082506||d.readOnly!==true||d.changedRecords!==0||d.netProfit!==null)return null;
 const e=d.incomeEvidence;
 if(e?.source!=='SAD_DELIVERED_ORDER_AFTER_SERVICES'||e.netProfit!==null||!Array.isArray(e.rows)||e.rows.length>500||![e.matchedOrders,e.unmatchedOrders,e.verifiedSkuCount].every(x=>int(x)&&x>=0)||!int(e.matchedIncome)||e.matchedOrders+e.unmatchedOrders!==d.orders)return null;
 const rows=sadQuantityEvidence(month,{code:'sad_sales_sku',month,campaignId:149082506,readOnly:true,changedRecords:0,coverageComplete:true,rows:e.rows});
 if(!rows)return null;
 const lookup=new Map(e.rows.map(x=>[x.sku,x]));
 if(e.verifiedSkuCount!==e.rows.filter(x=>int(x.income)).length)return null;
 for(const x of rows){const a=lookup.get(x.sku);if(!int(a.coveredUnits)||a.coveredUnits<0||a.coveredUnits>x.sold||!(a.income===null||int(a.income)&&a.coveredUnits===x.sold&&x.sold>0&&x.returned===0))return null;x.payout=a.income;x.review=a.income===null?'Доход по всем заказам SKU не подтверждён':'Доход после услуг подтверждён; нужна себестоимость';}
 return rows;
}
