import {knownYandexUnitCost} from './yandex-known-unit-costs.mjs';
// Common unit-cost crosswalk for Yandex offers and confirmed Ozon/WB sources.
// Never match by fuzzy string similarity; an exact article or an unambiguous
// verified product family is necessary. Money is always integer kopecks.
const valid=x=>Number.isSafeInteger(x)&&x>0&&x<=100000000;
export const normalizeCostKey=x=>typeof x==='string'?
 x.normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е')
 .replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' '):'';
const has=(s,pattern)=>pattern.test(s);
const accessories=/коврик|eva|багажник|подлокот|двер|карты|вставк|порог|аромат|брелок|бампер|накладк|защит|накидк|зеркал|шторк/;
function modelFamily(text){
 const s=normalizeCostKey(text);
 if(/карты|двер.*встав|встав.*двер|обшивк.*двер/.test(s))
  return 'door_cards';
 if(/чех.*подлокот|подлокот.*чех/.test(s))
  return /вест[ауы]|vesta/.test(s)?'armrest_cover':null;
 if(/накладк.*бампер.*калин|калин.*накладк.*бампер/.test(s))
  return 'kalina_bumper_trim';
 if(has(s,accessories))return null;
 if(/веста\s*кросс|vesta\s*cross/.test(s))return 'vesta_cross';
 if(/вест[ауы]|vesta/.test(s))return 'vesta';
 if(/приора|priora/.test(s))return 'priora';
 if(/самара|samara/.test(s))return 'samara';
 if(/искра|iskra/.test(s))return 'iskra';
 return null;
}
function familyFromSource(row,type){
 const key=type==='wb'?row.vendorCode:
   [row.sellerArticle,row.model].filter(Boolean).join(' ');
 return modelFamily(key);
}
function inMonth(x,month){
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))return false;
 const [y,m]=month.split('-').map(Number);
 const end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
 const start=month+'-01';
 return typeof x.validFrom==='string'&&x.validFrom<=start&&
   (x.validTo===null||x.validTo>=end);
}
function confirmedSources(source,month){
 const result=[];
 for(const x of source?.wb?.entries||[]){
  if(x?.status!=='confirmed'||!valid(x.costKopecks)||!inMonth(x,month))continue;
  result.push({channel:'WB',code:x.vendorCode,
   costKopecks:x.costKopecks,family:familyFromSource(x,'wb')});
 }
 for(const x of source?.ozonCatalog?.entries||[]){
  if(x?.status!=='confirmed'||!valid(x.costKopecks))continue;
  result.push({channel:'Ozon',code:x.sellerArticle,
   alternativeCode:x.sku,costKopecks:x.costKopecks,
   family:familyFromSource(x,'ozon')});
 }
 const ozonCards=new Map((source?.ozonProfitCards?.items||[])
  .filter(x=>typeof x?.sku==='string'&&typeof x?.sellerArticle==='string')
  .map(x=>[x.sku,x]));
 for(const x of source?.ozonProfit?.entries||[]){
  if(x?.status!=='confirmed'||!valid(x.costKopecks)||!inMonth(x,month))
   continue;
  const card=ozonCards.get(x.sku);
  const article=card?.sellerArticle||x.sku;
  result.push({channel:'Ozon Profit',code:article,
   alternativeCode:x.sku,costKopecks:x.costKopecks,
   family:card?familyFromSource({
    sellerArticle:card.sellerArticle,model:card.name},'ozon'):null});
 }
 return result.filter(x=>normalizeCostKey(x.code));
}
// Permanent owner-approved exact SKU register. Append dated revisions rather than
// replacing historical prices. An overlap is a conflict, never a guessed cost.
export const SAD_CONFIRMED_SKU_COSTS=Object.freeze([
 {
  "partnerId": 149082506,
  "shopSku": "веста_чех_подлокот1",
  "costKopecks": 10000,
  "validFrom": "2026-11-01",
  "validTo": null,
  "source": "OWNER_CONFIRMED_SAD_2026-12-01"
 },
 {
  "partnerId": 149082506,
  "shopSku": "веста кросс-серая поддержка-серые соты",
  "costKopecks": 450000,
  "validFrom": "2026-11-01",
  "validTo": null,
  "source": "OWNER_CONFIRMED_SAD_2026-12-01"
 },
 {
  "partnerId": 149082506,
  "shopSku": "карты_приора_алька_черные_соты",
  "costKopecks": 35000,
  "validFrom": "2026-11-01",
  "validTo": null,
  "source": "OWNER_CONFIRMED_SAD_2026-12-01"
 },
 {
  "partnerId": 149082506,
  "shopSku": "карты_приора_черные_соты",
  "costKopecks": 35000,
  "validFrom": "2026-11-01",
  "validTo": null,
  "source": "OWNER_CONFIRMED_SAD_2026-12-01"
 },
 {
  "partnerId": 149082506,
  "shopSku": "карты_приора_черный_квадрат",
  "costKopecks": 35000,
  "validFrom": "2026-11-01",
  "validTo": null,
  "source": "OWNER_CONFIRMED_SAD_2026-12-01"
 },
 {
  "partnerId": 149082506,
  "shopSku": "пороги приора с бортами, черный",
  "costKopecks": 10000,
  "validFrom": "2026-11-01",
  "validTo": null,
  "source": "OWNER_CONFIRMED_SAD_2026-12-01"
 },
 {
  "partnerId": 149082506,
  "shopSku": "карты_приора_серые_соты",
  "costKopecks": 35000,
  "validFrom": "2026-11-01",
  "validTo": null,
  "source": "OWNER_CONFIRMED_SAD_2026-12-01"
 }
].map(Object.freeze));
function exactSadCost(offer,month){
 const matches=SAD_CONFIRMED_SKU_COSTS.filter(x=>x.partnerId===offer.partnerId&&x.shopSku===offer.shopSku&&inMonth(x,month));
 if(!matches.length)return null;
 if(matches.length!==1)return {status:'cost_conflict',costKopecks:null,sources:matches.map(x=>x.source)};
 const x=matches[0];
 return {status:'matched_owner',costKopecks:x.costKopecks,sources:[x.source],validFrom:x.validFrom,validTo:x.validTo,category:'САД · точный артикул'};
}
function resultForOffer(offer,costs,month){
 const ownerExact=exactSadCost(offer,month);
 if(ownerExact)return ownerExact;
 const keys=[offer.shopSku,offer.name,offer.offerName,offer.catalogName]
  .map(normalizeCostKey).filter(Boolean);
 const exact=costs.filter(c=>keys.includes(normalizeCostKey(c.code))||
  c.alternativeCode&&keys.includes(normalizeCostKey(c.alternativeCode)));
 const prices=rows=>[...new Set(rows.map(x=>x.costKopecks))];
 if(exact.length){
  const amounts=prices(exact);
  return amounts.length===1?
   {status:'matched_exact',costKopecks:amounts[0],sources:
    [...new Set(exact.map(x=>x.channel))]}:
   {status:'cost_conflict',costKopecks:null,pricesKopecks:amounts,
    sources:[...new Set(exact.map(x=>x.channel))]};
 }
 // Seller-catalog titles are verified identities but NOT owner-confirmed
 // costs. Reuse only exact model/variant owner prices, reject conflicting
 // cost interpretations across official report and catalog titles.
 const titles=[offer.name,offer.offerName,offer.catalogName]
  .filter(x=>typeof x==='string'&&x.trim());
 const known=titles.map(name=>knownYandexUnitCost({...offer,name}))
  .filter(Boolean);
 const knownPrices=[...new Set(known.map(x=>x.costKopecks))];
 if(knownPrices.length>1)return {status:'cost_conflict',
  costKopecks:null,pricesKopecks:knownPrices,
  sources:[...new Set(known.map(x=>x.source))]};
 if(knownPrices.length===1)return {status:'matched_owner',
  costKopecks:knownPrices[0],
  sources:[...new Set(known.map(x=>x.source))],
  category:known[0].category};
 // A unanimous cost within a model family is still not evidence that this
 // exact offer has the same manufacturing specification and historical cost.
 // Keep it missing until an exact source or explicit owner rule resolves it.
 return {status:'missing',costKopecks:null};
}
export function reconcileYandexSharedCosts(offers,audit,month){
 if(!Array.isArray(offers)||offers.length>250||
    audit?.code!=='unified_finance_source_audit'||
    audit.month!==month||
    audit.wb?.status!=='ready'||
    audit.ozonCatalog?.entries===undefined)
  throw Error('yandex_cost_catalog_incomplete');
 const costs=confirmedSources(audit,month),seen=new Set();
 const rows=offers.map(o=>{
  if(!o||typeof o.shopSku!=='string'||!o.shopSku||
    o.shopSku.length>255||typeof o.partnerId!=='number')
   throw Error('yandex_offer_invalid');
  const k=o.partnerId+':'+o.shopSku;
  if(seen.has(k))throw Error('yandex_offer_duplicate');
  seen.add(k);
  const name=String(o.name||o.offerName||'').slice(0,250);
  return {partnerId:o.partnerId,shopSku:o.shopSku,name,
   ...resultForOffer({...o,name},costs,month)};
 });
 const statusCounts={};
 for(const row of rows)statusCounts[row.status]=(statusCounts[row.status]||0)+1;
 return {month,rows,matched:rows.filter(x=>x.costKopecks!==null).length,
  total:rows.length,missing:rows.filter(x=>x.status==='missing'),
  conflicting:rows.filter(x=>x.status==='cost_conflict'),
  statuses:statusCounts,netProfitKopecks:null,
  disclaimer:'Unit costs are shared between marketplaces on owner instruction; sold units, refund conditions and shared expenses remain separate profit gates.'};
}
