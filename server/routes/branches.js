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
  inTransaction
} = require('../services/referrerPrices');
const {
  conflict,
  record
} = require('../services/administration');
const {
  AppError
} = require('../utils/errors');
const router = express.Router();
router.use(auth, requirePermission('administration', 'manage_branches'));
router.get('/', wrap(async (req, res) => res.json((await ap(req).query('SELECT * FROM branches ORDER BY is_main DESC,name,id')).rows)));
const fields = ['name', 'address', 'city', 'state', 'zip_code', 'country', 'phone', 'email', 'manager_name', 'operating_hours', 'folio_prefix', 'is_active', 'is_main'];
const schema = z.object({
  name: z.string().trim().min(2).max(200),
  address: z.string().trim().min(2).max(1000),
  city: z.string().trim().min(2).max(150),
  state: z.string().max(150).default(''),
  zip_code: z.string().max(20).default(''),
  country: z.string().max(100).default('México'),
  phone: z.string().trim().min(7).max(40),
  email: z.union([z.literal(''), z.string().email()]).default(''),
  manager_name: z.string().max(200).default(''),
  operating_hours: z.string().max(1000).default(''),
  folio_prefix: z.string().trim().regex(/^[A-Za-z0-9-]{0,15}$/).default(''),
  is_active: z.boolean().default(true),
  is_main: z.boolean().default(false),
  expected_version: z.number().int().positive().optional()
});
const save = wrap(async (req, res) => {
  const input = schema.parse(req.body),
    id = req.params.id ? z.string().uuid().parse(req.params.id) : null;
  const row = await inTransaction(ap(req), async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('administration.branches'))");
    const before = id ? (await db.query('SELECT * FROM branches WHERE id=$1 FOR UPDATE', [id])).rows[0] : null;
    if (id) conflict(before, input.expected_version);
    if (input.is_main && !input.is_active) throw new AppError(400, 'La matriz debe permanecer activa.', 'BRANCH_MAIN_INACTIVE');
    if (input.is_main && (await db.query('SELECT 1 FROM branches WHERE is_main AND is_active AND ($1::uuid IS NULL OR id<>$1)', [id])).rowCount) throw new AppError(409, 'Ya existe una matriz activa. Cambia primero su designación.', 'BRANCH_MAIN_EXISTS');
    if (input.folio_prefix && (await db.query('SELECT 1 FROM branches WHERE LOWER(folio_prefix)=LOWER($1) AND ($2::uuid IS NULL OR id<>$2)', [input.folio_prefix, id])).rowCount) throw new AppError(409, 'El prefijo ya pertenece a otra sucursal.', 'BRANCH_PREFIX_EXISTS');
    const values = fields.map(k => input[k]);
    const result = id ? await db.query(`UPDATE branches SET ${fields.map((k, i) => `${k}=$${i + 1}`).join(',')},revision=revision+1 WHERE id=$${values.length + 1} RETURNING *`, [...values, id]) : await db.query(`INSERT INTO branches(${fields.join(',')}) VALUES(${values.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, values);
    await record(db, req, id ? 'branch.updated' : 'branch.created', 'branch', result.rows[0].id, before, result.rows[0]);
    return result.rows[0];
  });
  res.status(id ? 200 : 201).json(row);
});
router.post('/', save);
router.put('/:id', save);
router.post('/seed-default', (_req, _res, next) => next(new AppError(405, 'Registra la sucursal con sus datos reales.', 'BRANCH_EXPLICIT_CREATE')));
router.delete('/:id', (_req, _res, next) => next(new AppError(405, 'Desactiva la sucursal para conservar sus registros.', 'BRANCH_DEACTIVATE_REQUIRED')));
module.exports = router;
