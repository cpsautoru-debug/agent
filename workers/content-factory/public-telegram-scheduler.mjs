import {fetchPublicTelegram,storePublicSnapshot} from './public-telegram.mjs';
import {samaraDay} from './social-report.mjs';
export function createPublicTelegramCollector({now=Date.now,fetcher=fetch}={}){
 return {
  async fetch(){return new Response('Not found',{status:404})},
  async scheduled(_event,env,ctx){
   const work=(async()=>{
    if(env?.CONTENT_PUBLIC_TELEGRAM_ENABLED!=='yes'||!env.CONTENT_FACTORY_DB?.prepare||env.CONTENT_FACTORY_DB===env.OZON_FINANCE_DB)return;
    const db=env.CONTENT_FACTORY_DB,t=now(),day=samaraDay(t),iso=new Date(t).toISOString();
    // Atomic daily claim before the network request: duplicate events, failed
    // requests and interrupted runs never cause retries that day.
    let claimed;try{claimed=await db.prepare("INSERT OR IGNORE INTO content_telegram_public_runs(day,checked_at,status) VALUES(?,?,'started') RETURNING day").bind(day,iso).first()}catch{return}
    if(claimed?.day!==day)return;
    let parsed,status='preview_unavailable';
    try{parsed=await fetchPublicTelegram(fetcher)}catch{}
    if(parsed){
     try{await storePublicSnapshot(db,'telegram_public_preview',{...parsed,observedAt:iso},t);status='observed'}catch{status='storage_failed'}
    }
    // Generic status only; never echo HTML or provider payload into logs/storage.
    try{await db.prepare("UPDATE content_telegram_public_runs SET status=? WHERE day=? AND status='started'").bind(status,day).run()}catch{}
   })();
   if(ctx?.waitUntil)ctx.waitUntil(work);await work;
  }
 };
}
export default createPublicTelegramCollector();
