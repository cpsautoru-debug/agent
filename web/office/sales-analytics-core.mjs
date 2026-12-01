// Read-only analytics: preserve source definitions, never sum incompatible money.
export const monthValid=m=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(m||'');
export function previousClosedMonth(m){if(!monthValid(m))throw Error('invalid_month');const d=new Date(m+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);}
const integer=Number.isSafeInteger;
const count=n=>integer(n)&&n>=0;
const sum=a=>{let n=0;for(const x of a){if(!count(x)||!integer(n+x))return null;n+=x;}return n;};
const empty=(channel,meaning)=>({channel,meaning,amount:null,sold:null,returned:null,rows:[],status:'unavailable'});
export function adaptOzon(month,d){
 const out=empty('Ozon','Выручка по XLSX до возвратов');
 const a=d?.apiContribution;
 if(d?.target==='ce9dd331-929d-4c3e-9073-368de3346bc9'&&a?.month===month&&a.source==='OZON_SELLER_API'&&a.mismatchedOperations===0&&Array.isArray(a.skuAnalytics)&&a.skuAnalytics.every(x=>count(x.soldUnits)&&count(x.returnedUnits))&&sum(a.skuAnalytics.map(x=>x.soldUnits))===a.soldUnits&&sum(a.skuAnalytics.map(x=>x.returnedUnits))===a.returnedUnits){return {...out,meaning:'Продажи по API до возвратов',amount:a.salesKopecks,promotion:a.promotionEvidence,sold:a.soldUnits,returned:a.returnedUnits,status:a.coveredDays===a.expectedDays?'api_period':'api_partial',rows:a.skuAnalytics.map(x=>({sku:String(x.sku),name:'',sold:x.soldUnits,returned:x.returnedUnits,margin:x.marginBeforeOtherFeesKopecks,basis:'После комиссии, до прочих удержаний'}))};}
 const r=d?.result?.report;
 if(d?.target!=='ce9dd331-929d-4c3e-9073-368de3346bc9'||d?.configuration?.month?.month!==month||r?.periodVerified!==true||!integer(r.salesKopecks))return out;
 out.amount=r.salesKopecks;out.status='source_report';
 if(r.quantityVerified===true&&Array.isArray(d.result.skuRows)){
  const rows=d.result.skuRows.filter(x=>count(x.soldUnits)&&count(x.returnedUnits));
  if(rows.length===d.result.skuRows.length&&rows.length>0){out.rows=rows.map(x=>({sku:String(x.sku),name:x.name||'',sold:x.soldUnits,returned:x.returnedUnits}));out.sold=sum(rows.map(x=>x.soldUnits));out.returned=sum(rows.map(x=>x.returnedUnits));}
 }
 return out;
}
export function adaptWb(month,d){
 const out=empty('Wildberries','К перечислению за продажи до возвратов и отдельных удержаний');
 const a=d?.apiContribution;
 if(d?.code==='wb_month_settlement'&&d.month===month&&d.source==='WB_FINANCE_API_D1'&&d.readOnly===true&&d.changedRecords===0&&Array.isArray(a?.skuAnalytics)&&a.skuAnalytics.every(x=>count(x.soldUnits)&&count(x.returnedUnits))&&sum(a.skuAnalytics.map(x=>x.soldUnits))===a.soldUnits&&sum(a.skuAnalytics.map(x=>x.returnedUnits))===a.returnedUnits)return {...out,amount:d.productPayoutKopecks,sold:a.soldUnits,returned:a.returnedUnits,status:d.reportPeriodCovered?'api_period':'api_partial',rows:a.skuAnalytics.map(x=>({sku:x.sku,name:'',sold:x.soldUnits,returned:x.returnedUnits,margin:x.contributionBeforeUnallocatedFeesKopecks,basis:'После отнесённых удержаний WB'}))};
 if(d?.code!=='wb_month_settlement'||d.month!==month||d.readOnly!==true||d.changedRecords!==0||d.source!=='WB_FINANCE_API_D1'||d.reportPeriodCovered!==true||d.settlementReconciled!==true||!integer(d.productPayoutKopecks))return out;
 out.amount=d.productPayoutKopecks;out.status='source_report';return out;
}
export function adaptYandex(month,d){
 const out=empty('Яндекс Маркет · Сад','Доход после услуг (только Сад)');
 if(d?.code!=='yandex_month_evidence_available'||d.month!==month||d.readOnly!==true||d.sourceKind!=='owner_browser_audited_summary'||d.evidence?.ownerEntity!=='ИП Жилина Ольга')return out;
 const e=d.evidence;
 // All-shop monetary evidence is deliberately excluded from SAD analytics.
 if(month<'2026-10'||!Array.isArray(e.skus)||!Array.isArray(e.issues)||e.issues.some(x=>x.partnerId===149082506)||!e.skus.some(x=>x.partnerId===149082506))return out;
 const rows=e.skus.filter(x=>x.partnerId===149082506);
 if(rows.some(x=>typeof x.shopSku!=='string'||!x.shopSku||!count(x.deliveredUnits)||!count(x.returnedUnits))||new Set(rows.map(x=>x.shopSku)).size!==rows.length)return out;
 out.rows=rows.map(x=>({sku:x.shopSku,name:x.name||'',sold:x.deliveredUnits,returned:x.returnedUnits}));
 out.sold=sum(rows.map(x=>x.deliveredUnits));out.returned=sum(rows.map(x=>x.returnedUnits));out.status='saved_summary';return out;
}
export function attachWbSku(month,out,d){
 if(d?.code!=='wb_sales_sku'||d.month!==month||d.readOnly!==true||d.changedRecords!==0||d.coverageComplete!==true||!Array.isArray(d.rows)||d.rows.length>500)return out;
 const rows=d.rows;if(rows.some(x=>typeof x.sku!=='string'||!x.sku||!count(x.sold)||!count(x.returned))||new Set(rows.map(x=>x.sku)).size!==rows.length)return out;
 return {...out,rows:rows.map(x=>({sku:x.sku,name:'',sold:x.sold,returned:x.returned})),sold:sum(rows.map(x=>x.sold)),returned:sum(rows.map(x=>x.returned))};
}
export function rankSalesRows(rows){return [...rows].filter(x=>count(x.sold)).sort((a,b)=>b.sold-a.sold||String(a.sku).localeCompare(String(b.sku),'ru'));}
export function compareAmounts(a,b){if(a.channel!==b.channel||a.meaning!==b.meaning||a.status!==b.status||!integer(a.amount)||!integer(b.amount)||!integer(a.amount-b.amount))return null;const delta=a.amount-b.amount;const bps=b.amount>0?Math.round(delta/b.amount*10000):null;return {delta,bps:integer(bps)?bps:null};}

 // Volume ABC, not revenue or profitability. Boundary-crossing item stays in
 // the class it started in; zero-sale items are C and ties sort by SKU.
