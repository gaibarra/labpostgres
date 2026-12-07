const {
  db,
  fail
} = require('./db');
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const authWrites = new Set(['/api/auth/logout', '/api/auth/password']);
function allowed(policy, method, path) {
  if (safeMethods.has(method) || authWrites.has(path) || path.startsWith('/api/subscription/')) return true;
  if (policy.access_mode === 'read_only') return false;
  if (policy.access_mode === 'preparation') return /^\/api\/(config|analysis|parameters|packages|referrers|users|roles|profiles|branches|uploads|administration)(\/|$)/.test(path) && !path.startsWith('/api/referrer-portal');
  return true;
}
async function checkRequest(req) {
  if (process.env.PLATFORM_ENABLED !== '1' || req.platformPolicyChecked) return;
  const tenantId = req.auth?.tenant_id || req.auth?.tenantId;
  if (!tenantId) return;
  const c = (await db().query('SELECT t.status,c.access_mode,c.state FROM tenants t LEFT JOIN platform_contracts c ON c.tenant_id=t.id WHERE t.id=$1', [tenantId])).rows[0];
  if (!c || c.status !== 'active') throw fail(403, 'El laboratorio no está disponible.', 'TENANT_INACTIVE');
  if (!allowed(c, req.method, req.originalUrl.split('?')[0])) throw fail(403, c.access_mode === 'preparation' ? 'Laboratorio en preparación. El propietario debe activar su operación.' : 'El laboratorio está en modo consulta. Puedes consultar resultados y regularizar la suscripción.', 'SUBSCRIPTION_READ_ONLY');
  req.platformPolicyChecked = true;
}
module.exports = {
  allowed,
  checkRequest
};
