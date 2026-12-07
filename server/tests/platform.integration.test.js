const {
  Pool
} = require('pg');
const {
  randomUUID,
  createHmac
} = require('node:crypto');
const {
  userInfo
} = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const host = process.env.PLATFORM_TEST_PGHOST;
if (host) {
  for (const prefix of ['', 'MASTER_', 'TENANT_', 'PROVISION_']) {
    process.env[`${prefix}PGHOST`] = host;
    process.env[`${prefix}PGPORT`] = '55483';
    process.env[`${prefix}PGUSER`] = userInfo().username;
    process.env[`${prefix}PGPASSWORD`] = '';
  }
  process.env.PGDATABASE = 'postgres';
  process.env.MASTER_PGDATABASE = `platform_test_${process.pid}`;
  process.env.DATABASE_URL = '';
  process.env.MULTI_TENANT = '0';
}
process.env.JWT_SECRET = 'isolated-platform-tests-only';
process.env.PLATFORM_ENCRYPTION_KEY = 'ab'.repeat(32);
process.env.LABG40_MP_COLLECTOR_ID = '123';
process.env.LABG40_MP_LIVE = '0';
const express = require('express'),
  request = require('supertest'),
  cookieParser = require('cookie-parser');
const billing = require('../platform/billing'),
  mp = require('../platform/mercadopago'),
  security = require('../platform/security');
