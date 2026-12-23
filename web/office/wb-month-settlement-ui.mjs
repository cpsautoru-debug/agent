// Strict visual adapter for the owner-only WB monthly finance calculation.
const safe=Number.isSafeInteger;
export function validateDashboardWbMonth(data,month){
 if(!data||data.code!=='wb_month_settlement'||
   data.month!==month||data.source!=='WB_FINANCE_API_D1'||
   data.readOnly!==true||data.changedRecords!==0||
   data.reportPeriodCovered!==true||
   data.settlementReconciled!==true||data.profitVerified!==false||
   data.manufacturingCostKopecks!==null||
   data.contributionKopecks!==null||data.netProfitKopecks!==null||
   !safe(data.reports)||data.reports<1||
   !safe(data.rows)||data.rows<1||
   !safe(data.soldArticles)||data.soldArticles<0||
   !safe(data.confirmedCostArticles)||data.confirmedCostArticles<0||
   data.confirmedCostArticles>data.soldArticles||
   !safe(data.preliminaryCostArticles)||
   !safe(data.expectedDays)||data.expectedDays<28||data.expectedDays>31)
   throw Error('wb_month_evidence_not_reconciled');
 const fields=['productPayoutKopecks','returnsKopecks','platformFeesKopecks',
  'deliveryKopecks','storageKopecks','deductionsKopecks',
  'penaltyKopecks','acceptanceKopecks','afterWbChargesKopecks'];
 if(fields.some(k=>!safe(data[k]))||
   data.platformFeesKopecks!==
    data.deliveryKopecks+data.storageKopecks+
    data.deductionsKopecks+data.penaltyKopecks+data.acceptanceKopecks||
   data.afterWbChargesKopecks!==
    data.productPayoutKopecks-data.returnsKopecks-
    data.platformFeesKopecks)
   throw Error('wb_month_amount_mismatch');
 const c=data.managementCost;
 let managementCost=null;
 if(month!=='2026-10'&&c?.source==='WB_DATED_CONFIRMED_UNIT_COSTS'&&
 c.scope===month&&c.status==='management_cost_reconciled'&&c.readOnly===true&&c.changedRecords===0&&
 c.returnBasis==='NO_UNCONFIRMED_RETURN_RECOVERY'&&c.verifiedNetProfit===false&&
 c.resalableReturnedUnits===0&&c.recoveredReturnCostKopecks===0&&
 Array.isArray(c.costLines)&&c.costLines.length>0&&
 c.costLines.every(x=>typeof x.vendorCode==='string'&&x.vendorCode&&typeof x.reportId==='string'&&
 safe(x.soldUnits)&&x.soldUnits>0&&safe(x.unitCostKopecks)&&x.unitCostKopecks>0&&
 x.resalableReturnedUnits===0&&safe(x.netCostKopecks)&&x.netCostKopecks===x.soldUnits*x.unitCostKopecks)&&
 new Set(c.costLines.map(x=>JSON.stringify([x.vendorCode,x.reportId]))).size===c.costLines.length&&
 new Set(c.costLines.map(x=>x.vendorCode)).size===data.soldArticles&&c.confirmedSkuCount===data.soldArticles&&
 c.costLines.reduce((n,x)=>n+x.soldUnits,0)===c.confirmedSoldUnits&&
 c.costLines.reduce((n,x)=>n+x.netCostKopecks,0)===c.netManufacturingCostKopecks&&
 safe(c.netManufacturingCostKopecks)&&c.netManufacturingCostKopecks===c.grossManufacturingCostKopecks&&
 safe(c.contributionKopecks)&&c.contributionKopecks===data.afterWbChargesKopecks-c.netManufacturingCostKopecks){
 managementCost={...c,status:'known_cost_result'};
 }
 if(c?.status==='management_cost_reconciled'&&
   c.profitStatus==='management_after_wb_charges_and_cogs'&&
   c.source==='WB_SAVED_XLSX_OWNER_CONFIRMED_UNIT_COSTS'&&
   c.scope===month&&c.readOnly===true&&c.changedRecords===0&&
   c.confirmedSkuCount===data.soldArticles&&c.confirmedSkuCount===35&&
   c.confirmedSoldUnits===173&&c.resalableReturnedUnits===6&&
   c.snapshotReports===9&&
   c.returnBasis==='OWNER_CONFIRMED_ALL_6_RESALABLE_2026_11_24'&&
   Array.isArray(c.costLines)&&c.costLines.length===35&&
   new Set(c.costLines.map(x=>x.vendorCode)).size===35&&
   c.costLines.every(x=>typeof x.vendorCode==='string'&&x.vendorCode.length>0&&
     Number.isSafeInteger(x.unitCostKopecks)&&x.unitCostKopecks>0&&
     Number.isSafeInteger(x.soldUnits)&&x.soldUnits>0&&
     Number.isSafeInteger(x.resalableReturnedUnits)&&x.resalableReturnedUnits>=0&&
     x.resalableReturnedUnits<=x.soldUnits&&
     Number.isSafeInteger(x.netCostKopecks)&&
     x.netCostKopecks===(x.soldUnits-x.resalableReturnedUnits)*x.unitCostKopecks)&&
   c.costLines.reduce((n,x)=>n+x.soldUnits,0)===173&&
   c.costLines.reduce((n,x)=>n+x.resalableReturnedUnits,0)===6&&
   c.costLines.reduce((n,x)=>n+x.netCostKopecks,0)===
     c.netManufacturingCostKopecks&&
   c.verifiedNetProfit===false&&
   Number.isSafeInteger(c.grossManufacturingCostKopecks)&&
   Number.isSafeInteger(c.recoveredReturnCostKopecks)&&
   c.costLines.reduce((n,x)=>n+x.soldUnits*x.unitCostKopecks,0)===c.grossManufacturingCostKopecks&&
   c.costLines.reduce((n,x)=>n+x.resalableReturnedUnits*x.unitCostKopecks,0)===c.recoveredReturnCostKopecks&&
   Number.isSafeInteger(c.netManufacturingCostKopecks)&&
   Number.isSafeInteger(c.contributionKopecks)&&
   c.grossManufacturingCostKopecks-c.recoveredReturnCostKopecks===
     c.netManufacturingCostKopecks&&
   data.afterWbChargesKopecks-c.netManufacturingCostKopecks===
     c.contributionKopecks){
  managementCost={
   grossManufacturingCostKopecks:c.grossManufacturingCostKopecks,
   recoveredReturnCostKopecks:c.recoveredReturnCostKopecks,
   netManufacturingCostKopecks:c.netManufacturingCostKopecks,
   contributionKopecks:c.contributionKopecks,
   confirmedSkuCount:c.confirmedSkuCount,
   confirmedSoldUnits:c.confirmedSoldUnits,
   resalableReturnedUnits:c.resalableReturnedUnits,
   source:c.source,
   costLines:c.costLines,
   status:'known_cost_result'
  };
 }
  return {amountKopecks:data.afterWbChargesKopecks,
  reports:data.reports,rows:data.rows,managementCost,
  soldArticles:data.soldArticles,
  confirmedCostArticles:data.confirmedCostArticles,
  preliminaryCostArticles:data.preliminaryCostArticles,
  breakdown:[
   ['Продажи (расчётная сумма WB до перечисленных удержаний)',data.productPayoutKopecks],
   ['Возвраты',-data.returnsKopecks],
   ['Доставка WB',-data.deliveryKopecks],
   ['Хранение WB',-data.storageKopecks],
   ['Удержания WB',-data.deductionsKopecks],
   ['Штрафы WB',-data.penaltyKopecks],
   ['Приёмка WB',-data.acceptanceKopecks]
  ],
  label:'После удержаний WB, но до себестоимости, внешней рекламы, общих расходов и налогов. НЕ ПРИБЫЛЬ.'};
}

