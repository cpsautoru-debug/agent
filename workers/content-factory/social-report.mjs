import {receiptLink,AUTHORIZED_TELEGRAM,dateValue} from './core.mjs';

export const MAX_POSTS=100,MAX_OBSERVATIONS=200;
const DAY=86400000,TZ=4*3600000;
export const samaraDay=t=>new Date((typeof t==='number'?t:Date.parse(t))+TZ).toISOString().slice(0,10);
export const metricKeys=['reach','clicks','leads'];
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const text=v=>typeof v==='string'?v.slice(0,500):null;
const iso=t=>dateValue(t)?t:null;
const groupId=v=>typeof v==='string'&&/^[1-9]\d{0,17}$/.test(v)?v:null;
const blank=()=>Object.fromEntries(metricKeys.map(k=>[k,{value:null,known:0}]));
function add(m,r){for(const k of metricKeys){const n=count(r[k]);if(n!==null){m[k].value=(m[k].value??0)+n;m[k].known++}}}
function verifiedDestination(channel,url){
 try{
  if(channel==='telegram'){const r=receiptLink(channel,url);return {key:'telegram:'+AUTHORIZED_TELEGRAM,url:r.url}}
  if(channel==='vk'){const r=receiptLink(channel,url);const id=r.id.split('_')[0];if(groupId(id))return {key:'vk:'+id,url:r.url}}
 }catch{}
 return null;
}
export function rangeFor(days,now=Date.now()){
 if(![7,14,30].includes(days))throw Error('invalid_range');
 const today=samaraDay(now),start=Date.parse(today+'T00:00:00Z')-TZ;
 return {from:new Date(start-(days-1)*DAY).toISOString(),to:new Date(start+DAY).toISOString(),
  fromDay:samaraDay(start-(days-1)*DAY),toDay:samaraDay(start+DAY),days};
}
function publisher(runtime,channel,now,configuredMatch=true){
 const checked=iso(runtime?.checked_at);
 const fresh=!!checked&&Date.parse(checked)>=now-15*60000&&Date.parse(checked)<=now+60000;
 if(!fresh||!configuredMatch)return {status:'unverified',checkedAt:checked};
 const configured=runtime[channel+'_configured']===1,enabled=runtime[channel+'_enabled']===1;
 return {status:configured&&enabled?'enabled':configured?'disabled':'not_configured',checkedAt:checked};
}
export function buildSocialReport({posts=[],observations=[],runtime=null,vkGroup=null,range,now=Date.now()}={}){
 // Receipts prove a journal entry, not channel-wide completeness or provider statistics.
 const channels=new Map();
 const create=(key,label,type,url,publication)=>{const x={key,label,type,url,publication,
   analytics:'not_verified',posts:0,metrics:blank(),latestObservation:null,
   views:null,reactions:null,comments:null,shares:null,subscribers:null,activeUsers:null};channels.set(key,x);return x};
 create('telegram:'+AUTHORIZED_TELEGRAM,'АвтоСклад63 · Telegram-канал','telegram-channel','https://t.me/'+AUTHORIZED_TELEGRAM,publisher(runtime,'telegram',now));
 create('bot:autosklad63_bot','АвтоСклад63 · Telegram-бот','telegram-bot','https://t.me/autosklad63_bot',{status:'not_applicable',checkedAt:null});
 const configuredId=groupId(vkGroup);
 const group=(key)=>{if(channels.has(key))return channels.get(key);const id=key.slice(3);
  return create(key,'ВКонтакте · группа '+id,'vk-group','https://vk.com/club'+id,publisher(runtime,'vk',now,id===configuredId));};
 if(configuredId)group('vk:'+configuredId);
 if(!configuredId)create('vk:unconfirmed','ВКонтакте · целевая группа не подтверждена','vk-group',null,{status:'unverified',checkedAt:null});
 // Link-only sources mentioned by the repository launch documentation. Do not
 // infer numeric group IDs or merge these aliases with any configured group.
 const linkOnly=[{label:'АвтоСклад63 · ВКонтакте',url:'https://vk.ru/autosklad63'},
  {label:'Vesta63 · ВКонтакте',url:'https://vk.ru/avtochekhloff'}];
 const visiblePosts=[],daily=new Map(),dailyObserved=[];
 const dayBucket=(day,key)=>{const id=day+'|'+key;if(!daily.has(id))daily.set(id,{day,channelKey:key,receipts:0,observedPosts:0,metrics:blank()});return daily.get(id)};
 const channelFor=key=>key.startsWith('vk:')?group(key):channels.get(key);
 const cleanMetric=r=>{const at=iso(r.metrics_at??r.observed_at),source=text(r.metrics_source);
  const valid=!!at&&!!source&&Date.parse(at)<=now+300000;
  return {observedAt:valid?at:null,source:valid?source:null,...Object.fromEntries(metricKeys.map(k=>[k,valid?count(r[k]):null]))};};
 for(const p of posts.slice(0,MAX_POSTS)){
  if(p.state!=='published'||!iso(p.published_at))continue;
  const d=verifiedDestination(p.channel,p.external_url);if(!d)continue;
  const c=channelFor(d.key);if(!c)continue;
  const m=cleanMetric(p);
  c.posts++;add(c.metrics,m);
  if(m.observedAt&&metricKeys.some(k=>m[k]!==null)){
   c.analytics='recorded_observations';
   if(!c.latestObservation||m.observedAt>c.latestObservation)c.latestObservation=m.observedAt;
  }
  dayBucket(samaraDay(p.published_at),d.key).receipts++;
  visiblePosts.push({id:text(p.id),channelKey:d.key,title:text(p.title),url:d.url,receiptAt:p.published_at,
   evidence:p.delivery_evidence==='provider_response'?'provider_response':'owner_attested',...m,views:null,reactions:null,comments:null,shares:null});
 }
 for(const o of observations.slice(0,MAX_OBSERVATIONS)){
  const d=verifiedDestination(o.channel,o.external_url),m=cleanMetric(o);
  if(!d||!m.observedAt||!metricKeys.some(k=>m[k]!==null))continue;
  const day=samaraDay(m.observedAt);
  if(day!==o.observation_day||day<range.fromDay||day>=range.toDay)continue;
  const c=channelFor(d.key);if(!c)continue;
  c.analytics='recorded_observations';
  if(!c.latestObservation||m.observedAt>c.latestObservation)c.latestObservation=m.observedAt;
  const b=dayBucket(day,d.key);b.observedPosts++;add(b.metrics,m);
  dailyObserved.push({postId:text(o.post_id),day,channelKey:d.key,url:d.url,...m});
 }
 return {code:'social_marketing_summary',checkedAt:new Date(now).toISOString(),range,
  scope:'content_factory_receipts_and_recorded_observations_only',coverage:{postsTruncated:posts.length>MAX_POSTS,observationsTruncated:observations.length>MAX_OBSERVATIONS,
   maxPosts:MAX_POSTS,maxObservations:MAX_OBSERVATIONS,providerCoverage:'not_verified',historicalCoverage:'not_complete'},
  channels:[...channels.values()],linkOnly,posts:visiblePosts,daily:[...daily.values()].sort((a,b)=>b.day.localeCompare(a.day)||a.channelKey.localeCompare(b.channelKey)),observations:dailyObserved,
  unavailable:{views:'provider_read_access_not_verified',reactions:'provider_read_access_not_verified',comments:'provider_read_access_not_verified',shares:'provider_read_access_not_verified',
   subscribers:'provider_read_access_not_verified',activeUsers:'bot_event_aggregation_not_connected'}};
}