const {
  anniversary,
  cents
} = require('../platform/calendar');
const {
  allowed
} = require('../platform/policy');
const {
  transaction,
  enqueue
} = require('../platform/db');
const directory = require('../platform/directory');
const worker = require('../platform/worker');
const {
  createPlatformRouter,
  createPublicRouter,
  createWebhookRouter
} = require('../platform/routes');
const sql = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const strip = s => s.replace(/^\s*(BEGIN|COMMIT);\s*$/gm, '');
describe('platform invariants', () => {
  test('three calendar months and original anniversary survive month end', () => {
    const a = '2026-01-31T18:00:00Z';
    expect(anniversary(a, 1).toISOString()).toBe('2026-02-28T18:00:00.000Z');
    expect(anniversary(a, 2).toISOString()).toBe('2026-03-31T18:00:00.000Z');
    expect(anniversary(a, 3).toISOString()).toBe('2026-04-30T18:00:00.000Z');
  });
  test('calendar preserves local time across DST', () => expect(anniversary('2026-01-15T18:00:00Z', 3, 'America/Tijuana').toISOString()).toBe('2026-04-15T17:00:00.000Z'));
  test('money converts decimal strings without floating errors', () => {
    expect(cents('500.01')).toBe(50001);
    expect(() => cents('0.001')).toThrow();
    expect(() => cents('-1')).toThrow();
  });
  test('suspension covers AI and uploads while preserving results and billing', () => {
    const p = {
      access_mode: 'read_only'
    };
    expect(allowed(p, 'POST', '/api/ai/recommendations')).toBe(false);
    expect(allowed(p, 'POST', '/api/uploads/logo')).toBe(false);
    expect(allowed(p, 'GET', '/api/work-orders/1')).toBe(true);
    expect(allowed(p, 'POST', '/api/subscription/authorize')).toBe(true);
    expect(allowed(p, 'PATCH', '/api/auth/password')).toBe(true);
  });
  test('preparation does not permit synthetic orders to become clinical history', () => {
    const p = {
      access_mode: 'preparation'
    };
    expect(allowed(p, 'POST', '/api/work-orders')).toBe(false);
    expect(allowed(p, 'POST', '/api/patients')).toBe(false);
    expect(allowed(p, 'PATCH', '/api/config')).toBe(true);
  });
  test('RFC TOTP vector and encryption roundtrip', () => {
    const s = security.base32(Buffer.from('12345678901234567890'));
    expect(security.totp(s, 1)).toBe('287082');
    expect(security.unseal(security.seal('secret'))).toBe('secret');
  });
  test('webhook signature requires signed query ID, not body', () => {
    const secret = 'test',
      manifest = 'id:abc;request-id:req;ts:123;';
    const signature = createHmac('sha256', secret).update(manifest).digest('hex');
    const req = {
      query: {
        'data.id': 'ABC'
      },
      get: k => ({
        'x-request-id': 'req',
        'x-signature': `ts=123,v1=${signature}`
      })[k]
    };
    expect(mp.verifySignature(req, secret)).toBe(true);
    req.query['data.id'] = 'other';
    expect(mp.verifySignature(req, secret)).toBe(false);
  });
  test('checkout redirects cannot leave Mercado Pago', () => {
    expect(() => mp.checkoutUrl('https://mercadopago.com.mx.evil.test')).toThrow();
    expect(() => mp.checkoutUrl('javascript:alert(1)')).toThrow();
    expect(mp.checkoutUrl('https://www.mercadopago.com.mx/subscriptions/checkout')).toContain('https://www.mercadopago.com.mx/');
  });
});
describe.skipIf(!host)('owner platform on isolated PostgreSQL', () => {
  let admin, db, tenant, app, owner, csrf, agent, city, fullSource;
  const masterName = `platform_test_${process.pid}`,
    tenantName = `platform_tenant_${process.pid}`,
    sourceName = `platform_source_${process.pid}`;
  const opts = {
    host,
    port: 55483,
    user: userInfo().username
  };
  const created = [];
  async function newContract(state = 'preparation', slug = `test_${randomUUID().slice(0, 8)}`) {
    const id = (await db.query('INSERT INTO tenants(slug,db_name) VALUES($1,$2) RETURNING id', [slug, `db_${randomUUID().replaceAll('-', '')}`])).rows[0].id;
    await db.query('INSERT INTO platform_contracts(tenant_id,city_id,state,access_mode) VALUES($1,$2,$3,$4)', [id, city, state, state === 'preparation' ? 'preparation' : 'full']);
    return id;
  }
  async function signed(method, url, body) {
    return agent[method](url).set('X-Platform-CSRF', csrf).send(body);
  }
  beforeAll(async () => {
    if (!host.startsWith('/tmp/labg40-referrer-portal-pg.')) throw new Error('Disposable PG cluster required');
    admin = new Pool({
      ...opts,
      database: 'postgres'
    });
    for (const name of [masterName, tenantName, sourceName]) {
      await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`);
      created.push(name);
    }
    db = new Pool({
      ...opts,
      database: masterName
    });
    tenant = new Pool({
      ...opts,
      database: tenantName
    });
    fullSource = new Pool({
      ...opts,
      database: sourceName
    });
    await db.query(sql('../sql/20251001_create_tenant_master_schema.sql'));
    await db.query(sql('platform/schema/master.sql'));
    await db.query(sql('platform/schema/master.sql'));
    city = (await db.query('SELECT id FROM platform_cities LIMIT 1')).rows[0].id;
    await tenant.query('CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text UNIQUE,password_hash text,full_name text,token_version int DEFAULT 1,is_active boolean DEFAULT true,last_login_at timestamptz); CREATE TABLE branches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),is_active boolean DEFAULT true); CREATE TABLE work_orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_at timestamptz DEFAULT now(),results_finalized boolean DEFAULT false); CREATE TABLE referring_entities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text UNIQUE,entity_type text,specialty text,email text,phone_number text,address text,social_media jsonb);');
    await tenant.query(sql('platform/schema/tenant.sql'));
    const secret = security.base32(Buffer.from('12345678901234567890'));
    owner = (await db.query('INSERT INTO platform_owners(email,password_hash,totp_secret,recovery_hashes) VALUES($1,$2,$3,$4) RETURNING id', ['owner@example.test', await require('bcryptjs').hash('OwnerPassword123!', 4), security.seal(secret), JSON.stringify([security.hash('one-use-recovery')])])).rows[0].id;
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/platform', createPlatformRouter(db, async () => tenant));
    app.use('/api/platform-public', createPublicRouter(db, async () => tenant));
    app.use('/api/billing/mercadopago/webhook', createWebhookRouter(db));
    agent = request.agent(app);
    const response = await agent.post('/api/platform/session').send({
      email: 'owner@example.test',
      password: 'OwnerPassword123!',
      code: security.totp(secret, Math.floor(Date.now() / 30000))
    }).expect(200);
    csrf = response.body.csrf;
  });
  afterAll(async () => {
    const authModule = require.cache[require.resolve('../routes/auth')];
    if (authModule) await authModule.exports.closeAuthResources();
    const resolver = require.cache[require.resolve('../services/tenantResolver')];
    if (resolver) await resolver.exports.closeAllTenantPools();
    await db?.end();
    await tenant?.end();
    await fullSource?.end();
    for (const name of created.reverse()) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.end();
  });
  test('owner session requires separate identity and CSRF', async () => {
    await request(app).get('/api/platform/tenants').set('Authorization', 'Bearer tenant-admin').expect(401);
    await agent.patch('/api/platform/settings').send({
      default_price_cents: 50000,
      video_url: null
    }).expect(403);
    await signed('patch', '/api/platform/settings', {
      default_price_cents: 50000,
      video_url: null
    }).then(r => expect(r.status).toBe(200));
  });
  test('TOTP replay rejected and recovery code consumed once', async () => {
    const secret = security.base32(Buffer.from('12345678901234567890'));
    await request(app).post('/api/platform/session').send({
      email: 'owner@example.test',
      password: 'OwnerPassword123!',
      code: security.totp(secret, Math.floor(Date.now() / 30000))
    }).expect(401);
    for (const status of [200, 401]) await request(app).post('/api/platform/session').send({
      email: 'owner@example.test',
      password: 'OwnerPassword123!',
      code: 'one-use-recovery'
    }).expect(status);
  });
  test('creation does not start trial or bill; activation starts exactly three calendar months', async () => {
    const id = await newContract();
    await billing.tick(db, new Date('2027-12-01'));
    expect((await db.query('SELECT * FROM platform_invoices WHERE tenant_id=$1', [id])).rowCount).toBe(0);
    const start = new Date('2026-01-31T18:00:00Z');
    const a = await billing.activate(db, id, owner, start);
    expect(a.trial_ends_at.toISOString()).toBe('2026-04-30T18:00:00.000Z');
    await expect(billing.activate(db, id, owner, start)).rejects.toMatchObject({
      code: 'ALREADY_ACTIVATED'
    });
  });
  test('billing tick is idempotent and snapshots prices', async () => {
    const id = await newContract();
    await billing.activate(db, id, owner, new Date('2026-01-31T18:00:00Z'));
    await db.query('UPDATE platform_contracts SET next_price_cents=65000 WHERE tenant_id=$1', [id]);
    await billing.tick(db, new Date('2026-05-31T18:00:00Z'));
    await billing.tick(db, new Date('2026-05-31T18:00:00Z'));
    const rows = (await db.query('SELECT * FROM platform_invoices WHERE tenant_id=$1 ORDER BY period_start', [id])).rows;
    expect(rows).toHaveLength(2);
    expect(rows.map(r => r.amount_cents)).toEqual([65000, 65000]);
    expect(rows[1].period_end.toISOString()).toBe('2026-06-30T18:00:00.000Z');
  });
  test('suspension stops new invoices and retains debt and result access', async () => {
    const id = await newContract();
    await billing.activate(db, id, owner, new Date('2026-01-01'));
    await billing.suspend(db, id, owner, 'Falta de pago', new Date('2026-04-15'));
    await billing.tick(db, new Date('2027-01-01'));
    const c = (await db.query('SELECT * FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
    expect(c.access_mode).toBe('read_only');
    expect((await db.query('SELECT * FROM platform_invoices WHERE tenant_id=$1', [id])).rowCount).toBe(1);
    await expect(billing.reactivate(db, id, owner)).rejects.toMatchObject({
      code: 'DEBT_PENDING'
    });
  });
  test('Hematos remains exempt under migrations and suspension', async () => {
    const id = await newContract('exempt', 'hematos');
    await db.query(sql('platform/schema/master.sql'));
    await expect(billing.suspend(db, id, owner, 'Prueba')).rejects.toMatchObject({
      code: 'TENANT_EXEMPT'
    });
    await expect(billing.setPrice(db, id, 999, owner)).rejects.toMatchObject({
      code: 'TENANT_EXEMPT'
    });
  });
  test('payment replay, out-of-order events, failed attempts and refunds preserve net ledger', async () => {
    const id = await newContract();
    const i = (await db.query("INSERT INTO platform_invoices(tenant_id,period_start,period_end,amount_cents) VALUES($1,'2026-01-01','2026-02-01',50000) RETURNING id", [id])).rows[0].id;
    const p = {
      id: 'pay1',
      collector_id: 123,
      live_mode: false,
      external_reference: `labg40:invoice:${i}`,
      currency_id: 'MXN',
      transaction_amount: 500,
      status: 'approved',
      date_last_updated: '2026-01-02T00:00:00Z'
    };
    await mp.reconcilePayment(db, p, i);
    await mp.reconcilePayment(db, p, i);
    await mp.reconcilePayment(db, {
      ...p,
      id: 'pay2',
      status: 'rejected'
    }, i);
    await mp.reconcilePayment(db, {
      ...p,
      status: 'pending',
      date_last_updated: '2026-01-01T00:00:00Z'
    }, i);
    expect((await db.query('SELECT paid_cents FROM platform_invoices WHERE id=$1', [i])).rows[0].paid_cents).toBe(50000);
    await mp.reconcilePayment(db, {
      ...p,
      transaction_amount_refunded: 100,
      date_last_updated: '2026-01-03T00:00:00Z'
    }, i);
    expect((await db.query('SELECT paid_cents FROM platform_invoices WHERE id=$1', [i])).rows[0].paid_cents).toBe(40000);
    await expect(mp.reconcilePayment(db, {
      ...p,
      collector_id: 999
    }, i)).rejects.toMatchObject({
      code: 'MP_MERCHANT_MISMATCH'
    });
    await expect(mp.reconcilePayment(db, {
      ...p,
      transaction_amount: 499
    }, i)).rejects.toMatchObject({
      code: 'MP_AMOUNT_MISMATCH'
    });
  });
  test('concurrent quota enforcement and server creation dates prevent bypass', async () => {
    await tenant.query("UPDATE platform_local_policy SET limits='{\"monthly_orders\":1}'");
    const results = await Promise.allSettled([tenant.query("INSERT INTO work_orders(created_at) VALUES('2000-01-01')"), tenant.query("INSERT INTO work_orders(created_at) VALUES('2000-01-01')")]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected').reason.code).toBe('P0028');
    expect((await tenant.query('SELECT * FROM platform_order_usage WHERE created_at>now()-interval \'1 hour\'')).rowCount).toBe(1);
    await tenant.query("UPDATE platform_local_policy SET limits='{}'");
  });
  test('user activation and upload storage enforce quotas atomically', async () => {
    await tenant.query("UPDATE platform_local_policy SET limits='{\"users\":1,\"storage_bytes\":10}'");
    await tenant.query("INSERT INTO users(email,is_active) VALUES('a@test',true),('b@test',false)");
    await expect(tenant.query("UPDATE users SET is_active=true WHERE email='b@test'")).rejects.toMatchObject({
      code: 'P0028'
    });
    await tenant.query("INSERT INTO platform_files VALUES('a',8,now())");
    await expect(tenant.query("INSERT INTO platform_files VALUES('b',3,now())")).rejects.toMatchObject({
      code: 'P0028'
    });
    await tenant.query("UPDATE platform_local_policy SET limits='{}'");
  });
  test('directory search covers every public field before pagination and preserves filters', async () => {
    const searchCity = (await db.query("INSERT INTO platform_cities(name,state,state_code,municipality_code) VALUES('Ciudad Búsqueda','Estado Único','98','001') RETURNING id")).rows[0].id;
    const otherCity = (await db.query("INSERT INTO platform_cities(name,state,state_code,municipality_code) VALUES('Otra ciudad','Otro estado','98','002') RETURNING id")).rows[0].id;
    await db.query(`INSERT INTO platform_directory(city_id,kind,name,source,source_id,source_url)
      SELECT $1,'institution','AAA '||n,'Público',n::text,'https://example.test' FROM generate_series(1,251) n`, [searchCity]);
    const target = (await db.query(`INSERT INTO platform_directory
      (city_id,kind,name,specialty,address,phone,email,website,social_media,source,source_id,source_url,checked_at,revision,notes)
      VALUES($1,'physician','ZZZ Clínica Peña','Cardiología','Colonia Pensiones 97219',
      '+52 (999) 123-45-67','contacto@ejemplo.test','https://clinica.test',
      '{"instagram":"@salud_merida"}','Directorio profesional','REF-UNICO',
      'https://fuente.test/ficha','2024-04-16T12:00:00Z',424242,'Convenio 50% código_A') RETURNING id`, [searchCity])).rows[0].id;
    await db.query(`INSERT INTO platform_directory(city_id,kind,name,source,source_id,source_url,review_status)
      VALUES($1,'institution','ZZZ Clínica Peña','Otro','rejected','https://example.test','rejected'),
      ($2,'institution','ZZZ Clínica Peña','Otro','outside','https://example.test','pending')`, [searchCity, otherCity]);
    const find = (q, extra = {}) => agent.get('/api/platform/directory').query({city_id: searchCity, status: 'pending', q, ...extra}).expect(200);
    const first = await find('');
    expect(first.body).toHaveLength(250);
    expect(first.body.some(r => r.id === target)).toBe(false);
    for (const q of ['CLINICA PENA', 'CLÍNICA PEÑA', 'cardiologia pensiones', '97219', '9991234567', '+52 (999) 123-45-67',
      'contacto@ejemplo.test', 'clinica.test', '@salud_merida', 'profesional', 'REF-UNICO', 'fuente.test/ficha',
      '2024-04-16', '424242', 'convenio', '50%', 'código_A', target, 'medico cardiologia', 'physician',
      'pendiente cardiologia', 'Ciudad Busqueda cardiologia', 'Estado Unico cardiologia', searchCity + ' cardiologia']) {
      expect((await find(q)).body.map(r => r.id), q).toEqual([target]);
    }
    expect((await find('%')).body.map(r => r.id)).toEqual([target]);
    expect((await find('_')).body.map(r => r.id)).toEqual([target]);
    expect((await find("' OR 1=1 --")).body).toEqual([]);
    expect((await find('clinica', {status: ''})).body).toHaveLength(2);
    expect((await find('clinica', {status: 'verified'})).body).toEqual([]);
    expect((await find('  ', {offset: 250})).body).toHaveLength(2);
    await agent.get('/api/platform/directory').query({city_id: searchCity, q: 'a'.repeat(201)}).expect(400);
    await request(app).get('/api/platform/directory').query({city_id: searchCity, q: 'clinica'}).expect(401);
  });
  test('directory validates fields and seeds only verified entries, without accounts', async () => {
    const report = await directory.importEntries(db, city, [{
      kind: 'physician',
      name: 'Médica Verificada',
      source: 'Hospital',
      source_id: 'doc1',
      source_url: 'https://example.test/directorio',
      phone: '9991000000'
    }, {
      kind: 'physician',
      name: 'Pendiente',
      source: 'Hospital',
      source_id: 'doc2',
      source_url: 'https://example.test/directorio'
    }, {
      kind: 'physician',
      name: 'Dato incorrecto'
    }], owner);
    expect(report.imported).toBe(2);
    expect(report.rejected).toHaveLength(1);
    const e = (await db.query("SELECT id FROM platform_directory WHERE source_id='doc1'")).rows[0];
    await directory.verifyEntry(db, e.id, 'verified', owner);
    const before = (await tenant.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
    const r = await directory.seedDirectory(db, tenant, city, {
      apply: true
    });
    expect(r.inserted).toBe(1);
    expect((await tenant.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(before);
    await tenant.query("UPDATE referring_entities SET phone_number='privado' WHERE name='Médica Verificada'");
    await db.query("UPDATE platform_directory SET phone='9999999999',revision=revision+1 WHERE id=$1", [e.id]);
    const again = await directory.seedDirectory(db, tenant, city, {
      apply: true
    });
    expect(again.conflicts).toHaveLength(1);
    expect((await tenant.query("SELECT phone_number FROM referring_entities WHERE name='Médica Verificada'")).rows[0].phone_number).toBe('privado');
  });
  test('duplicate directory IDs are idempotent, names are never identity', async () => {
    const v = {
      kind: 'institution',
      name: 'Hospital',
      source: 'DENUE',
      source_id: 'h1',
      source_url: 'https://example.test'
    };
    await directory.importEntries(db, city, [v], owner);
    const r = await directory.importEntries(db, city, [v, {
      ...v,
      source_id: 'h2'
    }], owner);
    expect(r.unchanged).toBe(1);
    expect(r.imported).toBe(1);
  });
  test('invitations are single use and do not activate commercial trial', async () => {
    const id = await newContract();
    await tenant.query("INSERT INTO users(email,password_hash) VALUES('initial@example.test','old')");
    await db.query("INSERT INTO platform_provisions(slug,db_name,city_id,admin_email,tenant_id,state) VALUES('invite_test','lab_invite_test',$1,'initial@example.test',$2,'ready')", [city, id]);
    const issued = await signed('post', `/api/platform/tenants/${id}/invitation`, {
      email: 'initial@example.test'
    });
    expect(issued.status).toBe(200);
    const token = issued.body.url.split('#')[1];
    await request(app).post('/api/platform-public/activate').send({
      token,
      password: 'NewStrongPass123!'
    }).expect(200);
    await request(app).post('/api/platform-public/activate').send({
      token,
      password: 'NewStrongPass123!'
    }).expect(400);
    expect((await db.query('SELECT state FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0].state).toBe('preparation');
  });
  test('outbox claim processes a job once under concurrent workers', async () => {
    const j = await enqueue(db, 'test', `test:${randomUUID()}`, {});
    let calls = 0;
    const handlers = {
      test: async () => {
        calls++;
        return {
          ok: true
        };
      }
    };
    await Promise.all([worker.runOne(db, handlers), worker.runOne(db, handlers)]);
    expect(calls).toBe(1);
    expect((await db.query('SELECT state FROM platform_jobs WHERE id=$1', [j.id])).rows[0].state).toBe('done');
  });
  test('limits updates use a durable job and only confirm after tenant enforcement', async () => {
    const id = await newContract();
    const r = await signed('patch', `/api/platform/tenants/${id}/limits`, {
      users: 8,
      branches: 2,
      monthly_orders: 100,
      storage_bytes: null
    });
    expect(r.status).toBe(200);
    let row = (await db.query('SELECT limits_sync FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
    expect(row.limits_sync).toBe('pending');
    await worker.applyLimits(db, {
      payload: {
        tenant_id: id
      }
    }, async () => tenant);
    row = (await db.query('SELECT limits_sync FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
    expect(row.limits_sync).toBe('confirmed');
    expect((await tenant.query('SELECT limits FROM platform_local_policy')).rows[0].limits.users).toBe(8);
    await tenant.query("UPDATE platform_local_policy SET limits='{}'");
  });
  test('batch provisioning validates the entire selection before queueing', async () => {
    const ids = [];
    for (const stage of ['verified', 'located']) ids.push((await db.query("INSERT INTO platform_prospects(city_id,name,source_url,stage) VALUES($1,'Laboratorio prueba','https://example.test',$2) RETURNING id", [city, stage])).rows[0].id);
    const response = await signed('post', '/api/platform/provisions/batch', {
      entries: ids.map((id, n) => ({
        prospect_id: id,
        slug: `batch_${n}`,
        admin_email: 'admin@example.test'
      }))
    });
    expect(response.status).toBe(409);
    expect((await db.query("SELECT * FROM platform_provisions WHERE slug LIKE 'batch_%'")).rowCount).toBe(0);
  });
  test('reactivation never grants a second free trial', async () => {
    const id = await newContract();
    await billing.activate(db, id, owner, new Date('2026-01-01T18:00:00Z'));
    await billing.suspend(db, id, owner, 'Pausa comercial', new Date('2026-04-15T18:00:00Z'));
    await db.query("UPDATE platform_invoices SET paid_cents=amount_cents,status='paid' WHERE tenant_id=$1", [id]);
    await billing.reactivate(db, id, owner, new Date('2026-08-05T18:00:00Z'));
    const rows = (await db.query('SELECT * FROM platform_invoices WHERE tenant_id=$1 ORDER BY period_start', [id])).rows;
    expect(rows).toHaveLength(2);
    expect(rows[1].period_start.toISOString()).toBe('2026-08-05T18:00:00.000Z');
    expect(rows[1].period_end.toISOString()).toBe('2026-09-05T18:00:00.000Z');
  });
  test('provider subscription uses a future anniversary and individualized final MXN amount', async () => {
    const id = await newContract();
    await billing.activate(db, id, owner, new Date());
    await db.query('UPDATE platform_contracts SET payer_email=$2,price_cents=75000 WHERE tenant_id=$1', [id, 'admin@example.test']);
    const previous = global.fetch;
    process.env.LABG40_MP_ACCESS_TOKEN = 'TEST-fixture';
    process.env.PLATFORM_BILLING_ENABLED = '1';
    const calls = [];
    global.fetch = async (url, options) => {
      calls.push({
        url,
        options
      });
      return {
        ok: true,
        json: async () => options.method === 'GET' ? {
          results: []
        } : {
          id: 'subfixture',
          collector_id: 123,
          external_reference: `labg40:tenant:${id}`,
          status: 'pending',
          auto_recurring: JSON.parse(options.body).auto_recurring,
          init_point: 'https://www.mercadopago.com.mx/checkout'
        }
      };
    };
    try {
      await mp.createSubscription(db, {
        id: randomUUID(),
        payload: {
          tenant_id: id
        }
      });
      const body = JSON.parse(calls[1].options.body);
      expect(body.auto_recurring.currency_id).toBe('MXN');
      expect(body.auto_recurring.transaction_amount).toBe(750);
      const c = (await db.query('SELECT * FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
      expect(body.auto_recurring.start_date).toBe(new Date(c.trial_ends_at).toISOString());
      expect(body.preapproval_plan_id).toBeUndefined();
      expect(body.card_token_id).toBeUndefined();
      expect(c.provider_status).toBe('pending');
    } finally {
      global.fetch = previous;
      delete process.env.PLATFORM_BILLING_ENABLED;
      delete process.env.LABG40_MP_ACCESS_TOKEN;
    }
  });
  test('a lost subscription-create response is reconciled before retry instead of duplicating', async () => {
    const id = await newContract();
    await billing.activate(db, id, owner, new Date());
    await db.query('UPDATE platform_contracts SET payer_email=$2 WHERE tenant_id=$1', [id, 'admin@example.test']);
    const previous = global.fetch;
    process.env.LABG40_MP_ACCESS_TOKEN = 'TEST-fixture';
    process.env.PLATFORM_BILLING_ENABLED = '1';
    let created = false,
      postCount = 0;
    const contract = (await db.query('SELECT * FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
    const remote = {
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        start_date: new Date(contract.trial_ends_at).toISOString(),
        currency_id: 'MXN',
        transaction_amount: 500
      },
      id: 'lost-response',
      collector_id: 123,
      external_reference: `labg40:tenant:${id}`,
      status: 'pending',
      init_point: 'https://www.mercadopago.com.mx/checkout'
    };
    global.fetch = async (url, o) => {
      if (o.method === 'POST') {
        created = true;
        postCount++;
        throw new Error('timeout');
      }
      return {
        ok: true,
        json: async () => ({
          results: created ? [remote] : []
        })
      };
    };
    try {
      const job = {
        id: randomUUID(),
        payload: {
          tenant_id: id
        }
      };
      await expect(mp.createSubscription(db, job)).rejects.toMatchObject({
        code: 'MP_UNCERTAIN'
      });
      await mp.createSubscription(db, job);
      expect(postCount).toBe(1);
    } finally {
      global.fetch = previous;
      delete process.env.PLATFORM_BILLING_ENABLED;
      delete process.env.LABG40_MP_ACCESS_TOKEN;
    }
  });
  test('signed duplicate webhooks queue one event and never trust callback status', async () => {
    process.env.LABG40_MP_WEBHOOK_SECRET = 'secret-test';
    const signature = createHmac('sha256', 'secret-test').update('id:123;request-id:request1;ts:123;').digest('hex');
    for (let n = 0; n < 2; n++) await request(app).post('/api/billing/mercadopago/webhook?data.id=123').set('x-signature', `ts=123,v1=${signature}`).set('x-request-id', 'request1').send({
      type: 'payment',
      data: {
        id: '123'
      },
      status: 'approved'
    }).expect(200);
    expect((await db.query("SELECT * FROM platform_webhooks WHERE resource_id='123'")).rowCount).toBe(1);
    await request(app).post('/api/billing/mercadopago/webhook?data.id=123').send({
      type: 'payment',
      data: {
        id: '123'
      },
      status: 'approved'
    }).expect(401);
    delete process.env.LABG40_MP_WEBHOOK_SECRET;
  });
  test('new tenant contains approved catalog and local directory, never patients or usable credentials', async () => {
    for (const dir of [path.resolve(__dirname, '../scripts/migrations'), path.resolve(__dirname, '../../sql/tenant_migrations')]) for (const f of fs.readdirSync(dir).filter(f => /^\d+.*\.sql$/.test(f)).sort()) await fullSource.query(strip(fs.readFileSync(path.join(dir, f), 'utf8')));
    await db.query("UPDATE tenants SET slug='hematos_exempt' WHERE slug='hematos'");
    const source = (await db.query("INSERT INTO tenants(slug,db_name) VALUES('hematos',$1) RETURNING id", [sourceName])).rows[0].id;
    const analysis = (await fullSource.query("INSERT INTO analysis(name,code,clave,price) VALUES('Estudio base','T1','T1',100) RETURNING id")).rows[0].id;
    const pkg = (await fullSource.query("INSERT INTO analysis_packages(name,price) VALUES('Paquete base',100) RETURNING id")).rows[0].id;
    await fullSource.query("INSERT INTO analysis_package_items(package_id,item_id,item_type,position) VALUES($1,$2,'analysis',1)", [pkg, analysis]);
    const slug = `prepared_${process.pid}`;
    const p = (await db.query("INSERT INTO platform_provisions(slug,db_name,city_id,admin_email) VALUES($1,$2,$3,'initial@example.test') RETURNING *", [slug, `lab_${slug}`, city])).rows[0];
    created.push(`lab_${slug}`);
    const result = await require('../platform/provision').provisionTenant(db, p);
    const fresh = new Pool({
      ...opts,
      database: `lab_${slug}`
    });
    try {
      expect((await fresh.query('SELECT count(*)::int AS n FROM patients')).rows[0].n).toBe(0);
      expect((await fresh.query('SELECT count(*)::int AS n FROM work_orders')).rows[0].n).toBe(0);
      expect((await fresh.query('SELECT count(*)::int AS n FROM analysis')).rows[0].n).toBe(1);
      expect((await fresh.query("SELECT * FROM referring_entities WHERE name='Médica Verificada'")).rowCount).toBe(1);
      expect((await db.query('SELECT state FROM platform_contracts WHERE tenant_id=$1', [result.tenant_id])).rows[0].state).toBe('preparation');
      const repeated = await require('../platform/provision').runProvision(db, {
        payload: {
          provision_id: p.id
        }
      });
      expect(repeated.tenant_id).toBe(result.tenant_id);
      const testPassword = 'ScopedTenantPassword123!';
      await fresh.query('UPDATE users SET password_hash=$2 WHERE email=$1', ['initial@example.test', await require('bcryptjs').hash(testPassword, 4)]);
      const dbModule = require.resolve('../db'),
        previousDb = require.cache[dbModule];
      require.cache[dbModule] = {
        id: dbModule,
        filename: dbModule,
        loaded: true,
        exports: {
          pool: fullSource
        }
      };
      const priorMt = process.env.MULTI_TENANT;
      process.env.MULTI_TENANT = '1';
      try {
        const auth = require('../routes/auth');
        const loginApp = express();
        loginApp.use(express.json());
        loginApp.use(cookieParser());
        loginApp.use('/api/auth', auth);
        loginApp.use(require('../platform/routes').errors);
        const authenticated = await request(loginApp).post('/api/auth/login').send({
          email: 'initial@example.test',
          password: testPassword,
          tenant: slug
        });
        expect(authenticated.status).toBe(200);
        expect(authenticated.body.user.tenant_id).toBe(result.tenant_id);
        expect(authenticated.body.user.role).toBe('Administrador');
        await request(loginApp).post('/api/auth/login').send({
          email: 'initial@example.test',
          password: testPassword,
          tenant: 'hematos'
        }).expect(401);
      } finally {
        process.env.MULTI_TENANT = priorMt;
        if (previousDb) require.cache[dbModule] = previousDb;else delete require.cache[dbModule];
      }
    } finally {
      await fresh.end();
    }
  }, 60000);
});
