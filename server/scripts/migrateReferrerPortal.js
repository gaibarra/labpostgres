#!/usr/bin/env node
const fs=require('node:fs');
const path=require('node:path');
const {Pool}=require('pg');
require('dotenv').config({path:path.resolve(__dirname,'../../.env'),quiet:true});
const apply=process.argv.includes('--apply');
if(apply&&process.getuid?.()!==0)throw new Error('La activación requiere permisos de administrador del servidor.');
const options=prefix=>({host:process.env[`${prefix}_PGHOST`]||process.env.PGHOST||'127.0.0.1',port:process.env[`${prefix}_PGPORT`]||process.env.PGPORT||5432,user:process.env[`${prefix}_PGUSER`]||process.env.PGUSER,password:process.env[`${prefix}_PGPASSWORD`]||process.env.PGPASSWORD,max:2,options:apply?'-c lock_timeout=10000 -c statement_timeout=120000':'-c default_transaction_read_only=on'});
const master=new Pool({...options('MASTER'),database:process.env.MASTER_PGDATABASE||process.env.MASTER_DB||'lab_master'});
async function run(){
 const tenants=process.env.MULTI_TENANT==='1'?(await master.query("SELECT id,db_name,db_version FROM tenants WHERE status='active' ORDER BY db_name")).rows:[{db_name:process.env.PGDATABASE,db_version:26}];
 if(!tenants.length||!tenants[0].db_name)throw new Error('No hay laboratorios configurados.');
 for(const tenant of tenants){const db=new Pool({...options('TENANT'),database:tenant.db_name});let client;
  try{client=await db.connect();if(tenant.db_version<26)throw new Error('Completa primero las migraciones anteriores a 027.');
   for(const table of ['work_orders','patients','referring_entities','lab_configuration'])if(!(await client.query('SELECT to_regclass($1) AS present',[table])).rows[0].present)throw new Error('Falta la tabla '+table);
   if(apply){await client.query('BEGIN');await client.query("SELECT pg_advisory_xact_lock(hashtext('referrer_portal_027'))");await client.query(fs.readFileSync(path.resolve(__dirname,'../../sql/tenant_migrations/027_referrer_portal.sql'),'utf8'));await client.query('COMMIT');if(tenant.id)await master.query('UPDATE tenants SET db_version=GREATEST(db_version,27) WHERE id=$1',[tenant.id]);}
   console.log(JSON.stringify({database:tenant.db_name,mode:apply?'applied':'ready',portalTablePresent:!!(await client.query("SELECT to_regclass('referrer_portal_accounts') AS present")).rows[0].present}));
  }catch(e){if(client&&apply)await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client?.release();await db.end();}
 }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>master.end());
