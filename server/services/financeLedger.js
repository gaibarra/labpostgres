const {
  z
} = require('zod');
const {
  AppError
} = require('../utils/errors');
const {
  inTransaction
} = require('./referrerPrices');
const {
  record,
  conflict
} = require('./administration');
const money = z.union([z.string(), z.number()]).transform(String).refine(v => /^\d{1,10}(\.\d{1,2})?$/.test(v) && Number(v) > 0, 'Indica un importe positivo con hasta dos decimales.');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v, 'Fecha inválida.');
const cancelled = "lower(COALESCE(wo.status,'')) NOT IN ('cancelada','cancelado','cancelled','canceled')";
const receivables = `SELECT wo.*,COALESCE(wo.anticipo,0)+COALESCE(pay.amount,0) AS paid_amount,COALESCE(wo.total_price,0)-COALESCE(wo.anticipo,0)-COALESCE(pay.amount,0) AS balance,
 p.full_name AS patient_name,COALESCE(to_jsonb(p)->>'phone_number',to_jsonb(p)->>'phone') AS patient_phone,p.email AS patient_email,r.name AS referrer_name
 FROM work_orders wo LEFT JOIN LATERAL(SELECT sum(amount) AS amount FROM payments WHERE work_order_id=wo.id) pay ON true
 LEFT JOIN patients p ON p.id=wo.patient_id LEFT JOIN referring_entities r ON r.id=COALESCE(NULLIF(to_jsonb(wo)->>'referring_entity_id',''),NULLIF(to_jsonb(wo)->>'referrer_id',''))::uuid WHERE ${cancelled}`;
async function range(db, query) {
  const tz = (await db.query("SELECT regional_settings->>'timeZone' AS tz FROM lab_configuration ORDER BY created_at LIMIT 1")).rows[0]?.tz || 'America/Hermosillo';
  const parse = (v, end) => {
    if (!v) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return {
      value: date.parse(v),
      civil: true,
      end
    };
    if (!Number.isFinite(Date.parse(v))) throw new AppError(400, 'El periodo contiene una fecha inválida.', 'FINANCE_DATE');
    return {
      value: new Date(v).toISOString(),
      civil: false,
      end
    };
  };
  const a = parse(query.from, false),
    b = parse(query.to, true);
  const expr = (v, n) => !v ? `$${n}::timestamptz` : v.civil ? `(($${n}::date${v.end ? "+1" : ''})::timestamp AT TIME ZONE $3)` : `$${n}::timestamptz${v.end ? "+interval '1 microsecond'" : ''}`;
  const r = (await db.query(`SELECT ${expr(a, 1)} AS start,${expr(b, 2)} AS finish,$3::text AS timezone`, [a?.value || null, b?.value || null, tz])).rows[0];
  if (r.start && r.finish && r.start >= r.finish) throw new AppError(400, 'La fecha inicial debe ser anterior a la final.', 'FINANCE_RANGE');
  return r;
}
async function listReceivables(db, query) {
  const r = await range(db, query),
    values = [r.start, r.finish];
  let where = "WHERE ($1::timestamptz IS NULL OR order_date >= $1) AND ($2::timestamptz IS NULL OR order_date < $2)";
  if (query.status === 'pending') where += ' AND balance>0';
  if (query.status === 'paid') where += ' AND balance<=0';
  if (query.search) {
    values.push(`%${String(query.search).slice(0, 200)}%`);
    where += ` AND (folio ILIKE $${values.length} OR patient_name ILIKE $${values.length} OR referrer_name ILIKE $${values.length})`;
  }
  if (query.entityId) {
    values.push(z.string().uuid().parse(query.entityId));
    where += query.entityType === 'patient' ? ` AND patient_id=$${values.length}` : ` AND referring_entity_id=$${values.length}`;
  }
  const base = `WITH ledger AS (${receivables})`;
  const page = Math.max(1, Number.parseInt(query.page) || 1),
    size = Math.min(100, Math.max(1, Number.parseInt(query.pageSize) || 25));
  const summary = (await db.query(`${base} SELECT count(*)::int AS total,COALESCE(sum(GREATEST(balance,0)),0) AS pending,COALESCE(sum(paid_amount),0) AS paid FROM ledger ${where}`, values)).rows[0];
  const {
    rows
  } = await db.query(`${base} SELECT * FROM ledger ${where} ORDER BY order_date DESC,id ${query.page ? `LIMIT ${size} OFFSET ${(page - 1) * size}` : ''}`, values);
  const data = rows.map(row => ({
    ...row,
    total_price: Number(row.total_price),
    paid_amount: Number(row.paid_amount),
    balance: Number(row.balance),
    patient: {
      full_name: row.patient_name,
      email: row.patient_email,
      phone: row.patient_phone
    },
    referrer: {
      name: row.referrer_name
    }
  }));
  return query.page ? {
    data,
    summary,
    meta: {
      page,
      pageSize: size,
      total: summary.total,
      totalPages: Math.max(1, Math.ceil(summary.total / size))
    }
  } : data;
}
const events = `SELECT 'advance:'||wo.id AS id,wo.order_date AS occurred_at,'income'::text AS type,'advance'::text AS source,'Anticipo · '||COALESCE(wo.folio,'Sin folio') AS description,COALESCE(wo.anticipo,0) AS amount FROM work_orders wo WHERE COALESCE(wo.anticipo,0)<>0
 UNION ALL SELECT 'payment:'||p.id,p.payment_date,'income','payment','Abono · '||COALESCE(wo.folio,'Sin folio'),p.amount FROM payments p LEFT JOIN work_orders wo ON wo.id=p.work_order_id
 UNION ALL SELECT 'expense:'||e.id,e.expense_date::timestamp AT TIME ZONE $3,'expense','expense',COALESCE(e.concept,to_jsonb(e)->>'description','Gasto operativo'),e.amount FROM expenses e WHERE e.voided_at IS NULL
 UNION ALL SELECT 'supplier:'||p.id,p.payment_date,'expense','supplier_payment','Pago a proveedor · '||s.name,p.amount FROM supplier_payments p JOIN suppliers s ON s.id=p.supplier_id`;
