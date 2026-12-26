import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const src=readFileSync(new URL('../../workers/ozon-finance-sync.js',import.meta.url),'utf8');
const method=src.slice(src.indexOf('async getMonthlyApiContribution(month)'),src.indexOf('const coverage=await',src.indexOf('async getMonthlyApiContribution(month)')));
const match=method.match(/const result=await db\.prepare\(\`([\s\S]+?)\`\)\.bind\(([^)]*)\)\.all\(\);/);
assert.ok(match,'monthly query and bound parameters must be traceable');
const query=match[1],args=match[2].split(',').map(x=>x.trim()).map(x=>{assert.equal(x,'month');return '2026-11'});
const db=new DatabaseSync(':memory:');
for(const name of ['0001_ozon_finance_api_sync.sql','20261201_ozon_posting_product_evidence.sql']){
 db.exec(readFileSync(new URL('../../migrations/'+name,import.meta.url),'utf8'));
}
const accrual=db.prepare('INSERT INTO ozon_api_accruals(accrual_id,operation_date,period,accrued_category,total_kopecks,currency) VALUES(?,?,?,?,?,?)');
const component=db.prepare('INSERT INTO ozon_api_accrual_components(component_id,accrual_id,sku,type_id,amount_kopecks) VALUES(?,?,?,?,?)');
for(let i=0;i<2000;i++){
 const month=i<947?'2026-11':'2026-12';
 accrual.run(String(i),month+'-01',month,'OTHER',i,'RUB');
 for(let j=0;j<i%8;j++)component.run(i+':'+j,String(i),String(i%37+1),j%3+1,(j%2?-1:1)*(i+j));
}
const baseline= `SELECT a.accrual_id,a.operation_date,a.unit_number,a.total_kopecks,a.accrued_category,e.products_json,
 COALESCE((SELECT SUM(c.amount_kopecks) FROM ozon_api_accrual_components c WHERE c.accrual_id=a.accrual_id),0) AS fees
 FROM ozon_api_accruals a LEFT JOIN ozon_api_posting_product_evidence e USING(accrual_id)
 WHERE a.period=? AND a.source='ozon_seller_api'`;
const sorted=rows=>rows.sort((a,b)=>a.accrual_id.localeCompare(b.accrual_id));
test('monthly fees are identical including missing, positive and negative components and other-month exclusion',()=>{
 const expected=sorted(db.prepare(baseline).all('2026-11'));
 const actual=sorted(db.prepare(query).all(...args));
 assert.equal(actual.length,947);assert.deepEqual(actual,expected);
 assert.ok(actual.some(x=>x.fees===0));assert.ok(actual.some(x=>x.fees<0));assert.ok(actual.some(x=>x.fees>0));
});
test('monthly fees query avoids repeated full scans without requiring a live schema migration',()=>{
 const plan=db.prepare('EXPLAIN QUERY PLAN '+query).all(...args).map(x=>x.detail);
 assert.ok(!plan.some(x=>x.includes('CORRELATED SCALAR SUBQUERY')),plan.join(' | '));
 assert.equal(plan.filter(x=>/^SCAN c\b/.test(x)).length,1,plan.join(' | '));
});
