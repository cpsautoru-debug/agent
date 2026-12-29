import {createServer} from 'node:http';
import {readFileSync,realpathSync,mkdirSync,chmodSync,existsSync} from 'node:fs';
import {isAbsolute,dirname,resolve,relative} from 'node:path';
import {initDb} from './sqlite-d1.mjs';
import {createOwner} from './local-auth.mjs';
import {createRuApplication} from './app.mjs';
import {openSnapshots} from './office-mirror.mjs';
// Never use a Cloudflare D1 binding or forwarded request host here.
const required=process.env.CRM_RU_HOST_CONFIRMED==='YES'&&process.env.CRM_RU_DB_PATH&&process.env.CRM_PUBLIC_ORIGIN&&process.env.CRM_SESSION_SECRET;
if(!required)throw Error('Confirm physical RU DB/backups and HTTPS host before running.');
const dbPath=resolve(process.env.CRM_RU_DB_PATH);
if(!isAbsolute(process.env.CRM_RU_DB_PATH)||/(^|[\\/])public_html([\\/]|$)/i.test(dbPath))throw Error('DB must be outside the document root');
mkdirSync(dirname(dbPath),{recursive:true,mode:0o700});
if(/(^|[\\/])public_html([\\/]|$)/i.test(realpathSync(dirname(dbPath)))||existsSync(dbPath)&&/(^|[\\/])public_html([\\/]|$)/i.test(realpathSync(dbPath)))throw Error('DB path resolves into document root');
const db=initDb(dbPath);try{chmodSync(dbPath,0o600)}catch{throw Error('private database permissions unavailable')}
if(process.argv[2]==='provision-owner'){
 // Password passed via stdin from secure local operator, never argv.
 const login=process.argv[3],password=readFileSync(0,'utf8').replace(/[\r\n]+$/,'');createOwner(db,login,password);console.log('Local owner provisioned.');db.close();process.exit(0)
}
const mirror=process.env.CRM_OFFICE_MIRROR==="YES";
const paths=mirror&&process.env.CRM_OFFICE_SNAPSHOT_PATHS?JSON.parse(process.env.CRM_OFFICE_SNAPSHOT_PATHS):{};
let ownerSetup;
try{ownerSetup=JSON.parse(readFileSync(new URL('../../owner-bootstrap.json',import.meta.url),'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
const config={locationConfirmed:true,origin:process.env.CRM_PUBLIC_ORIGIN,secret:process.env.CRM_SESSION_SECRET,ownerSetup,officeMirror:mirror,officeSnapshots:mirror?openSnapshots(paths,process.env.CRM_OFFICE_SNAPSHOT_DIR):{},
 autoskladSecret:process.env.CEH_AUTOSKLAD_WEBHOOK_SECRET,vestaSecret:process.env.CEH_VESTA_WEBHOOK_SECRET,vestaHosts:process.env.CEH_VESTA_HOSTS};
const app=createRuApplication({db,config}),expectedHost=new URL(config.origin).host;
const server=createServer(async(req,res)=>{
 try{
  if(req.headers.host!==expectedHost||!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(403).end();return}
  let body,size=0;const chunks=[];
  if(!['GET','HEAD'].includes(req.method)){
   for await(const chunk of req){size+=chunk.length;if(size>24000){res.writeHead(413,{'Cache-Control':'no-store'}).end();return}chunks.push(chunk)}
   body=Buffer.concat(chunks)
  }
  const request=new Request(config.origin+req.url,{method:req.method,headers:req.headers,...(body?{body}:{})});
  const response=await app(request);
  for(const [key,value] of response.headers){if(key!=='set-cookie')res.setHeader(key,value)}
  const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
  res.statusCode=response.status;
  if(req.method==='HEAD')res.end();else res.end(Buffer.from(await response.arrayBuffer()))
 }catch{if(!res.headersSent)res.writeHead(503,{'Cache-Control':'no-store'});res.end()}
});
// Phusion Passenger recognizes listen(80); standalone reverse proxy can set PORT.
server.listen(Number(process.env.PORT||80));