export function volumeAbc(rows){
 const ranked=rankSalesRows(rows),total=sum(ranked.map(x=>x.sold));
 if(ranked.length!==rows.length||!total)return [];
 let running=0;
 return ranked.map(x=>{const group=x.sold===0?'C':running/total<0.8?'A':running/total<0.95?'B':'C';running+=x.sold;return {...x,group,share:x.sold/total,cumulative:running/total};});
}
// Accrual-operation date, not order date. Reconcile units independently
// against the already verified SKU totals before showing any daily series.
export function ozonDailyUnits(month,d){
 const a=adaptOzon(month,d),raw=d?.configuration?.month?.rows;
 if(a.sold===null||a.returned===null||!Array.isArray(raw)||!Array.isArray(d?.result?.duplicateCandidates)||d.result.duplicateCandidates.length)return null;
 const start=new Date(month+'-01T00:00:00Z'),end=new Date(start);end.setUTCMonth(end.getUTCMonth()+1);
 const days=new Map();for(let t=+start;t<+end;t+=86400000){const date=new Date(t).toISOString().slice(0,10);days.set(date,{date,sold:0,returned:0});}
 const seen=new Set();
 for(const r of raw){if(!['Выручка','Возврат выручки'].includes(r.service))continue;
 if(!days.has(r.date)||!count(r.quantity)||!Number.isSafeInteger(r.row)||seen.has(r.row))return null;seen.add(r.row);
 const x=days.get(r.date),k=r.service==='Выручка'?'sold':'returned';if(!integer(x[k]+r.quantity))return null;x[k]+=r.quantity;}
 const rows=[...days.values()];return sum(rows.map(x=>x.sold))===a.sold&&sum(rows.map(x=>x.returned))===a.returned?rows:null;
}

