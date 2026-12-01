import {resolveYandexShop,yandexShopIdentityEvidence} from './yandex-shop-identity.mjs';
// Bounded ZIP/JSON decoder for official Yandex report archives.
// Central-directory parsing supports data descriptors. No external dependencies.
const MAX_ARCHIVE=12*1024*1024;
const MAX_UNCOMPRESSED=24*1024*1024;
function fail(reason){throw Error(reason);}
function crc32(bytes){
 let c=-1;
 for(const b of bytes){
  c^=b;
  for(let j=0;j<8;j++)c=(c>>>1)^(-(c&1)&0xedb88320);
 }
 return (c^(-1))>>>0;
}
export async function parseYandexZip(buffer){
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength>MAX_ARCHIVE||
   buffer.byteLength<22)fail('yandex_zip_size_invalid');
 const bytes=new Uint8Array(buffer),view=new DataView(buffer);
 const u16=n=>view.getUint16(n,true),u32=n=>view.getUint32(n,true);
 let eocd=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--){
  if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){eocd=p;break;}
 }
 if(eocd<0)fail('yandex_zip_footer_missing');
 if(u16(eocd+4)!==0||u16(eocd+6)!==0||u16(eocd+8)!==u16(eocd+10))
  fail('yandex_zip_multidisk_forbidden');
 const count=u16(eocd+10),directorySize=u32(eocd+12);
 let pos=u32(eocd+16),total=0;
 if(count<1||count>30||pos+directorySize>eocd)
  fail('yandex_zip_directory_invalid');
 const files={};
 for(let i=0;i<count;i++){
  if(pos+46>eocd||u32(pos)!==0x02014b50)
   fail('yandex_zip_central_invalid');
  const flags=u16(pos+8),method=u16(pos+10),checksum=u32(pos+16);
  const compressed=u32(pos+20),uncompressed=u32(pos+24);
  const nameLength=u16(pos+28),extra=u16(pos+30),comment=u16(pos+32);
  const local=u32(pos+42);
  if(flags&1||![0,8].includes(method)||compressed===0xffffffff||
    uncompressed===0xffffffff||compressed>MAX_ARCHIVE||
    uncompressed>MAX_UNCOMPRESSED)fail('yandex_zip_entry_unsupported');
  if(pos+46+nameLength+extra+comment>eocd)
   fail('yandex_zip_name_invalid');
  const name=new TextDecoder('utf-8',{fatal:true}).decode(
   bytes.subarray(pos+46,pos+46+nameLength));
  pos+=46+nameLength+extra+comment;
  if(name.endsWith('/'))continue;
  if(!/^[a-zA-Z0-9_.-]{1,120}\.json$/.test(name)||files[name])
   fail('yandex_zip_unexpected_file');
  if(local+30>buffer.byteLength||u32(local)!==0x04034b50)
   fail('yandex_zip_local_invalid');
  const dataStart=local+30+u16(local+26)+u16(local+28);
  if(dataStart+compressed>buffer.byteLength)
   fail('yandex_zip_data_truncated');
  total+=uncompressed;
  if(total>MAX_UNCOMPRESSED)fail('yandex_zip_decompressed_limit');
  const part=bytes.slice(dataStart,dataStart+compressed);
  let expanded;
  if(method===0)expanded=part;
  else{
   const stream=new Blob([part]).stream().pipeThrough(
    new DecompressionStream('deflate-raw'));
   const reader=stream.getReader(),chunks=[];let length=0;
   for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.length;
    if(length>uncompressed||length>MAX_UNCOMPRESSED){
     await reader.cancel();fail('yandex_zip_decompressed_limit');
    }
    chunks.push(value);
   }
   expanded=new Uint8Array(length);
   let offset=0;
   for(const chunk of chunks){expanded.set(chunk,offset);offset+=chunk.length;}
  }
  if(expanded.byteLength!==uncompressed||
    crc32(expanded)!==checksum)fail('yandex_zip_checksum_mismatch');
  let content;
  try{content=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(expanded));}
  catch{fail('yandex_report_json_invalid');}
  files[name]=content;
 }
 if(!Object.keys(files).length)fail('yandex_zip_empty');
 return files;
}
export function describeYandexReportSheets(files){
 if(!files||typeof files!=='object')fail('yandex_report_missing');
 const sheets=[];
 for(const [name,content] of Object.entries(files)){
  const rows=Array.isArray(content)?content:
   Array.isArray(content?.rows)?content.rows:
   Array.isArray(content?.data)?content.data:null;
  if(rows===null||rows.length>100000)
   fail('yandex_report_sheet_structure_unknown');
  const names=Object.keys(rows[0]||{}).slice(0,100);
  const sumFields=Object.fromEntries(['transactionSum','servicePrice',
   'buyerPaymentAmount','billingPrice',
   'incomeWithoutServices','summaryCommission','sumBillingPriceOfItems',
   'marketplaceDiscountPaymentAmount','refundBuyerPaymentAmount',
   // The official services report uses totalAmount only for placement.json.
   'totalAmount','deliveredPriceSumWithVatAndNoDiscounts',
   'deliveredDiscountSum','deliveredPriceSumWithVatAndDiscounts',
   'returnPriceSumWithVatAndNoDiscounts','returnDiscountSum',
   'returnPriceSumWithVatAndDiscounts','redeemedPrice'].map(field=>{
   let count=0,sumKopecks=0,invalid=0;
   for(const row of rows){
    const value=row?.[field];
    if(value===undefined||value===null||value==='')continue;
    if(typeof value!=='number'||!Number.isFinite(value)||
      !Number.isSafeInteger(Math.round(value*100))){
     invalid++;continue;
    }
    count++;
    sumKopecks+=Math.round(value*100);
   }
   return [field,{present:count,invalid,
    totalKopecks:Number.isSafeInteger(sumKopecks)?sumKopecks:null}];
  }));
  // Realization has separate delivered/returned sheets. Never add
  // deliveredCount from returned.json to the delivered.json total.
  const quantityTotals=Object.fromEntries(
   ['deliveredCount','returnedCount','unredeemedCount'].map(field=>{
    let present=0,invalid=0,total=0;
    for(const row of rows){
     const n=row?.[field];
     if(n===undefined||n===null||n==='')continue;
     if(!Number.isSafeInteger(n)||n<0||
       !Number.isSafeInteger(total+n)){invalid++;continue;}
     present++;total+=n;
    }
    return [field,{present,invalid,total:invalid?null:total}];
   }));
  const realizationKind=/^(delivered|returned)\.json$/i.exec(name)?.[1]||null;
  const realizationMap=new Map();
  const realizationCoverage={recognizedRows:0,unmappedRows:0,
   skippedRows:0,invalidQuantityRows:0};
  if(realizationKind){
   for(const row of rows){
    const sku=row?.yourSku||row?.shopSku;
    if(typeof sku!=='string'||!sku||sku.length>150){
     realizationCoverage.unmappedRows++;continue;
    }
    if(!realizationMap.has(sku)&&realizationMap.size>=250){
     realizationCoverage.skippedRows++;continue;
    }
    realizationCoverage.recognizedRows++;
    const stat=realizationMap.get(sku)||{shopSku:sku,
     offerName:typeof row?.offerName==='string'?
      row.offerName.slice(0,200):'',rows:0,units:0,invalid:0,grossKopecks:0,invalidMoneyRows:0};
    if(!stat.offerName&&typeof row?.offerName==='string')
     stat.offerName=row.offerName.slice(0,200);
    const qty=row?.[realizationKind==='delivered'?'deliveredCount':'returnedCount'];
    stat.rows++;
    if(!Number.isSafeInteger(qty)||qty<0||
       !Number.isSafeInteger(stat.units+qty)){
     stat.invalid++;realizationCoverage.invalidQuantityRows++;
    }else stat.units+=qty;
    const amount=row?.[realizationKind==='delivered'?'deliveredPriceSumWithVatAndNoDiscounts':'returnPriceSumWithVatAndNoDiscounts'];
    const kop=typeof amount==='number'?Math.round(amount*100):null;
    if(!Number.isSafeInteger(kop)||kop<0||!Number.isSafeInteger(stat.grossKopecks+kop))stat.invalidMoneyRows++;
    else stat.grossKopecks+=kop;
    realizationMap.set(sku,stat);
   }
  }
  const types={};
  if(/transaction_date\.json$/i.test(name)){
   for(const row of rows){
    const type=String(row.transactionType||'UNKNOWN').slice(0,120);
    const price=row.transactionSum;
    if(typeof price!=='number'||!Number.isFinite(price))continue;
    const next=(types[type]||0)+Math.round(price*100);
    if(!Number.isSafeInteger(next))fail('yandex_amount_overflow');
    types[type]=next;
   }
  }
  const amountFields=['buyerPaid','servicePrice','fullPrice',
   'paymentAmount','transactionSum','buyerPaymentAmount',
   'merchantPrice','sellPrice','billingPrice',
   'sumBillingPriceOfItems','incomeWithoutServices','summaryCommission',
   'marketplaceDiscountPaymentAmount','refundBuyerPaymentAmount'];
  const toKopecks=v=>{
   if(typeof v!=='number'||!Number.isFinite(v))return null;
   const k=Math.round(v*100);
   return Number.isSafeInteger(k)?k:null;
  };
  // Only fixed, low-cardinality business dimensions. Never publish raw
  // order/customer details, arbitrary user-provided fields, or raw SKU lists.
  const allowedServiceTypes=['serviceName','service','recordType',
    'transactionType','transactionSource','model','placementModel','orderStatus'];
  const dimensions={};
  for(const dimension of allowedServiceTypes){
   const grouped=new Map(),fieldStats={};
   let observed=0,excluded=0;
   for(const row of rows){
    const v=row?.[dimension];
    if(typeof v!=='string'||!v||v.length>120)continue;
    observed++;
    if(!grouped.has(v)&&grouped.size>=40){excluded++;continue;}
    const agg=grouped.get(v)||{rows:0,amounts:{}};
    agg.rows++;
    for(const field of amountFields){
     const k=toKopecks(row?.[field]);
     if(k===null)continue;
     const next=(agg.amounts[field]||0)+k;
     if(!Number.isSafeInteger(next))fail('yandex_amount_overflow');
     agg.amounts[field]=next;
    }
    grouped.set(v,agg);
   }
   if(observed)
    dimensions[dimension]={groups:[...grouped.entries()].map(
      ([value,v])=>({value,rows:v.rows,amounts:v.amounts})),
      observed,excluded,
      note:'A column is summed only within its source report. Cross-field totals are NOT profit.'};
  }
  const shops=new Map();
  for(const row of rows){
   const shop=resolveYandexShop(row);
   if(shop===null)continue;
   const agg=shops.get(shop)||{rows:0,amounts:{}};
   agg.rows++;
   for(const field of amountFields){
    const k=toKopecks(row?.[field]);
    if(k===null)continue;
    const next=(agg.amounts[field]||0)+k;
    if(!Number.isSafeInteger(next))fail('yandex_amount_overflow');
    agg.amounts[field]=next;
   }
   shops.set(shop,agg);
  }
  // SKU inventory enables exact owner-approved cost matching later.
  // Order report transaction rows are not necessarily sold units: NEVER
  // equate count of rows or deliveredOrReturned with finalized sales.
  const skuMap=new Map();
  for(const row of rows){
   const code=row?.shopSku;
   const shop=resolveYandexShop(row);
   if(typeof code!=='string'||!code||code.length>120||
     shop===null)continue;
   const key=shop+':'+code;
   if(!skuMap.has(key)&&skuMap.size>=250)continue;
   const existing=skuMap.get(key)||{partnerId:shop,shopSku:code,
    offerName:typeof row.offerName==='string'?
      row.offerName.slice(0,160):'',
    reportRows:0,statuses:[],quantityRows:0,reportedQuantity:0,
    quantityInvalidRows:0};
   existing.reportRows++;
   // COUNT was removed from the transaction sheet in March 2026.
   // deliveredOrReturned is a mixed delivered/returned quantity, NOT
   // independently certified sold units. Preserve its source label.
   const field=row.count!==undefined?'count':'deliveredOrReturned';
   const quantity=row[field];
   if(quantity!==undefined&&quantity!==null){
     if(!existing.quantitySources)existing.quantitySources=[];
     if(!existing.quantitySources.includes(field))existing.quantitySources.push(field);
   }
   if(quantity!==undefined&&quantity!==null){
     if(Number.isSafeInteger(quantity)&&quantity>=0&&
        Number.isSafeInteger(existing.reportedQuantity+quantity)){
       existing.quantityRows++;
       existing.reportedQuantity+=quantity;
     }else existing.quantityInvalidRows++;
   }
   const status=row.offerStatus||row.orderStatus;
   if(typeof status==='string'&&status.length<=60&&
      !existing.statuses.includes(status)&&existing.statuses.length<8)
     existing.statuses.push(status);
   skuMap.set(key,existing);
  }
  // The orders-and-services margin sheet is order-level. Its canonical
  // net-after-order-services field must not be reduced by the same
  // summaryCommission a second time. Do not call this business net profit.
  const marginSheet=/^services_and_orders_margin\.json$/i.test(name);
  const orderKeys=new Set();let duplicateOrderIds=0,ordersWithIds=0;
  // Owner-protected order-key evidence for matching the actual October
  // delivered cohort to its own revenue, instead of all order statuses.
  // The direct finance endpoint returns aggregate totals, never these IDs.
  const orderIdOf=v=>Number.isSafeInteger(v)&&v>0?String(v):
   typeof v==='string'&&/^\d{1,20}$/.test(v)?v:null;
  const marginOrderLedger=[],deliveryOrderLedger=[],orderCompositionLedger=[];
  const paymentOrderLedger=[],returnOrderLedger=[];
  const dateOnly=v=>typeof v==='string'&&/^(?:\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})$/.test(v.slice(0,10))?v.slice(0,10):null;
  const labelOnly=v=>typeof v==='string'&&v.length<=120?v:null;
  if(name==='transaction_date.json'&&rows.length<=2000){
   for(const row of rows)paymentOrderLedger.push({orderId:orderIdOf(row?.orderId),partnerId:resolveYandexShop(row),transactionId:orderIdOf(row?.transactionId),transactionDate:dateOnly(row?.transactionDate),deliveryDate:dateOnly(row?.orderDeliveryDate),source:labelOnly(row?.transactionSource),type:labelOnly(row?.transactionType),amountKopecks:toKopecks(row?.transactionSum)});
  }
  if(realizationKind==='returned'&&rows.length<=2000){
   for(const row of rows)returnOrderLedger.push({orderId:orderIdOf(row?.orderId),partnerId:resolveYandexShop(row),returnDate:dateOnly(row?.returnWarehouseOrScAcceptDate),deliveryDate:dateOnly(row?.deliveryDate),grossKopecks:toKopecks(row?.returnPriceSumWithVatAndNoDiscounts),buyerKopecks:toKopecks(row?.returnPriceSumWithVatAndDiscounts)});
  }
  // The documented transactions sheet can repeat payment data. Keep every
  // row; downstream must reject ambiguous duplicate item rows, not sum them.
  if(name==='orders_and_offers_transactions.json'&&rows.length<=2000){
   for(const row of rows)orderCompositionLedger.push({
    orderId:orderIdOf(row?.orderId),partnerId:resolveYandexShop(row),
    shopSku:typeof row?.shopSku==='string'?row.shopSku:null,
    units:Number.isSafeInteger(row?.deliveredOrReturned)?row.deliveredOrReturned:null,
    transferred:Number.isSafeInteger(row?.transferredForDelivery)?row.transferredForDelivery:null
   });
  }
  if(marginSheet){
   for(const row of rows){
    if(row?.orderId==null)continue;
    const id=String(row.orderId);
    if(!/^\d{1,20}$/.test(id))continue;
    ordersWithIds++;
    if(orderKeys.has(id))duplicateOrderIds++;
    else orderKeys.add(id);
    if(rows.length<=2000){
     const net=toKopecks(row.incomeWithoutServices);
     const gross=toKopecks(row.sumBillingPriceOfItems);
     marginOrderLedger.push({orderId:orderIdOf(row.orderId),
      incomeKopecks:net,grossKopecks:gross,partnerId:resolveYandexShop(row)});
    }
   }
  }
  if(realizationKind==='delivered'&&rows.length<=2000){
   for(const row of rows){
    const sku=row?.yourSku||row?.shopSku;
    const id=orderIdOf(row?.orderId);
    const quantity=row?.deliveredCount;
    deliveryOrderLedger.push({orderId:id,
     shopSku:typeof sku==='string'?sku:null,
     units:Number.isSafeInteger(quantity)&&quantity>=0?quantity:null,
     deliveryDate:typeof row?.deliveryDate==='string'?
      row.deliveryDate.slice(0,10):null});
   }
  }
  sheets.push({sheet:name,rows:rows.length,fields:names,
   isOrderMarginSource:marginSheet,ordersWithIds,duplicateOrderIds,
   marginOrderLedger,deliveryOrderLedger,orderCompositionLedger,paymentOrderLedger,returnOrderLedger,
   sumFields,quantityTotals,realizationKind,
   realizationSkuSummaries:[...realizationMap.values()],
   realizationSkuCoverage:realizationCoverage,
   transactionTypes:types,dimensions,
   shops:[...shops.entries()].map(([partnerId,v])=>({partnerId,...v})),
   recognizedShopRows:[...shops.values()].reduce((sum,v)=>sum+v.rows,0),
   shopIdentityEvidence:yandexShopIdentityEvidence(rows),
   groupingStatus:shops.size?'verified_campaign_or_shop_name':
     'shop_attribution_unavailable',
   skuCandidates:[...skuMap.values()],
   skuSourceCoverage:skuMap.size,
   skuCompleteness:'Mixed delivery/return quantities are source evidence; sold units and COGS not verified'});
 }
 return {sheets,
  note:'Amounts are raw source-field totals, NOT accounting revenue or net profit. Cross-sheet totals must not be added.'};
}
