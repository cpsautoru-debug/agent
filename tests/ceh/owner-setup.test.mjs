import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {initDb} from '../../apps/ceh-crm-ru/sqlite-d1.mjs';
import {createRuApplication} from '../../apps/ceh-crm-ru/app.mjs';
const origin='https://crm.example.invalid',base={origin,secret:'f'.repeat(64),locationConfirmed:true};
function request(path,payload,from=origin){return new Request(origin+path,payload?{method:'POST',headers:{Origin:from,'Content-Type':'application/json','X-Ceh-Action':'save'},body:JSON.stringify(payload)}:undefined)}
test('unconfigured and expired setup unavailable, no account created',async()=>{
 const db=initDb(':memory:');
 const disabled=createRuApplication({db,config:base});
 assert.equal((await disabled(request('/owner-setup.html'))).status,404);
 const token=randomBytes(32).toString('base64url');
 const expired=createRuApplication({db,config:{...base,ownerSetup:{hash:createHash('sha256').update(token).digest('hex'),expires:Date.now()-1000}}});
 assert.equal((await expired(request('/owner-setup.html'))).status,404);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ceh_local_accounts').get().n,0);
 db.close();
});
test('one-time owner chooses own credentials, rejects cross-origin and invalid token, authenticates after creation',async()=>{
 const db=initDb(':memory:');const token=randomBytes(32).toString('base64url');
 const config={...base,officeMirror:true,ownerSetup:{hash:createHash('sha256').update(token).digest('hex'),expires:Date.now()+120000}};
 const app=createRuApplication({db,config});
 assert.equal((await app(request('/owner-setup.html'))).status,200);
 const body={token,login:'owner-fixture',password:'synthetic-owner-password-strong'};
 assert.equal((await app(request('/api/ceh/owner-setup',body,'https://evil.invalid'))).status,403);
 assert.equal((await app(request('/api/ceh/owner-setup',{...body,token:randomBytes(32).toString('base64url')}))).status,403);
 assert.equal((await app(request('/api/ceh/owner-setup',{...body,password:'short'}))).status,400);
 assert.equal((await app(request('/api/ceh/owner-setup',body))).status,201);
 assert.equal((await app(request('/api/ceh/owner-setup',{...body,login:'second-owner'}))).status,404);
 assert.equal((await app(request('/owner-setup.html'))).status,404);
 const login=await app(request('/api/ceh/local-login',{login:body.login,password:body.password}));
 assert.equal(login.status,200);assert.ok(login.headers.getSetCookie().some(x=>x.startsWith('__Host-office_session=')));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ceh_local_accounts').get().n,1);
 db.close();
});
