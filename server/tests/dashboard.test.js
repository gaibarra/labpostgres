const { randomUUID } = require('node:crypto');
const { userInfo } = require('node:os');
const express = require('express');
const request = require('supertest');
const { Pool } = require('pg');
const { dashboardContext, dashboardStats, dashboardFinance, dashboardOrders, registerDashboardRoutes, parseDays } = require('../services/dashboard');
const { appendOrderFilters } = require('../services/orderFilters');
const { AppError } = require('../utils/errors');

test('validates periods and navigation filters before querying SQL', () => {
  expect(parseDays()).toBe(30);
  for (const value of ['0', '-1', '400', 'x', '1.5']) expect(() => parseDays(value)).toThrow();
  const params = [], filters = [];
  appendOrderFilters({ status: 'Pendiente', from: '2026-12-06T07:00:00Z', until: '2026-12-07T07:00:00Z', attention: '1' }, params, filters);
  expect(params[0]).toBe('Pendiente');
  expect(filters.join(' ')).toContain('wo.order_date < $3');
  expect(() => appendOrderFilters({ status: "' OR true" }, [], [])).toThrow();
  expect(() => appendOrderFilters({ from: 'invalid' }, [], [])).toThrow();
  expect(() => appendOrderFilters({ from: '2026-12-07T00:00:00Z', until: '2026-12-06T00:00:00Z' }, [], [])).toThrow();
});

test('financial endpoint refuses an orders-only user without making queries', async () => {
  const query = vi.fn();
  const app = express();
  registerDashboardRoutes(app, {
    auth: (req, res, next) => next(), activePool: () => ({ query }),
    requirePermission: (module) => (req, res, next) => next(module === 'finance' ? new AppError(403, 'Permiso denegado') : undefined)
  });
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  expect((await request(app).get('/dashboard-finance')).status).toBe(403);
  expect(query).not.toHaveBeenCalled();
});

