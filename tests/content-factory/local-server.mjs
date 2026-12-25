// Test fixture only: localhost, synthetic content, in-memory DB, no network adapters.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, existsSync, statSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {createContentApi} from '../../functions/api/content-factory/index.js';
const db=new DatabaseSync(':memory:'); db.exec(readFileSync(new URL('../../migrations/content/001_content_factory.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../../migrations/content/002_content_ai.sql',import.meta.url),'utf8'));
const binding={prepare(sql){let args=[];return {bind(...p){args=p;return this},async first(){return db.prepare(sql).get(...args)??null},async all(){return {results:db.prepare(sql).all(...args)}},async run(){return {meta:db.prepare(sql).run(...args)}}}}};
const port=Number(process.env.TEST_PORT||18765),origin='http://127.0.0.1:'+port;
const testEnv={CONTENT_FACTORY_DB:binding,CONTENT_OFFICE_ORIGIN:origin,CONTENT_AI_ENABLED:'yes',CONTENT_AI:{run:async()=>({response:{title:'Тестовый ИИ заголовок',text:'Это вымышленный текст для проверки генерации.'}})}};
const api=createContentApi({authorize:async()=>200});
const root=resolve('web/office');const mime={'.html':'text/html;charset=utf-8','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{const u=new URL(req.url,origin);
 if(u.pathname.startsWith('/api/')){
   const headers=new Headers();for(const [k,v]of Object.entries(req.headers))if(typeof v==='string')headers.set(k,v);
   if(u.pathname==='/api/content-factory/'||u.pathname==='/api/content-factory'){
     const parts=[];for await(const p of req)parts.push(p);
     const response=await api({request:new Request(u,{method:req.method,headers,body:req.method==='POST'?Buffer.concat(parts):undefined}),env:testEnv});
     res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return
   }
   // All other endpoints disabled; only content API can mutate.
   res.writeHead(401,{'Content-Type':'application/json'});res.end('{"authenticated":false}');return
 }
 const path=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
 if(!path.startsWith(root+'/')||!existsSync(path)||!statSync(path).isFile()){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});res.end(readFileSync(path));
 }catch{res.writeHead(500);res.end('fixture-error')}
});
server.listen(port,'127.0.0.1',()=>console.log('FIXTURE_READY '+origin));
