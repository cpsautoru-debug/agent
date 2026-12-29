export const SOURCES=Object.freeze({autosklad63:'АвтоСклад63 · сайт',vesta63:'Vesta63 · Tilda'});
export const METHODS=['','Телефон','Telegram','WhatsApp','VK','Max','SMS','Email','Не указан'];
const plain=(x,n)=>typeof x==='string'&&x.length<=n&&!/[\u0000-\u001f\u007f]/.test(x);
export function safeHttpUrl(value){
 if(value==='')return true;
 if(!plain(value,900))return false;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!!u.hostname}catch{return false}
}
export function normalizedPhone(value){
 if(!plain(value,60))return null;
 const v=value.trim();if(!v)return '';
 if(!/^[+\d ()-]+$/.test(v))return null;
 let digits=v.replace(/\D/g,'');if(digits.length===11&&digits[0]==='8')digits='7'+digits.slice(1);
 return digits.length>=7&&digits.length<=15?'+'+digits:null
}
export function validateCrmFields(v){
 for(const k of ['phone','contactMethod','contactHandle','productUrl','sourcePageUrl','source','externalId','priceKnown','email','vehicleModel','sourceFormId','consentField','consentValue','consentStatus']){
  if(!Object.hasOwn(v,k))continue;
  if(k==='phone'&&normalizedPhone(v[k])===null)return false;
  if(k==='contactMethod'&&!METHODS.includes(v[k]))return false;
  if(k==='contactHandle'&&!plain(v[k],180))return false;
  if(['productUrl','sourcePageUrl'].includes(k)&&!safeHttpUrl(v[k]))return false;
  if(k==='source'&&v[k]!==''&&!Object.hasOwn(SOURCES,v[k]))return false;
  if(k==='externalId'&&!plain(v[k],160))return false;
  if(k==='priceKnown'&&typeof v[k]!=='boolean')return false;
  if(k==='email'&&v[k]!==''&&normalizeEmail(v[k])!==v[k])return false;
  if(['vehicleModel','sourceFormId','consentField','consentValue'].includes(k)&&!plain(v[k],180))return false;
  if(k==='consentStatus'&&!['yes','no','not_provided','unrecognized'].includes(v[k]))return false
 }
 if(!v.source&&['sourceFormId','consentField','consentValue','consentStatus'].some(k=>v[k]))return false;
 return !!v.source===!!v.externalId
}
export async function readBoundedText(request,max=24000){
 const reader=request.body?.getReader();if(!reader)throw Error('body');
 const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('size')}text+=decoder.decode(value,{stream:true})}return text+decoder.decode()}
 finally{reader.releaseLock()}
}
export async function readBoundedJson(request,max){return JSON.parse(await readBoundedText(request,max))}
export const privateHeaders={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
export const reply=(status,data)=>Response.json(data,{status,headers:privateHeaders});
export function localSave(request){
 return request.headers.get('Origin')===new URL(request.url).origin&&request.headers.get('X-Ceh-Action')==='save'&&/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')
}
export function normalizeEmail(value){
 if(!plain(value,254))return null;const e=value.trim().toLowerCase();return /^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(e)?e:null
}
export async function receiptId(source,key){
 const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ceh-direct-v1\u001f'+source+'\u001f'+key));
 const hex=[...new Uint8Array(data)].map(v=>v.toString(16).padStart(2,'0')).join('');
 return hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32)
}
export function urlForSite(value,hosts){
 if(!value||!safeHttpUrl(value))return '';
 const u=new URL(value);
 if(!hosts.includes(u.hostname.toLowerCase()))return '';
 // Keep only product selectors; strip tracking parameters and any personal form data.
 const selected=new URLSearchParams();for(const key of ['category','model','sku','id','product'])if(u.searchParams.get(key))selected.set(key,u.searchParams.get(key));
 u.search=selected.toString();u.hash='';return u.href.length<=900?u.href:''
}
// Repeated form fields are preserved; identical or empty duplicates collapse.
// Conflicting scalar values require source-side review rather than last-value wins.
export function parseFormEncoded(raw){
 const result=Object.create(null);
 for(const [key,value] of new URLSearchParams(raw)){if(!Object.hasOwn(result,key))result[key]=value;else if(Array.isArray(result[key]))result[key].push(value);else result[key]=[result[key],value]}
 return result
}
function scalar(body,names,normalize=v=>v.trim()){
 const values=[];
 for(const name of names){
  if(!Object.hasOwn(body,name))continue;
  const input=Array.isArray(body[name])?body[name]:[body[name]];
  for(const raw of input){
   if(raw===null||raw===undefined||raw==='')continue;
   if(typeof raw!=='string')throw Error('invalid');if(!raw.trim())continue;
   const value=normalize(raw);
   if(value===null)throw Error('invalid');
   if(value&&!values.includes(value))values.push(value)
  }
 }
 if(values.length>1)throw Error('ambiguous');
 return values[0]||''
}
function method(value){
 const raw=value.trim();if(METHODS.includes(raw)&&raw)return raw;
 return {phone:'Телефон',telephone:'Телефон',telegram:'Telegram',whatsapp:'WhatsApp',vk:'VK',max:'Max','макс':'Max',sms:'SMS',email:'Email'}[raw.toLowerCase()]||null
}
function validHandle(value,kind){
 if(!plain(value,180)||!value||/^(?:нет|none|undefined|null|test|тест|n\/a|[-.]+)$/i.test(value))return false;
 if(kind==='Email')return normalizeEmail(value)!==null;
 if(kind==='Telegram'){
  if(/^@?[A-Za-z0-9_]{5,32}$/.test(value))return true;
  try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='t.me'&&/^\/[A-Za-z0-9_]{5,32}\/?$/.test(u.pathname)&&!u.search&&!u.hash&&!u.username&&!u.password}catch{return false}
 }
 if(['VK','Max'].includes(kind)){
  if(/^@?[A-Za-z0-9_.-]{3,80}$/.test(value))return true;
  try{const u=new URL(value),hosts=kind==='VK'?['vk.com','vk.ru']:['max.ru'];return u.protocol==='https:'&&hosts.includes(u.hostname)&&/^\/[A-Za-z0-9_\/.%-]{2,140}$/.test(u.pathname)&&!u.search&&!u.hash&&!u.username&&!u.password}catch{return false}
 }
 // Only explicitly supplied contact address/handle, never arbitrary free-form text.
 return /^@?[A-Za-z0-9_.-]{3,80}$/.test(value)
}
export function normalizeIncoming(source,body,{hosts=[],referer='',now=new Date()}={}){
 if(!Object.hasOwn(SOURCES,source)||!body||typeof body!=='object'||Array.isArray(body))throw Error('invalid');
 const pick=(...names)=>scalar(body,names);
 const externalId=pick('externalId','tranid','orderId','leadId');
 const customer=pick('customer','Name','name','Имя')||'Имя не указано';
 let phone=scalar(body,['phone','Phone','tel','Телефон'],normalizedPhone);
 let email=scalar(body,['Email','email'],v=>normalizeEmail(v));
 const vehicleModel=pick('car','Модель','vehicleModel','model');
 const genericProduct=vehicleModel?'Запрос по автомобилю '+vehicleModel.slice(0,115)+' · уточнить товар':'Заявка с сайта · уточнить товар';
 const explicitProduct=pick('product','Product','Товар','productName','product_name');
 const product=explicitProduct||genericProduct;
 const rawMethod=scalar(body,['contactMethod','ContactMethod','Связь','messenger-type'],method);
 let handle=pick('contactHandle','telegram','Telegram');
 const messengerId=pick('messenger-id');
 if(handle&&messengerId&&handle!==messengerId)throw Error('ambiguous');
 if(handle&&normalizeEmail(handle)){if(email&&email!==normalizeEmail(handle))throw Error('ambiguous');email=normalizeEmail(handle);handle=''}
 const contactMethod=rawMethod||(phone?'Телефон':pick('telegram','Telegram')?'Telegram':email?'Email':'Не указан');
 // The consultation block has no Name and repeats hidden/text messenger-id.
 // A real phone from it becomes phone; a validated messenger handle remains a handle.
 if(messengerId){
  if(!rawMethod)throw Error('invalid');
  const messengerPhone=normalizedPhone(messengerId);
  if(messengerPhone){
   if(phone&&phone!==messengerPhone)throw Error('ambiguous');
   phone=messengerPhone;
  }else{
   if(['Телефон','SMS','WhatsApp'].includes(contactMethod)||!validHandle(messengerId,contactMethod))throw Error('invalid');
   handle=messengerId
  }
 }
 if(handle){
  const handlePhone=normalizedPhone(handle);
  if(handlePhone){if(phone&&phone!==handlePhone)throw Error('ambiguous');phone=handlePhone;handle=''}
  else if(!validHandle(handle,contactMethod))throw Error('invalid')
 }
 const contactHandle=handle||email;
 if(!phone&&!contactHandle)throw Error('invalid');
 if(['Телефон','SMS','WhatsApp'].includes(contactMethod)&&!phone)throw Error('invalid');
 if(contactMethod==='Email'&&!email&&!normalizeEmail(contactHandle))throw Error('invalid');
 const productUrl=urlForSite(pick('productUrl','product_url','ProductUrl'),hosts);
 const sourcePageUrl=urlForSite(pick('sourcePageUrl','pageUrl','page_url','url','Url')||referer,hosts);
 const comment=scalar(body,['note','Comment','Comments','comment','Комментарий','form-spec-comments'],v=>v.trim().replace(/[\r\n\t]+/g,' '));
 const sourceFormId=source==='autosklad63'?pick('form','sourceFormId'):pick('formid','sourceFormId');
 const consentField=source==='autosklad63'?'consent':'consent_vesta63_20261215';
 const consentRaw=body[consentField];const consentBody=typeof consentRaw==='boolean'?{...body,[consentField]:String(consentRaw)}:body;
 const consentValue=scalar(consentBody,[consentField],v=>v.trim());
 const yes=/^(?:true|yes|on|1|да|согласен|согласна)$/i,no=/^(?:false|no|off|0|нет)$/i;
 const consentStatus=!consentValue?'not_provided':yes.test(consentValue)?'yes':no.test(consentValue)?'no':'unrecognized';
 // Autosklad quick order requires an affirmative consent and an empty honeypot.
 if(source==='autosklad63'&&(consentStatus!=='yes'||pick('website')||!phone||(!vehicleModel&&!explicitProduct)))throw Error('invalid');
 if(source==='vesta63'&&consentStatus==='no')throw Error('invalid');
 if(!plain(externalId,160)||!externalId||!plain(customer,180)||!plain(product,180)||!plain(contactHandle,180)||!plain(vehicleModel,180)||!plain(sourceFormId,180)||!plain(consentValue,180)||!plain(comment,24000))throw Error('invalid');
 // Incoming lead is not a paid sale. No amounts or cart products inferred from untrusted fields.
 return {kind:'order',customer,phone,contactMethod,contactHandle,email,vehicleModel,product,productUrl,sourcePageUrl,source,externalId,sourceFormId,
 consentField,consentValue,consentStatus,channel:SOURCES[source],deadline:'',person:'',note:comment.length>1200?comment.slice(0,1180)+'… [уточнить]':comment,stage:'Заявка',count:1,unit:0,paid:0,rate:0,priceKnown:false,created:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara'}).format(now)}
}

export function crmLocal(env,request){
 // Production PII access is restricted to the explicitly confirmed RU-local runtime.
 // D1 bindings do not expose this private adapter marker. No cloud fallback.
 if(env?.CEH_PERSONAL_DATA_LOCATION!=='RU_LOCAL'||env.CEH_CRM_RUNTIME!=='ru-local'||env.OZON_FINANCE_DB?.cehLocalSqlite!==true)return false;
 try{const origin=new URL(env.CEH_WORKSPACE_ORIGIN);return origin.protocol==='https:'&&origin.origin===env.CEH_WORKSPACE_ORIGIN&&origin.origin===new URL(request.url).origin}catch{return false}
}
