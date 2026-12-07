const {
  Pool
} = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const {
  transaction,
  fail,
  audit
} = require('./db');
const {
  loadMasterCatalog,
  copyCatalog,
  tenantConnectionOptions
} = require('../services/tenantCatalog');
const {
  seedDirectory
} = require('./directory');
const schema = () => fs.readFileSync(path.join(__dirname, 'schema/tenant.sql'), 'utf8');
const quote = s => '"' + s.replace(/"/g, '""') + '"';
async function provisionTenant(master, request, {
  allowLegacyCredentials = false
} = {}) {
  const {
    id: provisionId,
    slug,
    city_id: cityId,
    admin_email: email
  } = request;
  if (!/^[a-z][a-z0-9_]{2,40}$/.test(slug)) throw fail(400, 'Identificador inválido.', 'SLUG_INVALID');
  const name = `lab_${slug}`;
  const existing = (await master.query('SELECT id,db_name FROM tenants WHERE slug=$1 OR db_name=$2', [slug, name])).rows[0];
  if (existing) {
    if (request.tenant_id === existing.id) return {
      tenant_id: existing.id
    };
    throw fail(409, 'Laboratorio ya registrado.', 'TENANT_EXISTS');
  }
  const snapshot = await loadMasterCatalog(master);
  const runtime = tenantConnectionOptions(name);
  if (!process.env.PROVISION_PGUSER && !allowLegacyCredentials) throw fail(503, 'Configura el rol exclusivo de aprovisionamiento.', 'PROVISION_ROLE_MISSING');
  const admin = new Pool({
    ...runtime,
    database: 'postgres',
    user: process.env.PROVISION_PGUSER || runtime.user,
    password: process.env.PROVISION_PGPASSWORD || runtime.password,
    max: 1
  });
  try {
    const found = (await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount;
    if (!found) {
      await master.query("UPDATE platform_provisions SET state='creating' WHERE id=$1", [provisionId]);
      await admin.query(`CREATE DATABASE ${quote(name)} OWNER ${quote(runtime.user)}`);
    }
    // An unmarked pre-existing database is never adopted, overwritten or deleted.
    const dest = new Pool(runtime);
    try {
      const marker = (await dest.query("SELECT to_regclass('platform_bootstrap_state') AS table_name")).rows[0].table_name;
      if (found && !marker) throw fail(409, 'Base existente sin propiedad verificable. Revisión manual requerida.', 'PROVISION_DATABASE_REVIEW');
      await dest.query('CREATE TABLE IF NOT EXISTS platform_bootstrap_state(id boolean PRIMARY KEY DEFAULT true,provision_id uuid NOT NULL,steps jsonb NOT NULL DEFAULT \'{}\')');
      await dest.query('INSERT INTO platform_bootstrap_state(id,provision_id) VALUES(true,$1) ON CONFLICT DO NOTHING', [provisionId]);
      let state = (await dest.query('SELECT * FROM platform_bootstrap_state WHERE id')).rows[0];
      if (state.provision_id !== provisionId) throw fail(409, 'La base pertenece a otro trabajo.', 'PROVISION_DATABASE_REVIEW');
      let version = 0;
      for (const dir of [path.resolve(__dirname, '../scripts/migrations'), path.resolve(__dirname, '../../sql/tenant_migrations')]) for (const file of fs.readdirSync(dir).filter(f => /^\d+.*\.sql$/.test(f)).sort()) {
        const step = `${path.basename(dir)}:${file}`;
        if (path.basename(dir) === 'tenant_migrations') version = Math.max(version, Number(file.slice(0, 3)));
        if (!state.steps[step]) await transaction(dest, async c => {
          await c.query(fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\s*(BEGIN|COMMIT);\s*$/gm, ''));
          await c.query('UPDATE platform_bootstrap_state SET steps=steps||jsonb_build_object($1::text,true) WHERE id', [step]);
        });
      }
      await dest.query(schema());
      if (!state.steps.catalog) {
        const bootstrap = (await dest.query("SELECT to_regclass('_tenant_catalog_bootstrap') AS name")).rows[0].name;
        let report = bootstrap ? (await dest.query('SELECT provenance FROM _tenant_catalog_bootstrap WHERE id')).rows[0]?.provenance : null;
        if (!report) {
          const client = await dest.connect();
          try {
            report = await copyCatalog(client, snapshot);
          } finally {
            client.release();
          }
        }
        await dest.query("UPDATE platform_bootstrap_state SET steps=steps||'{\"catalog\":true}' WHERE id");
        await master.query('UPDATE platform_provisions SET catalog_report=$2 WHERE id=$1', [provisionId, report]);
      }
      const directory = await seedDirectory(master, dest, cityId, {
        apply: true
      });
      const city = (await master.query('SELECT timezone FROM platform_cities WHERE id=$1', [cityId])).rows[0];
      const prospect = request.prospect_id ? (await master.query('SELECT name,address,phone,email,website FROM platform_prospects WHERE id=$1', [request.prospect_id])).rows[0] : null;
      if (!(await dest.query('SELECT id FROM lab_configuration LIMIT 1')).rowCount) await dest.query('INSERT INTO lab_configuration(lab_info,regional_settings) VALUES($1,$2)', [{
        name: prospect?.name || slug,
        address: prospect?.address || '',
        phone: prospect?.phone || '',
        email: prospect?.email || '',
        website: prospect?.website || ''
      }, {
        timeZone: city.timezone,
        currencyCode: 'MXN',
        currencySymbol: '$'
      }]);
      await require('../scripts/seedAntibiotics').seedAntibiotics(name);
      await dest.query('UPDATE platform_local_policy SET timezone=$1 WHERE id', [city.timezone]);
      // No usable password exists until the single-use invitation is redeemed.
      const passwordHash = await bcrypt.hash(crypto.randomBytes(48).toString('hex'), 12);
      await transaction(dest, async c => {
        const user = (await c.query('INSERT INTO users(email,password_hash,full_name) VALUES($1,$2,$3) ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id', [email, passwordHash, 'Administrador'])).rows[0];
        const hasUser = (await c.query("SELECT 1 FROM information_schema.columns WHERE table_name='profiles' AND column_name='user_id'")).rowCount;
        if (hasUser) await c.query("INSERT INTO profiles(id,user_id,email,full_name,role) VALUES(gen_random_uuid(),$1,$2,'Administrador','Administrador') ON CONFLICT DO NOTHING", [user.id, email]);else await c.query("INSERT INTO profiles(id,email,full_name,role) VALUES($1,$2,'Administrador','Administrador') ON CONFLICT(id) DO NOTHING", [user.id, email]);
      });
      return await transaction(master, async c => {
        const tenant = (await c.query('INSERT INTO tenants(slug,db_name,db_version) VALUES($1,$2,$3) RETURNING id', [slug, name, version])).rows[0];
        const price = (await c.query('SELECT default_price_cents FROM platform_settings WHERE id')).rows[0].default_price_cents;
        await c.query("INSERT INTO platform_contracts(tenant_id,city_id,state,access_mode,price_cents,timezone) VALUES($1,$2,'preparation','preparation',$3,$4)", [tenant.id, cityId, price, city.timezone]);
        await c.query("UPDATE platform_provisions SET state='ready',tenant_id=$2,error_code=NULL WHERE id=$1", [provisionId, tenant.id]);
        if (request.prospect_id) await c.query('UPDATE platform_prospects SET tenant_id=$2 WHERE id=$1', [request.prospect_id, tenant.id]);
        await audit(c, null, 'tenant.provisioned', tenant.id, {
          city_id: cityId,
          directory
        });
        return {
          tenant_id: tenant.id,
          directory
        };
      });
    } finally {
      await dest.end();
    }
  } finally {
    await admin.end();
  }
}
async function runProvision(master, job) {
  const request = (await master.query('SELECT * FROM platform_provisions WHERE id=$1', [job.payload.provision_id])).rows[0];
  if (!request) throw fail(404, 'Trabajo inexistente.', 'PROVISION_NOT_FOUND');
  if (request.state === 'ready') return {
    tenant_id: request.tenant_id
  };
  try {
    return await provisionTenant(master, request);
  } catch (e) {
    await master.query("UPDATE platform_provisions SET state='failed',error_code=$2 WHERE id=$1", [request.id, e.code || 'PROVISION_FAILED']);
    throw e;
  }
}
module.exports = {
  provisionTenant,
  runProvision,
  schema
};
