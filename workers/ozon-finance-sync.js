


import { getOzonDateWindow, syncOzonFinance } from "../functions/api/ozon/finance-sync.js";
import {
  previewOzonDay,
  reconcileOzonDay
} from "../functions/api/ozon/reconciliation-core.js";
import { WorkerEntrypoint } from "cloudflare:workers";
import { claimOzonOneShotGate } from "./ozon-one-shot-gate.js";

const TEST_DATE = "2026-10-28";
const TEST_MAX_PAGES = 2;
const SOURCE = "ozon_seller_api";
const DAILY_CRON = "15 3 * * *";
const MAX_DASHBOARD_DAYS = 31;
const MAX_DASHBOARD_OPERATIONS = 500;
const SYNC_PROBE_TIMEOUT_MS = 2000;
const RECONCILIATION_PREVIEW_TTL_MS = 5 * 60 * 1000;
const OCTOBER_BACKFILL_START = "2026-10-01";
const OCTOBER_BACKFILL_END = "2026-10-31";
const MAX_BACKFILL_PAGES_PER_DAY = 12;
const RECENT_SYNC_LOCK_SQL = `
  INSERT INTO ozon_api_sync_lock (
    lock_id,
    lock_token,
    locked_until
  )
  VALUES (1, ?, datetime('now', '+20 minutes'))
  ON CONFLICT(lock_id) DO UPDATE SET
    lock_token = excluded.lock_token,
    locked_until = excluded.locked_until
  WHERE datetime(ozon_api_sync_lock.locked_until)
    <= CURRENT_TIMESTAMP
  RETURNING lock_token
`;

function safeErrorCode(error) {
  const code = typeof error === "string" ? error : error?.code;
  return typeof code === "string" && /^[a-z0-9_]{1,60}$/.test(code)
    ? code
    : "sync_execution_failed";
}

async function recordUnexpectedFailure(db, errorCode) {
  const now = new Date().toISOString();
  const run = await db.prepare(`
    SELECT run_id
    FROM ozon_api_sync_runs
    WHERE period_start = ?
      AND period_end = ?
      AND source = ?
      AND status = 'running'
    ORDER BY started_at DESC
    LIMIT 1
  `).bind(TEST_DATE, TEST_DATE, SOURCE).first();

  if (run?.run_id) {
    await db.prepare(`
      UPDATE ozon_api_sync_runs
      SET status = 'failed',
          error_code = ?,
          finished_at = ?
      WHERE run_id = ?
        AND status = 'running'
    `).bind(errorCode, now, run.run_id).run();
  } else {
    await db.prepare(`
      INSERT INTO ozon_api_sync_runs (
        run_id,
        source,
        period_start,
        period_end,
        status,
        error_code,
        started_at,
        finished_at
      )
      VALUES (?, ?, ?, ?, 'failed', ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      SOURCE,
      TEST_DATE,
      TEST_DATE,
      errorCode,
      now,
      now
    ).run();
  }

  await db.prepare(`
    INSERT INTO ozon_api_sync_state (
      sync_date,
      source,
      status,
      last_id,
      page_count,
      record_count,
      page_complete,
      reconciled,
      last_error_code,
      last_started_at,
      last_completed_at
    )
    VALUES (?, ?, 'failed', '', 0, 0, 0, 0, ?, ?, ?)
    ON CONFLICT(sync_date) DO UPDATE SET
      status = 'failed',
      page_complete = 0,
      last_error_code = excluded.last_error_code,
      last_completed_at = excluded.last_completed_at,
      updated_at = CURRENT_TIMESTAMP
  `).bind(TEST_DATE, SOURCE, errorCode, now, now).run();
}

async function executeClaimedSync(env, claim) {
  try {
    return await syncOzonFinance(env, {
      dates: [claim.date],
      maxPagesPerDay: claim.maxPages
    });
  } catch (error) {
    const errorCode = safeErrorCode(error);
    try {
      await recordUnexpectedFailure(env.OZON_FINANCE_DB, errorCode);
      return { status: "failed", errorCode };
    } catch {
      return {
        status: "failed",
        errorCode: "sync_result_unavailable"
      };
    }
  }
}

function safeCount(value, field) {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Invalid ${field}`);
  }
  return count;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function dashboardRange(periodStart, periodEnd) {
  if (periodStart === undefined && periodEnd === undefined) {
    const dates = getOzonDateWindow();
    return [dates[0], dates[dates.length - 1]];
  }

  if (!validDate(periodStart) || !validDate(periodEnd) ||
      periodStart > periodEnd) {
    throw new Error("invalid_dashboard_period");
  }

  const start = Date.parse(`${periodStart}T00:00:00.000Z`);
  const end = Date.parse(`${periodEnd}T00:00:00.000Z`);
  const dayCount = Math.floor((end - start) / 86400000) + 1;
  if (dayCount > MAX_DASHBOARD_DAYS) {
    throw new Error("dashboard_period_too_large");
  }

  return [periodStart, periodEnd];
}

function dateList(start, end) {
  const dates = [];
  for (
    let timestamp = Date.parse(`${start}T00:00:00.000Z`);
    timestamp <= Date.parse(`${end}T00:00:00.000Z`);
    timestamp += 86400000
  ) {
    dates.push(new Date(timestamp).toISOString().slice(0, 10));
  }
  return dates;
}

function addCalendarDays(value, days = 1) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function finiteInteger(value, field) {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new Error(`invalid_${field}`);
  }
  return number;
}

function logRecentSyncStage(stage) {
  console.info("Ozon recent sync RPC", { stage });
}

function logRecentSyncProbeStage(stage) {
  console.info("Ozon recent sync read-only probe", { stage });
}

function reconciliationPreviewMessage(timestamp, manifestHash) {
  return `ozon-reconciliation-preview:v1:${timestamp}:${manifestHash}`;
}

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function manifestHash(manifest) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalJson(manifest))
  );
  return [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function reconciliationPreviewKey(env) {
  const secret = env.OZON_API_KEY;
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("reconciliation_preview_signing_unavailable");
  }
  const keyMaterial = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`autosklad63-ozon-reconciliation-preview:v1:${secret}`)
  );
  return crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function createReconciliationPreviewToken(env, manifest) {
  const timestamp = Date.now();
  const hash = await manifestHash(manifest);
  const key = await reconciliationPreviewKey(env);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(reconciliationPreviewMessage(timestamp, hash))
  );
  return `${timestamp}.${hash}.${encodeBase64Url(new Uint8Array(signature))}`;
}

async function verifyReconciliationPreviewToken(env, manifest, token) {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > 256
  ) {
    throw new Error("reconciliation_preview_required");
  }
  const match = /^(\d{13})\.([a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) throw new Error("invalid_reconciliation_preview");

  const timestamp = Number(match[1]);
  const age = Date.now() - timestamp;
  if (
    !Number.isSafeInteger(timestamp) ||
    age < -30_000 ||
    age > RECONCILIATION_PREVIEW_TTL_MS
  ) {
    throw new Error("reconciliation_preview_expired");
  }

  const hash = await manifestHash(manifest);
  if (hash !== match[2]) {
    throw new Error("reconciliation_preview_manifest_changed");
  }

  const signature = Uint8Array.from(
    atob(match[3].replace(/-/g, "+").replace(/_/g, "/")),
    character => character.charCodeAt(0)
  );
  const key = await reconciliationPreviewKey(env);
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    signature,
    new TextEncoder().encode(reconciliationPreviewMessage(timestamp, hash))
  );
  if (!valid) throw new Error("invalid_reconciliation_preview");
}

function withTimeout(promise, timeoutMs) {
  let timeoutId;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error("sync_probe_timeout")),
        timeoutMs
      );
    })
  ]).finally(() => clearTimeout(timeoutId));
}

