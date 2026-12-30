import {ozonLivePrices} from '../../../web/office/marketplace-live-prices.mjs';
import {verifySession} from '../auth/session.js';
import {validateOzonSellerProductInfo} from '../../../web/office/finance-ozon-sku-lookup-core.mjs';
import {ownerProductCostFromOfficialTitle} from '../../../web/office/owner-unit-costs.mjs';

const HEADERS={'Content-Type':'application/json; charset=utf-8',
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
 'Vary':'Cookie, Origin'};
const respond=(status,data)=>new Response(JSON.stringify(data),{status,headers:HEADERS});
const OWNER="SELECT 1 AS allowed FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1";
const MISSING="SELECT a.sku,MAX(a.seller_article) AS article,COUNT(*) AS operation_rows FROM ozon_accruals a WHERE a.sku IS NOT NULL AND a.sku<>'' GROUP BY a.sku ORDER BY operation_rows DESC LIMIT 101";
export function createOzonAccrualSkuLookup({fetchUpstream=fetch,now=Date.now}={}){
 return async function({request,env}){
  if(request.method!=='GET')return respond(405,{code:'method_not_allowed'});
  const params=new URL(request.url).searchParams;
  const month=params.get('month'),all=params.get('all')==='1',includePrice=params.get('include')==='price';
  if((month!==null&&!/^202[6-9]-(0[1-9]|1[0-2])$/.test(month))||[...params.keys()].some(k=>!['month','all','include'].includes(k))||params.getAll('month').length>1||params.getAll('all').length>1||(params.has('all')&&(!all||month===null))||params.getAll('include').length>1||(params.has('include')&&(!includePrice||!all)))return respond(400,{code:'invalid_scope'});
  if(!env?.OZON_FINANCE_DB||!env.OFFICE_SESSION_SECRET||
     !env.OFFICE_ALLOWED_EMAIL||!env.OZON_FINANCE_SYNC)return respond(503,{code:'configuration_unavailable'});
  try{
   const actor=await verifySession(request,env.OFFICE_SESSION_SECRET);
   if(!actor)return respond(401,{code:'unauthorized'});
   const owner=await env.OZON_FINANCE_DB.prepare(OWNER).bind(actor,env.OFFICE_ALLOWED_EMAIL).first();
   if(owner?.allowed!==1)return respond(403,{code:'forbidden'});
   if(!env.OZON_CLIENT_ID||!env.OZON_API_KEY)
    return respond(503,{code:'ozon_seller_credentials_missing'});
   const result=month===null?await env.OZON_FINANCE_DB.prepare(MISSING).all():await env.OZON_FINANCE_SYNC.getPostingSaleSkuRows(month);
   if(month!==null&&(result?.target!=='ce9dd331-929d-4c3e-9073-368de3346bc9'||result.month!==month))return respond(503,{code:'ozon_finance_evidence_target_mismatch'});
   const rows=result?.results;
   if(!Array.isArray(rows)||rows.length>100)return respond(503,{code:'sku_limit_exceeded'});
   const profit=await env.OZON_FINANCE_SYNC.getProfitDocument('costs');
   if(profit?.key!=='costs'||profit.target!=='ce9dd331-929d-4c3e-9073-368de3346bc9'||
      !Array.isArray(profit.value?.entries)||!Number.isSafeInteger(profit.version))
     return respond(503,{code:'ozon_profit_cost_source_unavailable'});
   const priced=new Set(profit.value.entries.filter(x=>x.status==='confirmed')
    .map(x=>String(x.sku)));
   const missingRows=all?rows:rows.filter(x=>month===null?!priced.has(String(x.sku)):!profit.value.entries.some(e=>String(e.sku)===String(x.sku)&&e.status==='confirmed'&&e.validFrom<=x.first_date&&(e.validTo===null||e.validTo>=x.last_date)));
   const skus=missingRows.map(x=>String(x.sku));
   if(skus.some(x=>!/^\d{1,18}$/.test(x))||new Set(skus).size!==skus.length)
    return respond(503,{code:'invalid_sku_catalog'});
   if(skus.length===0)return respond(200,{code:'ozon_accrual_sku_cards',readOnly:true,
    changedRecords:0,source:'OZON_SELLER_API_CURRENT',foundCount:0,
    missingCount:0,profitVersion:profit.version,items:[],notFound:[],asOfMs:now()});
   let upstream;
   try{upstream=await fetchUpstream('https://api-seller.ozon.ru/v3/product/info/list',{
    method:'POST',headers:{'Client-Id':env.OZON_CLIENT_ID,
     'Api-Key':env.OZON_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({sku:skus}),signal:AbortSignal.timeout(15000)
   });}catch{return respond(503,{code:'seller_api_network_error'});}
   if(upstream.status===429)return respond(429,{code:'seller_api_rate_limit'});
   if(!upstream.ok)return respond(503,{code:upstream.status===401||upstream.status===403?
    'seller_api_credentials_rejected':'seller_api_upstream_error'});
   let data;try{data=await upstream.json();}catch{return respond(503,{code:'seller_api_invalid_json'});}
   const normalized=validateOzonSellerProductInfo(data,skus);
   const rowMap=new Map(missingRows.map(x=>[String(x.sku),x]));
   let items=normalized.items.map(x=>{
    const sourceRow=rowMap.get(x.sku);
    // The owner-approved model cost is a review candidate, never certified SKU COGS.
    const reference=ownerProductCostFromOfficialTitle(x.name);
    return {...x,ledgerArticle:sourceRow?.article??null,
     operationRows:sourceRow?.operation_rows??0,
     referenceCostKopecks:reference?.costKopecks??null,
     referenceModel:reference?.category??null,referenceSource:reference?.source??null,
     exactArticleMatch:typeof sourceRow?.article==='string'&&x.offerId===sourceRow.article,
     priceStatus:'candidate_not_applied',
     historicalCostVerified:false};
   });
   let livePriceStatus='not_requested';
   if(includePrice){
    const ids=[...new Set(items.filter(x=>!x.archived&&Number.isSafeInteger(x.productId)&&x.productId>0).map(x=>x.productId))];
    if(!ids.length)livePriceStatus='no_exact_product_ids';
    else try{
      const res=await fetchUpstream('https://api-seller.ozon.ru/v5/product/info/prices',{
       method:'POST',headers:{'Client-Id':env.OZON_CLIENT_ID,'Api-Key':env.OZON_API_KEY,'Content-Type':'application/json'},
       body:JSON.stringify({filter:{product_id:ids,visibility:'ALL'},cursor:'',limit:100}),signal:AbortSignal.timeout(10000)});
      if(!res.ok)livePriceStatus=res.status===429?'rate_limited':res.status===401||res.status===403?'scope_rejected':'upstream_unavailable';
      else{const prices=ozonLivePrices(items,await res.json());items=items.map(x=>({...x,...prices.get(x.productId)}));livePriceStatus=prices.size?'received':'no_verified_prices';}
    }catch{livePriceStatus='upstream_unavailable';}
   }
   return respond(200,{code:'ozon_accrual_sku_cards',readOnly:true,changedRecords:0,livePriceStatus,
    source:'OZON_SELLER_API_CURRENT',missingCount:missingRows.length,profitVersion:profit.version,
    foundCount:items.length,items,notFound:normalized.notFound,asOfMs:now(),
    profitVerified:false,
    warning:'Current Seller API cards do not establish product identity at transaction date or confirmed COGS.'});
  }catch{return respond(503,{code:'ozon_accrual_sku_lookup_unavailable'});}
 };
}
export const onRequestGet=createOzonAccrualSkuLookup();


