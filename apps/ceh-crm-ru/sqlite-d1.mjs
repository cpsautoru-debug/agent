import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export function sqliteD1(sqlite){
 return {
  cehLocalSqlite:true,
  prepare(sql){
   const stmt=sqlite.prepare(sql);let args=[];
   return {
    bind(...a){args=a;return this},
    async first(column){const row=stmt.get(...args);return column?row?.[column]??null:row??null},
    async all(){return {results:stmt.all(...args),success:true}},
    async run(){return {meta:stmt.run(...args),success:true}},
    _execute(){return /^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)?{results:stmt.all(...args),success:true}:{meta:stmt.run(...args),success:true}}
   }
  },
  async batch(stmts){
   sqlite.exec('BEGIN IMMEDIATE');
   try{const result=stmts.map(s=>s._execute());sqlite.exec('COMMIT');return result}
   catch(err){sqlite.exec('ROLLBACK');throw err}
  }
 }
}
export function initDb(path,root=new URL('../../',import.meta.url)){
 const db=new DatabaseSync(path);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 if(path!==':memory:')db.exec('PRAGMA journal_mode=WAL;');
 db.exec(`CREATE TABLE IF NOT EXISTS office_authorized_users(google_sub TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS ceh_local_accounts(login TEXT PRIMARY KEY,sub TEXT UNIQUE NOT NULL,role TEXT NOT NULL CHECK(role IN ('owner','manager')), salt TEXT NOT NULL,digest TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,failures INTEGER NOT NULL DEFAULT 0,locked_until INTEGER NOT NULL DEFAULT 0);
 CREATE UNIQUE INDEX IF NOT EXISTS ceh_one_local_owner ON ceh_local_accounts(role) WHERE role='owner';
 CREATE TABLE IF NOT EXISTS ceh_local_login_rate(id INTEGER PRIMARY KEY CHECK(id=1),slot INTEGER NOT NULL,n INTEGER NOT NULL);`);
 db.exec(readFileSync(new URL('migrations/office/0002_crm_direct_sales.sql',root),'utf8'));
 try{db.exec(readFileSync(new URL('migrations/office/0003_workspace_records.sql',root),'utf8'))}catch(err){if(err.code!=='ENOENT')throw err}
 return db
}
