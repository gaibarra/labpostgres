const express = require('express');
const auth = require('../middleware/auth');
const {
  requirePermission
} = require('../middleware/permissions');
const {
  AppError
} = require('../utils/errors');
const {
  ap,
  wrap,
  pagination
} = require('../services/adminHttp');
const service = require('../services/administration');
const router = express.Router();
router.use(auth, requirePermission('administration', 'manage_users'));
router.get('/', wrap(async (req, res) => {
  const {
      page,
      size
    } = pagination(req.query),
    params = [`%${String(req.query.search || '').slice(0, 200)}%`];
  let where = "WHERE (u.full_name ILIKE $1 OR u.email ILIKE $1 OR p.role ILIKE $1)";
  if (req.query.role) {
    params.push(req.query.role);
    where += ` AND p.role=$${params.length}`;
  }
  if (['active', 'inactive'].includes(req.query.status)) {
    params.push(req.query.status === 'active');
    where += ` AND u.is_active=$${params.length}`;
  }
  const base = `FROM users u ${service.profileJoin} ${where}`;
  const total = (await ap(req).query(`SELECT count(*)::int AS total ${base}`, params)).rows[0].total;
  const {
    rows
  } = await ap(req).query(`SELECT u.id,u.email,u.full_name,COALESCE(u.first_name,split_part(u.full_name,' ',1),'') AS first_name,COALESCE(u.last_name,CASE WHEN position(' ' IN u.full_name)>0 THEN substring(u.full_name FROM position(' ' IN u.full_name)+1) ELSE '' END,'') AS last_name,u.is_active,u.revision,u.last_login_at,u.created_at,COALESCE(p.role,'Invitado') AS role ${base} ORDER BY u.created_at,u.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, req.query.page ? size : 10000, req.query.page ? (page - 1) * size : 0]);
  res.json(req.query.page ? {
    data: rows,
    meta: {
      page,
      pageSize: size,
      total,
      totalPages: Math.max(1, Math.ceil(total / size))
    }
  } : rows);
}));
router.get('/:id/access', wrap(async (req, res) => {
  const user = await service.account(ap(req), require('zod').z.string().uuid().parse(req.params.id));
  if (!user) throw new AppError(404, 'Usuario no encontrado', 'USER_NOT_FOUND');
  const role = (await ap(req).query('SELECT permissions FROM roles_permissions WHERE role_name=$1', [user.role])).rows[0];
  res.json({
    fullAccess: user.role === 'Administrador',
    permissions: role?.permissions || {},
    catalog: service.catalog
  });
}));
router.post('/', wrap(async (req, res) => res.status(201).json(await service.saveUser(ap(req), req, null))));
router.put('/:id', wrap(async (req, res) => res.json(await service.saveUser(ap(req), req, require('zod').z.string().uuid().parse(req.params.id)))));
router.delete('/:id', (_req, _res, next) => next(new AppError(405, 'Desactiva la cuenta para conservar su historial.', 'USER_DEACTIVATE_REQUIRED')));
module.exports = router;