const host = process.env.DASHBOARD_TEST_PGHOST;
describe.skipIf(!host)('dashboard on disposable PostgreSQL', () => {
  let admin, db;
  const now = new Date('2026-12-07T02:00:00Z'); // Still Dec 6 in Hermosillo.
  const opts = { host, port: Number(process.env.DASHBOARD_TEST_PGPORT || 55468), user: userInfo().username };
  const database = `dashboard_test_${process.pid}`;
  const orderIds = [];
  beforeAll(async () => {
    if (!host.startsWith('/tmp/labg40-dashboard-pg.')) throw new Error('Disposable PostgreSQL cluster required');
    admin = new Pool({ ...opts, database: 'postgres' });
    await admin.query(`CREATE DATABASE ${database}`);
    db = new Pool({ ...opts, database });
    await db.query(`CREATE TABLE lab_configuration(lab_info jsonb, regional_settings jsonb, created_at timestamptz DEFAULT now());
      INSERT INTO lab_configuration VALUES('{"name":"Laboratorio de prueba"}', '{"timeZone":"America/Hermosillo","currency":"MXN"}', now());
      CREATE TABLE patients(id uuid PRIMARY KEY, full_name text);
      CREATE TABLE work_orders(id uuid PRIMARY KEY, folio text, patient_id uuid, order_date timestamptz, created_at timestamptz DEFAULT now(), status text, selected_items jsonb, total_price numeric, anticipo numeric);
      CREATE TABLE payments(id uuid PRIMARY KEY, work_order_id uuid, amount numeric, payment_date timestamptz);
      CREATE TABLE roles_permissions(role_name text, permissions jsonb);
      INSERT INTO roles_permissions VALUES('Personalizado', '{"work_orders":["read"],"patients":["read"]}');`);
    const patient = randomUUID();
    await db.query('INSERT INTO patients VALUES($1,$2)', [patient, 'Paciente de prueba']);
    const sample = [{ id: 'study-1', type: 'study', nombre: 'Biometría hemática' }, { id: 'pack-1', type: 'package', nombre: 'Perfil completo' }];
    for (let i = 0; i < 8; i++) {
      const id = randomUUID(); orderIds.push(id);
      await db.query('INSERT INTO work_orders VALUES($1,$2,$3,$4,$4,$5,$6,100,20)', [id, `F-${i}`, patient, `2026-12-06T${String(8 + i).padStart(2, '0')}:00:00Z`, i === 7 ? 'Cancelada' : i === 6 ? 'Entregada' : 'Pendiente', JSON.stringify(sample)]);
    }
    for (const [date, status] of [['2026-10-01T12:00:00Z', 'Reportada'], ['2026-12-06T06:59:59Z', 'Procesando'], ['2026-12-07T07:00:00Z', 'Pendiente']]) {
      await db.query('INSERT INTO work_orders VALUES($1,$2,$3,$4,$4,$5,$6,100,0)', [randomUUID(), date, patient, date, status, '[]']);
    }
    await db.query(`INSERT INTO payments VALUES($1,$2,30,'2026-12-06T17:00:00Z'),($3,$4,50,'2026-12-06T18:00:00Z'),($5,$2,999,'2026-12-08T17:00:00Z')`, [randomUUID(), orderIds[0], randomUUID(), orderIds[7], randomUUID()]);
  });
  afterAll(async () => {
    if (db) await db.end();
    if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${database}`); await admin.end(); }
  });

  test('uses local day boundaries, complete daily totals, zero days and a precise rate', async () => {
    const context = await dashboardContext(db, 7, now);
    expect(context.localDate).toBe('2026-12-06');
    expect(context.today.toISOString()).toBe('2026-12-06T07:00:00.000Z');
    expect(context.until.toISOString()).toBe('2026-12-07T07:00:00.000Z');
    const stats = await dashboardStats(db, context);
    expect(stats.ordersToday).toBe(8);
    expect(stats.ordersPeriod).toBe(9);
    expect(stats.dailyOrders).toHaveLength(7);
    expect(stats.dailyOrders.at(-1).orders).toBe(8); // Never restricted to five recent rows.
    expect(stats.dailyOrders[0].orders).toBe(0);
    expect(stats.dailyOrders.reduce((n, row) => n + row.orders, 0)).toBe(stats.ordersPeriod);
    expect(stats.ready).toBe(1); // Old pending delivery is outside the 7-day period.
    expect(stats.completionRate).toBe(11.1);
    expect(stats).not.toHaveProperty('revenueToday');
    expect(stats).not.toHaveProperty('avgDeliveryTimeHours');
    expect(stats.topStudies).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'study-1', type: 'study', study_name: 'Biometría hemática', count: 7 }),
      expect.objectContaining({ id: 'pack-1', type: 'package', count: 7 })
    ]));
  });
  test('counts receipts by payment date, separates advances, and excludes cancellations and future payments', async () => {
    const result = await dashboardFinance(db, await dashboardContext(db, 7, now));
    expect(result.orderAmount).toBe(800);
    expect(result.collectionsToday).toBe(170); // 7 x 20 advance + 30 payment.
    expect(result.collectionsPeriod).toBe(170);
    expect(result.outstandingBalance).toBe(730); // 900 - 140 advances - 30 payment, all historical active orders.
  });
  test('attention includes oldest open orders and only returns dashboard fields', async () => {
    const rows = await dashboardOrders(db, await dashboardContext(db, 7, now), { attention: true, limit: 10 });
    expect(rows[0].status).toBe('Reportada');
    expect(rows).toHaveLength(8);
    expect(rows[0].patient_name).toBe('Paciente de prueba');
    expect(rows[0]).not.toHaveProperty('total_price');
    expect(rows[0]).not.toHaveProperty('selected_items');
    expect(rows.every(r => !['Entregada', 'Cancelada'].includes(r.status))).toBe(true);
  });
  test('filter links select exactly the same rows as today and status metrics', async () => {
    const c = await dashboardContext(db, 7, now);
    const params = [], filters = [];
    appendOrderFilters({ from: c.today.toISOString(), until: c.until.toISOString() }, params, filters);
    const { rows } = await db.query(`SELECT COUNT(*)::int AS n FROM work_orders wo WHERE ${filters.join(' AND ')}`, params);
    expect(rows[0].n).toBe(8);
  });
  test('custom role sees effective permissions and cannot retrieve finance', async () => {
    // Avoid db.js startup probes: all permission reads must use the disposable database.
    const dbPath = require.resolve('../db');
    const permissionsPath = require.resolve('../middleware/permissions');
    const cachedDb = require.cache[dbPath];
    const cachedPermissions = require.cache[permissionsPath];
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { pool: db } };
    delete require.cache[permissionsPath];
    const { requirePermission } = require('../middleware/permissions');
    if (cachedDb) require.cache[dbPath] = cachedDb; else delete require.cache[dbPath];
    if (cachedPermissions) require.cache[permissionsPath] = cachedPermissions; else delete require.cache[permissionsPath];
    const app = express();
    registerDashboardRoutes(app, {
      auth: (req, res, next) => { req.user = { id: randomUUID(), role: 'Personalizado' }; req.auth = { tenant_id: 'dashboard-test' }; req.tenantPool = db; next(); },
      activePool: req => req.tenantPool, requirePermission
    });
    app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
    const response = await request(app).get('/dashboard-access');
    expect(response.status).toBe(200);
    expect(response.body.permissions.ordersRead).toBe(true);
    expect(response.body.permissions.financeRead).toBe(false);
    expect(response.body.permissions.patientsCreate).toBe(false);
    expect((await request(app).get('/dashboard-finance')).status).toBe(403);
    const stats = await request(app).get('/stats?days=7');
    expect(stats.status).toBe(200);
    expect(stats.body).not.toHaveProperty('collectionsToday');
    expect((await request(app).get('/stats?days=-1')).status).toBe(400);
  });
  test('timezone boundaries also respect daylight saving transitions', async () => {
    await db.query(`UPDATE lab_configuration SET regional_settings='{"timeZone":"America/New_York"}'`);
    try {
      const c = await dashboardContext(db, 7, new Date('2026-03-08T18:00:00Z'));
      expect((c.until - c.today) / 3600000).toBe(23);
    } finally { await db.query(`UPDATE lab_configuration SET regional_settings='{"timeZone":"America/Hermosillo","currency":"MXN"}'`); }
  });
});
