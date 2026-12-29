// The owner must be authenticated by the existing office, even for a read.
// This independent register never writes to orders, stock, payroll or finance tables.
import {onRequestGet as owner} from '../auth/me.js';
import {validateCrmFields, readBoundedJson, crmLocal} from './crm-core.mjs';
import {crmIdentity} from './crm-auth.mjs';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const reply=(status,body)=>Response.json(body,{status,headers});
const fail=(status,code)=>reply(status,{code});
const keys=['customer','product','channel','deadline','person','note','stage','count','unit','paid','rate','kind','id','rev','created','phone','contactMethod','contactHandle','productUrl','sourcePageUrl','source','externalId','priceKnown','priority','email','vehicleModel','sourceFormId','consentField','consentValue','consentStatus'];
const stages=['Заявка','Принят','Раскрой','Пошив','ОТК','Упаковка','Готов','Отгружен','Отменён'];
const day=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export function valid(v){
 if(!v||typeof v!=='object'||Object.keys(v).some(k=>!keys.includes(k)))return false;
 if(!/^[a-f0-9-]{36}$/.test(v.id)||!Number.isSafeInteger(v.rev)||v.rev<0||v.rev>1e7)return false;
 for(const k of ['customer','product','channel','deadline','person','note','stage','kind','created']){
  if(typeof v[k]!=='string'||v[k].length>(k==='note'?1200:180)||/[\u0000-\u0008]/.test(v[k]))return false;
 }
 if(!day(v.created)||(v.deadline&&!day(v.deadline))||!v.product.trim())return false;
 if(!['order','task','ad'].includes(v.kind)||!(v.kind==='order'?stages:['Открыто','Готово']).includes(v.stage))return false;
 if(v.kind==='order'&&(!v.customer.trim()||!validateCrmFields(v)))return false;
 if(Object.hasOwn(v,'priority')&&(v.kind!=='task'||!['Высокий','Обычный','Низкий'].includes(v.priority)))return false;
 if(v.kind!=='order'&&['phone','contactMethod','contactHandle','productUrl','sourcePageUrl','source','externalId','priceKnown','email','vehicleModel','sourceFormId','consentField','consentValue','consentStatus'].some(k=>Object.hasOwn(v,k)))return false;
 return Number.isSafeInteger(v.count)&&v.count>0&&v.count<=10000&&['unit','rate','paid'].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0&&v[k]<=1e11)&&v.paid<=v.unit*v.count;
}
export function createRecordsHandler({crmOnly=false}={}){return async function onRequest(ctx){
 const {request:r,env}=ctx;
 const local=crmLocal(env,r);
 if(crmOnly&&!local)return fail(503,'crm_ru_required');
 if(!['GET','POST'].includes(r.method))return fail(405,'method');
 if(r.method==='POST'&&(r.headers.get('Origin')!==new URL(r.url).origin||r.headers.get('X-Ceh-Action')!=='save'||!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')||'')))return fail(403,'origin');
 const auth=crmOnly?await crmIdentity(r,env):await owner(ctx);
 if(crmOnly?!auth.role:auth.status!==200)return fail(auth.status,'access');
 const db=env.OZON_FINANCE_DB;
 try{
  if(r.method==='GET'){
   const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ceh_private_register_v2'").first();
   if(!exists)return reply(200,{items:[]});
   const after=new URL(r.url).searchParams.get('after')||'';
   if(after&&!/^[a-f0-9-]{36}$/.test(after))return fail(400,'cursor');
   const query=crmOnly?"SELECT id,rev,payload FROM ceh_private_register_v2 WHERE json_extract(payload,'$.kind')='order' AND id > ? ORDER BY id LIMIT 201":local?'SELECT id,rev,payload FROM ceh_private_register_v2 WHERE id > ? ORDER BY id LIMIT 201':"SELECT id,rev,payload FROM ceh_private_register_v2 WHERE json_extract(payload,'$.kind')!='order' AND id > ? ORDER BY id LIMIT 201";
   const {results}=await db.prepare(query).bind(after).all();
   return reply(200,{items:results.slice(0,200).map(x=>({...JSON.parse(x.payload),rev:x.rev,id:x.id})),after:results.length>200?results[199].id:null});
  }
  let data;
  try{data=await readBoundedJson(r,18000)}catch(err){return fail(err.message==='size'?413:400,'invalid')}
  if(!valid(data)||crmOnly&&data.kind!=='order')return fail(400,'invalid');
  if(!local&&data.kind==='order')return fail(503,'crm_ru_required');
  const {id,rev,...payload}=data;
  if(!rev)await db.prepare('CREATE TABLE IF NOT EXISTS ceh_private_register_v2 (id TEXT PRIMARY KEY,rev INTEGER NOT NULL,payload TEXT NOT NULL,updated TEXT NOT NULL)').run();
  // Existing webhook evidence cannot be changed or erased by editing a CRM card.
  if(rev>0){const old=await db.prepare('SELECT payload FROM ceh_private_register_v2 WHERE id=? AND rev=?').bind(id,rev).first();
   if(!old)return fail(409,'conflict');const previous=JSON.parse(old.payload);
   if(crmOnly&&previous.kind!=='order')return fail(403,'access');
   if(previous.kind!==payload.kind||['source','externalId','sourceFormId','consentField','consentValue','consentStatus'].some(k=>(previous[k]??'')!==(payload[k]??'')))return fail(400,'immutable_source');
  }
  if(rev===0&&(payload.source||payload.externalId))return fail(400,'invalid_source');
  const result=rev===0?await db.prepare('INSERT OR IGNORE INTO ceh_private_register_v2(id,rev,payload,updated) VALUES (?,1,?,CURRENT_TIMESTAMP)').bind(id,JSON.stringify(payload)).run():
   await db.prepare('UPDATE ceh_private_register_v2 SET rev=rev+1,payload=?,updated=CURRENT_TIMESTAMP WHERE id=? AND rev=?').bind(JSON.stringify(payload),id,rev).run();
  return result.meta.changes===1?reply(200,{item:{...data,rev:rev+1}}):fail(409,'conflict');
 }catch{return fail(503,'storage_unavailable')}
}}
export const onRequest=createRecordsHandler();