export default class OzonFinanceSyncWorker extends WorkerEntrypoint {
  // Profit data is isolated in the verified test D1. Pages only owns authentication.
  // November owner-approved model costs, scoped to this period only.
  // Existing dated cost documents take precedence; no historical document is overwritten.
  async getNovemberApiContribution() {
    return this.getMonthlyApiContribution('2026-11');
  }

  async getMonthlyApiContribution(month) {
    const {monthBounds}=await import('../functions/api/ozon/profit-model.js');
    const {start,end,days}=monthBounds(month);
    if(month<'2026-11')throw Error('unsupported_api_profit_month');
    const closed=Date.now()>=Date.parse(end+'T00:00:00Z');
    const store=await import('./ozon-profit-store.js');
    const db=this.env.OZON_FINANCE_DB;
    const doc=await store.getProfitDocument(db,this.env.OZON_PROFIT_TARGET_ID,'costs');
    const entries=doc.value?.entries;
    if(!Array.isArray(entries))throw Error('profit_cost_source_unavailable');
    const approved={
      '280886279':420000,'497437997':420000,'6055308124':420000,
      '6055475224':450000,'6056007697':420000,'6056033760':420000,
      '6056100113':420000,'6082125821':420000,'6169520512':420000,
      '6169680038':420000,'6170188579':420000,'6170368502':420000,
      '6170817093':469700,'6242594087':450000,'737368883':319900
    };
    const result=await db.prepare(`
      WITH fee_totals AS (
        SELECT c.accrual_id,SUM(c.amount_kopecks) AS fees
        FROM ozon_api_accrual_components c
        WHERE c.accrual_id IN (
          SELECT accrual_id FROM ozon_api_accruals
          WHERE period=? AND source='ozon_seller_api'
        )
        GROUP BY c.accrual_id
      )
      SELECT a.accrual_id,a.operation_date,a.unit_number,a.total_kopecks,a.accrued_category,
        e.products_json,COALESCE(f.fees,0) AS fees
      FROM ozon_api_accruals a
      LEFT JOIN ozon_api_posting_product_evidence e USING(accrual_id)
      LEFT JOIN fee_totals f USING(accrual_id)
      WHERE a.period=? AND a.source='ozon_seller_api'
    `).bind(month,month).all();
    const coverage=await db.prepare(`SELECT COUNT(*) AS days FROM ozon_api_sync_state
      WHERE source='ozon_seller_api' AND sync_date>=? AND sync_date<?
      AND status='complete' AND page_complete=1`).bind(start,end).first();
    let net=0,sales=0,returns=0,commission=0,fees=0,cogs=0,soldUnits=0,returnedUnits=0,mismatch=0;
    const missing=new Set(),soldSkus=new Set(),matchedSkus=new Set(),returnRows=[],carriedCostSkus=new Set(),skuAnalytics=new Map();
    for(const row of result.results||[]){
      net+=row.total_kopecks;fees+=row.fees;
      let detail=row.fees;
      const products=row.products_json===null?null:JSON.parse(row.products_json);
      if(row.accrued_category==='POSTING'&&!Array.isArray(products))missing.add('posting:'+row.accrual_id);
      for(const product of products||[]){
        const price=product.sellerPriceKopecks,sku=String(product.sku),qty=product.quantity;
        detail+=(price??0)+(product.saleCommissionKopecks??0);
        commission+=product.saleCommissionKopecks??0;
        if(price===null||price===0)continue;
        if(!Number.isSafeInteger(price)||!Number.isSafeInteger(qty)||qty<=0){missing.add(sku);continue;}
        if(!skuAnalytics.has(sku))skuAnalytics.set(sku,{sku,soldUnits:0,returnedUnits:0,salesKopecks:0,returnsKopecks:0,saleCommissionKopecks:0,knownSoldCostKopecks:0,costComplete:true});
        const item=skuAnalytics.get(sku);item.saleCommissionKopecks+=product.saleCommissionKopecks??0;
        if(price<0){item.returnedUnits+=qty;item.returnsKopecks+=price;returns+=price;returnedUnits+=qty;returnRows.push({accrualId:row.accrual_id,postingNumber:row.unit_number,sku,date:row.operation_date,quantity:qty,amountKopecks:price});continue;}
        item.soldUnits+=qty;item.salesKopecks+=price;sales+=price;soldUnits+=qty;soldSkus.add(sku);
        const active=entries.filter(e=>String(e.sku)===sku&&e.validFrom<=row.operation_date&&(e.validTo===null||e.validTo>=row.operation_date));
        let cost=active.length===1&&active[0].status==='confirmed'?active[0].costKopecks:active.length===0&&month==='2026-11'?approved[sku]:null;
        // Historical November is immutable under this fallback policy.
        // Later months may use the last non-conflicting confirmed reference,
        // but never promote it to a newly confirmed dated registry entry.
        if(month>'2026-11'&&active.length===0){
          const prior=entries.filter(e=>String(e.sku)===sku&&e.validFrom<=row.operation_date)
            .sort((a,b)=>b.validFrom.localeCompare(a.validFrom));
          const latest=prior[0];
          if(latest&&prior.filter(e=>e.validFrom===latest.validFrom).length!==1){
            cost=null;
          }else if(latest?.status==='confirmed'&&latest.validFrom>='2026-11-01'){
            cost=latest.costKopecks;
          }else if((!latest||latest.status==='confirmed')&&Object.hasOwn(approved,sku)){
            cost=approved[sku];
          }else if(latest?.status==='confirmed'){
            cost=latest.costKopecks;
          }
          if(Number.isSafeInteger(cost)&&cost>0)carriedCostSkus.add(sku);
        }
        if(!Number.isSafeInteger(cost)||cost<=0){item.costComplete=false;missing.add(sku);continue;}
        item.knownSoldCostKopecks+=qty*cost;cogs+=qty*cost;matchedSkus.add(sku);
      }
      if(detail!==row.total_kopecks)mismatch++;
    }
    // A financial refund does not establish that inventory is resalable.
    for(const ret of returnRows){
      const candidates=[];
      for(const row of result.results||[]){
        if(!ret.postingNumber||row.unit_number!==ret.postingNumber||row.operation_date>ret.date)continue;
        for(const p of JSON.parse(row.products_json||'null')||[]){
          if(String(p.sku)===ret.sku&&p.sellerPriceKopecks>0&&p.quantity===ret.quantity)candidates.push(row);
        }
      }
      ret.originalSaleDate=candidates.length===1?candidates[0].operation_date:null;
      ret.originalSaleAccrualId=candidates.length===1?candidates[0].accrual_id:null;
      const active=ret.originalSaleDate?entries.filter(e=>String(e.sku)===ret.sku&&e.validFrom<=ret.originalSaleDate&&(e.validTo===null||e.validTo>=ret.originalSaleDate)):[];
      ret.originalUnitCostKopecks=active.length===1&&active[0].status==='confirmed'?active[0].costKopecks:null;
      ret.condition='unknown';
      ret.recoveryVerified=false;
    }
    // Financial promotion charges already included in net settlement.
    // Do not conflate total seller sales with ad-attributed orders.
    const adRows=await db.prepare(`
      SELECT t.name,c.sku,SUM(c.amount_kopecks) amount
      FROM ozon_api_accrual_components c JOIN ozon_api_accruals a USING(accrual_id)
      JOIN ozon_api_accrual_types t ON t.type_id=c.type_id
      WHERE a.period=? AND a.source='ozon_seller_api' AND t.name IN ('PayPerClick','Promotion')
      GROUP BY t.name,c.sku
    `).bind(month).all();
    const adTypes=new Map(),adSku=new Map();
    let adTotal=0,adUnallocated=0;
    for(const row of adRows.results||[]){
      if(!Number.isSafeInteger(row.amount))throw Error('advertising_amount_invalid');
      const expense=-row.amount;adTotal+=expense;
      adTypes.set(row.name,(adTypes.get(row.name)||0)+expense);
      if(skuAnalytics.has(String(row.sku)))adSku.set(String(row.sku),(adSku.get(String(row.sku))||0)+expense);
      else adUnallocated+=expense;
    }
    const promotionEvidence={source:'OZON_FINANCE_ACCRUALS',coveredDays:coverage?.days??0,expectedDays:days,
      complete:closed&&coverage?.days===days&&mismatch===0,
      expenseKopecks:adTotal,unallocatedKopecks:adUnallocated,
      byType:[...adTypes].map(([type,expenseKopecks])=>({type,expenseKopecks})),
      bySku:[...adSku].map(([sku,expenseKopecks])=>({sku,expenseKopecks})),
      shareOfAllSalesBps:sales>0?Math.round(adTotal/sales*10000):null,
      includedInSettlement:true,attributedSalesVerified:false};
    const ready=closed&&coverage?.days===days&&mismatch===0&&missing.size===0&&soldUnits>0;
    return {target:store.TEST_PROFIT_DATABASE_ID,month,source:'OZON_SELLER_API',
      status:'provisional',records:result.results.length,coveredDays:coverage?.days??0,expectedDays:days,periodClosed:closed,
      netKopecks:net,salesKopecks:sales,returnsKopecks:returns,commissionKopecks:commission,
      feeKopecks:fees,soldUnits,returnedUnits,soldSkuCount:soldSkus.size,
      matchedSkuCount:[...matchedSkus].filter(s=>!missing.has(s)).length,
      knownSoldCostKopecks:cogs,missingSkus:[...missing],carriedCostSkus:[...carriedCostSkus],carriedCostsVerified:false,mismatchedOperations:mismatch,
      contributionBeforeReturnRecoveryKopecks:ready?net-cogs:null,
      promotionEvidence,
      skuAnalytics:[...skuAnalytics.values()].map(x=>({...x,marginBeforeOtherFeesKopecks:x.costComplete?x.salesKopecks+x.returnsKopecks+x.saleCommissionKopecks-x.knownSoldCostKopecks:null})),
      returnRows,returnRecoveryVerified:false,
      returnRecoveryPolicy:'owner_approved_conservative_2026-12-01',
      appliedReturnRecoveryKopecks:0,
      estimatedTaxRateBps:800,
      estimatedTaxKopecks:ready?Math.round(Math.max(0,sales+returns)*800/10000):null,
      afterEstimatedTaxBeforeAllocationKopecks:ready?net-cogs-Math.round(Math.max(0,sales+returns)*800/10000):null,
      sharedExpensesAllocated:false,taxVerified:false,
      finalProfitVerified:false,costVersion:doc.version,
      costSource:month==='2026-11'?'dated registry plus November-only owner-approved model mapping 2026-12-01':'dated registry plus provisional carry-forward of latest confirmed references'};
  }

