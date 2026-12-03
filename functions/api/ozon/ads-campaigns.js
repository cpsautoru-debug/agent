import {verifySession} from '../auth/session.js';
const respond=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff','vary':'Cookie'}});
const validMonth=(m,now)=>/^20\d{2}-(0[1-9]|1[0-2])$/.test(m||'')&&Date.UTC(Number(m.slice(0,4)),Number(m.slice(5)),1)<=now;
export function createCampaignHandler({now=Date.now}={}){
 return async ({request,env})=>{
  const u=new URL(request.url),month=u.searchParams.get('month');
  if(request.method!=='GET')return respond(405,{code:'method_not_allowed'});
  if(u.pathname!=='/api/ozon/ads-campaigns'||u.searchParams.size!==1||!validMonth(month,now()))return respond(400,{code:'invalid_closed_month'});
  if(!env?.OFFICE_SESSION_SECRET||!env.OFFICE_ALLOWED_EMAIL||!env.OZON_FINANCE_DB)return respond(503,{code:'office_configuration_unavailable'});
  let sub;try{sub=await verifySession(request,env.OFFICE_SESSION_SECRET)}catch{}
  if(!sub)return respond(401,{code:'unauthorized'});
  try{const owner=await env.OZON_FINANCE_DB.prepare("SELECT 1 AS allowed FROM office_authorized_users WHERE google_sub=? AND email=? AND role='owner' LIMIT 1").bind(sub,env.OFFICE_ALLOWED_EMAIL).first();if(owner?.allowed!==1)return respond(403,{code:'forbidden'})}catch{return respond(503,{code:'owner_check_unavailable'})}
  if(typeof env.ADS_READ_TOKEN!=='string'||env.ADS_READ_TOKEN.length<32||typeof env.OZON_ADS_WORKER?.campaignPreview!=='function')return respond(503,{code:'campaign_binding_unavailable'});
  try{
   const r=await env.OZON_ADS_WORKER.campaignPreview(month,env.ADS_READ_TOKEN),d=r?.body;
   if(r?.status!==200){const allowed=['ozon_credentials_missing','ozon_campaign_token_unavailable','ozon_campaign_list_unavailable','ozon_campaign_list_schema_unverified','ozon_campaign_network_or_schema_error','private_access_not_configured','unauthorized'];return respond(503,{code:allowed.includes(d?.code)?d.code:'campaign_source_unavailable'})}
   const last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
   if(d?.code!=='ozon_campaign_preview'||d.month!==month||d.dateFrom!==month+'-01'||d.dateTo!==last||d.readOnly!==true||d.changedRecords!==0||d.coverageVerified!==false||d.skuTotalsVerified!==false||!Array.isArray(d.campaigns)||d.campaigns.length>10000||d.campaigns.some(c=>!c||typeof c.id!=='string'||!/^\d+$/.test(c.id)||['title','state','advObjectType'].some(k=>c[k]!==null&&(typeof c[k]!=='string'||c[k].length>500)))||new Set(d.campaigns.map(c=>c.id)).size!==d.campaigns.length||!['schema_preview','schema_unrecognized','unavailable'].includes(d.cpc?.status)||!Array.isArray(d.cpc.fieldNames)||d.cpc.fieldNames.length>50||d.cpc.fieldNames.some(k=>typeof k!=='string'||!/^\w{1,81}$/.test(k))||(d.cpc.status==='schema_preview'?(!Number.isSafeInteger(d.cpc.recordCount)||d.cpc.recordCount<0||d.cpc.recordCount>10000):d.cpc.recordCount!==null))return respond(503,{code:'campaign_evidence_unrecognized'});
   return respond(200,{code:d.code,month,dateFrom:d.dateFrom,dateTo:d.dateTo,readOnly:true,changedRecords:0,coverageVerified:false,skuTotalsVerified:false,campaigns:d.campaigns.map(({id,title,state,advObjectType})=>({id,title,state,advObjectType})),cpc:{status:d.cpc.status,recordCount:d.cpc.recordCount,fieldNames:d.cpc.fieldNames}});
  }catch{return respond(503,{code:'campaign_rpc_unavailable'})}
 };
}
export const onRequestGet=createCampaignHandler();
