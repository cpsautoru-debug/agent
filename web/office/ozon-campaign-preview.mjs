export function attachCampaignPreview({documentRef=document,fetcher=fetch}={}){
 const button=documentRef.getElementById('ozonCampaignPreviewButton'),status=documentRef.getElementById('ozonCampaignPreviewStatus'),monthInput=documentRef.getElementById('profitMonth'),output=documentRef.getElementById('ozonCampaignPreviewRows');
 if(!button||!status||!monthInput||!output)return false;
 button.addEventListener('click',async()=>{
  if(button.disabled)return;
  const month=monthInput.value;
  button.disabled=true;status.textContent='Получаем список кампаний…';output.textContent='';
  try{
   const r=await fetcher('/api/ozon/ads-campaigns?month='+encodeURIComponent(month),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(45000)});
   const d=await r.json();if(monthInput.value!==month){status.textContent='Период изменён. Запросите данные заново.';return}
   if(!r.ok){status.textContent='Запрос не выполнен: '+(typeof d.code==='string'&&/^\w{1,100}$/.test(d.code)?d.code:'unknown_error');return}
   if(d.code!=='ozon_campaign_preview'||d.month!==month||!Array.isArray(d.campaigns)||d.readOnly!==true||d.coverageVerified!==false||d.skuTotalsVerified!==false)throw Error('schema');
   status.textContent='Получено кампаний: '+d.campaigns.length+'. CPC: '+d.cpc.status+'; строк: '+(d.cpc.recordCount??'Н/Д')+'. Поля: '+d.cpc.fieldNames.join(', ')+'. Полнота периода и расходы по SKU пока не подтверждены.';
   output.textContent=d.campaigns.map(c=>[c.id,c.title,c.state,c.advObjectType].filter(Boolean).join(' · ')).join('\n');
  }catch{status.textContent='Не удалось получить проверенный список кампаний.'}finally{button.disabled=false}
 });
 return true;
}
if(typeof document!=='undefined')attachCampaignPreview();
