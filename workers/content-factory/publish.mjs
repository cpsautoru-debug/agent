import {AUTHORIZED_TELEGRAM,CHANNELS,mediaOk} from './core.mjs';
export async function publishOne(store,post,adapter,now,group=null){
 if(!adapter||!await store.claim(post.id,post.revision,now))return 'skipped';
 try{const result=await adapter(post);await store.receipt(post.id,post.revision,result,now,group);return 'published'}
 catch{await store.fail(post.id,post.revision,now).catch(()=>{});return 'review_required'}
}
export async function runDue(store,adapters,now=Date.now(),group=null){
 await store.expire(now);const result={published:0,review_required:0,skipped:0};let remaining=3;
 for(const channel of CHANNELS){if(!adapters[channel]||!remaining)continue;
  for(const p of await store.due(channel,now,remaining)){remaining--;const status=await publishOne(store,p,adapters[channel],now,group);result[status]++}
 }return result
}
const telegramConfig=e=>typeof e?.CONTENT_TELEGRAM_TOKEN==='string'&&/^\d+:[A-Za-z0-9_-]{20,}$/.test(e.CONTENT_TELEGRAM_TOKEN)&&e.CONTENT_TELEGRAM_CHANNEL==='@'+AUTHORIZED_TELEGRAM;
const vkConfig=e=>typeof e?.CONTENT_VK_TOKEN==='string'&&e.CONTENT_VK_TOKEN.length>=20&&/^[1-9]\d{0,17}$/.test(e.CONTENT_VK_GROUP_ID||'');
export function readiness(e){return {telegram:{configured:telegramConfig(e),enabled:e?.CONTENT_PUBLISH_MODE==='live'&&e.CONTENT_TELEGRAM_ENABLED==='yes'&&telegramConfig(e)},vk:{configured:vkConfig(e),enabled:e?.CONTENT_PUBLISH_MODE==='live'&&e.CONTENT_VK_ENABLED==='yes'&&vkConfig(e)}}}
async function responseJson(fetcher,url,body){
 // Never propagate token-bearing URL or upstream response/error.
 const res=await fetcher(url,{method:'POST',body,signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!res.ok)throw Error('provider_rejected');return res.json()
}
export function buildAdapters(e,fetcher=fetch){
 const ready=readiness(e),out={};
 if(ready.telegram.enabled)out.telegram=async p=>{
  if(p.channel!=='telegram'||!mediaOk(p.channel,p.asset_type,p.asset))throw Error('invalid_media');
  const method={text:'sendMessage',photo:'sendPhoto',video:'sendVideo'}[p.asset_type];
  const body=new URLSearchParams({chat_id:e.CONTENT_TELEGRAM_CHANNEL});
  body.set(p.asset_type==='text'?'text':'caption',p.text);
  if(p.asset_type!=='text')body.set(p.asset_type,p.asset);
  const r=await responseJson(fetcher,'https://api.telegram.org/bot'+e.CONTENT_TELEGRAM_TOKEN+'/'+method,body);
  const msg=r?.result;
  if(r.ok!==true||msg?.chat?.username!==AUTHORIZED_TELEGRAM||!Number.isSafeInteger(msg.message_id)||msg.message_id<1)throw Error('unverified_receipt');
  return {id:String(msg.message_id),url:'https://t.me/'+AUTHORIZED_TELEGRAM+'/'+msg.message_id}
 };
 if(ready.vk.enabled)out.vk=async p=>{
  const group=e.CONTENT_VK_GROUP_ID;
  if(p.channel!=='vk'||!mediaOk(p.channel,p.asset_type,p.asset)||(p.asset_type!=='text'&&!p.asset.startsWith(p.asset_type+'-'+group+'_')))throw Error('invalid_media');
  const body=new URLSearchParams({access_token:e.CONTENT_VK_TOKEN,v:'5.199',owner_id:'-'+group,from_group:'1',signed:'0',message:p.text,guid:p.id});
  if(p.asset_type!=='text')body.set('attachments',p.asset);
  const r=await responseJson(fetcher,'https://api.vk.com/method/wall.post',body);
  const id=r?.response?.post_id;
  if(r?.error||!Number.isSafeInteger(id)||id<1)throw Error('unverified_receipt');
  return {id:group+'_'+id,url:'https://vk.com/wall-'+group+'_'+id}
 };
 return out
}