async function cashFlow(db, query) {
  const r = await range(db, query),
    values = [r.start, r.finish, r.timezone],
    base = `WITH movements AS (${events}), filtered AS (SELECT * FROM movements WHERE ($1::timestamptz IS NULL OR occurred_at >= $1) AND ($2::timestamptz IS NULL OR occurred_at < $2)${query.type === 'income' ? " AND type='income'" : ''})`;
  const summary = (await db.query(`${base} SELECT count(*)::int AS total,COALESCE(sum(amount) FILTER(WHERE type='income'),0) AS income,COALESCE(sum(amount) FILTER(WHERE type='expense'),0) AS expenses,COALESCE(sum(CASE WHEN type='income' THEN amount ELSE -amount END),0) AS net FROM filtered`, values)).rows[0];
  const page = Math.max(1, parseInt(query.page) || 1),
    size = Math.min(100, Math.max(1, parseInt(query.pageSize) || 25));
  const rows = (await db.query(`${base} SELECT *,to_char(occurred_at AT TIME ZONE $3,'YYYY-MM-DD') AS day FROM filtered ORDER BY occurred_at DESC,id LIMIT ${size} OFFSET ${(page - 1) * size}`, values)).rows;
  return {
    data: rows,
    summary,
    timezone: r.timezone,
    meta: {
      page,
      pageSize: size,
      total: summary.total,
      totalPages: Math.max(1, Math.ceil(summary.total / size))
    }
  };
}
async function payment(db, req) {
  const input = z.object({
    work_order_id: z.string().uuid(),
    amount: money,
    payment_date: z.string().datetime({
      offset: true
    }).optional(),
    notes: z.string().max(2000).optional(),
    method: z.enum(['Efectivo', 'Tarjeta', 'Transferencia', 'Otro']).optional(),
    request_id: z.string().uuid().optional()
  }).parse(req.body);
  return inTransaction(db, async c => {
    if (input.request_id) {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.request_id]);
      const old = (await c.query('SELECT * FROM payments WHERE request_id=$1', [input.request_id])).rows[0];
      if (old) {
        if (old.work_order_id !== input.work_order_id || Number(old.amount) !== Number(input.amount)) throw new AppError(409, 'La referencia ya corresponde a otro pago.', 'PAYMENT_KEY_CONFLICT');
        return old;
      }
    }
    const order = (await c.query('SELECT * FROM work_orders WHERE id=$1 FOR UPDATE', [input.work_order_id])).rows[0];
    if (!order) throw new AppError(404, 'Orden no encontrada.', 'ORDER_NOT_FOUND');
    if (/cancelad|cancelled|canceled/i.test(order.status || '')) throw new AppError(409, 'No se puede cobrar una orden cancelada.', 'ORDER_CANCELLED');
    const available = (await c.query('SELECT COALESCE($1::numeric,0)-COALESCE($2::numeric,0)-COALESCE(sum(amount),0) >= $3::numeric AS allowed FROM payments WHERE work_order_id=$4', [order.total_price, order.anticipo, input.amount, order.id])).rows[0].allowed;
    if (!available) throw new AppError(409, 'El importe supera el saldo actual. Actualiza la cuenta antes de cobrar.', 'PAYMENT_EXCEEDS_BALANCE');
    const row = (await c.query('INSERT INTO payments(work_order_id,patient_id,amount,payment_date,notes,method,request_id) VALUES($1,$2,$3,COALESCE($4::timestamptz,now()),$5,$6,$7) RETURNING *', [order.id, order.patient_id, input.amount, input.payment_date || null, input.notes || null, input.method || null, input.request_id || null])).rows[0];
    await record(c, req, 'payment.created', 'payment', row.id, null, row);
    return row;
  });
}
const expenseBody = z.object({
  expense_date: date,
  description: z.string().trim().min(1).max(500),
  category: z.string().trim().min(1).max(120),
  amount: money,
  provider: z.string().max(250).optional(),
  notes: z.string().max(2000).optional(),
  expected_version: z.number().int().positive().optional()
});
async function expense(db, req, id) {
  const value = expenseBody.parse(req.body);
  return inTransaction(db, async c => {
    const before = id ? (await c.query('SELECT * FROM expenses WHERE id=$1 FOR UPDATE', [id])).rows[0] : null;
    if (id) {
      conflict(before, value.expected_version);
      if (before.voided_at) throw new AppError(409, 'El gasto ya está anulado.', 'EXPENSE_VOID');
    }
    const row = (await c.query(id ? 'UPDATE expenses SET expense_date=$1,concept=$2,category=$3,amount=$4,provider=$5,notes=$6,revision=revision+1 WHERE id=$7 RETURNING *' : 'INSERT INTO expenses(expense_date,concept,category,amount,provider,notes) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [value.expense_date, value.description, value.category, value.amount, value.provider || null, value.notes || null, ...(id ? [id] : [])])).rows[0];
    await record(c, req, id ? 'expense.updated' : 'expense.created', 'expense', row.id, before, row);
    return row;
  });
}
async function voidExpense(db, req) {
  const body = z.object({
    reason: z.string().trim().min(5).max(500),
    expected_version: z.number().int().positive()
  }).parse(req.body);
  return inTransaction(db, async c => {
    const before = (await c.query('SELECT * FROM expenses WHERE id=$1 FOR UPDATE', [z.string().uuid().parse(req.params.id)])).rows[0];
    conflict(before, body.expected_version);
    if (before.voided_at) throw new AppError(409, 'El gasto ya está anulado.', 'EXPENSE_VOID');
    const row = (await c.query('UPDATE expenses SET voided_at=now(),void_reason=$1,revision=revision+1 WHERE id=$2 RETURNING *', [body.reason, before.id])).rows[0];
    await record(c, req, 'expense.voided', 'expense', row.id, before, row);
    return row;
  });
}
const snapshot = fn => (db, query) => inTransaction(db, async c => {
  await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  return fn(c, query);
});
module.exports = {
  money,
  date,
  range,
  listReceivables: snapshot(listReceivables),
  cashFlow: snapshot(cashFlow),
  payment,
  expense,
  voidExpense
};
