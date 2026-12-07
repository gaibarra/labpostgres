const express = require('express');
const {
  z
} = require('zod');
const auth = require('../middleware/auth');
const {
  requirePermission
} = require('../middleware/permissions');
const {
  ap,
  wrap
} = require('../services/adminHttp');
const {
  redact
} = require('../services/administration');
const {
  AppError
} = require('../utils/errors');
const router = express.Router();
router.use(auth);
// Client events are supplemental and cannot impersonate a server mutation.
router.post('/', wrap(async (req, res) => {
  const input = z.object({
    action: z.string().min(1).max(150),
    details: z.record(z.unknown()).optional()
  }).parse(req.body);
  const {
    rows
  } = await ap(req).query('INSERT INTO system_audit_logs(action,entity,details,performed_by) VALUES($1,$2,$3,$4) RETURNING id', [`client.${input.action}`, 'client', {
    ...redact(input.details || {}),
    source: 'client'
  }, req.user.id]);
  res.status(201).json(rows[0]);
}));
router.get('/actors', requirePermission('administration', 'view_audit_log'), wrap(async (req, res) => res.json((await ap(req).query("SELECT DISTINCT l.performed_by AS id,COALESCE(u.full_name,u.email,'Usuario histórico') AS name FROM system_audit_logs l LEFT JOIN users u ON u.id=l.performed_by WHERE l.performed_by IS NOT NULL ORDER BY name")).rows)));
router.get('/entities', requirePermission('administration', 'view_audit_log'), wrap(async (req, res) => res.json((await ap(req).query('SELECT DISTINCT entity FROM system_audit_logs WHERE entity IS NOT NULL ORDER BY entity')).rows.map(r => r.entity))));
router.get('/', requirePermission('administration', 'view_audit_log'), (req, res, next) => req.query.export === '1' ? requirePermission('administration', 'export_audit')(req, res, next) : next(), wrap(async (req, res) => {
  const page = Math.max(0, parseInt(req.query.page) || 0),
    size = Math.min(100, Math.max(1, parseInt(req.query.pageSize) || 25));
  const values = [],
    filters = [];
  const add = (sql, v) => {
    values.push(v);
    filters.push(sql.replaceAll('?', `$${values.length}`));
  };
  if (req.query.search) add('(l.action ILIKE ? OR l.entity_id ILIKE ? OR l.details::text ILIKE ?)', `%${String(req.query.search).slice(0, 200)}%`);
  if (req.query.user) add('l.performed_by=?', z.string().uuid().parse(req.query.user));
  if (req.query.entity) add('l.entity=?', String(req.query.entity));
  if (req.query.actionPrefix) add('l.action ILIKE ?', `${req.query.actionPrefix}%`);
  if (req.query.from) add('l.created_at>=?::timestamptz', z.string().datetime().parse(req.query.from));
  if (req.query.to) add('l.created_at<?::timestamptz', z.string().datetime().parse(req.query.to));
  const where = filters.length ? ' WHERE ' + filters.join(' AND ') : '';
  if (req.query.all === '1') throw new AppError(400, 'Exporta por páginas usando los filtros actuales.', 'AUDIT_PAGINATED_EXPORT');
  const total = (await ap(req).query(`SELECT count(*)::int AS total FROM system_audit_logs l${where}`, values)).rows[0].total;
  const {
    rows
  } = await ap(req).query(`SELECT l.*,COALESCE(u.full_name,u.email,'Usuario histórico') AS user_name FROM system_audit_logs l LEFT JOIN users u ON u.id=l.performed_by${where} ORDER BY l.created_at DESC,l.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, size, page * size]);
  res.json({
    items: rows.map(r => ({
      ...r,
      details: redact(r.details)
    })),
    total,
    page,
    pageSize: size
  });
}));
router.delete('/', requirePermission('administration', 'view_audit_log'), (_req, _res, next) => next(new AppError(405, 'La auditoría se conserva. El borrado general no está disponible.', 'AUDIT_PRESERVED')));
module.exports = router;
