import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,unlinkSync,rmdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hashFile,verifySnapshot} from '../../apps/ceh-crm-ru/snapshot-verify.mjs';
test('snapshot integrity, checksum, row count and monetary reconciliation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ceh-snapshot-test-')),path=join(dir,'fixture.sqlite');
 try{
 const db=new DatabaseSync(path);
 db.exec("CREATE TABLE ozon_api_accruals(total_kopecks INTEGER); INSERT INTO ozon_api_accruals VALUES(12345); CREATE TABLE ozon_api_accrual_components(id INTEGER);CREATE TABLE ozon_profit_state(id INTEGER);CREATE TABLE office_order_queue(id INTEGER)");db.close();
 const manifest={kind:'finance',sourceId:'fixture-account',sha256:await hashFile(path),observedAt:new Date().toISOString(),tables:{ozon_api_accruals:1,ozon_api_accrual_components:0,ozon_profit_state:0,office_order_queue:0},ozonTotalKopecks:12345};
 assert.equal((await verifySnapshot({path,manifest,privateRoot:dir})).verified,true);
 await assert.rejects(verifySnapshot({path,manifest:{...manifest,ozonTotalKopecks:1},privateRoot:dir}),/total_mismatch/);
 await assert.rejects(verifySnapshot({path,manifest:{...manifest,sha256:'0'.repeat(64)},privateRoot:dir}),/checksum_mismatch/);
 await assert.rejects(verifySnapshot({path,manifest:{...manifest,tables:{...manifest.tables,ozon_api_accruals:2}},privateRoot:dir}),/row_count_mismatch/);
 }finally{if(existsSync(path))unlinkSync(path);rmdirSync(dir)}
});
