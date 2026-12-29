import {registerHooks} from 'node:module';
const finance=new URL('../../workers/ozon-finance-sync.js',import.meta.url).href;
const ads=new URL('../../workers/ozon-ads-staging.js',import.meta.url).href;
// Runtime-only replacement for Cloudflare's simple RPC base class. No handler code or
// external provider request is changed. Only these two already-reviewed modules are allowed.
export async function createReadOnlyLocalRpc(env){
 const source='export class WorkerEntrypoint { constructor({env,ctx}={}) { this.env=env; this.ctx=ctx; } }';
 const url='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
 const hooks=registerHooks({resolve(specifier,context,next){
   if(specifier==='cloudflare:workers'&&[finance,ads].includes(context.parentURL))return {url,shortCircuit:true};
   return next(specifier,context);
 }});
 let Finance,Ads;
 try{({default:Finance}=await import(finance));({OzonAdsInternal:Ads}=await import(ads));}finally{hooks.deregister()}
 const ctx=Object.freeze({waitUntil(){throw Error('background_work_disabled_in_mirror')}});
 const f=new Finance({env,ctx}),a=new Ads({env,ctx});
 // No mutation or sync method can be invoked via this binding. Legacy profit GET
 // checks for the write method's existence, so expose an explicit rejecting stub.
 return Object.freeze({
  finance:Object.freeze({getFinanceDashboard:f.getFinanceDashboard.bind(f),getAccrualDailyTotals:f.getAccrualDailyTotals.bind(f),
   getProfitDocument:f.getProfitDocument.bind(f),getProfitData:f.getProfitData.bind(f),getMonthlyApiContribution:f.getMonthlyApiContribution.bind(f),
   getPostingSaleSkuRows:f.getPostingSaleSkuRows.bind(f),confirmProfitDocument(){throw Error('mirror_read_only')}}),
  ads:Object.freeze({marketingSummary:a.marketingSummary.bind(a),campaignPreview:a.campaignPreview.bind(a),expensePreview:a.expensePreview.bind(a)})
 });
}
