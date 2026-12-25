import {makeStore} from './store.mjs';
import {readiness,buildAdapters,runDue} from './publish.mjs';
import {iso} from './core.mjs';
export function createScheduler({now=Date.now,fetcher=fetch}={}){
 return {
  async fetch(){return new Response('Not found',{status:404})},
  async scheduled(_event,env,ctx){
   const work=(async()=>{
    const db=env?.CONTENT_FACTORY_DB;if(!db?.prepare)return;
    const state=readiness(env),t=now();const mode=env.CONTENT_PUBLISH_MODE==='live'?'live':'test';
    // A test worker records health only; no publication attempt or order queries.
    let status='disabled';
    if(mode==='live'){
     try{const r=await runDue(makeStore(db),buildAdapters(env,fetcher),t,env.CONTENT_VK_GROUP_ID);status=JSON.stringify(r)}catch{status='storage_or_runner_failed'}
    }
    await db.prepare("INSERT INTO content_runtime_status(singleton,checked_at,mode,telegram_configured,telegram_enabled,vk_configured,vk_enabled,last_result) VALUES(1,?,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET checked_at=excluded.checked_at,mode=excluded.mode,telegram_configured=excluded.telegram_configured,telegram_enabled=excluded.telegram_enabled,vk_configured=excluded.vk_configured,vk_enabled=excluded.vk_enabled,last_result=excluded.last_result").bind(iso(t),mode,Number(state.telegram.configured),Number(state.telegram.enabled),Number(state.vk.configured),Number(state.vk.enabled),status).run()
   })();
   if(ctx?.waitUntil)ctx.waitUntil(work);
   await work
  }
 }
}
export default createScheduler()
