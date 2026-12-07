const express = require('express');
const auth = require('../middleware/auth');
const {
  requirePermission
} = require('../middleware/permissions');
const {
  ap,
  wrap
} = require('../services/adminHttp');
const router = express.Router();
router.use(auth);
async function access(req, res) {
  const allowed = (m, a) => new Promise((resolve, reject) => requirePermission(m, a)(req, res, e => !e ? resolve(true) : e.status === 403 ? resolve(false) : reject(e)));
  const result = {};
  for (const action of ['manage_users', 'manage_roles', 'manage_branches', 'view_audit_log', 'export_audit']) result[action] = await allowed('administration', action);
  result.settings = await allowed('settings', 'update');
  return result;
}
router.get('/access', wrap(async (req, res) => res.json(await access(req, res))));
router.get('/overview', wrap(async (req, res) => {
  const permissions = await access(req, res),
    data = {
      permissions
    };
  const db = ap(req);
  if (permissions.manage_users) data.users = (await db.query('SELECT count(*)::int AS total,count(*) FILTER(WHERE is_active)::int AS active,count(*) FILTER(WHERE NOT is_active)::int AS inactive FROM users')).rows[0];
  if (permissions.manage_branches) data.branches = (await db.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE is_active)::int AS active,count(*) FILTER(WHERE is_active AND is_main)::int AS main,count(*) FILTER(WHERE address IS NULL OR city IS NULL OR phone IS NULL)::int AS incomplete FROM branches")).rows[0];
  if (permissions.view_audit_log) data.recent = (await db.query("SELECT a.id,a.action,a.entity,a.created_at,COALESCE(u.full_name,u.email,'Usuario histórico') AS user_name FROM system_audit_logs a LEFT JOIN users u ON u.id=a.performed_by ORDER BY a.created_at DESC LIMIT 5")).rows;
  if (permissions.settings) {
    const config = (await db.query('SELECT lab_info,regional_settings FROM lab_configuration ORDER BY created_at LIMIT 1')).rows[0];
    data.configuration = {
      hasName: !!config?.lab_info?.name,
      hasContact: !!(config?.lab_info?.phone || config?.lab_info?.email),
      timeZone: config?.regional_settings?.timeZone || null
    };
  }
  res.json(data);
}));
module.exports = router;
