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
const host = process.env.REFERRER_TEST_PGHOST;
const ledger = require('../services/financeLedger');
test.each(['-1', '0', 'NaN', '1.001', 'Infinity', '1e2'])('rejects invalid monetary input %s', value => expect(ledger.money.safeParse(value).success).toBe(false));
describe.skipIf(!host)('financial ledger on disposable PostgreSQL', () => {
  let master, db, app;
  const name = `finance_test_${process.pid}`,
    patient = randomUUID(),
    referrer = randomUUID(),
    order = randomUUID(),
    actor = randomUUID(),
    supplier = randomUUID(),
    reagent = randomUUID();
  beforeAll(async () => {
    if (!host.startsWith('/tmp/labg40-referrers-pg.')) throw Error('Disposable database required');
    const options = {
      host,
      port: 55479,
      user: userInfo().username
    };
    master = new Pool({
      ...options,
      database: 'postgres'
    });
    await master.query(`CREATE DATABASE ${name}`);
    db = new Pool({
      ...options,
      database: name
    });
    await db.query(`CREATE TABLE patients(id uuid PRIMARY KEY,full_name text,email text);CREATE TABLE referring_entities(id uuid PRIMARY KEY,name text);CREATE TABLE work_orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),patient_id uuid,referring_entity_id uuid,folio text,order_date timestamptz,status text,total_price numeric(12,2),anticipo numeric(12,2),selected_items jsonb);CREATE TABLE payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),work_order_id uuid,patient_id uuid,amount numeric(12,2),payment_date timestamptz DEFAULT now(),method text,notes text);CREATE TABLE expenses(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),expense_date date,concept text,category text,amount numeric(12,2));CREATE TABLE lab_configuration(id uuid DEFAULT gen_random_uuid(),regional_settings jsonb,created_at timestamptz DEFAULT now());CREATE TABLE system_audit_logs(id uuid DEFAULT gen_random_uuid(),action text,entity text,entity_id text,performed_by uuid,details jsonb,created_at timestamptz DEFAULT now());`);
    for (const file of ['019_create_reagents_finance_domain.sql', '020_add_max_stock_to_reagents.sql', '025_finance_integrity.sql']) await db.query(readFileSync(path.resolve(__dirname, '../../sql/tenant_migrations', file), 'utf8'));
    await db.query("INSERT INTO lab_configuration(regional_settings) VALUES('{\"timeZone\":\"America/Hermosillo\"}')");
    await db.query("INSERT INTO patients VALUES($1,'Paciente de prueba','test@example.test');", [patient]);
    await db.query("INSERT INTO referring_entities VALUES($1,'Institución')", [referrer]);
    await db.query("INSERT INTO suppliers(id,name) VALUES($1,'Proveedor')", [supplier]);
    await db.query("INSERT INTO reagents(id,name) VALUES($1,'Reactivo')", [reagent]);
    const cached = [];
    const auth = (req, res, next) => next();
    auth.requireAuth = auth;
    for (const [module, exports] of Object.entries({
      '../db': {
        pool: db
      },
      '../middleware/auth': auth
    })) {
      const file = require.resolve(module);
      cached.push([file, require.cache[file]]);
      require.cache[file] = {
        id: file,
        filename: file,
        loaded: true,
        exports
      };
    }
    const route = require.resolve('../routes/finance');
    delete require.cache[route];
    app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.tenantPool = db;
      req.user = {
        id: actor,
        role: 'Administrador'
      };
      next();
    });
    app.use('/finance', require(route));
    app.use((e, req, res, next) => res.status(e.status || 500).json({
      error: e.message,
      code: e.code
    }));
    for (const [file, old] of cached) {
      if (old) require.cache[file] = old;else delete require.cache[file];
    }
  });
  afterAll(async () => {
    await db?.end();
    if (master) {
      await master.query(`DROP DATABASE IF EXISTS ${name}`);
      await master.end();
    }
  });
  beforeEach(async () => {
    await db.query('TRUNCATE payments,expenses,work_orders,system_audit_logs,supplier_payments,reagent_inventory_movements,reagent_purchase_items,reagent_purchases,reagent_lots CASCADE');
    await db.query("INSERT INTO work_orders(id,patient_id,referring_entity_id,folio,order_date,status,total_price,anticipo) VALUES($1,$2,$3,'ORD-1','2026-01-05T12:00:00Z','Pendiente',100,20)", [order, patient, referrer]);
  });
  const pay = (amount, extra = {}) => request(app).post('/finance/payments').send({
    work_order_id: order,
    amount,
    payment_date: '2026-02-10T15:00:00Z',
    ...extra
  });
  test('receivables include advances exactly once and return numeric balances', async () => {
    await pay('30.10');
    const r = await request(app).get('/finance/receivables?page=1');
    expect(r.status, r.body.error).toBe(200);
    expect(r.body.data[0]).toMatchObject({
      paid_amount: 50.1,
      balance: 49.9,
      patient_name: 'Paciente de prueba'
    });
    expect(r.body.summary.pending).toBe('49.90');
  });
  test('rejects missing orders, negative amounts and overpayments', async () => {
    expect((await pay('-1')).status).toBe(400);
    expect((await pay('81')).body.code).toBe('PAYMENT_EXCEEDS_BALANCE');
    expect((await pay('1', {
      work_order_id: randomUUID()
    })).status).toBe(404);
    expect((await db.query('SELECT * FROM payments')).rowCount).toBe(0);
  });
  test('concurrent payments cannot exceed the remaining balance', async () => {
    const r = await Promise.all([pay('50'), pay('50')]);
    expect(r.map(x => x.status).sort()).toEqual([201, 409]);
  });
  test('repeated payment request is idempotent and conflicting reuse is rejected', async () => {
    const key = randomUUID();
    const r = await Promise.all([pay('10', {
      request_id: key
    }), pay('10', {
      request_id: key
    })]);
    expect(r[0].body.id).toBe(r[1].body.id);
    expect((await db.query('SELECT * FROM payments')).rowCount).toBe(1);
    expect((await pay('11', {
      request_id: key
    })).status).toBe(409);
  });
  test('cash flow uses payment dates and includes partially paid old orders', async () => {
    await pay('30');
    const r = await request(app).get('/finance/cash-flow?from=2026-02-01&to=2026-02-28');
    expect(r.status, r.body.error).toBe(200);
    expect(r.body.summary.income).toBe('30.00');
    expect(r.body.data[0].source).toBe('payment');
    const january = await request(app).get('/finance/cash-flow?from=2026-01-01&to=2026-01-31');
    expect(january.body.summary.income).toBe('20.00');
  });
  test('period boundaries use the configured timezone and include the final day', async () => {
    await pay('10', {
      payment_date: '2026-03-01T06:59:59Z'
    });
    await pay('10', {
      payment_date: '2026-03-01T07:00:00Z'
    });
    const r = await request(app).get('/finance/cash-flow?from=2026-02-28&to=2026-02-28');
    expect(r.body.summary.income).toBe('10.00');
    expect((await request(app).get('/finance/cash-flow?from=2026-02-28&to=2026-02-01')).status).toBe(400);
  });
  const expense = () => ({
    expense_date: '2026-02-12',
    description: 'Gasto de operación',
    category: 'Operación',
    amount: '15.25'
  });
  test('expenses reject stale edits and annulment preserves history without counting as cash outflow', async () => {
    const created = await request(app).post('/finance/expenses').send(expense());
    expect(created.status, created.body.error).toBe(201);
    const id = created.body.id;
    expect((await request(app).put(`/finance/expenses/${id}`).send({
      ...expense(),
      expected_version: 99
    })).status).toBe(409);
    expect((await request(app).post(`/finance/expenses/${id}/void`).send({
      reason: 'Captura duplicada',
      expected_version: 1
    })).status).toBe(200);
    const cash = await request(app).get('/finance/cash-flow?from=2026-02-01&to=2026-02-28');
    expect(Number(cash.body.summary.expenses)).toBe(0);
    expect((await db.query('SELECT * FROM expenses')).rowCount).toBe(1);
    expect((await db.query("SELECT * FROM system_audit_logs WHERE action='expense.voided'")).rowCount).toBe(1);
  });
  test('summaries cover all records beyond the current page', async () => {
    for (let n = 0; n < 30; n++) await pay('0.01');
    const r = await request(app).get('/finance/cash-flow?from=2026-02-01&to=2026-02-28&pageSize=10');
    expect(r.body.data).toHaveLength(10);
    expect(r.body.summary.total).toBe(30);
    expect(r.body.summary.income).toBe('0.30');
  });
  test('cancelled orders cannot be charged', async () => {
    await db.query("UPDATE work_orders SET status='Cancelada'");
    expect((await pay('10')).status).toBe(409);
    expect((await request(app).get('/finance/receivables')).body).toHaveLength(0);
  });
  test('supplier payments cannot exceed debt or target another supplier', async () => {
    const purchase = (await db.query('INSERT INTO reagent_purchases(supplier_id,total_amount) VALUES($1,20) RETURNING id', [supplier])).rows[0].id;
    const post = body => request(app).post('/finance/supplier-payments').send({
      purchase_id: purchase,
      ...body
    });
    expect((await post({
      amount: 21
    })).body.code).toBe('SUPPLIER_OVERPAYMENT');
    expect((await post({
      amount: 1,
      supplier_id: randomUUID()
    })).body.code).toBe('SUPPLIER_MISMATCH');
    expect((await post({
      amount: 20
    })).status).toBe(201);
    expect((await db.query('SELECT status FROM reagent_purchases WHERE id=$1', [purchase])).rows[0].status).toBe('paid');
  });
  test('purchase totals round with decimal arithmetic and update inventory atomically', async () => {
    const r = await request(app).post('/finance/purchases').send({
      supplier_id: supplier,
      items: [{
        reagent_id: reagent,
        lot_number: 'L1',
        quantity: 1,
        unit_cost: 1.005
      }]
    });
    expect(r.status, r.body.error).toBe(201);
    expect((await db.query('SELECT total_amount FROM reagent_purchases')).rows[0].total_amount).toBe('1.01');
    expect((await db.query('SELECT quantity_available FROM reagent_lots')).rows[0].quantity_available).toBe('1.000');
  });
  test('inventory does not accept another reagent for the selected lot or negative stock', async () => {
    const lot = (await db.query("INSERT INTO reagent_lots(reagent_id,lot_number,quantity_received,quantity_available) VALUES($1,'L1',1,1) RETURNING id", [reagent])).rows[0].id;
    expect((await request(app).post('/finance/inventory/movements').send({
      lot_id: lot,
      reagent_id: randomUUID(),
      movement_type: 'out',
      quantity: 1
    })).body.code).toBe('LOT_REAGENT_MISMATCH');
    expect((await request(app).post('/finance/inventory/movements').send({
      lot_id: lot,
      movement_type: 'out',
      quantity: 2
    })).status).toBe(400);
  });
  test('order edits preserve advances and cannot reduce totals below collected money', async () => {
    await pay('50');
    const update = require('../services/quoteOrders').updateOrder;
    await expect(update(db, order, {
      total_price: 60
    }, 'UPDATE work_orders SET total_price=$1 WHERE id=$2 RETURNING *', [60, order])).rejects.toMatchObject({
      code: 'ORDER_BELOW_PAID'
    });
    await expect(update(db, order, {
      anticipo: 30
    }, 'UPDATE work_orders SET anticipo=$1 WHERE id=$2 RETURNING *', [30, order])).rejects.toMatchObject({
      code: 'ADVANCE_IMMUTABLE'
    });
  });
  test('supplier payment retries preserve a single ledger entry', async () => {
    const purchase = (await db.query('INSERT INTO reagent_purchases(supplier_id,total_amount) VALUES($1,100) RETURNING id', [supplier])).rows[0].id;
    const body = {
      purchase_id: purchase,
      amount: 10,
      request_id: randomUUID()
    };
    const responses = await Promise.all([request(app).post('/finance/supplier-payments').send(body), request(app).post('/finance/supplier-payments').send(body)]);
    expect(responses[0].body.id).toBe(responses[1].body.id);
    expect((await db.query('SELECT * FROM supplier_payments')).rowCount).toBe(1);
  });
  test('supplier civil payment dates stay on the selected local day', async () => {
    await request(app).post('/finance/supplier-payments').send({
      supplier_id: supplier,
      amount: 10,
      payment_date: '2026-02-15'
    });
    const result = await request(app).get('/finance/cash-flow?from=2026-02-15&to=2026-02-15');
    expect(result.body.summary.expenses).toBe('10.00');
    expect(result.body.data[0].day).toBe('2026-02-15');
  });
});
