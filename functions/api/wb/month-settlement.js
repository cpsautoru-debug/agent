import {verifySession} from '../auth/session.js';
import {WB_ACCOUNT} from '../../../web/office/wb-unit-economics-core.mjs';
import {calculateWbMonthSettlement} from '../../../web/office/wb-month-settlement-core.mjs';
import {reconcileWbOwnerCostSnapshots} from '../../../web/office/wb-owner-cost-reconciliation.mjs';
import {allocateEntityTotal} from '../../../web/office/entity-allocation.mjs';
const HEADERS={'Content-Type':'application/json; charset=utf-8',
 'Cache-Control':'private, no-store','Vary':'Cookie',
 'X-Content-Type-Options':'nosniff'};
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:HEADERS});
const OWNER="SELECT 1 AS allowed FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1";
const REPORT_SQL=[
 "SELECT p.report_id,p.report_type,p.date_from,p.date_to,p.status,p.row_count,",
 "COUNT(r.rrd_id) observed_rows,p.bank_payment_kop,p.api_calculated_payment_kop,",
 "COALESCE(SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.for_pay_kop ELSE 0 END),0) sale_kop,",
 "COALESCE(SUM(CASE WHEN r.seller_oper_name='Возврат' THEN r.for_pay_kop ELSE 0 END),0) return_kop,",
 "COALESCE(SUM(CASE WHEN r.seller_oper_name NOT IN ('Продажа','Возврат') THEN r.for_pay_kop ELSE 0 END),0) other_payout_kop,",
 "COALESCE(SUM(r.delivery_service_kop),0) delivery_kop,",
 "COALESCE(SUM(r.paid_storage_kop),0) storage_kop,",
 "COALESCE(SUM(r.deduction_kop),0) deduction_kop,",
 "COALESCE(SUM(r.penalty_kop),0) penalty_kop,",
 "COALESCE(SUM(r.additional_payment_kop),0) additional_kop,",
 "COALESCE(SUM(r.paid_acceptance_kop),0) acceptance_kop",
 "FROM wb_finance_api_reports p LEFT JOIN wb_finance_api_rows r",
 "ON r.account_id=p.account_id AND r.report_id=p.report_id",
 "WHERE p.account_id=? AND p.date_from>=? AND p.date_to<?",
 "GROUP BY p.account_id,p.report_id",
 "ORDER BY p.date_from,p.report_type,p.report_id LIMIT 301"
].join(' ');
const COST_SQL=[
 "SELECT COUNT(DISTINCT r.vendor_code) AS sold_articles,",
 "COUNT(DISTINCT CASE WHEN EXISTS(SELECT 1 FROM wb_profit_unit_costs c",
 "WHERE c.account_id=r.account_id AND c.vendor_code=r.vendor_code",
 "AND c.status='confirmed' AND c.valid_from<=p.date_from",
 "AND (c.valid_to IS NULL OR c.valid_to>=p.date_to))",
 "THEN r.vendor_code END) AS confirmed_articles,",
 "COUNT(DISTINCT CASE WHEN EXISTS(SELECT 1 FROM wb_profit_unit_costs c",
 "WHERE c.account_id=r.account_id AND c.vendor_code=r.vendor_code",
 "AND c.status='preliminary' AND c.valid_from<=p.date_from",
 "AND (c.valid_to IS NULL OR c.valid_to>=p.date_to))",
 "THEN r.vendor_code END) AS preliminary_articles",
 "FROM wb_finance_api_rows r JOIN wb_finance_api_reports p",
 "ON p.report_id=r.report_id AND p.account_id=r.account_id",
 "WHERE p.account_id=? AND p.date_from>=? AND p.date_to<?",
 "AND p.status='complete' AND r.seller_oper_name='Продажа'"
].join(' ');
export function createWbMonthSettlement({now=Date.now}={}){
 return async function({request,env}){
  if(request.method!=='GET')return json(405,{code:'method_not_allowed'});
  const url=new URL(request.url),month=url.searchParams.get('month');
  if(url.pathname!=='/api/wb/month-settlement'||url.hash||
    url.searchParams.size!==1||
    !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||''))
   return json(400,{code:'invalid_month'});
  const start=month+'-01',next=new Date(start+'T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth()+1);
  if(next.getTime()>now())return json(400,{code:'period_not_closed'});
  if(!env?.OFFICE_SESSION_SECRET||!env.OFFICE_ALLOWED_EMAIL||
     !env.OZON_FINANCE_DB||!env.WB_REPORT_SNAPSHOT_DB||
     env.WB_REPORT_ACCOUNT_ID!==WB_ACCOUNT)
   return json(503,{code:'sources_unavailable'});
  let sub;
  try{sub=await verifySession(request,env.OFFICE_SESSION_SECRET);}
  catch{return json(401,{code:'unauthorized'});}
  if(!sub)return json(401,{code:'unauthorized'});
  try{
   const o=await env.OZON_FINANCE_DB.prepare(OWNER)
     .bind(sub,env.OFFICE_ALLOWED_EMAIL).first();
   if(o?.allowed!==1)return json(403,{code:'forbidden'});
  }catch{return json(503,{code:'owner_auth_unavailable'});}
  try{
   const db=env.WB_REPORT_SNAPSHOT_DB;
   const end=next.toISOString().slice(0,10);
   const [reports,costs]=await Promise.all([
     db.prepare(REPORT_SQL).bind(WB_ACCOUNT,start,end).all(),
     db.prepare(COST_SQL).bind(WB_ACCOUNT,start,end).first()
   ]);
   if(!Array.isArray(reports?.results)||reports.results.length>300||!costs)
     return json(503,{code:'wb_month_coverage_unavailable'});
   const settlement=calculateWbMonthSettlement(month,reports.results,costs);
   // Owner reconfirmed all October historical per-SKU cost norms and all six
   // resalable returns on 2026-11-24. Snapshots are read-only evidence.
   if(month==='2026-10'&&settlement.settlementReconciled){
    let managementCost=null;
    try{
     const [snapshots,saleUnits]=await Promise.all([
      db.prepare("SELECT report_id,source,snapshot_json FROM wb_saved_xlsx_reports "+
        "WHERE account_id=? AND json_extract(snapshot_json,'$.periodStart')>=? "+
        "AND json_extract(snapshot_json,'$.periodEnd')<? ORDER BY report_id")
       .bind(WB_ACCOUNT,start,end).all(),
      db.prepare("SELECT r.vendor_code,"+
        "SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.quantity ELSE 0 END) sold_units,"+
        "SUM(CASE WHEN r.seller_oper_name='Возврат' THEN r.quantity ELSE 0 END) returned_units "+
        "FROM wb_finance_api_rows r JOIN wb_finance_api_reports p "+
        "ON p.account_id=r.account_id AND p.report_id=r.report_id "+
        "WHERE p.account_id=? AND p.status='complete' AND p.date_from>=? "+
        "AND p.date_to<? AND r.seller_oper_name IN ('Продажа','Возврат') "+
        "GROUP BY r.vendor_code HAVING sold_units>0 ORDER BY r.vendor_code")
       .bind(WB_ACCOUNT,start,end).all()
     ]);
     managementCost=reconcileWbOwnerCostSnapshots(month,
       snapshots.results,saleUnits.results);
     const contribution=settlement.afterWbChargesKopecks-
       managementCost.netManufacturingCostKopecks;
     if(!Number.isSafeInteger(contribution))throw Error('wb_profit_overflow');
     managementCost={
       ...managementCost,contributionKopecks:contribution,
       profitStatus:'management_after_wb_charges_and_cogs',
       verifiedNetProfit:false,
       warning:'Before external ads, shared overhead, tax and bank closeout. Not statutory net profit.'
     };
    }catch{
     managementCost={status:'cost_evidence_incomplete',
       contributionKopecks:null,netManufacturingCostKopecks:null};
    }
    let allocation=null;
    try{
     const data=await env.OZON_FINANCE_SYNC.getProfitData(month);
     if(data?.target!=='ce9dd331-929d-4c3e-9073-368de3346bc9')throw Error('profit_target_mismatch');
     const e=data.configuration.expenses,a=e.allocation;
     if(a.month===month&&a.method==='revenue'&&a.revenue.avito===0&&a.revenue.offline===0&&
       a.revenue.wb>0&&a.revenue.ozon>0&&a.revenue.yandex>0&&
       Array.isArray(e.items)&&e.items.length===3&&
       e.items.every(x=>x.scope==='business'&&x.validFrom<=start&&(x.validTo===null||x.validTo>=new Date(next.getTime()-86400000).toISOString().slice(0,10)))&&
       e.items.reduce((n,x)=>n+x.amountKopecks,0)===5400000&&
       managementCost.status==='management_cost_reconciled'){
       const split=allocateEntityTotal({totalKopecks:5400000,amounts:a.revenue,eligibleChannels:['ozon','wb','yandex'],source:a.source});
       if(split.status==='allocated_management_only'){
        const overhead=split.allocations.wb,profit=managementCost.contributionKopecks-overhead;
        if(Number.isSafeInteger(profit))allocation={month,revenueKopecks:a.revenue.wb,overheadKopecks:overhead,profitBeforeEntityTaxKopecks:profit,verifiedNetProfit:false,source:a.source};
       }
     }
    }catch{}
    return json(200,{...settlement,managementCost,allocation});
   }
   // Operational November estimate: use explicit dated prices first, then
   // October owner-confirmed references and narrowly identified model norms.
   // Never certify carried-forward prices or incomplete report coverage.
   if(month==='2026-11'){
    const [sales,history]=await Promise.all([
      db.prepare(`SELECT r.vendor_code,p.report_id,p.date_from,p.date_to,
       SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.quantity ELSE 0 END) sold,
       SUM(CASE WHEN r.seller_oper_name='Возврат' THEN r.quantity ELSE 0 END) returned
       FROM wb_finance_api_rows r JOIN wb_finance_api_reports p USING(account_id,report_id)
       WHERE p.account_id=? AND p.date_from>=? AND p.date_to<? AND p.status='complete'
       AND r.seller_oper_name IN ('Продажа','Возврат') GROUP BY r.vendor_code,p.report_id LIMIT 10001`).bind(WB_ACCOUNT,start,end).all(),
      db.prepare(`SELECT vendor_code,cost_kopecks,valid_from,valid_to,status FROM wb_profit_unit_costs
       WHERE account_id=? AND valid_from<? AND (valid_to IS NULL OR valid_to>='2026-10-01')`).bind(WB_ACCOUNT,end).all()
    ]);
    const rows=sales.results,prices=history.results;
    if(!Array.isArray(rows)||rows.length>10000||!Array.isArray(prices))throw Error('wb_cost_source');
    const explicit={
      // Owner confirmed these five remaining November unit costs.
      'wb1pxgp2r2':26000,'wb2qelemum':26000,'wb60xfy0xa':26000,
      'ковры гранта, черный':110000,'пороги приора с бортами, черный':20000,
      'веста коричневая с задним подлокотником':420000,
      'веста с сотами 4 с задним подлокотником':420000,
      // Same Vesta model/armrest price norm as an estimate only, not a dated SKU confirmation.
      'веста с сотами 1 с задним подлокотником':420000,
      'веста черная с задним подлокотником':420000,
      'веста черная с черным квадратом с задним подлокотником':420000,
      'веста №4':420000,'веста №6 с задним подлокотником':420000,
      'карты_лада_веста_белые_соты':35000,'карты_лада_веста_черные_соты':35000,
      'карты_приора_серый_квадрат':35000,'карты_шевроле_нива_красные_соты':35000,
      'чехлы приора сд с серыми сотами (с кокеткой)':319900,
      'чехлы приора хб с белыми сотами':319900
    };
    let known=0,sold=0,returned=0,matchedUnits=0;
    const missing=new Map(),lines=[];
    for(const row of rows){
      if(typeof row.vendor_code!=='string'||![row.sold,row.returned].every(v=>Number.isSafeInteger(v)&&v>=0))throw Error('wb_quantity');
      sold+=row.sold;returned+=row.returned;if(!row.sold)continue;
      const current=prices.filter(p=>p.vendor_code===row.vendor_code&&p.status==='confirmed'&&p.valid_from<=row.date_from&&(p.valid_to===null||p.valid_to>=row.date_to));
      const old=prices.filter(p=>p.vendor_code===row.vendor_code&&p.status==='confirmed'&&p.valid_from==='2026-10-01'&&p.valid_to==='2026-10-31');
      const cost=current.length===1?current[0].cost_kopecks:current.length===0&&old.length===1?old[0].cost_kopecks:current.length===0&&old.length===0&&Object.hasOwn(explicit,row.vendor_code)?explicit[row.vendor_code]:null;
      if(!Number.isSafeInteger(cost)||cost<=0){missing.set(row.vendor_code,(missing.get(row.vendor_code)||0)+row.sold);continue;}
      known+=row.sold*cost;matchedUnits+=row.sold;
      lines.push({vendorCode:row.vendor_code,reportId:row.report_id,soldUnits:row.sold,unitCostKopecks:cost,source:current.length?'dated_confirmed':old.length?'october_reference':'owner_model_reference'});
    }
    if(![known,sold,returned,matchedUnits].every(Number.isSafeInteger))throw Error('wb_cost_overflow');
    const partial=settlement.partialAfterWbChargesKopecks;
    // SKU attribution uses the same completed reports as the settlement.
    // Empty/unknown article fees remain unallocated, not assigned arbitrarily.
    const attributed=await db.prepare(`SELECT r.vendor_code sku,
      SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.quantity ELSE 0 END) sold,
      SUM(CASE WHEN r.seller_oper_name='Возврат' THEN r.quantity ELSE 0 END) returned,
      SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.for_pay_kop WHEN r.seller_oper_name='Возврат' THEN -r.for_pay_kop ELSE 0 END) payout,
      SUM(r.delivery_service_kop+r.paid_storage_kop+r.deduction_kop+r.penalty_kop+r.paid_acceptance_kop) fees
      FROM wb_finance_api_rows r JOIN wb_finance_api_reports p USING(account_id,report_id)
      WHERE p.account_id=? AND p.date_from>=? AND p.date_to<? AND p.status='complete'
      GROUP BY r.vendor_code LIMIT 10001`).bind(WB_ACCOUNT,start,end).all();
    const costBySku=new Map();
    for(const l of lines)costBySku.set(l.vendorCode,(costBySku.get(l.vendorCode)||0)+l.soldUnits*l.unitCostKopecks);
    let skuAnalytics=null,unallocatedKopecks=null;
    const grouped=attributed.results;
    if(Array.isArray(grouped)&&grouped.length<=10000&&grouped.every(r=>[r.sold,r.returned,r.payout,r.fees].every(Number.isSafeInteger))&&
       grouped.reduce((n,r)=>n+r.payout-r.fees,0)===partial&&grouped.reduce((n,r)=>n+r.sold,0)===sold&&grouped.reduce((n,r)=>n+r.returned,0)===returned){
      skuAnalytics=grouped.filter(r=>typeof r.sku==='string'&&r.sku.trim()).map(r=>({
        sku:r.sku,soldUnits:r.sold,returnedUnits:r.returned,productPayoutKopecks:r.payout,attributedFeesKopecks:r.fees,
        knownSoldCostKopecks:costBySku.get(r.sku)??0,costComplete:!missing.has(r.sku),
        contributionBeforeUnallocatedFeesKopecks:missing.has(r.sku)?null:r.payout-r.fees-(costBySku.get(r.sku)??0)
      }));
      unallocatedKopecks=grouped.filter(r=>typeof r.sku!=='string'||!r.sku.trim()).reduce((n,r)=>n+r.payout-r.fees,0);
    }
    const scenario={status:missing.size?'missing_costs':'provisional',source:'WB_API_AND_OWNER_COST_REFERENCES',
      coveredDaysByType:settlement.coveredDaysByType,soldUnits:sold,returnedUnits:returned,matchedUnits,
      knownSoldCostKopecks:known,missingArticles:[...missing].map(([vendorCode,quantity])=>({vendorCode,quantity})),
      costLines:lines,skuAnalytics,unallocatedKopecks,returnRecoveryKopecks:0,
      contributionKopecks:missing.size===0&&Number.isSafeInteger(partial)?partial-known:null,
      finalProfitVerified:false};
    return json(200,{...settlement,apiContribution:scenario});
   }
   if(month!=='2026-10'&&settlement.settlementReconciled){
    let managementCost={status:'cost_evidence_incomplete',contributionKopecks:null};
    try{
     const q=await db.prepare(`SELECT r.vendor_code,p.report_id,
       SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.quantity ELSE 0 END) sold_units,
       SUM(CASE WHEN r.seller_oper_name='Возврат' THEN r.quantity ELSE 0 END) returned_units,
       (SELECT COUNT(*) FROM wb_profit_unit_costs c WHERE c.account_id=r.account_id AND c.vendor_code=r.vendor_code AND c.status='confirmed' AND c.valid_from<=p.date_from AND (c.valid_to IS NULL OR c.valid_to>=p.date_to)) cost_count,
       (SELECT MIN(c.cost_kopecks) FROM wb_profit_unit_costs c WHERE c.account_id=r.account_id AND c.vendor_code=r.vendor_code AND c.status='confirmed' AND c.valid_from<=p.date_from AND (c.valid_to IS NULL OR c.valid_to>=p.date_to)) cost
       FROM wb_finance_api_rows r JOIN wb_finance_api_reports p ON p.account_id=r.account_id AND p.report_id=r.report_id
       WHERE p.account_id=? AND p.date_from>=? AND p.date_to<? AND p.status='complete' AND r.seller_oper_name IN ('Продажа','Возврат')
       GROUP BY r.vendor_code,p.report_id LIMIT 10001`).bind(WB_ACCOUNT,start,end).all();
     const rows=q.results;
     if(!Array.isArray(rows)||!rows.length||rows.length>10000)throw Error('coverage');
     let gross=0,sold=0,returned=0;const lines=[];
     for(const x of rows){
      if(typeof x.vendor_code!=='string'||!x.vendor_code||![x.sold_units,x.returned_units].every(v=>Number.isSafeInteger(v)&&v>=0))throw Error('quantity');
      returned+=x.returned_units;
      if(x.sold_units===0)continue;
      if(x.cost_count!==1||!Number.isSafeInteger(x.cost)||x.cost<=0)throw Error('dated_cost_missing');
      const net=x.cost*x.sold_units;gross+=net;sold+=x.sold_units;
      if(![gross,sold,returned,net].every(Number.isSafeInteger))throw Error('overflow');
      lines.push({vendorCode:x.vendor_code,reportId:x.report_id,unitCostKopecks:x.cost,soldUnits:x.sold_units,resalableReturnedUnits:0,netCostKopecks:net});
     }
     const skuCount=new Set(lines.map(x=>x.vendorCode)).size;
     if(skuCount!==settlement.soldArticles||!Number.isSafeInteger(settlement.afterWbChargesKopecks-gross))throw Error('coverage');
     managementCost={source:'WB_DATED_CONFIRMED_UNIT_COSTS',scope:month,status:'management_cost_reconciled',readOnly:true,changedRecords:0,confirmedSkuCount:skuCount,confirmedSoldUnits:sold,reportedReturnedUnits:returned,resalableReturnedUnits:0,grossManufacturingCostKopecks:gross,recoveredReturnCostKopecks:0,netManufacturingCostKopecks:gross,costLines:lines,returnBasis:'NO_UNCONFIRMED_RETURN_RECOVERY',bankAndAdvertisingVerified:false,contributionKopecks:settlement.afterWbChargesKopecks-gross,profitStatus:'management_after_wb_charges_and_cogs',verifiedNetProfit:false};
    }catch{}
    return json(200,{...settlement,managementCost,allocation:null});
   }
   return json(200,settlement);
  }catch{return json(503,{code:'wb_month_settlement_unavailable'});}
 };
}
export const onRequestGet=createWbMonthSettlement();
