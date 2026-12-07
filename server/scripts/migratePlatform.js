#!/usr/bin/env node
const path = require('node:path'),
  fs = require('node:fs');
require('dotenv').config({
  path: path.resolve(__dirname, '../../.env'),
  quiet: true
});
const {
  db,
  transaction
} = require('../platform/db');
const {
  getTenantPool,
  closeAllTenantPools
} = require('../services/tenantResolver');
async function run() {
  if (!process.argv.includes('--apply')) {
    console.log('Revisión: master.sql y tenant.sql se instalan explícitamente con --apply. No se activan contratos ni cobros.');
    return;
  }
  const master = db();
  await transaction(master, c => c.query(fs.readFileSync(path.resolve(__dirname, '../platform/schema/master.sql'), 'utf8')));
  const tenants = (await master.query("SELECT id,slug FROM tenants WHERE status='active'")).rows;
  for (const tenant of tenants) {
    const target = await getTenantPool(tenant.id);
    await transaction(target, c => c.query(fs.readFileSync(path.resolve(__dirname, '../platform/schema/tenant.sql'), 'utf8')));
    // Register only files whose tenant ownership is unambiguous; no guessing by name.
    const dir = process.env.UPLOADS_DIR || path.resolve(__dirname, '../uploads');
    if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(`lab_logo_${tenant.id}_`)) {
        const stat = fs.lstatSync(path.join(dir, name));
        if (stat.isFile()) await target.query('INSERT INTO platform_files(name,size_bytes) VALUES($1,$2) ON CONFLICT DO NOTHING', [name, stat.size]);
      }
    }
    console.log('Política y directorio instalados:', tenant.slug);
  }
  console.log('Migración completa. Hematos exento; contratos anteriores sin activar.');
}
run().catch(e => {
  console.error('Migración detenida:', e.code || e.message);
  process.exitCode = 1;
}).finally(async () => {
  await db().end();
  await closeAllTenantPools();
});
