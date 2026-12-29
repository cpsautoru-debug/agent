// Private owner register. Employee records do not create logins, invitations or payroll.
import {onRequestGet as owner} from '../auth/me.js';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
const reply=(status,body)=>Response.json(body,{status,headers});
const fail=(status,code)=>reply(status,{code});
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
const kinds=['employee','document'];
const docTypes=['Коммерческое предложение','Договор поставки','Счёт','Накладная'];
const financialDocument=t=>['Счёт','Накладная'].includes(t);
function confirmedPrice(o){return o?.priceKnown!==false&&Number.isSafeInteger(o?.unit)&&o.unit>=0&&(o.unit>0||o.priceKnown===true)}
const string=(s,max,multiline=false)=>typeof s==='string'&&s.length<=max&&!(multiline?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(s);
export function validateWorkspaceRecord(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||!uuid(v.id)||!kinds.includes(v.kind)||!Number.isSafeInteger(v.rev)||v.rev<0||v.rev>10000000)return false;
 const fields=v.kind==='employee'?['name','position','department','phone','email','status','note']:['orderId','type','title','body','status'];
 if(Object.keys(v).length!==fields.length+3||Object.keys(v).some(k=>!['id','kind','rev',...fields].includes(k)))return false;
 if(v.kind==='employee'){
  return string(v.name,120)&&!!v.name.trim()&&string(v.position,100)&&!!v.position.trim()&&string(v.department,100)&&
   string(v.phone,40)&&(!v.phone||/^[+0-9() .-]{5,40}$/.test(v.phone))&&
   string(v.email,180)&&(!v.email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))&&
   ['active','archived'].includes(v.status)&&string(v.note,1200,true);
 }
 return uuid(v.orderId)&&docTypes.includes(v.type)&&string(v.title,180)&&!!v.title.trim()&&string(v.body,6000,true)&&!!v.body.trim()&&['draft','archived'].includes(v.status);
}
async function body(r){
 if(!r.body)throw Error('invalid');
 const reader=r.body.getReader(),decoder=new TextDecoder();let bytes=0,s='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>30000){await reader.cancel();throw Error('size')}s+=decoder.decode(value,{stream:true})}}
 finally{reader.releaseLock()}
 return JSON.parse(s+decoder.decode());
}
export async function onRequest(ctx){
 const {request:r,env}=ctx;
 if(!['GET','POST'].includes(r.method))return fail(405,'method');
 const url=new URL(r.url);
 // Fail closed on the hosted cloud office: staff and documents may contain personal data.
 // Only the verified Russian local runtime enables this register, never Cloudflare Pages.
 if(env.CEH_PERSONAL_DATA_LOCATION!=='RU_LOCAL'||env.CEH_CRM_RUNTIME!=='ru-local'||url.protocol!=='https:'||env.CEH_WORKSPACE_ORIGIN!==url.origin)return fail(503,'local_storage_required');
 if(r.method==='POST'&&(r.headers.get('Origin')!==url.origin||r.headers.get('X-Ceh-Action')!=='save'||!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')||'')))return fail(403,'origin');
 const auth=await owner(ctx);
 if(auth.status!==200)return fail(auth.status,'owner');
 const db=env.OZON_FINANCE_DB;
 try{
  if(r.method==='GET'){
   if(url.searchParams.get('capability')==='1')return reply(200,{enabled:true});
   const kind=url.searchParams.get('kind'),after=url.searchParams.get('after')||'';
   if(!kinds.includes(kind)||(after&&!uuid(after)))return fail(400,'filter');
   const {results}=await db.prepare('SELECT id,rev,payload,updated_at FROM ceh_workspace_records WHERE kind=? AND id>? ORDER BY id LIMIT 101').bind(kind,after).all();
   return reply(200,{items:results.slice(0,100).map(x=>({...JSON.parse(x.payload),id:x.id,kind,rev:x.rev,updatedAt:x.updated_at})),after:results.length>100?results[99].id:null});
  }
  let data;
  try{data=await body(r)}catch(err){return fail(err?.message==='size'?413:400,err?.message==='size'?'size':'invalid')}
  if(!validateWorkspaceRecord(data))return fail(400,'invalid');
  const {id,kind,rev,...payload}=data;
  const orderId=kind==='document'?payload.orderId:'';
  if(kind==='document'&&(rev===0||(payload.status==='draft'&&financialDocument(payload.type)))){
   const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ceh_private_register_v2'").first();
   if(!exists)return fail(422,'order_missing');
   const row=await db.prepare('SELECT payload FROM ceh_private_register_v2 WHERE id=?').bind(orderId).first();
   const order=row?JSON.parse(row.payload):null;
   if(order?.kind!=='order')return fail(422,'order_missing');
   if(financialDocument(payload.type)&&!confirmedPrice(order))return fail(422,'price_unconfirmed');
  }
  const result=rev===0?await db.prepare('INSERT INTO ceh_workspace_records(id,kind,rev,order_id,payload) VALUES (?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING').bind(id,kind,orderId,JSON.stringify(payload)).run():
   await db.prepare('UPDATE ceh_workspace_records SET rev=rev+1,payload=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND kind=? AND rev=? AND order_id=?').bind(JSON.stringify(payload),id,kind,rev,orderId).run();
  return result.meta.changes===1?reply(200,{item:{...data,rev:rev+1}}):fail(409,'conflict');
 }catch{return fail(503,'storage_unavailable')}
}
