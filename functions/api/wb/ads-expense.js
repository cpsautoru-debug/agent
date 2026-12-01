import {verifySession} from '../auth/session.js';
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
export function summarizeWbAdSpend(month,rows){
 if(!Array.isArray(rows)||rows.length>100000)throw Error('invalid_rows');
 const campaigns=new Map(),paymentTypes=new Map();let total=0;
 for(const x of rows){
  if(!Number.isSafeInteger(x.advertId)||x.advertId<=0||typeof x.updTime!=='string'||!x.updTime.startsWith(month+'-')||typeof x.updSum!=='number'||!Number.isSafeInteger(Math.round(x.updSum*100)))throw Error('invalid_row');
  const amount=Math.round(x.updSum*100);total+=amount;
  const payment=['Баланс','Бонусы','Счёт','Кэшбэк'].includes(x.paymentType)?x.paymentType:'Не классифицировано';
  paymentTypes.set(payment,(paymentTypes.get(payment)||0)+amount);
  campaigns.set(x.advertId,(campaigns.get(x.advertId)||0)+amount);
  if(!Number.isSafeInteger(total)||!Number.isSafeInteger(campaigns.get(x.advertId)))throw Error('overflow');
 }
 return {expenseKopecks:total,rows:rows.length,byPaymentType:[...paymentTypes].map(([paymentType,expenseKopecks])=>({paymentType,expenseKopecks})),campaigns:[...campaigns].map(([campaignId,expenseKopecks])=>({campaignId,expenseKopecks}))};
}
export function createWbAdsHandler({fetcher=fetch,now=Date.now}={}){
 return async({request,env})=>{
 const u=new URL(request.url),month=u.searchParams.get('month');
 if(request.method!=='GET')return json(405,{code:'method_not_allowed'});
 if(u.pathname!=='/api/wb/ads-expense'||u.searchParams.size!==1||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month||'')||month>=new Date(now()).toISOString().slice(0,7))return json(400,{code:'invalid_closed_month'});
 try{
 const sub=await verifySession(request,env.OFFICE_SESSION_SECRET);
 if(!sub)return json(401,{code:'unauthorized'});
 const owner=await env.OZON_FINANCE_DB.prepare("SELECT 1 allowed FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1").bind(sub,env.OFFICE_ALLOWED_EMAIL).first();
 if(owner?.allowed!==1)return json(403,{code:'forbidden'});
 const token=env.WB_ADS_API_TOKEN||env.WB_API_TOKEN;
 if(!token)return json(503,{code:'wb_ads_token_missing'});
 const [year,mon]=month.split('-').map(Number);
 const end=month+'-'+String(new Date(Date.UTC(year,mon,0)).getUTCDate()).padStart(2,'0');
 const url=new URL('https://advert-api.wildberries.ru/adv/v1/upd');
 url.searchParams.set('from',month+'-01');url.searchParams.set('to',end);
 let res;try{res=await fetcher(url.toString(),{headers:{Authorization:token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});}catch(e){return json(503,{code:'wb_ads_transport_failure',reason:e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':'network_or_redirect'});}
 if(!res.ok)return json(503,{code:[401,403].includes(res.status)?'wb_ads_scope_required':res.status===429?'wb_ads_rate_limited':'wb_ads_upstream_unavailable'});
 let rows;try{rows=await res.json();}catch{return json(503,{code:'wb_ads_invalid_rows',reason:'invalid_json'});}
 let data;try{data=summarizeWbAdSpend(month,rows);}catch{
 const bad=Array.isArray(rows)?rows.filter(x=>!x||!Number.isSafeInteger(x.advertId)||x.advertId<=0||typeof x.updTime!=='string'||!x.updTime.startsWith(month+'-')||typeof x.updSum!=='number'||!Number.isSafeInteger(Math.round(x.updSum*100))):[];
 return json(503,{code:'wb_ads_invalid_rows',reason:'unexpected_spending_schema',diagnostics:{isArray:Array.isArray(rows),rowCount:Array.isArray(rows)?rows.length:null,invalidCount:bad.length,invalidFieldTypes:bad.slice(0,3).map(x=>({advertId:typeof x?.advertId,updTime:typeof x?.updTime,updSum:typeof x?.updSum,dateInMonth:typeof x?.updTime==='string'&&x.updTime.startsWith(month+'-')}))}});
 }
 return json(200,{code:'wb_ads_expense',month,source:'WB_PROMOTION_SPENDING_HISTORY',readOnly:true,changedRecords:0,...data,attributedSalesVerified:false,reconciledToFinance:false});
 }catch{return json(503,{code:'wb_ads_source_unavailable'});}
 };
}
export const onRequestGet=createWbAdsHandler();
