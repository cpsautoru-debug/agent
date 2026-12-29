import {onRequestGet as ownerSession} from '../auth/me.js';
import {rangeFor,buildSocialReport,MAX_POSTS,MAX_OBSERVATIONS} from '../../../workers/content-factory/social-report.mjs';
import {readPublicTelegram} from '../../../workers/content-factory/public-telegram.mjs';
const DEFAULT_ORIGIN='https://autosklad63-office-staging.pages.dev',PATH='/api/marketing/social';
const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
const auth=async(request,env)=>(await ownerSession({request,env})).status;
export const POSTS_SQL="SELECT id,channel,title,state,published_at,external_url,delivery_evidence,reach,clicks,leads,metrics_at,metrics_source FROM content_posts WHERE state='published' AND published_at>=? AND published_at<? ORDER BY published_at DESC,id DESC LIMIT ?";
export const OBSERVATIONS_SQL="SELECT post_id,observation_day,channel,external_url,observed_at,reach,clicks,leads,metrics_source FROM content_social_daily_observations WHERE observation_day>=? AND observation_day<? ORDER BY observation_day DESC,observed_at DESC,post_id LIMIT ?";
export const STATE_SQL="SELECT checked_at,telegram_configured,telegram_enabled,vk_configured,vk_enabled FROM content_runtime_status WHERE singleton=1";
export function createSocialMarketingApi({authorize=auth,now=Date.now}={}){
 return async({request,env})=>{
  const u=new URL(request.url);
  if(u.origin!==(env?.CONTENT_OFFICE_ORIGIN||DEFAULT_ORIGIN)||u.pathname!==PATH)return reply(400,{code:'invalid_scope'});
  if(request.method!=='GET')return reply(405,{code:'method_not_allowed'});
  if(u.searchParams.size>1||u.searchParams.size===1&&!u.searchParams.has('days'))return reply(400,{code:'invalid_range'});
  const raw=u.searchParams.get('days')??'7';
  if(!['7','14','30'].includes(raw))return reply(400,{code:'invalid_range'});
  let allowed;try{allowed=await authorize(request,env)}catch{return reply(503,{code:'auth_unavailable'});}
  if(allowed!==200)return reply([401,403].includes(allowed)?allowed:503,{code:'owner_session_required'});
  const db=env?.CONTENT_FACTORY_DB;
  if(!db?.prepare||db===env.OZON_FINANCE_DB)return reply(503,{code:'content_storage_unavailable'});
  const t=now(),range=rangeFor(Number(raw),t);
  try{
   // No upstream API calls, no writes, no finance scans, no unbounded COUNT queries.
   const [posts,runtime]=await Promise.all([db.prepare(POSTS_SQL).bind(range.from,range.to,MAX_POSTS+1).all(),db.prepare(STATE_SQL).first()]);
   if(!Array.isArray(posts.results))throw Error('invalid_results');
   let observations=[],historyAvailable=true;
   try{const r=await db.prepare(OBSERVATIONS_SQL).bind(range.fromDay,range.toDay,MAX_OBSERVATIONS+1).all();if(!Array.isArray(r.results))throw Error('invalid_results');observations=r.results}
   catch{historyAvailable=false;}
   const report=buildSocialReport({posts:posts.results,observations,runtime,vkGroup:env.CONTENT_VK_GROUP_ID,range,now:t});
   report.coverage.historyAvailable=historyAvailable;
   try{report.publicTelegram=await readPublicTelegram(db,range,t)}catch{report.publicTelegram={available:false,snapshots:[],latest:null,lastCollector:null,scope:'official_public_preview_sample_not_reach'}}
   return reply(200,report);
  }catch{return reply(503,{code:'social_summary_unavailable'});}
 };
}
export const onRequest=createSocialMarketingApi();
