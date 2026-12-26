import test from 'node:test';
import assert from 'node:assert/strict';
import * as orders from '../../web/office/office-orders.mjs';
const complete={coverageDiagnostics:{complete:true},operationalQueueTruncated:false,demand:{complete:true,rows:[]}};
test('sewing count is unknown if source coverage, queue truncation or demand is unverified',()=>{
 assert.equal(typeof orders.verifiedSewingOrderCount,'function');
 for(const data of [null,{}, {...complete,coverageDiagnostics:{complete:false}}, {...complete,operationalQueueTruncated:true}, {...complete,operationalQueueTruncated:undefined}, {...complete,demand:{complete:false,rows:[]}}])
  assert.equal(orders.verifiedSewingOrderCount(data),null);
});
test('valid demand counts distinct sewing orders, not units or unrelated rows',()=>{
 assert.equal(typeof orders.verifiedSewingOrderCount,'function');
 assert.equal(orders.verifiedSewingOrderCount(complete),0);
 const rows=[{category:'sewing',orderKey:'a',quantity:2},{category:'sewing',orderKey:'a',quantity:3},{category:'stock',orderKey:'b',quantity:1},{category:'sewing',orderKey:'c',quantity:1}];
 assert.equal(orders.verifiedSewingOrderCount({...complete,demand:{complete:true,rows}}),2);
 assert.equal(orders.verifiedSewingOrderCount({...complete,demand:{complete:true,rows:[{category:'review',orderKey:'a',quantity:null}]}}),null);
});
