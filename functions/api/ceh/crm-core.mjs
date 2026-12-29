export const SOURCES=Object.freeze({autosklad63:'АвтоСклад63 · сайт',vesta63:'Vesta63 · Tilda'});
export const METHODS=['','Телефон','Telegram','WhatsApp','VK','SMS','Email','Не указан'];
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
 for(const k of ['phone','contactMethod','contactHandle','productUrl','sourcePageUrl','source','externalId','priceKnown']){
  if(!Object.hasOwn(v,k))continue;
  if(k==='phone'&&normalizedPhone(v[k])===null)return false;
  if(k==='contactMethod'&&!METHODS.includes(v[k]))return false;
  if(k==='contactHandle'&&!plain(v[k],180))return false;
  if(['productUrl','sourcePageUrl'].includes(k)&&!safeHttpUrl(v[k]))return false;
  if(k==='source'&&v[k]!==''&&!Object.hasOwn(SOURCES,v[k]))return false;
  if(k==='externalId'&&!plain(v[k],160))return false;
  if(k==='priceKnown'&&typeof v[k]!=='boolean')return false
 }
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
export function normalizeIncoming(source,body,{hosts=[],referer='',now=new Date()}={}){
 if(!Object.hasOwn(SOURCES,source)||!body||typeof body!=='object'||Array.isArray(body))throw Error('invalid');
 const pick=(...names)=>{for(const name of names){if(typeof body[name]==='string'&&body[name].trim())return body[name].trim()}return ''};
 const externalId=pick('externalId','tranid','orderId','leadId');
 const customer=pick('customer','Name','name','Имя')||'Имя не указано';
 const phone=normalizedPhone(pick('phone','Phone','tel','Телефон'));
 const product=pick('product','Product','Товар','productName','product_name')||'Заявка с сайта · уточнить товар';
 const contactHandle=pick('contactHandle','Email','email','telegram','Telegram');
 const rawMethod=pick('contactMethod','ContactMethod','Связь');
 const methodMap={phone:'Телефон',telegram:'Telegram',whatsapp:'WhatsApp',vk:'VK',sms:'SMS',email:'Email'};
 const contactMethod=METHODS.includes(rawMethod)&&rawMethod?rawMethod:methodMap[rawMethod.toLowerCase()]||(phone?'Телефон':pick('telegram','Telegram')?'Telegram':contactHandle.includes('@')?'Email':'Не указан');
 const productUrl=urlForSite(pick('productUrl','product_url','ProductUrl'),hosts);
 const sourcePageUrl=urlForSite(pick('sourcePageUrl','pageUrl','page_url','url','Url')||referer,hosts);
 const comment=pick('note','Comment','Comments','comment','Комментарий').replace(/[\r\n\t]+/g,' ');
 if(!plain(externalId,160)||!externalId||phone===null||(!phone&&!contactHandle)||!plain(customer,180)||!plain(product,180)||!plain(contactHandle,180)||!plain(comment,24000))throw Error('invalid');
 // Incoming lead is not a paid sale. No amounts inferred from untrusted browser fields.
 return {kind:'order',customer,phone,contactMethod,contactHandle,product,productUrl,sourcePageUrl,source,externalId,channel:SOURCES[source],
 deadline:'',person:'',note:comment.length>1200?comment.slice(0,1180)+'… [уточнить]':comment,stage:'Заявка',count:1,unit:0,paid:0,rate:0,priceKnown:false,created:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Samara'}).format(now)}
}

export function crmLocal(env,request){
 // Production PII access is restricted to the explicitly confirmed RU-local runtime.
 // D1 bindings do not expose this private adapter marker. No cloud fallback.
 if(env?.CEH_PERSONAL_DATA_LOCATION!=='RU_LOCAL'||env.CEH_CRM_RUNTIME!=='ru-local'||env.OZON_FINANCE_DB?.cehLocalSqlite!==true)return false;
 try{const origin=new URL(env.CEH_WORKSPACE_ORIGIN);return origin.protocol==='https:'&&origin.origin===env.CEH_WORKSPACE_ORIGIN&&origin.origin===new URL(request.url).origin}catch{return false}
}
