// Exact, read-only price adapters. No changes to seller data.
// Official schemas: https://dev.wildberries.ru/en/docs/openapi/item-management
// https://docs.ozon.ru/api/seller/en/
const pos=x=>Number.isSafeInteger(x)&&x>0;
function cents(value){
 const s=typeof value==='number'&&Number.isFinite(value)?String(value):typeof value==='string'?value:'';
 if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(s))return null;
 const [whole,frac='']=s.split('.'),n=Number(whole)*100+Number(frac.padEnd(2,'0'));
 return pos(n)?n:null;
}
export function wbPriceToken(contentToken,candidates,now=Date.now()){
 const claims=t=>{try{
  if(typeof t!=='string'||t.length>16000||t.split('.').length!==3)return null;
  const s=t.split('.')[1].replaceAll('-','+').replaceAll('_','/');
  const v=JSON.parse(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')));
  return typeof v.sid==='string'&&/^[0-9a-f-]{36}$/i.test(v.sid)&&Number.isSafeInteger(v.s)&&Number.isSafeInteger(v.exp)&&v.exp*1000>now?v:null;
 }catch{return null}};
 const owner=claims(contentToken);if(!owner)return null;
 // Payload metadata is a routing precheck; the upstream validates authorization.
 return candidates.find(t=>{const x=claims(t);return x&&x.sid===owner.sid&&(x.s&8)!==0;})||null;
}
export function wbLivePrices(cards,payload){
 const rows=payload?.data?.listGoods;
 if(payload?.error!==false||!Array.isArray(rows)||rows.length>1000)return new Map();
 const wanted=new Map(cards.filter(x=>pos(x.nmID)).map(x=>[x.nmID,x.vendorCode]));
 const seen=new Set(),out=new Map();
 for(const x of rows){
  const id=x?.nmID;if(!wanted.has(id))continue;
  if(seen.has(id)){out.delete(id);continue;}seen.add(id);
  if(wanted.get(id)!==x.vendorCode||x.currencyIsoCode4217!=='RUB'||!Array.isArray(x.sizes)||!x.sizes.length||x.sizes.length>300)continue;
  const prices=x.sizes.map(s=>cents(s.discountedPrice));
  if(prices.some(v=>v===null)||new Set(prices).size!==1)continue;
  out.set(id,{priceKopecks:prices[0],priceEvidence:'WB Prices API: цена продавца со скидкой, одинаковая для всех возвращенных размеров, RUB; без скидки WB Клуба'});
 }
 return out;
}
export function ozonLivePrices(cards,payload){
 if(!Array.isArray(payload?.items)||payload.items.length>1000)return new Map();
 const wanted=new Map(cards.filter(x=>pos(x.productId)&&!x.archived).map(x=>[x.productId,x.offerId]));
 const seen=new Set(),out=new Map();
 for(const x of payload.items){
  const id=x?.product_id;if(!wanted.has(id))continue;
  if(seen.has(id)){out.delete(id);continue;}seen.add(id);
  if(wanted.get(id)!==x.offer_id||x.price?.currency_code!=='RUB')continue;
  const price=cents(x.price.price);if(price!==null)out.set(id,{priceKopecks:price,priceEvidence:'Ozon Seller API /v5/product/info/prices: цена продавца, RUB; не цена покупателя с акциями'});
 }
 return out;
}
