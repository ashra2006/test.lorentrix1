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
const configuredUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const connectionString = configuredUrl || process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_PRISMA_URL;
if (connectionString) {
 const { default: pg } = await import('pg');
 pg.types.setTypeParser(20, Number);
 let connectionOptions = { connectionString };
 if (!configuredUrl) {
  const url = new URL(connectionString);
  if (url.hostname.endsWith('.supabase.com') || url.hostname.endsWith('.supabase.co')) {
   // Supabase's published PostgreSQL CA (prod-ca-2021.crt).
   const ca = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;
   // Pass provider credentials and verified TLS separately from URL settings.
   connectionOptions = {
    host: url.hostname,
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)) || 'postgres',
    ssl: { ca, rejectUnauthorized: true },
   };
  }
 }
 const pool = new pg.Pool({ ...connectionOptions, max: 3, connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000, allowExitOnIdle: true });
 const client = await pool.connect().catch(error => {
  console.error('PostgreSQL connection failed', { code: error.code, providerCa: Boolean(connectionOptions.ssl?.ca) });
  throw error;
 });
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
