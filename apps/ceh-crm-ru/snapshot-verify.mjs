import {DatabaseSync} from 'node:sqlite';
import {createReadStream,existsSync,realpathSync,statSync,copyFileSync,chmodSync,constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname,basename,isAbsolute} from 'node:path';
const required={
 finance:['ozon_api_accruals','ozon_api_accrual_components','ozon_profit_state','office_order_queue'],
 wb:['wb_finance_api_reports','wb_finance_api_rows','wb_profit_unit_costs'],
 content:['content_posts','content_events','content_runtime_status'],
 production:['ms_production_auto_runtime','ms_production_auto_tasks']
};
export async function hashFile(path){const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex')}
const int=n=>Number.isSafeInteger(n)&&n>=0;
export async function verifySnapshot({path,manifest,privateRoot}){
 if(!manifest||!Object.hasOwn(required,manifest.kind)||!isAbsolute(path)||!isAbsolute(privateRoot)||!existsSync(path)||!existsSync(privateRoot))throw Error('invalid_arguments');
 const p=realpathSync(path),root=realpathSync(privateRoot);
 if(dirname(p)!==root||/(^|[\\/])public_html([\\/]|$)/i.test(root)||!/^[-a-z0-9_.]+\.sqlite$/i.test(basename(p)))throw Error('snapshot_not_private');
 if(!/^[a-f0-9]{64}$/.test(manifest.sha256||'')||!/^[-a-z0-9_]{3,120}$/i.test(manifest.sourceId||'')||!Number.isFinite(Date.parse(manifest.observedAt||''))||Date.parse(manifest.observedAt)>Date.now()+60000)throw Error('manifest_invalid');
 for(const k of required[manifest.kind])if(!int(manifest.tables?.[k]))throw Error('expected_count_missing');
 // Transfer must be a closed SQLite file with no uncheckpointed WAL sidecar.
 if(existsSync(p+'-wal')||existsSync(p+'-journal'))throw Error('uncheckpointed_snapshot');
 if(await hashFile(p)!==manifest.sha256)throw Error('snapshot_checksum_mismatch');
 const db=new DatabaseSync(p,{readOnly:true});
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;');
  const integrity=db.prepare('PRAGMA integrity_check(1)').get();
  if(Object.values(integrity||{})[0]!=='ok')throw Error('integrity_failed');
  for(const [table,n] of Object.entries(manifest.tables)){
   if(!/^[a-z][a-z0-9_]*$/i.test(table)||!int(n))throw Error('manifest_count_invalid');
   const exists=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table);
   if(!exists)throw Error('missing_table:'+table);
   const count=db.prepare('SELECT COUNT(*) AS n FROM "'+table+'"').get().n;
   if(count!==n)throw Error('row_count_mismatch:'+table);
  }
  if(manifest.kind==='finance'){
    const n=db.prepare('SELECT COALESCE(SUM(total_kopecks),0) AS n FROM ozon_api_accruals').get().n;
    if(!Number.isSafeInteger(manifest.ozonTotalKopecks)||n!==manifest.ozonTotalKopecks)throw Error('ozon_total_mismatch');
  }
  return {kind:manifest.kind,sourceId:manifest.sourceId,observedAt:manifest.observedAt,tableCount:Object.keys(manifest.tables).length,bytes:statSync(p).size,verified:true};
 }finally{db.close()}
}