export function attachSadSku(month,out,d){
 if(d?.code!=='sad_sales_sku'||d.month!==month||d.campaignId!==149082506||d.readOnly!==true||d.changedRecords!==0||d.coverageComplete!==true||!Array.isArray(d.rows)||d.rows.length>500)return out;
 const rows=d.rows;if(rows.some(x=>typeof x.sku!=='string'||!x.sku||!count(x.sold)||!count(x.returned))||new Set(rows.map(x=>x.sku)).size!==rows.length)return out;
 const gross=rows.every(x=>count(x.grossKopecks))?sum(rows.map(x=>x.grossKopecks)):null;
 return {...out,meaning:gross!==null?'Реализация до возвратов и услуг (Сад)':out.meaning,amount:gross??out.amount,promotion:d.promotion,rows:rows.map(x=>({...x,margin:x.marginBeforeServicesKopecks,basis:'До услуг и акций Маркета'})),sold:sum(rows.map(x=>x.sold)),returned:sum(rows.map(x=>x.returned)),status:'source_report'};
}
export function returnRatio(sold,returned){return count(sold)&&sold>0&&count(returned)?returned/sold:null;}
export function salesSignal(s){const ratio=returnRatio(s.sold,s.returned);return s.returned>=3&&ratio!==null&&ratio>=0.1?'Проверить причины возвратов':s.group==='A'?'Проверить наличие':'Наблюдать';}

// One volume ranking across marketplace offers, not deduplicated physical products.
export function unifiedOfferRanking(channels){
 const rows=channels.flatMap(a=>a.rows.map(x=>({...x,sku:a.channel+': '+x.sku,channel:a.channel,sourceStatus:a.status})));
 return volumeAbc(rows);
}
export function rankMarginWithinChannel(rows){return rows.filter(x=>integer(x.margin)).sort((a,b)=>b.margin-a.margin||String(a.sku).localeCompare(String(b.sku),'ru'));}

export function promotionSummary(channels,sad,wb){
 const oz=channels.find(x=>x.channel==='Ozon')?.promotion;
 const valid=oz?.source==='OZON_FINANCE_ACCRUALS'&&oz.complete===true&&oz.includedInSettlement===true&&Number.isSafeInteger(oz.expenseKopecks);
 return [{channel:'Ozon',expense:valid?oz.expenseKopecks:null,ratio:valid?oz.shareOfAllSalesBps:null,description:'Начисления за клики и продвижение; доля всех продаж, не ДРР кампаний'},
 {channel:'Wildberries',expense:wb?.code==='wb_ads_expense'&&wb.source==='WB_PROMOTION_SPENDING_HISTORY'&&wb.readOnly===true&&Number.isSafeInteger(wb.expenseKopecks)?wb.expenseKopecks:null,ratio:null,description:'История списаний за продвижение; сверка с финансами отдельно'},
 {channel:'Яндекс Маркет · Сад',expense:Number.isSafeInteger(sad?.paidPromotionKopecks)?sad.paidPromotionKopecks:null,discounts:Number.isSafeInteger(sad?.discountsKopecks)?sad.discountsKopecks:null,ratio:null,description:'Буст продаж и показов; скидки по акциям отдельно'}];
}