  async getPostingSaleSkuRows(month) {
    const store = await import('./ozon-profit-store.js');
    const {monthBounds} = await import('../functions/api/ozon/profit-model.js');
    monthBounds(month);
    await store.assertProfitTarget(this.env.OZON_FINANCE_DB,this.env.OZON_PROFIT_TARGET_ID);
    const result=await this.env.OZON_FINANCE_DB.prepare(`
      SELECT json_extract(j.value,'$.sku') AS sku,NULL AS article,
      COUNT(*) AS operation_rows,MIN(a.operation_date) AS first_date,
      MAX(a.operation_date) AS last_date
      FROM ozon_api_posting_product_evidence e
      JOIN ozon_api_accruals a USING(accrual_id),json_each(e.products_json) j
      WHERE a.period=? AND json_extract(j.value,'$.sellerPriceKopecks')>0
      GROUP BY sku ORDER BY operation_rows DESC LIMIT 101
    `).bind(month).all();
    return {target:store.TEST_PROFIT_DATABASE_ID,month,results:result.results};
  }

  async getProfitDocument(key) {
    const store = await import('./ozon-profit-store.js');
    const doc = await store.getProfitDocument(this.env.OZON_FINANCE_DB, this.env.OZON_PROFIT_TARGET_ID, key);
    return {...doc,target:store.TEST_PROFIT_DATABASE_ID};
  }

  async confirmProfitDocument(change) {
    const store = await import('./ozon-profit-store.js');
    return store.confirmProfitDocument(this.env.OZON_FINANCE_DB, this.env.OZON_PROFIT_TARGET_ID, change);
  }

