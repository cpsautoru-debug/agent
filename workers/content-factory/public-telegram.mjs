import {AUTHORIZED_TELEGRAM,dateValue} from './core.mjs';
import {samaraDay} from './social-report.mjs';
export const PUBLIC_TELEGRAM_URL='https://t.me/s/'+AUTHORIZED_TELEGRAM;
export const MAX_HTML=512000,MAX_PUBLIC_POSTS=30;
export const PUBLIC_SOURCES=['telegram_public_preview','owner_browser_public_preview'];
const digits=v=>typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));
const count=v=>v===null||Number.isSafeInteger(v)&&v>=0&&v<=1e9;
const normalizedTime=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v))return null;
 const t=Date.parse(v);return Number.isFinite(t)?new Date(t).toISOString():null
};
function exactCounter(text){
 const v=String(text).replace(/&nbsp;|&#160;|&#x[aA]0;|&#8239;/g,' ').replace(/[\u00a0\u202f]/g,' ').trim();
 // Rounded 1.2K/1M cannot be converted to exact values; do not guess.
 if(!/^\d+$|^\d{1,3}(?:[ ,]\d{3})+$/.test(v))return null;
 const n=Number(v.replace(/[ ,]/g,''));return count(n)?n:null
}
function attrs(tag){
 const out={};const re=/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;let m;
 while((m=re.exec(tag)))out[m[1].toLowerCase()]=m[2]??m[3]??m[4];
 return out
}
const VOID=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
const cls=(a,c)=>String(a.class||'').split(/\s+/).includes(c);
export function parsePublicTelegramHtml(html){
 if(typeof html!=='string'||html.length>MAX_HTML)throw Error('preview_too_large');
 const posts=new Map(),stack=[];let subscriber=null,found=0;
 const nearest=k=>{for(let i=stack.length-1;i>=0;i--)if(stack[i][k])return stack[i][k];return null};
 const captureText=text=>{for(const f of stack)if(f.capture!==undefined&&f.capture.length<100)f.capture+=text.slice(0,100-f.capture.length)};
 const close=f=>{
  if(f.kind==='views'&&f.post)f.post.views=exactCounter(f.capture);
  if(f.kind==='counter_value'&&f.counter)f.counter.value=exactCounter(f.capture);
  if(f.kind==='counter_type'&&f.counter)f.counter.type=f.capture.trim().toLowerCase();
  if(f.kind==='counter'&&f.counter?.type==='subscribers')subscriber=f.counter.value??null;
  if(f.kind==='post'&&f.post){
   const p=f.post,prev=posts.get(p.id);
   if(!prev)posts.set(p.id,p);
   else{prev.views=prev.views===p.views?prev.views:null;prev.publishedAt=prev.publishedAt===p.publishedAt?prev.publishedAt:null;}
  }
 };
 // Ignore scripts/styles/comments before the narrow, bounded tag walk.
 const clean=html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,'');
 const tokens=/<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+/g;let m;
 while((m=tokens.exec(clean))){
  const token=m[0];if(!token.startsWith('<')){captureText(token);continue}
  const match=token.match(/^<\s*(\/?)([a-z][\w:-]*)\b/i);if(!match)continue;
  const [,end,raw]=match,name=raw.toLowerCase();
  if(end){let i=stack.length-1;while(i>=0&&stack[i].name!==name)i--;if(i>=0)while(stack.length>i)close(stack.pop());continue}
  const a=attrs(token),f={name};
  if(cls(a,'tgme_widget_message')){
   const p=(a['data-post']||'').match(/^autosklad63_tlt\/([1-9]\d{0,15})$/);
   if(p&&digits(p[1])){f.kind='post';f.post={id:p[1],views:null,publishedAt:null};found++}
   // Don't let a nested foreign message contribute to the parent.
   else f.post={foreign:true};
  }else if(cls(a,'tgme_widget_message_views')){
   const post=nearest('post');if(post&&!post.foreign){f.kind='views';f.post=post;f.capture=''}
  }else if(name==='time'&&a.datetime){
   const post=nearest('post');if(post&&!post.foreign)post.publishedAt=normalizedTime(a.datetime)
  }
  if(cls(a,'tgme_channel_info_counter')){f.kind='counter';f.counter={value:null,type:null}}
  else if(cls(a,'counter_value')){const c=nearest('counter');if(c){f.kind='counter_value';f.counter=c;f.capture=''}}
  else if(cls(a,'counter_type')){const c=nearest('counter');if(c){f.kind='counter_type';f.counter=c;f.capture=''}}
  if(!VOID.has(name)&&!token.endsWith('/>')){if(stack.length>=100)throw Error('invalid_preview');stack.push(f)}
  else close(f);
 }
 while(stack.length)close(stack.pop());
 if(!found||!posts.size)throw Error('channel_not_verified');
 const list=[...posts.values()].sort((a,b)=>Number(b.id)-Number(a.id));
 return {subscribers:subscriber,posts:list.slice(0,MAX_PUBLIC_POSTS),truncated:list.length>MAX_PUBLIC_POSTS};
}
export function validatePublicSnapshot(raw,now=Date.now()){
 if(!raw||!dateValue(raw.observedAt)||Date.parse(raw.observedAt)>now+300000||Date.parse(raw.observedAt)<now-31*86400000
 ||!count(raw.subscribers)||!Array.isArray(raw.posts)||!raw.posts.length||raw.posts.length>MAX_PUBLIC_POSTS||typeof raw.truncated!=='boolean')throw Error('invalid_snapshot');
 const ids=new Set(),posts=raw.posts.map(p=>{
  if(!p||!digits(p.id)||ids.has(p.id)||!count(p.views)||!(p.publishedAt===null||dateValue(p.publishedAt)&&Date.parse(p.publishedAt)<=Date.parse(raw.observedAt)+300000))throw Error('invalid_snapshot');
  ids.add(p.id);return {id:p.id,views:p.views,publishedAt:p.publishedAt};
 });
 return {day:samaraDay(raw.observedAt),observedAt:raw.observedAt,subscribers:raw.subscribers,posts,truncated:raw.truncated}
}
export async function fetchPublicTelegram(fetcher=fetch){
 const r=await fetcher(PUBLIC_TELEGRAM_URL,{method:'GET',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'text/html','Accept-Language':'en'}});
 if(!r.ok||!/^text\/html\b/i.test(r.headers.get('content-type')||''))throw Error('preview_fetch_failed');
 const declared=r.headers.get('content-length');if(declared&&Number(declared)>MAX_HTML)throw Error('preview_too_large');
 const reader=r.body?.getReader();if(!reader)throw Error('preview_fetch_failed');
 let n=0,html='';const decoder=new TextDecoder('utf-8',{fatal:true});
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>MAX_HTML){await reader.cancel();throw Error('preview_too_large')}html+=decoder.decode(value,{stream:true})}
 html+=decoder.decode();
 return parsePublicTelegramHtml(html);
}
export async function storePublicSnapshot(db,source,snapshot,now=Date.now()){
 if(!PUBLIC_SOURCES.includes(source))throw Error('invalid_source');
 const s=validatePublicSnapshot(snapshot,now);
 await db.prepare("INSERT INTO content_telegram_public_days(day,source,observed_at,subscribers,posts_json,truncated) VALUES(?,?,?,?,?,?) ON CONFLICT(day,source) DO UPDATE SET observed_at=excluded.observed_at,subscribers=excluded.subscribers,posts_json=excluded.posts_json,truncated=excluded.truncated WHERE excluded.observed_at>content_telegram_public_days.observed_at").bind(s.day,source,s.observedAt,s.subscribers,JSON.stringify(s.posts),Number(s.truncated)).run();
 return {day:s.day,posts:s.posts.length,source};
}
export async function readPublicTelegram(db,range,now=Date.now()){
 const [rows,run]=await Promise.all([
  db.prepare("SELECT day,source,observed_at,subscribers,posts_json,truncated FROM content_telegram_public_days WHERE day>=? AND day<? ORDER BY day DESC,observed_at DESC LIMIT 61").bind(range.fromDay,range.toDay).all(),
  db.prepare("SELECT day,checked_at,status FROM content_telegram_public_runs ORDER BY day DESC LIMIT 1").first()
 ]);
 if(!Array.isArray(rows.results))throw Error('invalid_results');
 const snapshots=[];
 for(const r of rows.results.slice(0,60)){
  if(!PUBLIC_SOURCES.includes(r.source))continue;
  try{const s=validatePublicSnapshot({observedAt:r.observed_at,subscribers:r.subscribers,posts:JSON.parse(r.posts_json),truncated:r.truncated===1},now);if(s.day!==r.day)continue;snapshots.push({...s,source:r.source})}catch{}
 }
 return {available:true,snapshots,latest:snapshots[0]??null,truncated:rows.results.length>60,lastCollector:run?{day:run.day,checkedAt:run.checked_at,status:run.status}:null,
  scope:'official_public_preview_sample_not_reach',channel:'@'+AUTHORIZED_TELEGRAM};
}
