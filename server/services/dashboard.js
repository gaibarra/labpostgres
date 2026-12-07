const { AppError } = require('../utils/errors');

const OPEN_STATUSES = ['Pendiente', 'Procesando', 'Concluida', 'Reportada'];
const STATUS_COLORS = { Pendiente: '#D97706', Procesando: '#EA580C', Concluida: '#2563EB', Reportada: '#16A34A', Entregada: '#059669', Cancelada: '#DC2626' };
const ACCESS = {
  ordersRead: ['work_orders', 'read'], ordersCreate: ['work_orders', 'create'],
  patientsRead: ['patients', 'read'], patientsCreate: ['patients', 'create'],
  studiesRead: ['studies', 'read'], packagesRead: ['packages', 'read'],
  referrersRead: ['referrers', 'read'], financeRead: ['finance', 'read']
};

function parseDays(value = 30) {
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > 366) throw new AppError(400, 'Periodo inválido', 'INVALID_PERIOD');
  return days;
}

async function dashboardContext(db, days = 30, now = new Date()) {
  const { rows } = await db.query(`SELECT lab_info->>'name' AS name, regional_settings->>'timeZone' AS timezone,
    regional_settings->>'currency' AS currency FROM lab_configuration ORDER BY created_at ASC LIMIT 1`);
  const config = rows[0] || {};
  const timeZone = config.timezone || 'America/Hermosillo';
  try { new Intl.DateTimeFormat('es-MX', { timeZone }).format(now); }
  catch { throw new AppError(422, 'Revisa la zona horaria configurada del laboratorio', 'INVALID_TIME_ZONE'); }
  const { rows: bounds } = await db.query(`WITH local AS (SELECT ($1::timestamptz AT TIME ZONE $2)::date AS day)
    SELECT day::text AS "localDate", (day::timestamp AT TIME ZONE $2) AS today,
      ((day + 1)::timestamp AT TIME ZONE $2) AS until,
      ((day - ($3::int - 1))::timestamp AT TIME ZONE $2) AS since,
      ((day - 6)::timestamp AT TIME ZONE $2) AS week
    FROM local`, [now.toISOString(), timeZone, parseDays(days)]);
  return { ...bounds[0], timeZone, currency: /^[A-Z]{3}$/.test(config.currency || '') ? config.currency : 'MXN', labName: config.name || 'Laboratorio', days, generatedAt: now.toISOString() };
}

