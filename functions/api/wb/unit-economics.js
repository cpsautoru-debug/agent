import {onRequestGet as monthSettlement} from './month-settlement.js';
import {verifySession} from '../auth/session.js';
import {WB_ACCOUNT,MAX_GROUPS,MAX_COSTS,calculateWbSkuBreakdown}
  from '../../../web/office/wb-unit-economics-core.mjs';
const HEADERS={
  'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Vary':'Cookie, Origin'
};
const json=(code,body)=>new Response(JSON.stringify(body),{status:code,headers:HEADERS});
const ownerQuery="SELECT 1 AS allowed FROM office_authorized_users "+
  "WHERE google_sub=? AND email=? AND role='owner' LIMIT 1";
// Group by report first: weekly reports may cross calendar months, so
// never silently infer that these are a complete calendar-month P&L.
const GROUP_SQL=[
"SELECT r.report_id AS report_id,r.vendor_code AS vendor_code,",
"p.date_from AS date_from,p.date_to AS date_to,p.status AS status,",
"COUNT(*) AS operation_count,",
"COALESCE(SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.quantity ELSE 0 END),0) AS sold_units,",
"COALESCE(SUM(CASE WHEN r.seller_oper_name='Возврат' THEN r.quantity ELSE 0 END),0) AS returned_units,",
"COALESCE(SUM(CASE WHEN r.seller_oper_name='Продажа' THEN r.for_pay_kop",
"WHEN r.seller_oper_name='Возврат' THEN -r.for_pay_kop ELSE 0 END),0) AS product_payout_kop,",
"COALESCE(SUM(r.delivery_service_kop+r.paid_storage_kop+",
"r.deduction_kop+r.penalty_kop),0) AS platform_fees_kop,",
"COALESCE(SUM(r.additional_payment_kop),0) AS additional_payment_kop,",
"COALESCE(SUM(r.paid_acceptance_kop),0) AS paid_acceptance_kop",
"FROM wb_finance_api_rows r",
"JOIN wb_finance_api_reports p",
"ON p.account_id=r.account_id AND p.report_id=r.report_id",
"WHERE r.account_id=? AND p.status='complete'",
"GROUP BY r.report_id,r.vendor_code,p.date_from,p.date_to,p.status",
"ORDER BY r.report_id,r.vendor_code",
"LIMIT "+(MAX_GROUPS+1)
].join(' ');
const STATS_SQL=[
"SELECT COALESCE(SUM(CASE WHEN status='complete' THEN 1 ELSE 0 END),0) AS complete_reports,",
"COALESCE(SUM(CASE WHEN status IN('pending','paging') THEN 1 ELSE 0 END),0) AS pending_reports,",
"COALESCE(SUM(CASE WHEN status='mismatch' THEN 1 ELSE 0 END),0) AS mismatched_reports,",
"COALESCE(SUM(CASE WHEN status='complete' THEN bank_payment_kop ELSE 0 END),0) AS bank_payout_kop,",
"COALESCE(SUM(CASE WHEN status='complete' THEN row_count ELSE 0 END),0) AS completed_operations",
"FROM wb_finance_api_reports WHERE account_id=?"
].join(' ');
const COST_SQL=[
"SELECT vendor_code,valid_from,valid_to,cost_kopecks,status,source",
"FROM wb_profit_unit_costs WHERE account_id=?",
"ORDER BY vendor_code,valid_from LIMIT "+(MAX_COSTS+1)
].join(' ');
export function createWbUnitEconomicsHandler({now=Date.now}={}){
  return async function({request,env}){
    if(request.method!=='GET')return json(405,{code:'method_not_allowed'});
    let step='configuration';
    try{
      if(!env?.OFFICE_SESSION_SECRET||!env.OFFICE_ALLOWED_EMAIL||
        !env.OZON_FINANCE_DB||!env.WB_REPORT_SNAPSHOT_DB||
        env.WB_REPORT_ACCOUNT_ID!==WB_ACCOUNT)
        return json(503,{code:'configuration_unavailable'});
      const url=new URL(request.url);
      const reportMonth=url.searchParams.get('reportMonth');
      if(url.hash||(url.search&&(url.searchParams.size!==1||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(reportMonth||'')||reportMonth>new Date(now()).toISOString().slice(0,7))))return json(400,{code:'scope_not_supported'});
      const sub=await verifySession(request,env.OFFICE_SESSION_SECRET);
      if(!sub)return json(401,{code:'unauthorized'});
      const owner=await env.OZON_FINANCE_DB.prepare(ownerQuery)
        .bind(sub,env.OFFICE_ALLOWED_EMAIL).first();
      if(owner?.allowed!==1)return json(403,{code:'forbidden'});

      const db=env.WB_REPORT_SNAPSHOT_DB;
      step='completed_report_aggregation';
      // Select only whole reports contained in the requested month. Never prorate a crossing report.
      const args=reportMonth?[WB_ACCOUNT,reportMonth,reportMonth]:[WB_ACCOUNT];
      const statsSql=reportMonth?STATS_SQL+' AND substr(date_from,1,7)=? AND substr(date_to,1,7)=?':STATS_SQL;
      const groupSql=reportMonth?GROUP_SQL.replace("AND p.status='complete'","AND p.status='complete' AND substr(p.date_from,1,7)=? AND substr(p.date_to,1,7)=?"):GROUP_SQL;
      const [stats,groupsRaw]=await Promise.all([
        db.prepare(statsSql).bind(...args).first(),
        db.prepare(groupSql).bind(...args).all()
      ]);
      if(!stats||!Array.isArray(groupsRaw?.results)||
        groupsRaw.results.length>MAX_GROUPS)
        return json(503,{code:'wb_profit_coverage_unavailable'});
      // A missing *optional* additive cost register must never hide real
      // articles. Probe sqlite_master instead of depending on D1-specific
      // exception messages, which can differ between local and Cloudflare.
      step='cost_registry_probe';
      const costTable=await db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='wb_profit_unit_costs' LIMIT 1"
      ).first();
      let costRows=[],costRegistry='migration_required';
      if(costTable?.name==='wb_profit_unit_costs'){
        costRegistry='ready';
        step='cost_registry_read';
        const costRaw=await db.prepare(COST_SQL).bind(WB_ACCOUNT).all();
        if(!Array.isArray(costRaw?.results)||costRaw.results.length>MAX_COSTS)
          return json(503,{code:'wb_profit_cost_register_incomplete'});
        costRows=costRaw.results;
      }
      step='reconciliation';
      const summary=calculateWbSkuBreakdown(groupsRaw.results,costRows,stats);
      // Reuse the existing November management calculation without changing
      // the date-effective cost registry or the strict historical evidence.
      let managementCost=null;
      if(reportMonth==='2026-11'){
        try{
          const response=await monthSettlement({request:new Request(url.origin+'/api/wb/month-settlement?month='+reportMonth,{headers:{Cookie:request.headers.get('Cookie')||''}}),env});
          const data=response.ok?await response.json():null,a=data?.apiContribution;
          if(data?.code==='wb_month_settlement'&&data.month===reportMonth&&data.source==='WB_FINANCE_API_D1'&&data.readOnly===true&&data.changedRecords===0&&a?.source==='WB_API_AND_OWNER_COST_REFERENCES'&&Array.isArray(a.skuAnalytics)&&a.skuAnalytics.length===summary.articles.filter(x=>x.vendorCode.trim()).length){
            const map=new Map(a.skuAnalytics.map(x=>[x.sku,x]));
            const valid=map.size===a.skuAnalytics.length&&summary.articles.every(x=>{
              const s=map.get(x.vendorCode);
              return s&&s.soldUnits===x.soldUnits&&s.returnedUnits===x.returnedUnits&&s.productPayoutKopecks-s.attributedFeesKopecks===x.payoutKopecks&&s.attributedFeesKopecks===x.platformFeesKopecks&&Number.isSafeInteger(s.knownSoldCostKopecks)&&s.knownSoldCostKopecks>=0&&typeof s.costComplete==='boolean'&&(!s.costComplete||s.contributionBeforeUnallocatedFeesKopecks===x.payoutKopecks-s.knownSoldCostKopecks);
            });
            if(valid&&a.skuAnalytics.reduce((n,s)=>n+s.knownSoldCostKopecks,0)===a.knownSoldCostKopecks){
              managementCost={source:a.source,month:reportMonth,provisional:true,matchedUnits:a.matchedUnits,knownSoldCostKopecks:a.knownSoldCostKopecks,rows:a.skuAnalytics.map(s=>({sku:s.sku,sold:s.soldUnits,returned:s.returnedUnits,cost:s.costComplete?s.knownSoldCostKopecks:null,contribution:s.costComplete?s.contributionBeforeUnallocatedFeesKopecks:null})),returnRecoveryKopecks:0};
            }
          }
        }catch{}
      }
      // The pure calculation carries a descriptive "source" of its own.
      // Keep the public API source stable for the strict office UI contract.
      // Object-spread must precede the final, canonical source marker.
      return json(200,{
        ...summary,managementCost,
        code:'wb_unit_economics_preview',
        source:'WB_FINANCE_API_D1',
        readOnly:true,changedRecords:0,asOfMs:now(),
        costRegistry,reportMonth,reportSelection:reportMonth?'WHOLE_REPORTS_WITHIN_MONTH':'ALL_COMPLETED_REPORTS',calendarCoverageVerified:false,profitVerified:false
      });
    }catch(error){
      // Fixed, non-sensitive diagnostic codes. Never disclose DB error text,
      // SQL contents, cookies, identifiers, or financial row values.
      if(step==='reconciliation'&&error?.message==='wb_profit_payout_reconciliation_failed')
        return json(503,{code:'wb_profit_payout_reconciliation_failed'});
      if(step==='reconciliation'&&error?.message==='wb_profit_operation_coverage_invalid')
        return json(503,{code:'wb_profit_operation_coverage_invalid'});
      return json(503,{
        code:'wb_profitability_unavailable',
        stage:['completed_report_aggregation','cost_registry_probe',
          'cost_registry_read','reconciliation'].includes(step)?step:'unavailable'
      });
    }
  };
}
export const onRequestGet=createWbUnitEconomicsHandler();
