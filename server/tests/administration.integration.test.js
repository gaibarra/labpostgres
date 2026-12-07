const {
  Pool
} = require('pg');
const {
  randomUUID
} = require('node:crypto');
const {
  userInfo
} = require('node:os');
const {
  readFileSync
} = require('node:fs');
const path = require('node:path');
const express = require('express');
const request = require('supertest');
const {
  safeIntegrations,
  saveSection
} = require('../services/configurationSections');
const {
  refreshAccount
} = require('../services/administration');
const host = process.env.REFERRER_TEST_PGHOST;
test('credentials are hidden and masking is idempotent', () => {
  const original = {
    openaiApiKey: 'secret-ai-key',
    smtp: {
      host: 'smtp.test',
      pass: 'secret-password'
    },
    telegramBotToken: 'secret-token'
  };
  const safe = safeIntegrations(original);
  expect(JSON.stringify(safe)).not.toContain('secret-');
  expect(safe).toMatchObject({
    openaiApiKeyConfigured: true,
    smtp: {
      passwordConfigured: true
    }
  });
  expect(safeIntegrations(safe)).toEqual(safe);
  expect(original.smtp.pass).toBe('secret-password');
});
describe.skipIf(!host)('administration on isolated tenant databases', () => {
  let admin, db, other, app, sessionApp;
  const name = `admin_test_${process.pid}`,
    second = `admin_other_${process.pid}`,
    actor = randomUUID(),
    viewer = randomUUID(),
    config = randomUUID();
  const userPayload = (patch = {}) => ({
    first_name: 'Persona',
    last_name: 'Prueba',
    email: `${randomUUID()}@example.test`,
    password: 'Initial-test-123',
    role: 'Lectura',
    is_active: true,
    ...patch
  });
  async function seed(pool) {
    await pool.query('TRUNCATE profiles,users,roles_permissions,branches,system_audit_logs,lab_configuration');
    await pool.query("INSERT INTO users(id,email,password_hash,full_name,first_name,last_name,is_active,revision,token_version) VALUES($1,'admin@example.test','hash','Administrador Prueba','Administrador','Prueba',true,1,1),($2,'viewer@example.test','hash','Consulta Prueba','Consulta','Prueba',true,1,1)", [actor, viewer]);
    await pool.query("INSERT INTO profiles(id,user_id,email,role) VALUES($1,$1,'admin@example.test','Administrador'),($2,$2,'viewer@example.test','Lectura')", [actor, viewer]);
    await pool.query("INSERT INTO roles_permissions(role_name,permissions,is_system_role) VALUES('Administrador','{}',true),('Lectura','{\"administration\":[\"view_audit_log\"]}',false),('Invitado','{}',true)");
    await pool.query('INSERT INTO lab_configuration(id,lab_info,report_settings,ui_settings,regional_settings,integrations_settings,revision) VALUES($1,$2,$3,$4,$5,$6,1)', [config, {
      name: 'Laboratorio',
      _testOwner: actor
    }, {
      footer: 'Original'
    }, {
      logoUrl: '/old.png'
    }, {
      timeZone: 'America/Hermosillo',
      currencyCode: 'MXN',
      currencySymbol: '$'
    }, {
      openaiApiKey: 'secret-ai-key',
      smtp: {
        host: 'smtp.test',
        pass: 'secret-password'
      }
    }]);
  }
  async function setup(pool) {
    await pool.query("CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text UNIQUE,password_hash text,full_name text,token_version integer DEFAULT 1,created_at timestamptz DEFAULT now());CREATE TABLE profiles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),email text,role text,created_at timestamptz DEFAULT now());CREATE TABLE roles_permissions(role_name text PRIMARY KEY,permissions jsonb,is_system_role boolean,created_at timestamptz DEFAULT now());CREATE TABLE branches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,address text,created_at timestamptz DEFAULT now());CREATE TABLE lab_configuration(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),lab_info jsonb,report_settings jsonb,ui_settings jsonb,regional_settings jsonb,integrations_settings jsonb,tax_settings jsonb,integrations_meta jsonb,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());");
    await pool.query(readFileSync(path.resolve(__dirname, '../../sql/tenant_migrations/024_administration_control.sql'), 'utf8'));
    await seed(pool);
  }
  beforeAll(async () => {
    if (!host.startsWith('/tmp/labg40-referrers-pg.')) throw new Error('Disposable cluster only');
    const options = {
      host,
      port: 55479,
      user: userInfo().username
    };
    admin = new Pool({
      ...options,
      database: 'postgres'
    });
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.query(`CREATE DATABASE ${second}`);
    db = new Pool({
      ...options,
      database: name
    });
    other = new Pool({
      ...options,
      database: second
    });
    await setup(db);
    await setup(other);
    const mockAuth = (req, res, next) => next();
    mockAuth.requireAuth = mockAuth;
    const cached = [];
    for (const [module, exports] of Object.entries({
      '../db': {
        pool: db
      },
      '../middleware/auth': mockAuth
    })) {
      const f = require.resolve(module);
      cached.push([f, require.cache[f]]);
      require.cache[f] = {
        id: f,
        filename: f,
        loaded: true,
        exports
      };
    }
    const authFile = require.resolve('../middleware/auth');
    const mockModule = require.cache[authFile];
    delete require.cache[authFile];
    const tokenFile = require.resolve('../services/tokenStore'),
      oldTokens = require.cache[tokenFile];
    require.cache[tokenFile] = {
      id: tokenFile,
      filename: tokenFile,
      loaded: true,
      exports: {
        isBlacklisted: async () => false,
        isJtiBlacklisted: async () => false
      }
    };
    const realAuth = require(authFile);
    require.cache[authFile] = mockModule;
    if (oldTokens) require.cache[tokenFile] = oldTokens;else delete require.cache[tokenFile];
    sessionApp = express();
    sessionApp.use((req, res, next) => {
      req.tenantPool = req.headers['x-tenant'] === 'other' ? other : db;
      next();
    });
    sessionApp.get('/session', realAuth, realAuth, (req, res) => res.json({
      id: req.user.id,
      role: req.user.role
    }));
    sessionApp.use((e, req, res, next) => res.status(e.status || 500).json({
      code: e.code
    }));
    app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.tenantPool = req.headers['x-tenant'] === 'other' ? other : db;
      req.user = {
        id: req.headers['x-user'] === 'viewer' ? viewer : actor,
        role: 'Administrador'
      };
      req.auth = {
        tenant_id: req.headers['x-tenant'] === 'other' ? second : name,
        tv: Number(req.headers['x-version'] || 1)
      };
      req.authToken = 'test-token';
      next();
    });
    for (const file of ['administration', 'users', 'roles', 'branches', 'audit', 'config']) {
      const f = require.resolve(`../routes/${file}`);
      cached.push([f, require.cache[f]]);
      delete require.cache[f];
      app.use('/' + file, require(f));
    }
    app.use((e, req, res, next) => res.status(e.status || 500).json({
      error: e.message,
      code: e.code
    }));
    for (const [f, old] of cached) {
      if (old) require.cache[f] = old;else delete require.cache[f];
    }
  });
  afterAll(async () => {
    await db?.end();
    await other?.end();
    if (admin) {
      await admin.query(`DROP DATABASE IF EXISTS ${name}`);
      await admin.query(`DROP DATABASE IF EXISTS ${second}`);
      await admin.end();
    }
  });
  beforeEach(async () => seed(db));
  test('overview contains only authorized sections', async () => {
    const a = await request(app).get('/administration/overview');
    expect(a.status, a.body.error).toBe(200);
    expect(a.body.users.active).toBe(2);
    const r = await request(app).get('/administration/overview').set('x-user', 'viewer');
    expect(r.body.users).toBeUndefined();
    expect(r.body.permissions.manage_roles).toBe(false);
    expect(r.body.recent).toEqual([]);
  });
  test('creating a user writes profile and audit atomically without credentials in audit', async () => {
    const r = await request(app).post('/users').send(userPayload());
    expect(r.status, r.body.error).toBe(201);
    expect(r.body.password_hash).toBeUndefined();
    expect((await db.query('SELECT role FROM profiles WHERE user_id=$1', [r.body.id])).rows[0].role).toBe('Lectura');
    const audit = (await db.query('SELECT details FROM system_audit_logs')).rows;
    expect(JSON.stringify(audit)).not.toContain('Initial-test');
    expect(JSON.stringify(audit)).not.toContain('$2');
  });
  test('audit failure rolls back user and profile creation', async () => {
    await db.query("ALTER TABLE system_audit_logs ADD CONSTRAINT reject_creation CHECK(action<>'user.created')");
    try {
      expect((await request(app).post('/users').send(userPayload())).status).toBe(500);
      expect((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(2);
    } finally {
      await db.query('ALTER TABLE system_audit_logs DROP CONSTRAINT reject_creation');
    }
  });
  test('cannot disable or demote the last active administrator', async () => {
    const body = userPayload({
      email: 'admin@example.test',
      expected_version: 1,
      is_active: false,
      role: 'Administrador'
    });
    expect((await request(app).put(`/users/${actor}`).send(body)).body.code).toBe('LAST_ADMIN');
    expect((await request(app).put(`/users/${actor}`).send({
      ...body,
      is_active: true,
      role: 'Lectura'
    })).body.code).toBe('LAST_ADMIN');
  });
  test('concurrent updates detect the stale version', async () => {
    const created = await request(app).post('/users').send(userPayload());
    const body = userPayload({
      email: created.body.email,
      expected_version: 1
    });
    const results = await Promise.all([request(app).put(`/users/${created.body.id}`).send(body), request(app).put(`/users/${created.body.id}`).send({
      ...body,
      last_name: 'Cambio'
    })]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  });
  test('deactivation invalidates existing sessions and protects historical users from deletion', async () => {
    const r = await request(app).put(`/users/${viewer}`).send(userPayload({
      expected_version: 1,
      is_active: false
    }));
    expect(r.status, r.body.error).toBe(200);
    const stale = await request(app).get('/audit').set('x-user', 'viewer');
    expect(stale.status).toBe(401);
    expect((await request(app).delete(`/users/${viewer}`)).status).toBe(405);
    expect((await db.query('SELECT id FROM users WHERE id=$1', [viewer])).rowCount).toBe(1);
  });
  test('role permissions apply immediately and stored identity wins over JWT role', async () => {
    expect((await request(app).get('/users').set('x-user', 'viewer')).status).toBe(403);
    const r = await request(app).put('/roles/Lectura').send({
      expected_version: 1,
      permissions: {
        administration: ['manage_users']
      },
      label: 'Consulta'
    });
    expect(r.status, r.body.error).toBe(200);
    expect((await request(app).get('/users').set('x-user', 'viewer')).status).toBe(200);
    expect((await request(app).get('/audit').set('x-user', 'viewer')).status).toBe(403);
  });
  test('rejects invented permissions and protects Administrator', async () => {
    expect((await request(app).put('/roles/Lectura').send({
      expected_version: 1,
      permissions: {
        unknown: ['root']
      }
    })).status).toBe(400);
    expect((await request(app).put('/roles/Administrador').send({
      expected_version: 1,
      permissions: {}
    })).status).toBe(409);
    expect((await request(app).put('/roles/Lectura').send({
      expected_version: 9,
      label: 'Otro'
    })).status).toBe(409);
  });
  test('reading branches creates no sample data', async () => {
    expect((await request(app).get('/branches')).body).toEqual([]);
    expect((await request(app).post('/branches/seed-default').send({})).status).toBe(405);
    expect((await db.query('SELECT * FROM branches')).rowCount).toBe(0);
  });
  const branch = () => ({
    name: 'Matriz real',
    address: 'Domicilio real',
    city: 'Ciudad',
    phone: '5512345678',
    is_main: true,
    is_active: true,
    folio_prefix: 'MTZ'
  });
  test('concurrent branch creation enforces one active main site and unique prefixes', async () => {
    const results = await Promise.all([request(app).post('/branches').send(branch()), request(app).post('/branches').send({
      ...branch(),
      name: 'Otra matriz',
      folio_prefix: 'OTR'
    })]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    const created = results.find(r => r.status === 201).body;
    expect((await request(app).post('/branches').send({
      ...branch(),
      is_main: false,
      folio_prefix: created.folio_prefix
    })).status).toBe(409);
    expect((await request(app).put(`/branches/${created.id}`).send({
      ...created,
      is_active: false,
      expected_version: 1
    })).status).toBe(400);
  });
  test('users, branches and audit do not cross tenant boundaries', async () => {
    const u = await request(app).post('/users').send(userPayload());
    expect((await request(app).get('/users').set('x-tenant', 'other')).body.some(x => x.id === u.body.id)).toBe(false);
    expect((await request(app).put(`/users/${u.body.id}`).set('x-tenant', 'other').send(userPayload({
      expected_version: 1
    }))).status).toBe(404);
    const b = await request(app).post('/branches').send(branch());
    expect((await request(app).get('/branches').set('x-tenant', 'other')).body).toEqual([]);
    expect((await request(app).get('/audit').set('x-tenant', 'other')).body.total).toBe(0);
    expect((await request(app).put(`/branches/${b.body.id}`).set('x-tenant', 'other').send({
      ...branch(),
      expected_version: 1
    })).status).toBe(404);
  });
  test('auditors can filter actors without managing users, cannot erase or export without permission', async () => {
    await request(app).post('/users').send(userPayload());
    expect((await request(app).get('/audit/actors').set('x-user', 'viewer')).body).toHaveLength(1);
    expect((await request(app).get('/audit/entities').set('x-user', 'viewer')).body).toEqual(['user']);
    expect((await request(app).delete('/audit').set('x-user', 'viewer')).status).toBe(405);
    expect((await request(app).get('/audit?export=1').set('x-user', 'viewer')).status).toBe(403);
    expect((await request(app).get('/audit?entity=user&search=created')).body.total).toBe(1);
  });
  test('client audit cannot claim a verified server change or expose secrets', async () => {
    const r = await request(app).post('/audit').send({
      action: 'role.updated',
      details: {
        source: 'server',
        password: 'secret',
        smtp: {
          pass: 'hidden'
        }
      }
    });
    expect(r.status).toBe(201);
    const log = (await request(app).get('/audit')).body.items[0];
    expect(log.action).toBe('client.role.updated');
    expect(log.details.source).toBe('client');
    expect(log.details.password).toBe('[protegido]');
  });
  test('section saves preserve unrelated settings and detect concurrent writes', async () => {
    const results = await Promise.all([request(app).put('/config/section/reportSettings').send({
      expected_version: 1,
      value: {
        footer: 'Nuevo'
      }
    }), request(app).put('/config/section/regionalSettings').send({
      expected_version: 1,
      value: {
        timeZone: 'UTC',
        currencyCode: 'MXN',
        currencySymbol: '$'
      }
    })]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const stored = (await db.query('SELECT * FROM lab_configuration')).rows[0];
    expect(stored.integrations_settings.smtp.pass).toBe('secret-password');
    expect(stored.revision).toBe(2);
  });
  test('blank secrets preserve credentials and responses never disclose them', async () => {
    const r = await request(app).put('/config/section/integrations').send({
      expected_version: 1,
      value: {
        openaiApiKey: '',
        smtp: {
          host: 'changed.test',
          pass: ''
        }
      }
    });
    expect(r.status, r.body.error).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('secret-');
    const stored = (await db.query('SELECT integrations_settings FROM lab_configuration')).rows[0].integrations_settings;
    expect(stored.openaiApiKey).toBe('secret-ai-key');
    expect(stored.smtp.pass).toBe('secret-password');
    expect((await request(app).get('/config/administration')).body.integrations.openaiApiKeyConfigured).toBe(true);
  });
  test('region is validated and identity/logo updates remain in the same transaction', async () => {
    expect((await request(app).put('/config/section/regionalSettings').send({
      expected_version: 1,
      value: {
        timeZone: 'Nowhere',
        currencyCode: 'MXN',
        currencySymbol: '$'
      }
    })).status).toBe(400);
    const r = await request(app).put('/config/section/labInfo').send({
      expected_version: 1,
      value: {
        name: 'Nuevo laboratorio',
        logoUrl: '/new.png'
      }
    });
    expect(r.status, r.body.error).toBe(200);
    expect(r.body.uiSettings.logoUrl).toBe('/new.png');
    expect(r.body.regionalSettings.timeZone).toBe('America/Hermosillo');
  });
  test('revision trigger catches writes through other configuration clients', async () => {
    await db.query("UPDATE lab_configuration SET lab_info=lab_info||'{\"name\":\"Otra edición\"}'::jsonb");
    expect((await request(app).put('/config/section/labInfo').send({
      expected_version: 1,
      value: {
        name: 'Edición anterior'
      }
    })).status).toBe(409);
  });
  test('changed token versions revoke old sessions', async () => {
    await db.query('UPDATE users SET token_version=2 WHERE id=$1', [viewer]);
    expect((await request(app).get('/audit').set('x-user', 'viewer')).status).toBe(401);
    expect((await request(app).get('/audit').set('x-user', 'viewer').set('x-version', '2')).status).toBe(200);
  });
  test('real signed sessions use the tenant account and reject inactive or revoked accounts', async () => {
    const token = require('jsonwebtoken').sign({
      id: viewer,
      role: 'Administrador',
      tv: 1
    }, process.env.JWT_SECRET || 'devsecret', {
      expiresIn: '5m'
    });
    const call = () => request(sessionApp).get('/session').set('Authorization', `Bearer ${token}`);
    expect((await call()).body.role).toBe('Lectura');
    await db.query('UPDATE users SET is_active=false WHERE id=$1', [viewer]);
    expect((await call()).body.code).toBe('ACCOUNT_INACTIVE');
    expect((await call().set('x-tenant', 'other')).status).toBe(200);
    await db.query('UPDATE users SET is_active=true,token_version=2 WHERE id=$1', [viewer]);
    expect((await call()).body.code).toBe('TOKEN_VERSION_MISMATCH');
    expect((await request(sessionApp).get('/session').set('Authorization', 'Bearer invalid')).status).toBe(401);
  });
  test('delegated user managers cannot create or modify administrator accounts', async () => {
    await request(app).put('/roles/Lectura').send({
      expected_version: 1,
      permissions: {
        administration: ['manage_users']
      }
    });
    expect((await request(app).post('/users').set('x-user', 'viewer').send(userPayload({
      role: 'Administrador'
    }))).body.code).toBe('ADMIN_ACCOUNT_PROTECTED');
    expect((await request(app).put(`/users/${actor}`).set('x-user', 'viewer').send(userPayload({
      expected_version: 1
    }))).body.code).toBe('ADMIN_ACCOUNT_PROTECTED');
  });
  test('DeepSeek remains saved after masked responses and blank edits, without entering audit details', async () => {
    const secret = 'synthetic-deepseek-key-for-isolated-test';
    const saved = await request(app).put('/config/section/integrations').send({expected_version:1,value:{deepseekKey:secret}});
    expect(saved.status,saved.body.error).toBe(200);
    expect(saved.body.integrations.deepseekKey).toBeUndefined();
    expect(saved.body.integrations.deepseekKeyConfigured).toBe(true);
    expect((await db.query('SELECT integrations_settings FROM lab_configuration')).rows[0].integrations_settings.deepseekKey).toBe(secret);
    const loaded = await request(app).get('/config/administration');
    expect(loaded.body.integrations.deepseekKeyConfigured).toBe(true);
    const unchanged = await request(app).put('/config/section/integrations').send({expected_version:2,value:{deepseekKey:'',perplexityKey:'synthetic-perplexity-key-for-isolated-test'}});
    expect(unchanged.status,unchanged.body.error).toBe(200);
    expect(unchanged.body.integrations.deepseekKeyConfigured).toBe(true);
    const stored = (await db.query('SELECT integrations_settings FROM lab_configuration')).rows[0].integrations_settings;
    expect(stored.deepseekKey).toBe(secret);
    expect(stored.smtp.pass).toBe('secret-password');
    const logs = JSON.stringify((await db.query('SELECT details FROM system_audit_logs')).rows);
    expect(logs).not.toContain(secret);
    expect(logs).not.toContain('synthetic-perplexity-key-for-isolated-test');
  });

});
