import {verifySession} from '../auth/session.js';
import {summarizeWbAdSpend} from '../wb/ads-expense.js';
const reply=(s,b)=>new Response(JSON.stringify(b),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','vary':'Cookie','x-content-type-options':'nosniff'}});
const WB='https://advert-api.wildberries.ru';
const period=(month,now)=>{const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara'}).format(new Date(now));if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||'')||month>today.slice(0,7))return null;const [y,m]=month.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);return {month,dateFrom:month+'-01',dateTo:last<today?last:today,closed:last<today}};
const int=x=>Number.isSafeInteger(x)&&x>=0;
const cents=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&Number.isSafeInteger(Math.round(x*100))?Math.round(x*100):null;
const safeSum=(a,k)=>a.every(x=>int(x[k]))&&int(a.reduce((s,x)=>s+x[k],0))?a.reduce((s,x)=>s+x[k],0):null;
async function api(fetcher,url,init){try{const r=await fetcher(url,{...init,redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)return {ok:false,code:r.status===429?'rate_limited':[401,403].includes(r.status)?'scope_required':'source_unavailable'};return {ok:true,data:await r.json()}}catch{return {ok:false,code:'network_unavailable'}}}
export function parseWbCampaigns(data,p){
 if(!Array.isArray(data?.adverts)||data.adverts.length>200)return null;
 const all=[];for(const g of data.adverts){if(!Array.isArray(g.advert_list)||!Number.isSafeInteger(g.status))return null;for(const x of g.advert_list){if(!int(x?.advertId)||x.advertId===0||typeof x.changeTime!=='string')return null;all.push({id:x.advertId,status:g.status,changeDate:x.changeTime.slice(0,10)})}}
 if(new Set(all.map(x=>x.id)).size!==all.length||all.length>3000)return null;
 const eligible=all.filter(x=>[9,11].includes(x.status)||(x.status===7&&x.changeDate>=p.dateFrom));
 return {all,eligible,active:all.filter(x=>x.status===9).length,paused:all.filter(x=>x.status===11).length};
}
export function aggregateWbStats(data,ids,p){
 const rows=data?.rows;if(!Array.isArray(rows)||!rows.length||rows.length>100000)return null;
 const groups=new Map(),keys=new Set();
 for(const r of rows){
  if(!ids.includes(r?.advertId)||!int(r.nmId)||typeof r.date!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(r.date)||r.date<p.dateFrom||r.date>p.dateTo||typeof r.placement!=='string'||!['direct','associated','multicard'].includes(r.conversionType)||r.currency!=='RUB'||![r.views,r.clicks,r.orders].every(int)||cents(r.sum)===null||cents(r.sumPrice)===null)return null;
  const key=[r.advertId,r.nmId,r.date,r.placement,r.conversionType].join(':');if(keys.has(key))return null;keys.add(key);
  const a=groups.get(r.advertId)||{id:r.advertId,impressions:0,clicks:0,orders:0,expenseKopecks:0,orderValueKopecks:0};
  a.impressions+=r.views;a.clicks+=r.clicks;a.orders+=r.orders;a.expenseKopecks+=cents(r.sum);a.orderValueKopecks+=cents(r.sumPrice);
  if(!Object.values(a).every(int))return null;groups.set(r.advertId,a);
 }
 const campaigns=[...groups.values()],totals=Object.fromEntries(['impressions','clicks','orders','expenseKopecks','orderValueKopecks'].map(k=>[k,safeSum(campaigns,k)]));
 return {campaigns,totals,rows:rows.length};
}
async function wb(p,env,fetcher){
 const token=env.WB_ADS_API_TOKEN||env.WB_API_TOKEN;if(!token)return {status:'unavailable',reason:'token_missing'};
 const headers={Authorization:token,Accept:'application/json'};
 const get=(path,params={})=>{const u=new URL(WB+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);return api(fetcher,u.toString(),{method:'GET',headers})};
 const [list,cost]=await Promise.all([get('/adv/v1/promotion/count'),get('/adv/v1/upd',{from:p.dateFrom,to:p.dateTo})]);
 let history=null;try{if(cost.ok){const s=summarizeWbAdSpend(p.month,cost.data);if(s.expenseKopecks>=0)history=s}}catch{}
 const set=list.ok?parseWbCampaigns(list.data,p):null;
 if(!set)return {status:history?'partial':'unavailable',source:'WB_PROMOTION_API',expenseKopecks:history?.expenseKopecks??null,expenseRows:history?.rows??null,reason:list.code||'campaign_list_invalid',campaigns:history?.campaigns?.map(x=>({id:String(x.campaignId),expenseKopecks:x.expenseKopecks}))||[],totals:null};
 const ids=set.eligible.slice(0,50).map(x=>x.id);
 let stats=null,info=null,statsReason='no_eligible_campaigns';
 if(ids.length){
  const [s,i]=await Promise.all([get('/api/advert/v4/fullstats',{advertIds:ids.join(','),beginDate:p.dateFrom,endDate:p.dateTo}),get('/api/advert/v3/adverts',{advertIds:ids.join(',')})]);
  stats=s.ok?aggregateWbStats(s.data,ids,p):null;statsReason=stats?null:s.code||'stats_schema_or_empty';info=i.ok&&Array.isArray(i.data?.adverts)?i.data.adverts:null;
 }
 const byId=new Map((stats?.campaigns||[]).map(x=>[x.id,x])),spent=new Map((history?.campaigns||[]).map(x=>[x.campaignId,x.expenseKopecks])),names=new Map((info||[]).filter(x=>typeof x?.settings?.name==='string').map(x=>[x.advertId,x.settings.name.slice(0,150)]));
 const campaigns=set.eligible.slice(0,50).map(x=>{const s=byId.get(x.id);return {id:String(x.id),name:names.get(x.id)||'Кампания '+x.id,state:({7:'Завершена',9:'Активна',11:'На паузе'})[x.status],historyExpenseKopecks:spent.get(x.id)??null,...(s?{impressions:s.impressions,clicks:s.clicks,orders:s.orders,expenseKopecks:s.expenseKopecks,orderValueKopecks:s.orderValueKopecks}:{})}});
 return {status:stats?'api':history||set?'partial':'unavailable',source:'WB_PROMOTION_API',expenseKopecks:history?.expenseKopecks??null,expenseRows:history?.rows??null,totals:stats?.totals??null,statsCoverage:{requested:ids.length,eligible:set.eligible.length,reported:stats?.campaigns?.length??null},campaignCount:set.all.length,active:set.active,paused:set.paused,campaigns,reason:statsReason};
}
async function ozon(p,env){
 try{const binding=env.OZON_ADS_WORKER;if(!binding||typeof env.ADS_READ_TOKEN!=='string'||env.ADS_READ_TOKEN.length<32)return {status:'unavailable',reason:'binding_missing'};const r=await binding.marketingSummary(p.month,env.ADS_READ_TOKEN),d=r?.body;if(r?.status!==200||d?.code!=='ozon_marketing_summary'||d.month!==p.month||d.dateFrom!==p.dateFrom||d.dateTo!==p.dateTo||d.readOnly!==true||d.changedRecords!==0)return {status:'unavailable',reason:d?.code||'source_unavailable'};
 const states=new Map((d.campaigns||[]).map(x=>[x.id,x])),stat=new Map((d.stats?.rows||[]).map(x=>[x.id,x]));
 const ids=[...new Set([...states.keys(),...stat.keys()])];
 const campaigns=ids.slice(0,100).map(id=>({...states.get(id),...stat.get(id),id,name:stat.get(id)?.name||states.get(id)?.name||'Кампания '+id}));
 return {status:d.expenseKopecks!==null||d.stats?.totals?'api':d.campaigns?'partial':'unavailable',source:'OZON_PERFORMANCE_API',expenseKopecks:d.expenseKopecks,expenseRows:d.expenseRows,campaignCount:d.campaignCount,active:Array.isArray(d.campaigns)?d.campaigns.filter(c=>['CAMPAIGN_STATE_RUNNING','CAMPAIGN_STATE_ACTIVE'].includes(c.state)).length:null,totals:d.stats?.totals??null,campaigns,statsStatus:d.stats?.status,fields:d.stats?.fields||[],financeReconciled:false};
 }catch{return {status:'unavailable',reason:'rpc_unavailable'}}
}
async function direct(p,env){
 try{const row=await env.OZON_FINANCE_DB.prepare('SELECT observed_at,payload FROM office_marketing_snapshots WHERE source=? AND month=?').bind('DIRECT_UI',p.month).first();if(!row)return {status:'unavailable',reason:'direct_api_not_connected'};
 const d=JSON.parse(row.payload);if(d.month!==p.month||d.dateFrom!==p.dateFrom||d.dateTo>p.dateTo||d.source!=='DIRECT_UI'||![d.expenseKopecks,d.impressions,d.clicks,d.conversions].every(int)||!Array.isArray(d.campaigns)||d.campaigns.length>100||d.campaigns.some(c=>!c||typeof c.id!=='string'||typeof c.name!=='string'||!['expenseKopecks','impressions','clicks','conversions'].every(k=>int(c[k]))))return {status:'unavailable',reason:'snapshot_invalid'};
 return {...d,status:'snapshot',observedAt:row.observed_at,apiConnected:false,totals:{impressions:d.impressions,clicks:d.clicks,conversions:d.conversions,expenseKopecks:d.expenseKopecks,orderValueKopecks:null},expenseKopecks:d.expenseKopecks}
 }catch{return {status:'unavailable',reason:'snapshot_unavailable'}}
}
const cache=new Map(),pending=new Map();
export function createMarketingSummaryHandler({fetcher=fetch,now=Date.now}={}){
 return async({request,env})=>{
  const u=new URL(request.url);if(request.method!=='GET')return reply(405,{code:'method_not_allowed'});
  const p=period(u.searchParams.get('month'),now());if(u.pathname!=='/api/marketing/summary'||u.searchParams.size!==1||!p)return reply(400,{code:'invalid_period'});
  try{const sub=await verifySession(request,env.OFFICE_SESSION_SECRET);if(!sub)return reply(401,{code:'unauthorized'});
   const owner=await env.OZON_FINANCE_DB.prepare("SELECT 1 allowed FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1").bind(sub,env.OFFICE_ALLOWED_EMAIL).first();if(owner?.allowed!==1)return reply(403,{code:'forbidden'});
  }catch{return reply(503,{code:'owner_access_unavailable'})}
  const key=p.month;const saved=cache.get(key);if(saved&&now()-saved.at<300000)return reply(200,saved.body);
  if(pending.has(key))return reply(200,await pending.get(key));
  const work=(async()=>{const [w,o,d]=await Promise.all([wb(p,env,fetcher).catch(()=>({status:'unavailable',reason:'source_error'})),ozon(p,env),direct(p,env)]);const body={code:'marketing_summary',...p,checkedAt:new Date(now()).toISOString(),readOnly:true,changedRecords:0,wb:w,ozon:o,direct:d};cache.set(key,{at:now(),body});while(cache.size>6)cache.delete(cache.keys().next().value);return body})();
  pending.set(key,work);try{return reply(200,await work)}finally{pending.delete(key)}
 };
}
export const onRequestGet=createMarketingSummaryHandler();
