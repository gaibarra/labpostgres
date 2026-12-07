#!/usr/bin/env node
// Read-only by default. --apply is reserved for the root activation script.
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
const apply = process.argv.includes('--apply');
if (apply && process.getuid?.() !== 0) throw new Error('La activación requiere permisos de administrador del servidor.');
const options = prefix => ({
  host: process.env[`${prefix}_PGHOST`] || process.env.PGHOST || '127.0.0.1',
  port: process.env[`${prefix}_PGPORT`] || process.env.PGPORT || 5432,
  user: process.env[`${prefix}_PGUSER`] || process.env.PGUSER,
  password: process.env[`${prefix}_PGPASSWORD`] || process.env.PGPASSWORD,
  max: 2,
  options: apply ? '-c lock_timeout=10000 -c statement_timeout=60000' : '-c default_transaction_read_only=on',
});
const master = new Pool({ ...options('MASTER'), database: process.env.MASTER_PGDATABASE || process.env.MASTER_DB || 'lab_master' });
const migration = name => fs.readFileSync(path.resolve(__dirname, '../../sql/tenant_migrations', name), 'utf8').replace(/^BEGIN;\s*/, '').replace(/COMMIT;\s*$/, '');
async function run() {
  const tenants = (await master.query("SELECT id,db_name,db_version FROM tenants WHERE status='active' ORDER BY db_name")).rows;
  if (!tenants.length) throw new Error('No hay laboratorios activos.');
  for (const tenant of tenants) {
    const db = new Pool({ ...options('TENANT'), database: tenant.db_name });
    let client;
    try {
      client = await db.connect();
      if (tenant.db_version < 22) throw new Error('Completa las migraciones anteriores a 023 en ' + tenant.db_name);
      const required = ['users', 'profiles', 'roles_permissions', 'branches', 'lab_configuration', 'quotes'];
      for (const table of required) if (!(await client.query('SELECT to_regclass($1) AS present', [table])).rows[0].present) throw new Error('Falta la tabla ' + table + ' en ' + tenant.db_name);
      if (apply) {
        await client.query('BEGIN');
        await client.query("SELECT pg_advisory_xact_lock(hashtext('administration_migration_024'))");
        await client.query('LOCK TABLE users,profiles,roles_permissions,branches,lab_configuration,quotes,quote_items IN SHARE ROW EXCLUSIVE MODE');
        const fingerprint = async () => (await client.query(`SELECT
          (SELECT md5(COALESCE(string_agg(id::text||email||password_hash,'|' ORDER BY id),'')) FROM users) AS users,
          (SELECT md5(COALESCE(string_agg(role_name||permissions::text,'|' ORDER BY role_name),'')) FROM roles_permissions) AS roles,
          (SELECT md5(COALESCE(string_agg(id::text||COALESCE(name,''),'|' ORDER BY id),'')) FROM branches) AS branches,
          (SELECT md5(COALESCE(string_agg(id::text||COALESCE(lab_info::text,'')||COALESCE(integrations_settings::text,''),'|' ORDER BY id),'')) FROM lab_configuration) AS configuration,
          (SELECT md5(COALESCE(string_agg(id::text||COALESCE(quote_number,'')||COALESCE(total_price::text,''),'|' ORDER BY id),'')) FROM quotes) AS quotes
        `)).rows[0];
        const before = await fingerprint();
        if (tenant.db_version < 23) await client.query(migration('023_commercial_quotes.sql'));
        await client.query(migration('024_administration_control.sql'));
        if (JSON.stringify(before) !== JSON.stringify(await fingerprint())) throw new Error('La verificación de datos históricos falló; se revierte la migración.');
        await client.query('COMMIT');
        await master.query('UPDATE tenants SET db_version=GREATEST(db_version,24) WHERE id=$1', [tenant.id]);
      }
      console.log(JSON.stringify({ database: tenant.db_name, version: apply ? Math.max(24, tenant.db_version) : tenant.db_version, mode: apply ? 'applied' : 'ready' }));
    } catch (error) {
      if (client && apply) await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client?.release(); await db.end(); }
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => master.end());
