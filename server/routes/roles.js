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
  catalog,
  conflict,
  record,
  validatePermissions
} = require('../services/administration');
const {
  AppError
} = require('../utils/errors');
const router = express.Router();
router.use(auth);
router.get('/options', requirePermission('administration', 'manage_users'), wrap(async (req, res) => res.json((await ap(req).query('SELECT role_name,label,color_class FROM roles_permissions ORDER BY role_name')).rows)));
router.get('/catalog', requirePermission('administration', 'manage_roles'), (_req, res) => res.json(catalog));
router.get('/', requirePermission('administration', 'manage_roles'), wrap(async (req, res) => res.json((await ap(req).query('SELECT role_name,permissions,is_system_role,label,color_class,revision,created_at FROM roles_permissions ORDER BY role_name')).rows)));
const body = z.object({
  expected_version: z.number().int().positive(),
  permissions: z.record(z.array(z.string())).optional(),
  label: z.string().trim().min(1).max(100).optional(),
  color_class: z.enum(['teal', 'blue', 'violet', 'amber', 'slate']).optional()
});
const save = wrap(async (req, res) => {
  const input = body.parse(req.body),
    name = req.params.role;
  const result = await inTransaction(ap(req), async db => {
    const current = (await db.query('SELECT * FROM roles_permissions WHERE role_name=$1 FOR UPDATE', [name])).rows[0];
    conflict(current, input.expected_version);
    if (name === 'Administrador' && input.permissions) throw new AppError(409, 'El rol Administrador conserva acceso completo.', 'ADMIN_ROLE_PROTECTED');
    const permissions = input.permissions ? validatePermissions(input.permissions, current.permissions) : current.permissions;
    const row = (await db.query('UPDATE roles_permissions SET permissions=$1,label=$2,color_class=$3,revision=revision+1 WHERE role_name=$4 RETURNING *', [permissions, input.label ?? current.label, input.color_class ?? current.color_class, name])).rows[0];
    await record(db, req, 'role.updated', 'role', name, current, row);
    return row;
  });
  require('../middleware/permissions').invalidatePermissions?.(req.auth?.tenant_id || 'default');
  res.json(result);
});
router.put('/:role/permissions', requirePermission('administration', 'manage_roles'), save);
router.put('/:role', requirePermission('administration', 'manage_roles'), save);
module.exports = router;