// Expose only internally matched amounts for saved reports; never promote partial coverage.
export function validatePartialWbMonth(data,month){
 const expected=/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||'')?
   new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate():0;
 const days=data?.coveredDaysByType;
 const fields=['productPayoutKopecks','returnsKopecks','platformFeesKopecks','deliveryKopecks',
  'storageKopecks','deductionsKopecks','penaltyKopecks','acceptanceKopecks','partialAfterWbChargesKopecks'];
 if(!expected||data?.code!=='wb_month_settlement'||data.month!==month||
  data.source!=='WB_FINANCE_API_D1'||data.readOnly!==true||data.changedRecords!==0||
  data.reportPeriodCovered!==false||data.settlementReconciled!==false||data.profitVerified!==false||
  data.afterWbChargesKopecks!==null||data.manufacturingCostKopecks!==null||data.contributionKopecks!==null||data.netProfitKopecks!==null||
  data.expectedDays!==expected||!safe(data.reports)||data.reports<1||!safe(data.rows)||data.rows<1||
  !days||![days[1],days[2]].every(n=>safe(n)&&n>=0&&n<=expected)||
  days[1]+days[2]===0||(days[1]===expected&&days[2]===expected)||
  fields.some(k=>!safe(data[k])))throw Error('wb_partial_evidence_invalid');
 const fees=data.deliveryKopecks+data.storageKopecks+data.deductionsKopecks+data.penaltyKopecks+data.acceptanceKopecks;
 const amount=data.productPayoutKopecks-data.returnsKopecks-fees;
 if(!safe(fees)||!safe(amount)||fees!==data.platformFeesKopecks||amount!==data.partialAfterWbChargesKopecks)
  throw Error('wb_partial_amount_mismatch');
 return {month,coverageComplete:false,amountKopecks:amount,coveredDaysByType:{1:days[1],2:days[2]},
  expectedDays:expected,reports:data.reports,rows:data.rows,profitKopecks:null};
}

