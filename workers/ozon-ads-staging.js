import { WorkerEntrypoint } from 'cloudflare:workers';

// AutoSklad63 — Ozon Performance Ads, read-only and fail-closed.
// Bindings: OZON_PERFORMANCE_CLIENT_ID, OZON_PERFORMANCE_CLIENT_SECRET,
// ADS_READ_TOKEN (separate random secret used only by the office backend).
// No cron, writes, mutable advertising actions or public financial responses.
const HOST='https://api-performance.ozon.ru';
const JSON_HEADERS={
  'content-type':'application/json; charset=utf-8',
  'cache-control':'no-store',
  'x-content-type-options':'nosniff',
  'referrer-policy':'no-referrer'
};
const reply=(status,value)=>new Response(JSON.stringify(value),{status,headers:JSON_HEADERS});
const validMonth=value=>/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(value||'');
const utcToday=()=>new Date().toISOString().slice(0,10);
const dateWindow=month=>{
  const [year,mon]=month.split('-').map(Number);
  const first=month+'-01';
  const last=new Date(Date.UTC(year,mon,0)).toISOString().slice(0,10);
  if(last>=utcToday())return null; // closed reporting months only
  return {first,last};
};
async function fetchJson(fetcher,url,init){
  const response=await fetcher(url,{...init,signal:AbortSignal.timeout(12000)});
  if(!response.ok)return {ok:false,status:response.status};
  const type=response.headers.get('content-type')||'';
  if(!type.includes('json'))return {ok:false,status:502};
  const data=await response.json();
  return {ok:true,data};
}
export async function readOzonExpense(month,env,fetcher=fetch){
  if(!validMonth(month)||!dateWindow(month))return {status:400,body:{code:'invalid_closed_month'}};
  if(!env?.OZON_PERFORMANCE_CLIENT_ID||!env?.OZON_PERFORMANCE_CLIENT_SECRET)
    return {status:503,body:{code:'ozon_credentials_missing'}};
  try{
    const token=await fetchJson(fetcher,HOST+'/api/client/token',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({client_id:env.OZON_PERFORMANCE_CLIENT_ID,
        client_secret:env.OZON_PERFORMANCE_CLIENT_SECRET,
        grant_type:'client_credentials'})
    });
    if(!token.ok)return {status:503,body:{
      code:token.status===401||token.status===403?
        'ozon_performance_auth_rejected':'ozon_performance_token_unavailable'
    }};
    const access=token.data?.access_token;
    if(typeof access!=='string'||!access)
      return {status:503,body:{code:'ozon_performance_token_unrecognized'}};
    const {first,last}=dateWindow(month);
    const u=new URL(HOST+'/api/client/statistics/expense/json');
    u.searchParams.set('dateFrom',first);
    u.searchParams.set('dateTo',last);
    const expenses=await fetchJson(fetcher,u.toString(),{
      method:'GET',headers:{authorization:'Bearer '+access,accept:'application/json'}
    });
    if(!expenses.ok)return {status:503,body:{
      code:expenses.status===401||expenses.status===403?
        'ozon_performance_expense_unauthorized':
        expenses.status===429?'ozon_performance_rate_limited':
          'ozon_performance_expense_unavailable'
    }};
    // The response format varies between API versions; do not interpret
    // unknown monetary fields as zero or guess how bonus spend is deducted.
    const root=expenses.data;
    const isArray=Array.isArray(root);
    const rows=isArray?root:
      Array.isArray(root?.rows)?root.rows:
      Array.isArray(root?.items)?root.items:
      Array.isArray(root?.data)?root.data:null;
    if(!rows||rows.length>10000)
      return {status:422,body:{
        code:'ozon_expense_schema_unverified',
        source:'OZON_PERFORMANCE_API',month,readOnly:true,
        monetaryTotalsVerified:false
      }};
    if(rows.some(x=>!x||typeof x!=='object'||Array.isArray(x)))
      return {status:422,body:{code:'ozon_expense_rows_unrecognized'}};
    const keys=[...new Set(rows.slice(0,3).flatMap(x=>Object.keys(x)))]
      .filter(x=>/^[a-zA-Z_][a-zA-Z0-9_]{0,80}$/.test(x))
      .slice(0,30);
    return {status:200,body:{
      code:'ozon_expense_source_preview',
      source:'OZON_PERFORMANCE_API',
      month,dateFrom:first,dateTo:last,
      readOnly:true,changedRecords:0,
      recordCount:rows.length,fieldNames:keys,
      columnAudit:['moneySpent','bonusSpent','prepaymentSpent']
        .map(key=>expenseColumnAudit(rows,key)),
      currency:'RUB',totalExpenseKopecks:null,
      monetaryTotalsVerified:false,
      reconciledToFinance:false,
      note:'Ozon API ответил. Суммы не вычисляются до проверки формата и сверки начислений Ozon Finance.'
    }};
  }catch{
    return {status:503,body:{code:'ozon_performance_network_or_schema_error'}};
  }
}
// Read-only independent column diagnostics. Strict cents conversion avoids
// JS floating point round-off and silently substituting 0 for missing values.
function decimalKopecks(value){
  if(typeof value!=='string'&&typeof value!=='number')return null;
  // Ozon sometimes serializes display-formatted rubles: decimal comma,
  // grouping spaces or non-breaking spaces. Never guess currency units.
  const normalized=String(value).trim().replace(/[\u00a0\u202f ]/g,'')
    .replace(',', '.');
  if(!/^-?(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(normalized))
    return null;
  const text=normalized;
  const negative=text.startsWith('-');
  const unsigned=negative?text.slice(1):text;
  const [rub,frac='']=unsigned.split('.');
  const abs=BigInt(rub)*100n+BigInt(frac.padEnd(2,'0'));
  const kopecks=negative?-abs:abs;
  return kopecks<=BigInt(Number.MAX_SAFE_INTEGER)&&kopecks>=BigInt(Number.MIN_SAFE_INTEGER)
    ?Number(kopecks):null;
}
function expenseColumnAudit(rows,field){
  let sum=0n,missing=0,invalid=0,valid=0;
  const invalidFormats={object:0,array:0,boolean:0,decimalPrecision:0,other:0};
  for(const row of rows){
    if(!Object.hasOwn(row,field)||row[field]===null||row[field]===''){
      missing++;continue;
    }
    const n=decimalKopecks(row[field]);
    if(n===null){
      invalid++;
      const value=row[field];
      const kind=Array.isArray(value)?'array':
        value&&typeof value==='object'?'object':
        typeof value==='boolean'?'boolean':
        typeof value==='string'&&/[.,]\d{3,}$/.test(value.trim())?
          'decimalPrecision':'other';
      invalidFormats[kind]++;
      continue;
    }
    sum+=BigInt(n);valid++;
  }
  const total=valid===rows.length&&rows.length>0&&
    sum<=BigInt(Number.MAX_SAFE_INTEGER)&&sum>=BigInt(Number.MIN_SAFE_INTEGER)
    ?Number(sum):null;
  return {field,validRows:valid,missingRows:missing,invalidRows:invalid,
    invalidFormats,rawColumnSumKopecks:total,sourceReconciled:false};
}


export async function readOzonCampaigns(month,env,fetcher=fetch){
 if(!validMonth(month)||!dateWindow(month))return {status:400,body:{code:'invalid_closed_month'}};
 if(!env?.OZON_PERFORMANCE_CLIENT_ID||!env?.OZON_PERFORMANCE_CLIENT_SECRET)return {status:503,body:{code:'ozon_credentials_missing'}};
 try{
  const token=await fetchJson(fetcher,HOST+'/api/client/token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_id:env.OZON_PERFORMANCE_CLIENT_ID,client_secret:env.OZON_PERFORMANCE_CLIENT_SECRET,grant_type:'client_credentials'})});
  if(!token.ok||typeof token.data?.access_token!=='string'||!token.data.access_token)return {status:503,body:{code:'ozon_campaign_token_unavailable'}};
  const headers={authorization:'Bearer '+token.data.access_token,accept:'application/json'};
  const {first,last}=dateWindow(month);
  const list=await fetchJson(fetcher,HOST+'/api/client/campaign',{method:'GET',headers});
  if(!list.ok||!Array.isArray(list.data?.list)||list.data.list.length>10000)return {status:503,body:{code:'ozon_campaign_list_unavailable'}};
  const campaigns=list.data.list.map(c=>({id:typeof c.id==='string'&&/^\d+$/.test(c.id)?c.id:Number.isSafeInteger(c.id)&&c.id>0?String(c.id):null,title:typeof c.title==='string'?c.title.slice(0,500):null,state:typeof c.state==='string'?c.state.slice(0,100):null,advObjectType:typeof c.advObjectType==='string'?c.advObjectType.slice(0,100):null}));
  if(campaigns.some(c=>!c.id)||new Set(campaigns.map(c=>c.id)).size!==campaigns.length)return {status:422,body:{code:'ozon_campaign_list_schema_unverified'}};
  const u=new URL(HOST+'/api/client/statistics/campaign/product/json');
  u.searchParams.set('dateFrom',first);u.searchParams.set('dateTo',last);
  const stats=await fetchJson(fetcher,u.toString(),{method:'GET',headers}).catch(()=>({ok:false,status:503}));
  const rows=stats.ok?(Array.isArray(stats.data)?stats.data:Array.isArray(stats.data?.rows)?stats.data.rows:Array.isArray(stats.data?.items)?stats.data.items:null):null;
  const recognized=Array.isArray(rows)&&rows.length<=10000&&rows.every(x=>x&&typeof x==='object'&&!Array.isArray(x));
  // Schema discovery only: do not infer monetary units or SKU attribution.
  const fields=recognized?[...new Set(rows.slice(0,20).flatMap(Object.keys))].filter(x=>/^[a-zA-Z_][a-zA-Z0-9_]{0,80}$/.test(x)).slice(0,50):[];
  return {status:200,body:{code:'ozon_campaign_preview',month,dateFrom:first,dateTo:last,readOnly:true,changedRecords:0,campaigns,coverageVerified:false,cpc:{status:recognized?'schema_preview':stats.ok?'schema_unrecognized':'unavailable',recordCount:recognized?rows.length:null,fieldNames:fields},skuTotalsVerified:false}};
 }catch{return {status:503,body:{code:'ozon_campaign_network_or_schema_error'}}}
}

// Use one guarded implementation for both the public default entrypoint
// and the named Pages Service Binding entrypoint. No anonymous/public
// access to advertising evidence is added.
async function handleAdsRequest(request,env){
    const url=new URL(request.url);
    if(request.method!=='GET')return reply(405,{code:'method_not_allowed'});
    if(url.pathname==='/health'&&!url.search)
      return reply(200,{code:'ozon_ads_worker_staging',readOnly:true,
        authConfigured:Boolean(env?.OZON_PERFORMANCE_CLIENT_ID)&&
          Boolean(env?.OZON_PERFORMANCE_CLIENT_SECRET),
        accessProtected:Boolean(env?.ADS_READ_TOKEN),
        expenseSync:'not_verified'});
    if(url.pathname!=='/api/internal/expense'||url.searchParams.size!==1||
      !url.searchParams.has('month'))
      return reply(404,{code:'not_found'});
    // Until this *third* secret is configured, all data requests are denied.
    if(typeof env?.ADS_READ_TOKEN!=='string'||env.ADS_READ_TOKEN.length<32)
      return reply(503,{code:'private_access_not_configured'});
    const auth=request.headers.get('authorization');
    if(auth!=='Bearer '+env.ADS_READ_TOKEN)
      return reply(401,{code:'unauthorized'});
    const outcome=await readOzonExpense(url.searchParams.get('month'),env);
    return reply(outcome.status,outcome.body);
}


function marketingWindow(month,now=Date.now()){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara'}).format(new Date(now));
 if(!validMonth(month)||month>today.slice(0,7))return null;
 const [y,m]=month.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
 return {first:month+'-01',last:last<today?last:today};
}
const marketingInt=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0?x:typeof x==='string'&&/^\d{1,15}$/.test(x)&&Number.isSafeInteger(Number(x))?Number(x):null;
const raws=x=>Array.isArray(x)?x:Array.isArray(x?.rows)?x.rows:Array.isArray(x?.items)?x.items:Array.isArray(x?.data)?x.data:null;
const cid=x=>typeof x==='string'&&/^\d{1,20}$/.test(x)?x:Number.isSafeInteger(x)&&x>0?String(x):null;
const pick=(row,keys,parse)=>{for(const key of keys)if(Object.hasOwn(row,key))return parse(row[key]);return null};
export function summarizeOzonMarketingStats(root){
 const rows=raws(root);
 if(!rows||rows.length>10000||rows.some(x=>!x||typeof x!=='object'||Array.isArray(x)))return {status:'unrecognized',fields:[],rows:[],totals:null};
 const fields=[...new Set(rows.slice(0,20).flatMap(Object.keys))].filter(k=>/^[A-Za-z_][A-Za-z0-9_]{0,80}$/.test(k)).slice(0,60);
 if(!rows.length)return {status:'empty_unconfirmed',fields,rows:[],totals:null};
 const mapped=rows.map(r=>({id:cid(r.campaignId??r.id),name:typeof (r.title??r.name)==='string'?(r.title??r.name).slice(0,200):'',impressions:pick(r,['views','impressions'],marketingInt),clicks:pick(r,['clicks'],marketingInt),orders:pick(r,['orders','ordersCount'],marketingInt),expenseKopecks:pick(r,['expense','moneySpent','spent'],decimalKopecks),orderValueKopecks:pick(r,['ordersMoney','sales','ordersAmount','ordersSum'],decimalKopecks)}));
 if(mapped.some(r=>!r.id)||new Set(mapped.map(r=>r.id)).size!==mapped.length)return {status:'unverified_identity',fields,rows:[],totals:null};
 const summ=k=>mapped.every(r=>Number.isSafeInteger(r[k])&&r[k]>=0)&&Number.isSafeInteger(mapped.reduce((s,r)=>s+r[k],0))?mapped.reduce((s,r)=>s+r[k],0):null;
 return {status:'campaign_stats',fields,rows:mapped.slice(0,200),totals:Object.fromEntries(['impressions','clicks','orders','expenseKopecks','orderValueKopecks'].map(k=>[k,summ(k)]))};
}
export async function readOzonMarketing(month,env,fetcher=fetch){
 const window=marketingWindow(month);if(!window)return {status:400,body:{code:'invalid_period'}};
 if(!env?.OZON_PERFORMANCE_CLIENT_ID||!env?.OZON_PERFORMANCE_CLIENT_SECRET)return {status:503,body:{code:'ozon_credentials_missing'}};
 try{
 const token=await fetchJson(fetcher,HOST+'/api/client/token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_id:env.OZON_PERFORMANCE_CLIENT_ID,client_secret:env.OZON_PERFORMANCE_CLIENT_SECRET,grant_type:'client_credentials'})});
 if(!token.ok||typeof token.data?.access_token!=='string'||!token.data.access_token)return {status:503,body:{code:'ozon_token_unavailable'}};
 const headers={authorization:'Bearer '+token.data.access_token,accept:'application/json'};
 const get=(path,range)=>{const u=new URL(HOST+path);if(range){u.searchParams.set('dateFrom',window.first);u.searchParams.set('dateTo',window.last)}return fetchJson(fetcher,u.toString(),{method:'GET',headers}).catch(()=>({ok:false,status:503}))};
 const [expense,campaign,stats]=await Promise.all([get('/api/client/statistics/expense/json',true),get('/api/client/campaign',false),get('/api/client/statistics/campaign/product/json',true)]);
 const rows=expense.ok?raws(expense.data):null;
 let spending=null,expenseRows=null;
 if(rows&&rows.length<=10000&&rows.every(r=>r&&typeof r==='object'&&!Array.isArray(r))){
  expenseRows=rows.length;const a=expenseColumnAudit(rows,'moneySpent');if(Number.isSafeInteger(a.rawColumnSumKopecks)&&a.rawColumnSumKopecks>=0)spending=a.rawColumnSumKopecks;
 }
 const available=campaign.ok&&Array.isArray(campaign.data?.list)&&campaign.data.list.length<=10000;
 const rawList=available?campaign.data.list.map(c=>({id:cid(c.id),name:typeof c.title==='string'?c.title.slice(0,200):'',state:typeof c.state==='string'?c.state.slice(0,100):null,paymentType:typeof c.paymentType==='string'?c.paymentType.slice(0,100):null})):null;
 const campaigns=rawList&&rawList.every(c=>c.id)&&new Set(rawList.map(c=>c.id)).size===rawList.length?rawList:null;
 const report=stats.ok?summarizeOzonMarketingStats(stats.data):{status:'unavailable',fields:[],rows:[],totals:null};
 return {status:200,body:{code:'ozon_marketing_summary',month,dateFrom:window.first,dateTo:window.last,readOnly:true,changedRecords:0,source:'OZON_PERFORMANCE_API',expenseKopecks:spending,expenseRows,campaigns:campaigns?.slice(0,200)??null,campaignCount:campaigns?.length??null,stats:report,financeReconciled:false}};
 }catch{return {status:503,body:{code:'ozon_marketing_unavailable'}}}
}

export default class OzonAdsWorker extends WorkerEntrypoint {
  fetch(request){return handleAdsRequest(request,this.env);}
}

// Select this named entrypoint in Cloudflare Pages Settings → Bindings.
// Unlike the old non-RPC readOzonExpense function, this is an actual
// WorkerEntrypoint with fetch(request) and the same bearer protection.
export class OzonAdsInternal extends WorkerEntrypoint {
  fetch(request){return handleAdsRequest(request,this.env);}

  // Named entrypoints use RPC methods, not an HTTP fetch() subrequest.
  // Only the authenticated Pages owner backend knows the shared token.
  async marketingSummary(month,sharedToken){
   const env=this.env;
   if(typeof env?.ADS_READ_TOKEN!=='string'||env.ADS_READ_TOKEN.length<32)return {status:503,body:{code:'private_access_not_configured'}};
   if(typeof sharedToken!=='string'||sharedToken!==env.ADS_READ_TOKEN)return {status:401,body:{code:'unauthorized'}};
   return readOzonMarketing(month,env);
  }
  async campaignPreview(month,sharedToken){
    const env=this.env;
    if(typeof env?.ADS_READ_TOKEN!=='string'||env.ADS_READ_TOKEN.length<32)return {status:503,body:{code:'private_access_not_configured'}};
    if(typeof sharedToken!=='string'||sharedToken!==env.ADS_READ_TOKEN)return {status:401,body:{code:'unauthorized'}};
    return readOzonCampaigns(month,env);
  }
  async expensePreview(month,sharedToken){
    const env=this.env;
    if(typeof env?.ADS_READ_TOKEN!=='string'||env.ADS_READ_TOKEN.length<32)
      return {status:503,body:{code:'private_access_not_configured'}};
    if(typeof sharedToken!=='string'||sharedToken!==env.ADS_READ_TOKEN)
      return {status:401,body:{code:'unauthorized'}};
    return readOzonExpense(month,env);
  }
}