  async getProfitData(month) {
    const store = await import('./ozon-profit-store.js');
    const { monthBounds } = await import('../functions/api/ozon/profit-model.js');
    const {start,end,days} = monthBounds(month);
    const state = await store.getProfitDocuments(this.env.OZON_FINANCE_DB,this.env.OZON_PROFIT_TARGET_ID,month);
    const inclusiveEnd = new Date(Date.parse(end+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    const dashboard = await this.getFinanceDashboard(start,inclusiveEnd);
    const components = await this.env.OZON_FINANCE_DB.prepare(`
      SELECT component.sku,component.type_id AS typeId,types.name,
             SUM(component.amount_kopecks) AS amountKopecks
      FROM ozon_api_accrual_components AS component
      JOIN ozon_api_accruals AS accrual ON accrual.accrual_id=component.accrual_id
      LEFT JOIN ozon_api_accrual_types AS types ON types.type_id=component.type_id
      WHERE accrual.source='ozon_seller_api' AND accrual.operation_date>=? AND accrual.operation_date<?
      GROUP BY component.sku,component.type_id,types.name
    `).bind(start,end).all();
    return {...state,api:{totalKopecks:dashboard.totals.totalKopecks,records:dashboard.totals.recordCount,
      coveredDays:dashboard.coverage.completeDays,days,netVerified:dashboard.daily.length===days&&dashboard.daily.every(day=>day.netStatus==='verified'),
      detailVerified:dashboard.daily.length===days&&dashboard.daily.every(day=>day.detailStatus==='verified'),
      components:components.results||[],audit:dashboard.daily.map(day=>({date:day.date,netStatus:day.netStatus,detailStatus:day.detailStatus,detailReason:day.detailReason}))}};
  }


  async fetch() {
    return new Response(null, { status: 404 });
  }

  async getManualSyncReadiness() {
    const probe = await this.getRecentSyncReadOnlyProbe();
    if (probe.status !== "ready") {
      const errorCode = probe.errorCode === "sync_probe_database_unavailable"
        ? "database_unavailable"
        : probe.errorCode === "sync_probe_context_unavailable"
          ? "background_sync_unavailable"
          : "sync_readiness_unavailable";
      return {
        ready: false,
        activeRun: false,
        errorCode,
        readOnlyProbe: probe
      };
    }

    if (!this.env.OZON_FINANCE_DB) {
      return {
        ready: false,
        activeRun: false,
        errorCode: "database_unavailable",
        readOnlyProbe: probe
      };
    }
    if (!this.env.OZON_CLIENT_ID || !this.env.OZON_API_KEY) {
      return {
        ready: false,
        activeRun: false,
        errorCode: "ozon_credentials_missing",
        readOnlyProbe: probe
      };
    }
    if (typeof this.ctx?.waitUntil !== "function") {
      return {
        ready: false,
        activeRun: false,
        errorCode: "background_sync_unavailable",
        readOnlyProbe: probe
      };
    }

    try {
      logRecentSyncProbeStage("readiness_lock_select_start");
      const lock = await this.env.OZON_FINANCE_DB.prepare(`
        SELECT CASE
          WHEN lock_token IS NOT NULL
            AND datetime(locked_until) > CURRENT_TIMESTAMP
          THEN 1 ELSE 0
        END AS active
        FROM ozon_api_sync_lock
        WHERE lock_id = 1
      `).first();
      logRecentSyncProbeStage("readiness_lock_select_success");
      const activeRun = lock?.active === 1;
      return {
        ready: !activeRun,
        activeRun,
        errorCode: null,
        readOnlyProbe: probe
      };
    } catch {
      logRecentSyncProbeStage("readiness_lock_select_error");
      return {
        ready: false,
        activeRun: false,
        errorCode: "sync_readiness_unavailable",
        readOnlyProbe: probe
      };
    }
  }

  async previewReconciliation(manifest) {
    const db = this.env.OZON_FINANCE_DB;
    if (!db) throw new Error("database_unavailable");
    await reconciliationPreviewKey(this.env);

    const preview = await previewOzonDay(db, manifest);
    if (preview.status !== "ready_to_confirm") {
      return preview;
    }

    return {
      ...preview,
      previewToken: await createReconciliationPreviewToken(
        this.env,
        manifest
      )
    };
  }

  async confirmReconciliation(manifest, previewToken) {
    const db = this.env.OZON_FINANCE_DB;
    if (!db) throw new Error("database_unavailable");
    await verifyReconciliationPreviewToken(
      this.env,
      manifest,
      previewToken
    );
    return reconcileOzonDay(db, manifest);
  }

  async getRecentSyncReadOnlyProbe() {
    let lockToken;
    let db;

logRecentSyncProbeStage("A_calculation_start");

let failedStep = "date_window";

try {
  getOzonDateWindow();
  logRecentSyncProbeStage("A_date_ok");

  failedStep = "first_uuid";
  crypto.randomUUID();
  logRecentSyncProbeStage("A_uuid1_ok");

  failedStep = "lock_uuid";
  lockToken = crypto.randomUUID();
  logRecentSyncProbeStage("A_uuid2_ok");

  logRecentSyncProbeStage("A_calculation_success");
} catch (error) {
  console.error("Ozon probe A failure", {
    failedStep,
    errorName: error?.name ?? "Unknown",
    errorMessage: error?.message ?? "No message"
  });

  logRecentSyncProbeStage("A_calculation_error");

  return {
    status: "unavailable",
    lastSuccessfulStage: null,
    failedStage: "A",
    errorCode: "sync_probe_calculation_failed"
  };
}


    logRecentSyncProbeStage("B_binding_start");
    try {
      db = this.env?.OZON_FINANCE_DB;
      const waitUntilAvailable =
        typeof this.ctx?.waitUntil === "function";
      if (!db || typeof db.prepare !== "function") {
        logRecentSyncProbeStage("B_binding_unavailable");
        return {
          status: "unavailable",
          lastSuccessfulStage: "A",
          failedStage: "B",
          errorCode: "sync_probe_database_unavailable"
        };
      }
      if (!waitUntilAvailable) {
        logRecentSyncProbeStage("B_context_unavailable");
        return {
          status: "unavailable",
          lastSuccessfulStage: "A",
          failedStage: "B",
          errorCode: "sync_probe_context_unavailable"
        };
      }
      logRecentSyncProbeStage("B_binding_success");
    } catch {
      logRecentSyncProbeStage("B_binding_error");
      return {
        status: "unavailable",
        lastSuccessfulStage: "A",
        failedStage: "B",
        errorCode: "sync_probe_binding_unavailable"
      };
    }

    logRecentSyncProbeStage("C_select_start");
    try {
      const result = await withTimeout(
        db.prepare("SELECT 1 AS probe").first(),
        SYNC_PROBE_TIMEOUT_MS
      );
      if (result?.probe !== 1) {
        logRecentSyncProbeStage("C_select_invalid");
        return {
          status: "unavailable",
          lastSuccessfulStage: "B",
          failedStage: "C",
          errorCode: "sync_probe_select_failed"
        };
      }
      logRecentSyncProbeStage("C_select_success");
    } catch (error) {
      const timedOut = error?.message === "sync_probe_timeout";
      logRecentSyncProbeStage(
        timedOut ? "C_select_timeout" : "C_select_error"
      );
      return {
        status: "unavailable",
        lastSuccessfulStage: "B",
        failedStage: "C",
        errorCode: timedOut
          ? "sync_probe_timeout"
          : "sync_probe_select_failed"
      };
    }

    let statement;
    logRecentSyncProbeStage("D_prepare_start");
    try {
      statement = db.prepare(RECENT_SYNC_LOCK_SQL);
      logRecentSyncProbeStage("D_prepare_success");
    } catch {
      logRecentSyncProbeStage("D_prepare_error");
      return {
        status: "unavailable",
        lastSuccessfulStage: "C",
        failedStage: "D_prepare",
        errorCode: "sync_probe_prepare_failed"
      };
    }

    logRecentSyncProbeStage("D_bind_start");
    try {
      statement.bind(lockToken);
      logRecentSyncProbeStage("D_bind_success");
    } catch {
      logRecentSyncProbeStage("D_bind_error");
      return {
        status: "unavailable",
        lastSuccessfulStage: "D_prepare",
        failedStage: "D_bind",
        errorCode: "sync_probe_bind_failed"
      };
    }

    logRecentSyncProbeStage("probe_complete");
    return {
      status: "ready",
      lastSuccessfulStage: "D_bind",
      failedStage: null,
      errorCode: null
    };
  }

  async getFinanceDashboard(periodStart, periodEnd) {
    const db = this.env.OZON_FINANCE_DB;
    if (!db) throw new Error("Finance database unavailable");

    const [start, end] = dashboardRange(periodStart, periodEnd);
    const [
      dailyResult,
      categoryResult,
      operationsResult,
      latestRun,
      lastSuccessfulRun,
      types,
      reconciliationResult
    ] = await Promise.all([
        db.prepare(`
          SELECT
            state.sync_date,
            state.status,
            state.page_count,
            state.record_count,
            state.page_complete,
            state.reconciled,
            state.last_error_code,
            state.last_started_at,
            state.last_completed_at,
            COUNT(accrual.accrual_id) AS actual_record_count,
            COALESCE(SUM(accrual.total_kopecks), 0) AS total_kopecks,
            COALESCE(SUM(CASE WHEN accrual.total_kopecks > 0
              THEN accrual.total_kopecks ELSE 0 END), 0) AS positive_kopecks,
            COALESCE(SUM(CASE WHEN accrual.total_kopecks < 0
              THEN accrual.total_kopecks ELSE 0 END), 0) AS negative_kopecks,
            COALESCE(SUM(CASE WHEN accrual.total_kopecks > 0
              THEN 1 ELSE 0 END), 0) AS positive_count,
            COALESCE(SUM(CASE WHEN accrual.total_kopecks < 0
              THEN 1 ELSE 0 END), 0) AS negative_count
          FROM ozon_api_sync_state AS state
          LEFT JOIN ozon_api_accruals AS accrual
            ON accrual.operation_date = state.sync_date
           AND accrual.source = ?
          WHERE state.sync_date >= ?
            AND state.sync_date <= ?
            AND state.source = ?
          GROUP BY state.sync_date
          ORDER BY state.sync_date
        `).bind(SOURCE, start, end, SOURCE).all(),
        db.prepare(`
          SELECT accrued_category, COUNT(*) AS record_count,
                 SUM(total_kopecks) AS total_kopecks,
                 SUM(CASE WHEN total_kopecks > 0
                   THEN total_kopecks ELSE 0 END) AS positive_kopecks,
                 SUM(CASE WHEN total_kopecks < 0
                   THEN total_kopecks ELSE 0 END) AS negative_kopecks,
                 SUM(CASE WHEN total_kopecks > 0 THEN 1 ELSE 0 END)
                   AS positive_count,
                 SUM(CASE WHEN total_kopecks < 0 THEN 1 ELSE 0 END)
                   AS negative_count
          FROM ozon_api_accruals
          WHERE source = ? AND operation_date >= ? AND operation_date <= ?
          GROUP BY accrued_category
          ORDER BY accrued_category
        `).bind(SOURCE, start, end).all(),
        db.prepare(`
          SELECT accrual_id, operation_date, period, accrued_category,
                 unit_number, total_kopecks, reconciled, updated_at
          FROM ozon_api_accruals
          WHERE source = ? AND operation_date >= ? AND operation_date <= ?
          ORDER BY operation_date DESC, accrual_id
          LIMIT ?
        `).bind(
          SOURCE,
          start,
          end,
          MAX_DASHBOARD_OPERATIONS + 1
        ).all(),
        db.prepare(`
          SELECT run_id, status, period_start, period_end,
                 page_count, record_count, retry_count, types_synced,
                 error_code, started_at, finished_at
          FROM ozon_api_sync_runs
          WHERE source = ? AND period_start <= ? AND period_end >= ?
            AND status != 'skipped'
          ORDER BY started_at DESC
          LIMIT 1
        `).bind(SOURCE, end, start).first(),
        db.prepare(`
          SELECT finished_at
          FROM ozon_api_sync_runs
          WHERE source = ?
            AND period_start <= ?
            AND period_end >= ?
            AND status = 'complete'
            AND finished_at IS NOT NULL
          ORDER BY finished_at DESC
          LIMIT 1
        `).bind(SOURCE, end, start).first(),
        db.prepare(`
          SELECT type_id, name, description
          FROM ozon_api_accrual_types
        `).all(),
        db.prepare(`
          SELECT operation_date, net_status, detail_status,
                 detail_reason, verified_at
          FROM ozon_api_reconciliation_audit AS audit
          WHERE source = ?
            AND operation_date >= ?
            AND operation_date <= ?
          ORDER BY verified_at DESC
        `).bind(SOURCE, start, end).all()
      ]);

    const stateByDate = new Map(
      (dailyResult.results || []).map(row => [row.sync_date, row])
    );
    const discrepancyResult = await db.prepare(`
      SELECT accrual.operation_date, COUNT(*) AS discrepancy_count
      FROM ozon_api_accrual_discrepancies AS discrepancy
      JOIN ozon_api_accruals AS accrual
        ON accrual.accrual_id = discrepancy.accrual_id
      WHERE accrual.source = ?
        AND accrual.operation_date >= ?
        AND accrual.operation_date <= ?
        AND discrepancy.status = 'open'
      GROUP BY accrual.operation_date
    `).bind(SOURCE, start, end).all();
    const discrepanciesByDate = new Map(
      (discrepancyResult.results || []).map(row => [
        row.operation_date,
        safeCount(row.discrepancy_count, "discrepancy_count")
      ])
    );
    const reconciliationByDate = new Map();
    for (const audit of reconciliationResult.results || []) {
      if (!reconciliationByDate.has(audit.operation_date)) {
        reconciliationByDate.set(audit.operation_date, audit);
      }
    }

    const daily = dateList(start, end).map(date => {
      const row = stateByDate.get(date);
      if (!row) {
        const audit = reconciliationByDate.get(date);
        return {
          date,
          status: "not_started",
          pageCount: 0,
          recordCount: null,
          totalKopecks: null,
          positiveKopecks: null,
          negativeKopecks: null,
          positiveCount: null,
          negativeCount: null,
          complete: false,
          reconciled: false,
          netStatus: audit?.net_status || "unverified",
          detailStatus: audit?.detail_status || "unverified",
          detailReason: audit?.detail_reason ||
            "official_report_not_registered",
          discrepancyCount: discrepanciesByDate.get(date) || 0,
          errorCode: null,
          startedAt: null,
          completedAt: null
        };
      }

      const audit = reconciliationByDate.get(date);
      const reconciled = row.reconciled === 1 &&
        !discrepanciesByDate.has(date);
      return {
        date,
        status: row.status,
        pageCount: safeCount(row.page_count, "page_count"),
        recordCount: safeCount(row.actual_record_count, "record_count"),
        totalKopecks: finiteInteger(row.total_kopecks, "total_kopecks"),
        positiveKopecks: finiteInteger(
          row.positive_kopecks,
          "positive_kopecks"
        ),
        negativeKopecks: finiteInteger(
          row.negative_kopecks,
          "negative_kopecks"
        ),
        positiveCount: safeCount(row.positive_count, "positive_count"),
        negativeCount: safeCount(row.negative_count, "negative_count"),
        complete: row.page_complete === 1,
        reconciled,
        netStatus: reconciled ? "verified" : audit?.net_status ||
          "unverified",
        detailStatus: audit?.detail_status || "unverified",
        detailReason: audit?.detail_reason ||
          "official_report_not_registered",
        discrepancyCount: discrepanciesByDate.get(date) || 0,
        errorCode: row.last_error_code || null,
        startedAt: row.last_started_at || null,
        completedAt: row.last_completed_at || null
      };
    });

    const rawOperations = operationsResult.results || [];
    const truncated = rawOperations.length > MAX_DASHBOARD_OPERATIONS;
    const operations = rawOperations.slice(0, MAX_DASHBOARD_OPERATIONS);
    const componentMap = new Map();
    if (operations.length) {
      const componentResult = await db.prepare(`
        SELECT component.accrual_id, component.sku, component.type_id,
               component.amount_kopecks
        FROM ozon_api_accrual_components AS component
        WHERE component.accrual_id IN (
          SELECT accrual_id
          FROM ozon_api_accruals
          WHERE source = ?
            AND operation_date >= ?
            AND operation_date <= ?
          ORDER BY operation_date DESC, accrual_id
          LIMIT ?
        )
        ORDER BY component.accrual_id, component.sku, component.type_id
      `).bind(
        SOURCE,
        start,
        end,
        MAX_DASHBOARD_OPERATIONS
      ).all();
      for (const component of componentResult.results || []) {
        const key = component.accrual_id;
        const current = componentMap.get(key) || [];
        current.push({
          sku: String(component.sku),
          typeId: safeCount(component.type_id, "type_id"),
          typeName: types.results?.find(
            type => type.type_id === component.type_id
          )?.name || "Неизвестный тип",
          amountKopecks: finiteInteger(
            component.amount_kopecks,
            "component_amount"
          )
        });
        componentMap.set(key, current);
      }
    }

    const totalKopecks = categories => categories.reduce(
      (sum, category) =>
        sum + finiteInteger(category.total_kopecks, "category_total"),
      0
    );
    const positiveKopecks = daily.reduce(
      (sum, row) => sum + row.positiveKopecks,
      0
    );
    const negativeKopecks = daily.reduce(
      (sum, row) => sum + row.negativeKopecks,
      0
    );
    const hasCompleteDay = daily.some(day => day.complete);

    return {
      source: SOURCE,
      currency: "RUB",
      periodStart: start,
      periodEnd: end,
      fetchedAt: new Date().toISOString(),
      lastSuccessfulAt: lastSuccessfulRun?.finished_at || null,
      componentVerification: {
        status: "unverified",
        reason: "ozon_api_component_mapping_incomplete"
      },
      coverage: {
        days: daily.length,
        completeDays: daily.filter(day => day.complete).length,
        reconciledDays: daily.filter(day => day.reconciled).length
      },
      totals: {
        recordCount: hasCompleteDay
          ? safeCount(
              (categoryResult.results || []).reduce(
                (sum, category) => sum + Number(category.record_count),
                0
              ),
              "total_record_count"
            )
          : null,
        totalKopecks: hasCompleteDay
          ? totalKopecks(categoryResult.results || [])
          : null,
        positiveKopecks: hasCompleteDay ? positiveKopecks : null,
        negativeKopecks: hasCompleteDay ? negativeKopecks : null,
        positiveCount: hasCompleteDay
          ? daily.reduce((sum, day) => sum + day.positiveCount, 0)
          : null,
        negativeCount: hasCompleteDay
          ? daily.reduce((sum, day) => sum + day.negativeCount, 0)
          : null
      },
      daily,
      categories: (categoryResult.results || []).map(row => ({
        category: row.accrued_category,
        recordCount: safeCount(row.record_count, "category_record_count"),
        totalKopecks: finiteInteger(row.total_kopecks, "category_total"),
        positiveKopecks: finiteInteger(
          row.positive_kopecks,
          "category_positive_kopecks"
        ),
        negativeKopecks: finiteInteger(
          row.negative_kopecks,
          "category_negative_kopecks"
        ),
        positiveCount: safeCount(
          row.positive_count,
          "category_positive_count"
        ),
        negativeCount: safeCount(
          row.negative_count,
          "category_negative_count"
        )
      })),
      operations: operations.map(row => ({
        accrualId: row.accrual_id,
        date: row.operation_date,
        period: row.period,
        category: row.accrued_category,
        unitNumber: row.unit_number,
        totalKopecks: finiteInteger(row.total_kopecks, "total_kopecks"),
        reconciled: row.reconciled === 1 &&
          !discrepanciesByDate.has(row.operation_date),
        updatedAt: row.updated_at,
        components: componentMap.get(row.accrual_id) || []
      })),
      truncated,
      latestRun: latestRun
        ? {
            runId: latestRun.run_id,
            status: latestRun.status,
            periodStart: latestRun.period_start,
            periodEnd: latestRun.period_end,
            pageCount: safeCount(latestRun.page_count, "run_page_count"),
            recordCount: safeCount(
              latestRun.record_count,
              "run_record_count"
            ),
            retryCount: safeCount(
              latestRun.retry_count,
              "run_retry_count"
            ),
            typesSynced: latestRun.types_synced === 1,
            errorCode: latestRun.error_code || null,
            startedAt: latestRun.started_at,
            finishedAt: latestRun.finished_at
          }
        : null
    };
  }

  // Минимальный read-only RPC-метод для безопасного Preview-импорта
  // XLSX (Pages Function functions/api/ozon/xlsx-preview.js). Отдаёт
  // ТОЛЬКО агрегаты по датам — количество начислений API, сумму в
  // копейках и подтверждённый статус полноты синхронизации/сверки.
  // Поэлементные строки (accrual_id, unit_number и т.п.) намеренно НЕ
  // возвращаются: вызывающая сторона не должна иметь возможности
  // строить ложные построчные совпадения по совпадающей сумме.
  // Читает исключительно тестовую D1 этого Worker-а
  // (autosklad63-ozon-finance-sync-test, биндинг this.env.OZON_FINANCE_DB);
  // выполняет только SELECT; даты валидируются и диапазон ограничен
  // той же функцией dashboardRange(), что и getFinanceDashboard()
  // (строгий формат YYYY-MM-DD, не более MAX_DASHBOARD_DAYS дней).
  async getAccrualDailyTotals(periodStart, periodEnd) {
    const db = this.env.OZON_FINANCE_DB;
    if (!db) throw new Error("Finance database unavailable");

    const [start, end] = dashboardRange(periodStart, periodEnd);

    const result = await db.prepare(`
      SELECT
        state.sync_date,
        state.status,
        state.page_complete,
        state.reconciled,
        COUNT(accrual.accrual_id) AS record_count,
        COALESCE(SUM(accrual.total_kopecks), 0) AS total_kopecks
      FROM ozon_api_sync_state AS state
      LEFT JOIN ozon_api_accruals AS accrual
        ON accrual.operation_date = state.sync_date
       AND accrual.source = ?
      WHERE state.sync_date >= ?
        AND state.sync_date <= ?
        AND state.source = ?
      GROUP BY state.sync_date
      ORDER BY state.sync_date
    `).bind(SOURCE, start, end, SOURCE).all();

    const byDate = new Map(
      (result.results || []).map(row => [row.sync_date, row])
    );

    const daily = dateList(start, end).map(date => {
      const row = byDate.get(date);
      if (!row) {
        return {
          operationDate: date,
          recordCount: 0,
          totalKopecks: 0,
          syncComplete: false,
          reconciled: false,
          status: "not_started"
        };
      }
      return {
        operationDate: date,
        recordCount: safeCount(row.record_count, "record_count"),
        totalKopecks: finiteInteger(row.total_kopecks, "total_kopecks"),
        syncComplete: row.page_complete === 1,
        reconciled: row.reconciled === 1,
        status: row.status
      };
    });

    return {
      source: SOURCE,
      currency: "RUB",
      periodStart: start,
      periodEnd: end,
      daily
    };
  }

  async startRecentSync() {
    logRecentSyncStage("entry");
    if (!this.env.OZON_FINANCE_DB) {
      logRecentSyncStage("database_unavailable");
      return { status: "unavailable", errorCode: "database_unavailable" };
    }
    if (typeof this.ctx?.waitUntil !== "function") {
      logRecentSyncStage("wait_until_unavailable");
      return { status: "unavailable", errorCode: "background_sync_unavailable" };
    }

    const dates = getOzonDateWindow();
    const runId = crypto.randomUUID();
    const lockToken = crypto.randomUUID();
    const db = this.env.OZON_FINANCE_DB;
    let lock;
    logRecentSyncStage("lock_await_start");
    try {
      lock = await db.prepare(RECENT_SYNC_LOCK_SQL)
        .bind(lockToken)
        .first();
      logRecentSyncStage("lock_await_end");
    } catch {
      logRecentSyncStage("lock_await_error");
      return {
        status: "unavailable",
        errorCode: "sync_lock_unavailable"
      };
    }

    if (!lock) {
      logRecentSyncStage("lock_busy");
      return {
        status: "rejected",
        errorCode: "sync_already_running"
      };
    }

    try {
      logRecentSyncStage("run_insert_await_start");
      await db.prepare(`
        INSERT INTO ozon_api_sync_runs (
          run_id,
          source,
          period_start,
          period_end,
          status,
          started_at
        )
        VALUES (?, ?, ?, ?, 'running', ?)
      `).bind(
        runId,
        SOURCE,
        dates[0],
        dates[dates.length - 1],
        new Date().toISOString()
      ).run();
      logRecentSyncStage("run_insert_await_end");
    } catch {
      logRecentSyncStage("run_insert_await_error");
      try {
        logRecentSyncStage("run_insert_lock_release_await_start");
        await db.prepare(`
          UPDATE ozon_api_sync_lock
          SET lock_token = NULL,
              locked_until = '1970-01-01 00:00:00'
          WHERE lock_id = 1 AND lock_token = ?
        `).bind(lockToken).run();
        logRecentSyncStage("run_insert_lock_release_await_end");
      } catch {
        logRecentSyncStage("run_insert_lock_release_await_error");
        return {
          status: "unavailable",
          errorCode: "sync_lock_cleanup_failed"
        };
      }
      return {
        status: "unavailable",
        errorCode: "sync_run_unavailable"
      };
    }

    let startBackgroundTask;
    const backgroundTask = new Promise(resolve => {
      startBackgroundTask = resolve;
    });

    try {
      logRecentSyncStage("wait_until_register_start");
      this.ctx.waitUntil(backgroundTask);
      logRecentSyncStage("wait_until_register_end");
    } catch {
      logRecentSyncStage("wait_until_register_error");
      try {
        logRecentSyncStage("wait_until_cleanup_await_start");
        await db.batch([
          db.prepare(`
            UPDATE ozon_api_sync_runs
            SET status = 'failed',
                error_code = 'background_sync_unavailable',
                finished_at = ?
            WHERE run_id = ? AND status = 'running'
          `).bind(new Date().toISOString(), runId),
          db.prepare(`
            UPDATE ozon_api_sync_lock
            SET lock_token = NULL,
                locked_until = '1970-01-01 00:00:00'
            WHERE lock_id = 1 AND lock_token = ?
          `).bind(lockToken)
        ]);
        logRecentSyncStage("wait_until_cleanup_await_end");
      } catch {
        logRecentSyncStage("wait_until_cleanup_await_error");
        startBackgroundTask();
        return {
          status: "unavailable",
          errorCode: "sync_schedule_cleanup_failed"
        };
      }
      startBackgroundTask();
      return {
        status: "unavailable",
        errorCode: "background_sync_unavailable"
      };
    }

    logRecentSyncStage("background_task_start");
    startBackgroundTask(
      syncOzonFinance(this.env, {
        dates,
        runId,
        lockToken,
        runAlreadyCreated: true
      }).catch(async error => {
        const errorCode = safeErrorCode(error);
        const finishedAt = new Date().toISOString();
        try {
          await db.batch([
            db.prepare(`
              UPDATE ozon_api_sync_runs
              SET status = 'failed',
                  error_code = ?,
                  finished_at = ?
              WHERE run_id = ? AND status = 'running'
            `).bind(errorCode, finishedAt, runId),
            db.prepare(`
              UPDATE ozon_api_sync_state
              SET status = 'failed',
                  page_complete = 0,
                  last_error_code = ?,
                  last_completed_at = ?,
                  updated_at = CURRENT_TIMESTAMP
              WHERE source = ?
                AND sync_date >= ?
                AND sync_date <= ?
                AND status = 'running'
            `).bind(errorCode, finishedAt, SOURCE, dates[0], dates.at(-1))
          ]);
        } catch {
          console.error("Ozon sync failure could not be recorded", {
            runId,
            errorCode: "sync_result_unavailable"
          });
        }
        console.error("Ozon scheduled sync failed", {
          runId,
          errorCode
        });
      })
    );
    logRecentSyncStage("rpc_return");
    return {
      status: "started",
      runId,
      periodStart: dates[0],
      periodEnd: dates[dates.length - 1]
    };
  }

  async prepareOctoberBackfill(jobId, maxDatesPerRun = 1) {
    return this.prepareFinanceBackfill(jobId,maxDatesPerRun);
  }

  async prepareFinanceBackfill(jobId, maxDatesPerRun = 1) {
    const november = typeof jobId === 'string' && /^ozon-nov-2026-[a-z0-9-]{1,32}$/.test(jobId);
    const start = november ? '2026-11-01' : OCTOBER_BACKFILL_START;
    const end = november ? '2026-11-30' : OCTOBER_BACKFILL_END;
    const db = this.env.OZON_FINANCE_DB;
    if (!db) return { status: "unavailable", errorCode: "database_unavailable" };
    if (
      typeof jobId !== "string" ||
      !/^ozon-(oct|nov)-2026-[a-z0-9-]{1,32}$/.test(jobId) ||
      !Number.isInteger(maxDatesPerRun) ||
      maxDatesPerRun < 1 ||
      maxDatesPerRun > 3
    ) {
      return { status: "rejected", errorCode: "invalid_backfill_job" };
    }

    await db.prepare(`
      INSERT INTO ozon_api_backfill_state (
        job_id, period_start, period_end, next_date, status,
        max_dates_per_run
      )
      VALUES (?, ?, ?, ?, 'prepared', ?)
      ON CONFLICT(job_id) DO NOTHING
    `).bind(
      jobId,
      start,
      end,
      start,
      maxDatesPerRun
    ).run();

    const job = await db.prepare(`
      SELECT job_id, period_start, period_end, next_date, status,
             max_dates_per_run
      FROM ozon_api_backfill_state
      WHERE job_id = ?
    `).bind(jobId).first();
    if (
      !job ||
      job.period_start !== start ||
      job.period_end !== end ||
      Number(job.max_dates_per_run) !== maxDatesPerRun
    ) {
      return { status: "rejected", errorCode: "backfill_job_conflict" };
    }

    return {
      status: job.status,
      jobId: job.job_id,
      nextDate: job.next_date,
      maxDatesPerRun: job.max_dates_per_run
    };
  }

  async runBackfillBatch(jobId) {
    const november = typeof jobId === 'string' && /^ozon-nov-2026-[a-z0-9-]{1,32}$/.test(jobId);
    const start = november ? '2026-11-01' : OCTOBER_BACKFILL_START;
    const end = november ? '2026-11-30' : OCTOBER_BACKFILL_END;
    const db = this.env.OZON_FINANCE_DB;
    if (!db) return { status: "unavailable", errorCode: "database_unavailable" };
    if (
      typeof jobId !== "string" ||
      !/^ozon-(oct|nov)-2026-[a-z0-9-]{1,32}$/.test(jobId)
    ) {
      return { status: "rejected", errorCode: "invalid_backfill_job" };
    }

    const lockToken = crypto.randomUUID();
    const job = await db.prepare(`
      UPDATE ozon_api_backfill_state
      SET status = 'running',
          lock_token = ?,
          locked_until = datetime('now', '+15 minutes'),
          last_error_code = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE job_id = ?
        AND period_start = ?
        AND period_end = ?
        AND (
          status IN ('prepared', 'paused', 'failed')
          OR (
            status = 'running'
            AND datetime(locked_until) <= CURRENT_TIMESTAMP
          )
        )
      RETURNING job_id, period_start, period_end, next_date,
                max_dates_per_run
    `).bind(
      lockToken,
      jobId,
      start,
      end
    ).first();

    if (!job) {
      return {
        status: "rejected",
        errorCode: "backfill_job_busy_or_unavailable"
      };
    }

    const runId = crypto.randomUUID();
    const dates = dateList(job.next_date, job.period_end)
      .slice(0, safeCount(job.max_dates_per_run, "max_dates_per_run"));
    await db.prepare(`
      INSERT INTO ozon_api_backfill_runs (
        backfill_run_id, job_id, period_start, period_end,
        status, started_at
      )
      VALUES (?, ?, ?, ?, 'running', ?)
    `).bind(
      runId,
      jobId,
      dates[0],
      dates[dates.length - 1],
      new Date().toISOString()
    ).run();

    const completedRows = await db.prepare(`
      SELECT sync_date FROM ozon_api_sync_state
      WHERE source = ? AND sync_date >= ? AND sync_date <= ?
        AND status = 'complete' AND page_complete = 1
    `).bind(SOURCE, dates[0], dates[dates.length - 1]).all();
    const completedSet = new Set(
      (completedRows.results || []).map(row => row.sync_date)
    );
    const pendingDates = november ? dates : dates.filter(date => !completedSet.has(date));

    const finishedFloor = new Date().toISOString();
    let result;
    try {
      result = pendingDates.length
        ? await syncOzonFinance(this.env, {
            dates: pendingDates,
            maxPagesPerDay: MAX_BACKFILL_PAGES_PER_DAY
          })
        : { status: 'skipped', pageCount: 0, recordCount: 0 };
    } catch (error) {
      result = {
        status: "failed",
        errorCode: safeErrorCode(error),
        pageCount: 0,
        recordCount: 0
      };
    }

    const stateResult = await db.prepare(`
      SELECT sync_date, status, page_complete
      FROM ozon_api_sync_state
      WHERE source = ? AND sync_date >= ? AND sync_date <= ?
      ORDER BY sync_date
    `).bind(SOURCE, dates[0], dates[dates.length - 1]).all();
    const stateByDate = new Map(
      (stateResult.results || []).map(row => [row.sync_date, row])
    );
    // November must be freshly fetched, not advanced by a stale completed state.
    const refreshed = november ? new Set((await db.prepare(`SELECT sync_date FROM ozon_api_sync_state WHERE source=? AND sync_date BETWEEN ? AND ? AND status='complete' AND page_complete=1 AND last_started_at >= ?`).bind(SOURCE,dates[0],dates[dates.length-1],finishedFloor).all()).results.map(row=>row.sync_date)) : null;
    let nextDate = job.next_date;
    let completedDates = 0;
    for (const date of dates) {
      const state = stateByDate.get(date);
      if (state?.status !== "complete" || state.page_complete !== 1 || (november && !refreshed.has(date))) break;
      completedDates++;
      nextDate = addCalendarDays(date);
    }
    const allHistoryComplete = nextDate > job.period_end;
    const backfillStatus = allHistoryComplete
      ? "complete"
      : result.status === "failed" && completedDates === 0
        ? "failed"
        : "paused";
    const runStatus = result.status === "skipped"
      ? "skipped"
      : result.status === "failed" && completedDates === 0
        ? "failed"
        : completedDates === dates.length
          ? "complete"
          : "partial";
    const storedNextDate = allHistoryComplete
      ? job.period_end
      : nextDate;
    const errorCode = result.errorCode || null;
    const finishedAt = new Date().toISOString();

    await db.batch([
      db.prepare(`
        UPDATE ozon_api_backfill_runs
        SET status = ?, pages = ?, records = ?, error_code = ?,
            finished_at = ?
        WHERE backfill_run_id = ? AND job_id = ? AND status = 'running'
      `).bind(
        runStatus,
        safeCount(result.pageCount || 0, "backfill_page_count"),
        safeCount(result.recordCount || 0, "backfill_record_count"),
        errorCode,
        finishedAt,
        runId,
        jobId
      ),
      db.prepare(`
        UPDATE ozon_api_backfill_state
        SET next_date = ?,
            status = ?,
            last_run_id = ?,
            last_error_code = ?,
            lock_token = NULL,
            locked_until = '1970-01-01 00:00:00',
            updated_at = CURRENT_TIMESTAMP
        WHERE job_id = ? AND status = 'running' AND lock_token = ?
      `).bind(
        storedNextDate,
        backfillStatus,
        runId,
        errorCode,
        jobId,
        lockToken
      )
    ]);

    return {
      status: backfillStatus,
      jobId,
      runId,
      periodStart: dates[0],
      periodEnd: dates[dates.length - 1],
      nextDate: storedNextDate,
      completedDates,
      pageCount: safeCount(result.pageCount || 0, "backfill_page_count"),
      recordCount: safeCount(result.recordCount || 0, "backfill_record_count"),
      errorCode
    };
  }

  async scheduled(controller) {
    if (controller?.cron !== DAILY_CRON) {
      return { status: "ignored", errorCode: "unexpected_schedule" };
    }
    const scheduledTime = Number(controller.scheduledTime);
    if (!Number.isFinite(scheduledTime)) {
      return { status: "failed", errorCode: "invalid_scheduled_time" };
    }
    return syncOzonFinance(this.env, {
      dates: getOzonDateWindow(new Date(scheduledTime))
    });
  }

  async startOneShotSync() {
    if (
      !this.env.OZON_FINANCE_DB ||
      this.env.OZON_FINANCE_SYNC_TEST_DATE !== TEST_DATE ||
      Number(this.env.OZON_FINANCE_SYNC_TEST_MAX_PAGES) !== TEST_MAX_PAGES
    ) {
      return {
        status: "unavailable",
        errorCode: "controlled_test_configuration_required"
      };
    }

    let claim;
    try {
      claim = await claimOzonOneShotGate(
        this.env.OZON_FINANCE_DB,
        { date: TEST_DATE, maxPages: TEST_MAX_PAGES }
      );
    } catch {
      return {
        status: "unavailable",
        errorCode: "one_shot_gate_unavailable"
      };
    }

    if (!claim) {
      return {
        status: "rejected",
        errorCode: "one_shot_gate_not_armed_or_already_claimed"
      };
    }

    const result = await executeClaimedSync(this.env, claim);
    return {
      status: result.status,
      date: claim.date,
      maxPages: claim.maxPages,
      pageCount: safeCount(result.pageCount || 0, "page count"),
      recordCount: safeCount(result.recordCount || 0, "record count"),
      retryCount: safeCount(result.retryCount || 0, "retry count"),
      typesSynced: result.typesSynced === true,
      errorCode: safeErrorCode(result.errorCode)
    };
  }

  async getOneShotSyncResult() {
    const db = this.env.OZON_FINANCE_DB;
    if (!db) throw new Error("Finance database unavailable");

    const [gate, run, state, totals] = await Promise.all([
      db.prepare(`
        SELECT sync_date, max_pages, status, claimed_at
        FROM ozon_api_one_shot_gate
        WHERE gate_id = 1
      `).first(),
      db.prepare(`
        SELECT
          status,
          page_count,
          record_count,
          retry_count,
          types_synced,
          error_code,
          started_at,
          finished_at
        FROM ozon_api_sync_runs
        WHERE period_start = ?
          AND period_end = ?
          AND source = ?
        ORDER BY started_at DESC
        LIMIT 1
      `).bind(TEST_DATE, TEST_DATE, SOURCE).first(),
      db.prepare(`
        SELECT
          status,
          page_count,
          record_count,
          page_complete,
          reconciled,
          last_error_code,
          last_started_at,
          last_completed_at
        FROM ozon_api_sync_state
        WHERE sync_date = ?
          AND source = ?
      `).bind(TEST_DATE, SOURCE).first(),
      db.prepare(`
        SELECT
          COUNT(*) AS record_count,
          COUNT(DISTINCT accrual_id) AS unique_count,
          COALESCE(SUM(total_kopecks), 0) AS total_kopecks
        FROM ozon_api_accruals
        WHERE operation_date = ?
          AND source = ?
      `).bind(TEST_DATE, SOURCE).first()
    ]);

    if (
      !gate ||
      gate.sync_date !== TEST_DATE ||
      Number(gate.max_pages) !== TEST_MAX_PAGES ||
      !["disarmed", "armed", "claimed"].includes(gate.status)
    ) {
      throw new Error("One-shot gate state unavailable");
    }

    const recordCount = safeCount(totals?.record_count, "record count");
    const uniqueCount = safeCount(totals?.unique_count, "unique count");
    const totalKopecks = Number(totals?.total_kopecks);
    if (
      !Number.isSafeInteger(totalKopecks) ||
      uniqueCount > recordCount
    ) {
      throw new Error("Finance result is out of range");
    }

    const status = run?.status || state?.status ||
      (gate.status === "claimed" ? "running" : "not_started");

    return {
      date: TEST_DATE,
      maxPages: TEST_MAX_PAGES,
      gateStatus: gate.status,
      claimed: gate.status === "claimed" && Boolean(gate.claimed_at),
      status,
      run: run
        ? {
            status: run.status,
            pageCount: safeCount(run.page_count, "page count"),
            recordCount: safeCount(run.record_count, "run record count"),
            retryCount: safeCount(run.retry_count, "retry count"),
            typesSynced: run.types_synced === 1,
            errorCode: run.error_code || null,
            startedAt: run.started_at,
            finishedAt: run.finished_at
          }
        : null,
      state: state
        ? {
            status: state.status,
            pageCount: safeCount(state.page_count, "state page count"),
            recordCount: safeCount(state.record_count, "state record count"),
            complete: state.page_complete === 1,
            reconciled: state.reconciled === 1,
            errorCode: state.last_error_code || null,
            startedAt: state.last_started_at,
            finishedAt: state.last_completed_at
          }
        : null,
      accruals: {
        count: recordCount,
        uniqueCount,
        duplicateCount: recordCount - uniqueCount,
        totalKopecks
      },
      currency: "RUB",
      reconciled: false
    };
  }
}
