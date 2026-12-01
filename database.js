import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
let databasePromise;
export function getDatabase() {
 if (!databasePromise) databasePromise=createDatabase().catch(error=>{databasePromise=undefined;throw error});
 return databasePromise;
}
async function createDatabase() {
const context = new AsyncLocalStorage();
let DB;
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL
  || process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL_NON_POOLING;
if (connectionString) {
 const { default: pg } = await import('pg');
 pg.types.setTypeParser(20, Number);
 const pool = new pg.Pool({ connectionString, max: 3, connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000, allowExitOnIdle: true });
 const client = await pool.connect();
 try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(711152)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_versions(name TEXT PRIMARY KEY)');
  for (const file of fs.readdirSync(new URL('./drizzle/', import.meta.url)).filter(f=>f.endsWith('.sql')).sort()) {
   if ((await client.query('SELECT name FROM schema_versions WHERE name=$1',[file])).rowCount) continue;
   const migration=fs.readFileSync(new URL('./drizzle/'+file, import.meta.url),'utf8').replace(/\bINTEGER\b/g,'BIGINT');
   await client.query(migration);
   await client.query('INSERT INTO schema_versions VALUES($1)',[file]);
  }
  await client.query('COMMIT');
 } catch (error) { await client.query('ROLLBACK'); throw error; }
 finally { client.release(); }
 function prepare(query) {
  let sql=query;
  const ignore=sql.startsWith('INSERT OR IGNORE');
  sql=sql.replace('INSERT OR IGNORE','INSERT');
  if(ignore) sql+=' ON CONFLICT DO NOTHING';
  sql=sql.replace('json_set(answers,?,?)',"jsonb_set(answers::jsonb,ARRAY[?]::text[],to_jsonb(?::integer),true)::text");
  let index=0;
  sql=sql.replace(/\?/g,()=>'$'+(++index));
  return {args:[],bind(...args){this.args=args.map(a=>typeof a==='string'&&/^\$\."\d+"$/.test(a)?a.slice(3,-1):a);return this;},
   async execute(){return (context.getStore()||pool).query(sql,this.args)},
   async first(){return (await this.execute()).rows[0]},
   async all(){return {results:(await this.execute()).rows}},
   async run(){return this.execute()}
  };
 }
 DB={prepare,async batch(statements){
  const client=await pool.connect();
  try {
   await client.query('BEGIN');
   // Serialize short state transitions so concurrent warning counts agree.
   await client.query('SELECT pg_advisory_xact_lock(711153)');
   const results=await context.run(client,async()=>{const rows=[];for(const statement of statements)rows.push(await statement.run());return rows});
   await client.query('COMMIT');return results;
  } catch(error){await client.query('ROLLBACK');throw error}
  finally{client.release()}
 }};
} else {
 if(process.env.REPLIT_DEPLOYMENT || process.env.VERCEL)throw Error('Configure DATABASE_URL before publishing. A persistent PostgreSQL database is required.');
 const {DatabaseSync}=await import('node:sqlite');
 fs.mkdirSync('.data',{recursive:true});
 const sql=new DatabaseSync('.data/training.sqlite');
 sql.exec('CREATE TABLE IF NOT EXISTS schema_versions(name TEXT PRIMARY KEY)');
 for(const file of fs.readdirSync(new URL('./drizzle/', import.meta.url)).filter(f=>f.endsWith('.sql')).sort()){
  if(sql.prepare('SELECT name FROM schema_versions WHERE name=?').get(file))continue;
  sql.exec('BEGIN');try{sql.exec(fs.readFileSync(new URL('./drizzle/'+file, import.meta.url),'utf8'));sql.prepare('INSERT INTO schema_versions VALUES(?)').run(file);sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}
 }
 DB={prepare(query){return {args:[],bind(...args){this.args=args;return this},async first(){return sql.prepare(query).get(...this.args)},async all(){return {results:sql.prepare(query).all(...this.args)}},run(){return sql.prepare(query).run(...this.args)}}},async batch(statements){
  // Execute all synchronous SQLite statements before yielding to another request.
  sql.exec('BEGIN');try{const result=statements.map(s=>s.run());sql.exec('COMMIT');return Promise.all(result)}catch(e){sql.exec('ROLLBACK');throw e}
 }};
}

return DB;
}