async function dashboardStats(db, context) {
  const { since, until, today, week, days, timeZone } = context;
  const [counts, statuses, daily, top] = await Promise.all([
    db.query(`SELECT COUNT(*) FILTER (WHERE order_date >= $1 AND order_date < $2)::int AS "ordersToday",
      COUNT(*) FILTER (WHERE order_date >= $3 AND order_date < $2)::int AS "ordersWeek",
      COUNT(*) FILTER (WHERE order_date >= $4 AND order_date < $2)::int AS "ordersPeriod",
      COUNT(*) FILTER (WHERE status = 'Pendiente' AND order_date < $2)::int AS pending,
      COUNT(*) FILTER (WHERE status = 'Procesando' AND order_date < $2)::int AS processing,
      COUNT(*) FILTER (WHERE status = 'Concluida' AND order_date < $2)::int AS concluded,
      COUNT(*) FILTER (WHERE status = 'Reportada' AND order_date < $2)::int AS ready
      FROM work_orders`, [today, until, week, since]),
    db.query(`SELECT COALESCE(status, 'Sin estado') AS name, COUNT(*)::int AS value FROM work_orders
      WHERE order_date >= $1 AND order_date < $2 GROUP BY status ORDER BY count(*) DESC, status`, [since, until]),
    db.query(`SELECT (order_date AT TIME ZONE $3)::date::text AS date, COUNT(*)::int AS orders
      FROM work_orders WHERE order_date >= $1 AND order_date < $2 GROUP BY 1 ORDER BY 1`, [since, until, timeZone]),
    db.query(`WITH items AS (
      SELECT CASE COALESCE(item->>'type', item->>'item_type') WHEN 'analysis' THEN 'study'
        ELSE COALESCE(item->>'type', item->>'item_type', 'unknown') END AS type,
        COALESCE(NULLIF(item->>'id',''), NULLIF(item->>'item_id','')) AS id,
        COALESCE(NULLIF(item->>'nombre',''), NULLIF(item->>'name',''), 'Sin nombre') AS name
      FROM work_orders CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(selected_items) = 'array' THEN selected_items ELSE '[]'::jsonb END) item
      WHERE order_date >= $1 AND order_date < $2 AND status IS DISTINCT FROM 'Cancelada'
    ) SELECT type, id, MAX(name) AS study_name, COUNT(*)::int AS count FROM items
      GROUP BY type, id, CASE WHEN id IS NULL THEN name END ORDER BY count DESC, type, id LIMIT 5`, [since, until])
  ]);
  const data = statuses.rows.map(r => ({ ...r, color: STATUS_COLORS[r.name] || '#64748B' }));
  const total = counts.rows[0].ordersPeriod;
  const completed = data.filter(r => ['Reportada', 'Entregada'].includes(r.name)).reduce((n, r) => n + r.value, 0);
  const byDate = new Map(daily.rows.map(r => [r.date, r.orders]));
  const dates = Array.from({ length: days }, (_, i) => {
    const date = new Date(`${context.localDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - days + 1 + i);
    const key = date.toISOString().slice(0, 10);
    return { date: key, orders: byDate.get(key) || 0 };
  });
  return { ...context, ...counts.rows[0], dailyOrders: dates, topStudies: top.rows,
    completionRate: total ? Math.round(completed * 1000 / total) / 10 : null,
    statusSummary: { data, total, period: `${days} días` } };
}

async function dashboardFinance(db, context) {
  // Existing accounting model: anticipo is separate from payments. Its only historical date is order_date.
  const { rows } = await db.query(`WITH paid AS (
      SELECT work_order_id, SUM(amount) AS amount FROM payments WHERE payment_date < $2 GROUP BY work_order_id
    ), orders AS (
      SELECT wo.*, COALESCE((to_jsonb(wo)->>'anticipo')::numeric, 0) AS advance,
        COALESCE(paid.amount, 0) AS payments FROM work_orders wo LEFT JOIN paid ON paid.work_order_id = wo.id
      WHERE wo.status IS DISTINCT FROM 'Cancelada'
    ), receipts AS (
      SELECT p.payment_date AS date, p.amount FROM payments p JOIN orders wo ON wo.id = p.work_order_id
      UNION ALL SELECT order_date, advance FROM orders
    ) SELECT
      (SELECT COALESCE(SUM(total_price),0) FROM orders WHERE order_date >= $1 AND order_date < $2) AS "orderAmount",
      (SELECT COALESCE(SUM(amount),0) FROM receipts WHERE date >= $1 AND date < $2) AS "collectionsPeriod",
      (SELECT COALESCE(SUM(amount),0) FROM receipts WHERE date >= $3 AND date < $2) AS "collectionsToday",
      (SELECT COALESCE(SUM(GREATEST(COALESCE(total_price,0) - advance - payments,0)),0)
        FROM orders WHERE order_date < $2) AS "outstandingBalance"`, [context.since, context.until, context.today]);
  return { ...context, ...Object.fromEntries(Object.entries(rows[0]).map(([key, value]) => [key, Number(value)])) };
}

async function dashboardOrders(db, context, { attention = false, limit = 5 } = {}) {
  const { rows } = await db.query(`SELECT wo.id, wo.folio, wo.status, wo.order_date, wo.created_at,
    COALESCE(NULLIF(to_jsonb(p)->>'full_name',''), NULLIF(CONCAT_WS(' ', to_jsonb(p)->>'first_name', to_jsonb(p)->>'last_name'),'')) AS patient_name
    FROM work_orders wo LEFT JOIN patients p ON p.id = wo.patient_id
    WHERE wo.order_date < $1 ${attention ? 'AND wo.status = ANY($3::text[])' : ''}
    ORDER BY wo.order_date ${attention ? 'ASC' : 'DESC'}, wo.id LIMIT $2`,
  attention ? [context.until, limit, OPEN_STATUSES] : [context.until, limit]);
  return rows;
}

function registerDashboardRoutes(router, { auth, requirePermission, activePool }) {
  async function allowed(req, res, module, action) {
    return new Promise((resolve, reject) => {
      requirePermission(module, action)(req, res, err => {
        if (!err) resolve(true);
        else if (err.status === 403 || err.statusCode === 403) resolve(false);
        else reject(err);
      });
    });
  }
  const wrap = fn => async (req, res, next) => { try { await fn(req, res); } catch (err) { next(err); } };
  router.get('/dashboard-access', auth, wrap(async (req, res) => {
    const permissions = {};
    for (const [key, [module, action]] of Object.entries(ACCESS)) permissions[key] = await allowed(req, res, module, action);
    const context = await dashboardContext(activePool(req));
    res.json({ permissions, context });
  }));
  router.get('/stats', auth, requirePermission('work_orders', 'read'), wrap(async (req, res) => {
    const db = activePool(req);
    res.json(await dashboardStats(db, await dashboardContext(db, parseDays(req.query.days))));
  }));
  router.get('/dashboard-finance', auth, requirePermission('finance', 'read'), wrap(async (req, res) => {
    const db = activePool(req);
    res.json(await dashboardFinance(db, await dashboardContext(db, parseDays(req.query.days))));
  }));
  router.get('/status-summary', auth, requirePermission('work_orders', 'read'), wrap(async (req, res) => {
    const db = activePool(req);
    const context = await dashboardContext(db, parseDays(req.query.days));
    const { rows } = await db.query(`SELECT COALESCE(status, 'Sin estado') AS name, COUNT(*)::int AS value
      FROM work_orders WHERE order_date >= $1 AND order_date < $2 GROUP BY status ORDER BY count(*) DESC`, [context.since, context.until]);
    res.json({ data: rows.map(r => ({ ...r, color: STATUS_COLORS[r.name] || '#64748B' })), total: rows.reduce((n, r) => n + r.value, 0), period: `${context.days} días` });
  }));
  for (const route of ['/recent', '/attention']) router.get(route, auth, requirePermission('work_orders', 'read'), wrap(async (req, res) => {
    const db = activePool(req);
    const limit = Number(req.query.limit || (route === '/attention' ? 10 : 5));
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new AppError(400, 'Límite inválido', 'INVALID_LIMIT');
    res.json(await dashboardOrders(db, await dashboardContext(db), { attention: route === '/attention', limit }));
  }));
}

module.exports = { dashboardContext, dashboardStats, dashboardFinance, dashboardOrders, registerDashboardRoutes, parseDays, OPEN_STATUSES };
