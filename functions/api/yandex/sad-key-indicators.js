import {json,verifyYandexOwner,yandexRequest,listYandexCampaigns,mapSafeYandexError} from './finance-source.js';
import {onRequestGet as auditReport} from './report-audit.js';
const campaignId=149082506;
const idRule=/^[a-zA-Z0-9_-]{1,255}$/;
const monthRule=/^20\d{2}-(0[1-9]|1[0-2])$/;
// Separate report workflow. Never mutate finance, cost or advertising records.
export async function onRequestPost({request,env}){
 const u=new URL(request.url);
 if(u.pathname!=='/api/yandex/sad-key-indicators'||u.search||request.headers.get('Origin')!==u.origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return json(403,{code:'origin_denied'});
 const auth=await verifyYandexOwner(request,env);if(auth)return json(auth.status,{code:auth.code});
 let stage='input';
 try{
  const raw=await request.text();if(raw.length>512)return json(400,{code:'invalid_body'});
  let input;try{input=JSON.parse(raw);}catch{return json(400,{code:'invalid_body'});}
  if(!input||Object.keys(input).join(',')!=='month'||!monthRule.test(input.month||'')||input.month<'2026-10'||input.month>=new Date().toISOString().slice(0,7))return json(400,{code:'invalid_month'});
  stage='campaign_discovery';
  const shops=await listYandexCampaigns(env),sad=shops.filter(x=>x.campaignId===campaignId);
  if(sad.length!==1)return json(503,{code:'sad_campaign_not_accessible'});
  stage='report_generation';
  const result=await yandexRequest(env,'/v2/reports/key-indicators/generate?format=JSON',{method:'POST',body:{businessId:sad[0].businessId,campaignId,detalizationLevel:'MONTH'}});
  if(typeof result.result?.reportId!=='string'||!idRule.test(result.result.reportId))return json(503,{code:'yandex_report_response_invalid'});
  return json(200,{code:'sad_key_indicators_requested',campaignId,month:input.month,reportId:result.result.reportId,status:'PENDING',financialPnlVerified:false});
 }catch(e){return json(503,{code:mapSafeYandexError(e),stage,upstreamStatus:Number.isInteger(e?.upstreamStatus)&&e.upstreamStatus>=400&&e.upstreamStatus<=599?e.upstreamStatus:null});}
}
export async function onRequestGet({request,env}){
 const u=new URL(request.url);
 if(u.pathname!=='/api/yandex/sad-key-indicators'||u.searchParams.size!==1||!idRule.test(u.searchParams.get('reportId')||''))return json(400,{code:'invalid_report_id'});
 // Return only the existing authenticated archive summary; do not assert
 // that an arbitrary report ID proves SAD ownership or monthly coverage.
 return auditReport({request:new Request(u.origin+'/api/yandex/report-audit?reportId='+encodeURIComponent(u.searchParams.get('reportId')),{headers:{Cookie:request.headers.get('Cookie')||''}}),env});
}
