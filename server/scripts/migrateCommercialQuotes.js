#!/usr/bin/env node
// Applies only migration 023. Defaults to a read-only readiness report.
const fs=require('node:fs');
const path=require('node:path');
const {Pool}=require('pg');
require('dotenv').config({path:path.resolve(__dirname,'../../.env'),quiet:true});
const apply=process.argv.includes('--apply');
const opts=prefix=>({host:process.env[`${prefix}_PGHOST`]||process.env.PGHOST||'127.0.0.1',port:process.env[`${prefix}_PGPORT`]||process.env.PGPORT||5432,user:process.env[`${prefix}_PGUSER`]||process.env.PGUSER,password:process.env[`${prefix}_PGPASSWORD`]||process.env.PGPASSWORD,max:2});
const master=new Pool({...opts('MASTER'),database:process.env.MASTER_PGDATABASE||process.env.MASTER_DB||'lab_master'});
const migration=fs.readFileSync(path.resolve(__dirname,'../../sql/tenant_migrations/023_commercial_quotes.sql'),'utf8').replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,'');
async function run(){
 const tenants=(await master.query("SELECT id,db_name,db_version FROM tenants WHERE status='active' ORDER BY db_name")).rows;
 if(!tenants.length)throw new Error('No hay laboratorios activos para verificar.');
 for(const tenant of tenants){
  const db=new Pool({...opts('TENANT'),database:tenant.db_name});let client;
  try{
   client=await db.connect();
   const tables=await client.query("SELECT to_regclass('quotes') IS NOT NULL AND to_regclass('quote_items') IS NOT NULL AND to_regclass('work_orders') IS NOT NULL AS ready");
   if(!tables.rows[0].ready||tenant.db_version<22)throw new Error(`El laboratorio ${tenant.db_name} necesita completar sus migraciones anteriores a 023.`);
   const before=(await client.query("SELECT count(*)::int AS quotes,COALESCE(sum(total_price),0)::text AS total,md5(COALESCE(string_agg(id::text||COALESCE(quote_number,'')||COALESCE(total_price::text,'')||COALESCE(subtotal::text,'')||COALESCE(descuento::text,''),'|' ORDER BY id),'')) AS digest FROM quotes")).rows[0];
   if(apply){
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('commercial_quotes_migration_023'))");
    // The activation script stops the API first; lock also excludes other writers.
    await client.query('LOCK TABLE quotes,quote_items IN SHARE ROW EXCLUSIVE MODE');
    const baseline=(await client.query("SELECT md5(COALESCE(string_agg(id::text||COALESCE(quote_number,'')||COALESCE(total_price::text,'')||COALESCE(subtotal::text,'')||COALESCE(descuento::text,''),'|' ORDER BY id),'')) AS digest FROM quotes")).rows[0];
    await client.query(migration);
    const after=(await client.query("SELECT md5(COALESCE(string_agg(id::text||COALESCE(quote_number,'')||COALESCE(total_price::text,'')||COALESCE(subtotal::text,'')||COALESCE(descuento::text,''),'|' ORDER BY id),'')) AS digest FROM quotes")).rows[0];
    if(after.digest!==baseline.digest)throw new Error('Cambió un folio o importe histórico. Se revierte la migración.');
    await client.query('COMMIT');
    await master.query('UPDATE tenants SET db_version=GREATEST(db_version,23) WHERE id=$1',[tenant.id]);
   }
   console.log(JSON.stringify({database:tenant.db_name,quotes:before.quotes,historicalAmountsPreserved:apply?true:undefined,mode:apply?'applied':'ready',version:apply?Math.max(23,tenant.db_version):tenant.db_version}));
  }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client?.release();await db.end();}
 }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>master.end());