// A provisional cost scenario may contribute only to a reconciled full period.
// No carried-forward price is promoted to a verified net profit.
export function validateWbApiContribution(data,month){
 let settled;
 try{settled=validateDashboardWbMonth(data,month)}catch{return null}
 const a=data.apiContribution,lines=a?.costLines;
 if(a?.source!=='WB_API_AND_OWNER_COST_REFERENCES'||a.status!=='provisional'||a.finalProfitVerified!==false||
  !Array.isArray(a.missingArticles)||a.missingArticles.length!==0||
  !safe(a.soldUnits)||a.soldUnits<=0||a.matchedUnits!==a.soldUnits||
  !safe(a.returnedUnits)||a.returnedUnits<0||a.returnRecoveryKopecks!==0||
  a.coveredDaysByType?.[1]!==data.expectedDays||a.coveredDaysByType?.[2]!==data.expectedDays||
  !Array.isArray(lines)||!lines.length||
  lines.some(x=>typeof x.vendorCode!=='string'||!x.vendorCode||typeof x.reportId!=='string'||!x.reportId||
   !safe(x.soldUnits)||x.soldUnits<=0||!safe(x.unitCostKopecks)||x.unitCostKopecks<=0||
   !['dated_confirmed','october_reference','owner_model_reference'].includes(x.source))||
  new Set(lines.map(x=>JSON.stringify([x.vendorCode,x.reportId]))).size!==lines.length||
  lines.reduce((n,x)=>n+x.soldUnits,0)!==a.soldUnits||
  !safe(a.knownSoldCostKopecks)||a.knownSoldCostKopecks<=0||
  lines.reduce((n,x)=>n+x.soldUnits*x.unitCostKopecks,0)!==a.knownSoldCostKopecks||
  !safe(a.contributionKopecks)||settled.amountKopecks-a.knownSoldCostKopecks!==a.contributionKopecks)return null;
 return {...a,month};
}
