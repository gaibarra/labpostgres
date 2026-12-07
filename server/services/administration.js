const {
  AppError
} = require('../utils/errors');
const {
  z
} = require('zod');
const catalog = require('../../shared/administrationPermissions.json');
const {
  inTransaction
} = require('./referrerPrices');
const profileJoin = "LEFT JOIN LATERAL (SELECT p.role FROM profiles p WHERE COALESCE(to_jsonb(p)->>'user_id',p.id::text)=u.id::text OR p.id=u.id ORDER BY (COALESCE(to_jsonb(p)->>'user_id','')=u.id::text) DESC LIMIT 1) p ON true";
function conflict(row, version) {
  if (!row) throw new AppError(404, 'Registro no encontrado', 'ADMIN_NOT_FOUND');
  if (!Number.isInteger(version) || row.revision !== version) throw new AppError(409, 'Otra persona modificó este registro. Recarga para revisar su versión actual; tus cambios no se guardaron.', 'ADMIN_CONFLICT');
}
function redact(value, key = '') {
  if (/password|pass$|secret|token|api.?key|^(deepseekKey|perplexityKey)$|authorization|hash/i.test(key)) return value ? '[protegido]' : value;
  if (Array.isArray(value)) return value.map(v => redact(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k)]));
  return value;
}
async function record(db, req, action, entity, id, before, after) {
  await db.query('INSERT INTO system_audit_logs(action,entity,entity_id,performed_by,details) VALUES($1,$2,$3,$4,$5)', [action, entity, String(id), req.user?.id || null, {
    before: redact(before),
    after: redact(after),
    source: 'server'
  }]);
}
async function account(db, id) {
  const {
    rows
  } = await db.query(`SELECT u.id,u.email,u.full_name,COALESCE((to_jsonb(u)->>'is_active')::boolean,true) AS is_active,COALESCE((to_jsonb(u)->>'token_version')::int,1) AS token_version,COALESCE(p.role,'Invitado') AS role FROM users u ${profileJoin} WHERE u.id=$1`, [id]);
  return rows[0];
}
async function refreshAccount(req) {
  if (req.accountChecked) return;
  const tenantId = req.auth?.tenant_id || req.auth?.tenantId;
  if (tenantId && !req.tenantPool) req.tenantPool = await require('./tenantResolver').getTenantPool(tenantId);
  const current = await account(req.tenantPool || require('../db').pool, req.user.id);
  if (!current || !current.is_active) throw new AppError(401, 'La cuenta no está activa. Contacta al administrador.', 'ACCOUNT_INACTIVE');
  if (req.auth?.tv !== undefined && Number(req.auth.tv) !== current.token_version) throw new AppError(401, 'Tu acceso cambió. Inicia sesión nuevamente.', 'TOKEN_VERSION_MISMATCH');
  req.user.role = current.role;
  req.currentAccountRole = current.role;
  req.accountChecked = true;
}
const permissionSchema = z.record(z.array(z.string().max(100)).max(100));
function validatePermissions(input, current = {}) {
  const p = permissionSchema.parse(input);
  for (const [module, actions] of Object.entries(p)) for (const action of actions) if (!catalog.find(m => m.key === module)?.actions.includes(action) && !current[module]?.includes(action)) throw new AppError(400, `Permiso desconocido: ${module}.${action}`, 'INVALID_PERMISSION');
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, [...new Set(v)]]));
}
async function assertAdminRemains(db, id, active, role) {
  const current = await account(db, id);
  if (current?.is_active && current.role === 'Administrador' && (!active || role !== 'Administrador')) {
    const result = await db.query(`SELECT count(*)::int AS total FROM users u ${profileJoin} WHERE u.is_active AND p.role='Administrador' AND u.id<>$1`, [id]);
    if (result.rows[0].total === 0) throw new AppError(409, 'Debe permanecer al menos un administrador activo.', 'LAST_ADMIN');
  }
}
const userBody = z.object({
  first_name: z.string().trim().min(1).max(120),
  last_name: z.string().trim().min(1).max(180),
  role: z.string().min(1).max(100),
  email: z.string().email().optional(),
  password: z.string().min(8).max(200).optional(),
  is_active: z.boolean().default(true),
  expected_version: z.number().int().positive().optional()
});
const publicUser = u => {
  const {
    password_hash,
    token_version,
    ...safe
  } = u;
  return safe;
};
async function saveUser(db, req, id) {
  const input = userBody.parse(req.body);
  return inTransaction(db, async c => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('administration.users'))");
    if (req.user.role !== 'Administrador' && (input.role === 'Administrador' || id && (await account(c, id))?.role === 'Administrador')) throw new AppError(403, 'Solo un administrador puede gestionar cuentas administrativas.', 'ADMIN_ACCOUNT_PROTECTED');
    if (!(await c.query('SELECT 1 FROM roles_permissions WHERE role_name=$1', [input.role])).rowCount) throw new AppError(400, 'Selecciona un rol existente.', 'INVALID_ROLE');
    let before = null,
      row;
    if (id) {
      before = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [id])).rows[0];
      conflict(before, input.expected_version);
      await assertAdminRemains(c, id, input.is_active, input.role);
      const current = await account(c, id);
      const revoke = current.role !== input.role || current.is_active !== input.is_active;
      row = (await c.query('UPDATE users SET first_name=$1,last_name=$2,full_name=$3,is_active=$4,revision=revision+1,token_version=COALESCE(token_version,1)+$5 WHERE id=$6 RETURNING *', [input.first_name, input.last_name, `${input.first_name} ${input.last_name}`, input.is_active, revoke ? 1 : 0, id])).rows[0];
      before = {
        ...publicUser(before),
        role: current.role
      };
    } else {
      if (!input.email || !input.password) throw new AppError(400, 'Indica correo y contraseña inicial de al menos 8 caracteres.', 'USER_REQUIRED');
      const hash = await require('bcryptjs').hash(input.password, 10);
      row = (await c.query('INSERT INTO users(email,password_hash,full_name,first_name,last_name,is_active) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [input.email.trim().toLowerCase(), hash, `${input.first_name} ${input.last_name}`, input.first_name, input.last_name, input.is_active])).rows[0];
    }
    const updated = await c.query('UPDATE profiles SET first_name=$1,last_name=$2,full_name=$3,role=$4 WHERE user_id=$5 OR id=$5', [input.first_name, input.last_name, row.full_name, input.role, row.id]);
    if (!updated.rowCount) await c.query('INSERT INTO profiles(id,user_id,email,first_name,last_name,full_name,role) VALUES($1,$1,$2,$3,$4,$5,$6)', [row.id, row.email, input.first_name, input.last_name, row.full_name, input.role]);
    const result = {
      ...publicUser(row),
      role: input.role
    };
    await record(c, req, id ? 'user.updated' : 'user.created', 'user', row.id, before, result);
    return result;
  });
}
module.exports = {
  catalog,
  profileJoin,
  conflict,
  record,
  redact,
  account,
  refreshAccount,
  validatePermissions,
  saveUser,
  publicUser
};
