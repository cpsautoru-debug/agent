import assert from 'node:assert/strict';
import {canRenewMissingFile} from '../../functions/api/yandex/finance-reports.js';
const now=Date.now(),old={status:'DONE',created_at:new Date(now-90000000).toISOString()};
assert.equal(canRenewMissingFile(old,{status:'DONE'},now),true);
for(const provider of [{status:'DONE',subStatus:'NO_DATA'},{status:'DONE',file:'https://example.invalid/report'},{status:'PENDING'},{status:'FAILED'}])assert.equal(canRenewMissingFile(old,provider,now),false);
assert.equal(canRenewMissingFile({...old,created_at:new Date(now-1000).toISOString()},{status:'DONE'},now),false);
assert.equal(canRenewMissingFile({...old,status:'PENDING'},{status:'DONE'},now),false);
console.log('Yandex expiry guard: PASS');
