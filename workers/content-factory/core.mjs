export const AUTHORIZED_TELEGRAM='autosklad63_tlt';
export const CHANNELS=['telegram','vk'];
export const CATEGORIES=['covers','mats','materials','installation','measurement','process','reviews','other'];
export const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fail=(code)=>{throw Error(code)};
export const iso=t=>new Date(t).toISOString();
export const dateValue=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&iso(Date.parse(v))===v;
export const validId=id=>typeof id==='string'&&ID.test(id);
function str(v,min,max){if(typeof v!=='string'||v.trim().length<min||v.trim().length>max||/[\u0000-\u0008\u000B-\u001F\u007F]/.test(v))fail('invalid_text');return v.trim()}
export function mediaOk(channel,type,asset){
 if(type==='text')return asset==='';
 if(!['photo','video'].includes(type)||typeof asset!=='string'||asset.length>500)return false;
 if(channel==='vk')return new RegExp('^'+type+'-?[1-9]\\d{0,17}_[1-9]\\d{0,17}$').test(asset);
 try{const u=new URL(asset);return u.protocol==='https:'&&u.hostname==='autosklad63.ru'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&(/\.(jpg|jpeg|png|webp)$/i.test(u.pathname)&&type==='photo'||/\.mp4$/i.test(u.pathname)&&type==='video')}catch{return false}
}
export function validateDraft(d){
 if(!d||!validId(d.id)||!CHANNELS.includes(d.channel)||!CATEGORIES.includes(d.category)||!dateValue(d.date))fail('invalid_draft');
 const {channel,assetType,asset}=d;
 if(!mediaOk(channel,assetType,asset))fail('invalid_media');
 return {id:d.id,channel,category:d.category,title:str(d.title,1,100),text:str(d.text,1,channel==='telegram'?(assetType==='text'?4096:1024):4096),assetType,asset,factsSource:str(d.factsSource,1,500),date:d.date}
}
export function assertApproval(approval){if(approval?.facts!==true||approval?.rights!==true)fail('checks_required')}
export function receiptLink(channel,url,group=null){
 if(typeof url!=='string'||url.length>200)fail('invalid_receipt');
 let u;try{u=new URL(url)}catch{fail('invalid_receipt')}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)fail('invalid_receipt');
 if(channel==='telegram'&&u.hostname==='t.me'){
  const m=u.pathname.match(/^\/autosklad63_tlt\/([1-9]\d{0,17})$/);if(m)return {id:m[1],url:u.href}
 }
 if(channel==='vk'&&['vk.com','vk.ru'].includes(u.hostname)){
  const m=u.pathname.match(/^\/wall-([1-9]\d{0,17})_([1-9]\d{0,17})$/);
  if(m&&(!group||m[1]===String(group)))return {id:m[1]+'_'+m[2],url:u.href}
 }
 fail('invalid_receipt')
}
export function validateMetrics(m,now){
 const count=v=>v===null?v:Number.isSafeInteger(v)&&v>=0&&v<=1e9?v:fail('invalid_metrics');
 if(!m||!dateValue(m.observedAt)||Date.parse(m.observedAt)>now+300000)fail('invalid_metrics');
 const source=str(m.source,1,500);
 const reach=count(m.reach),clicks=count(m.clicks),leads=count(m.leads);
 if([reach,clicks,leads].every(x=>x===null))fail('invalid_metrics');
 return {reach,clicks,leads,source,observedAt:m.observedAt}
}
export const statusLabels={draft:'Черновик',scheduled:'Запланировано',external_scheduled:'Запланировано вручную',publishing:'Отправляется',published:'Опубликовано',review_required:'Нужна сверка',cancelled:'Отменено'};
