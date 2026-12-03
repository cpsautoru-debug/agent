import test from 'node:test';
import assert from 'node:assert/strict';
import {createSession} from '../../functions/api/auth/session.js';
import {createCampaignHandler} from '../../functions/api/ozon/ads-campaigns.js';
import {attachCampaignPreview} from '../../web/office/ozon-campaign-preview.mjs';
import {readFile} from 'node:fs/promises';
const secret='test-only',token='a'.repeat(40),month='2026-11';
const preview={code:'ozon_campaign_preview',month,dateFrom:'2026-11-01',dateTo:'2026-11-30',readOnly:true,changedRecords:0,campaigns:[{id:'123',title:'Test',state:'ACTIVE',advObjectType:'SKU'}],coverageVerified:false,cpc:{status:'schema_preview',recordCount:1,fieldNames:['sku']},skuTotalsVerified:false};
async function invoke({session=true,owner=true,dbError=false,data=preview,query='month='+month,method='GET'}={}){
 let calls=0;
 const env={OFFICE_SESSION_SECRET:secret,OFFICE_ALLOWED_EMAIL:'owner@example.test',ADS_READ_TOKEN:token,OZON_FINANCE_DB:{prepare(){return {bind(){return {async first(){if(dbError)throw Error('D1');return {allowed:owner?1:0}}}}}}},OZON_ADS_WORKER:{async campaignPreview(m,t){calls++;assert.equal(m,month);assert.equal(t,token);return {status:200,body:data}}}};
 const cookie=session?(await createSession('owner',secret)).split(';')[0]:'';
 const response=await createCampaignHandler({now:()=>Date.UTC(2026,11,3)})({request:new Request('https://office.example.test/api/ozon/ads-campaigns?'+query,{method,headers:{cookie}}),env});
 return {status:response.status,body:await response.json(),calls};
}
test('owner receives campaign evidence independently of finance',async()=>{const r=await invoke();assert.equal(r.status,200);assert.equal(r.calls,1);assert.deepEqual(r.body,preview)});
test('owner protection fails closed',async()=>{for(const [opts,status] of [[{session:false},401],[{owner:false},403],[{dbError:true},503]]){const r=await invoke(opts);assert.equal(r.status,status);assert.equal(r.calls,0)}});
test('reject open months, extra parameters and writes',async()=>{for(const [opts,status] of [[{query:'month=2026-12'},400],[{query:'month=2026-11&url=x'},400],[{method:'POST'},405]]){const r=await invoke(opts);assert.equal(r.status,status);assert.equal(r.calls,0)}});
test('reject inconsistent month, duplicate campaign IDs and false verification',async()=>{for(const data of [{...preview,dateTo:'2026-11-29'},{...preview,campaigns:[...preview.campaigns,...preview.campaigns]},{...preview,skuTotalsVerified:true}])assert.equal((await invoke({data})).status,503)});
test('UI button renders actual list and unknown CPC amounts',async()=>{const button={disabled:false,addEventListener(_,fn){this.click=fn}},status={textContent:''},output={textContent:''},input={value:month};const documentRef={getElementById(id){return {ozonCampaignPreviewButton:button,ozonCampaignPreviewStatus:status,profitMonth:input,ozonCampaignPreviewRows:output}[id]}};assert.equal(attachCampaignPreview({documentRef,fetcher:async()=>new Response(JSON.stringify(preview))}),true);await button.click();assert.match(output.textContent,/123/);assert.match(status.textContent,/не подтверждены/);assert.equal(button.disabled,false)});
const source=(await readFile(new URL('../../workers/ozon-ads-staging.js',import.meta.url),'utf8')).replace("import { WorkerEntrypoint } from 'cloudflare:workers';","class WorkerEntrypoint {}");
const {readOzonCampaigns,OzonAdsInternal}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('Worker fetches campaigns and CPC using closed dates, no campaign mutations',async()=>{const requests=[];const fetcher=async(url,init)=>{requests.push([String(url),init.method]);return new Response(JSON.stringify(requests.length===1?{access_token:'mock'}:requests.length===2?{list:[{id:'123',title:'Test',state:'ACTIVE',advObjectType:'SKU'}]}:{rows:[{sku:'123'}]}),{headers:{'content-type':'application/json'}})};const r=await readOzonCampaigns(month,{OZON_PERFORMANCE_CLIENT_ID:'test',OZON_PERFORMANCE_CLIENT_SECRET:'test'},fetcher);assert.deepEqual(r.body,preview);assert.deepEqual(requests.map(x=>x[1]),['POST','GET','GET']);assert.match(requests[2][0],/dateFrom=2026-11-01&dateTo=2026-11-30/)});
test('Worker RPC rejects wrong bridge secret',async()=>{const w=new OzonAdsInternal();w.env={ADS_READ_TOKEN:token};assert.equal((await w.campaignPreview(month,'wrong')).status,401)});
