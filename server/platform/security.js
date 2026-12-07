const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const {
  transaction,
  audit,
  fail
} = require('./db');
const hash = v => crypto.createHash('sha256').update(v).digest('hex');
const random = () => crypto.randomBytes(32).toString('base64url');
function key() {
  const v = process.env.PLATFORM_ENCRYPTION_KEY;
  if (!v || !/^([a-f0-9]{64})$/i.test(v)) throw fail(503, 'Falta configurar la clave de cifrado del portal.', 'PLATFORM_KEY_MISSING');
  return Buffer.from(v, 'hex');
}
function seal(value) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  return Buffer.concat([iv, c.update(value, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
function unseal(value) {
  const b = Buffer.from(value, 'base64'),
    d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8');
}
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes) {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g).map(v => alphabet[parseInt(v.padEnd(5, '0'), 2)]).join('');
}
function decode32(s) {
  let bits = '';
  for (const c of s) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) || []).map(x => parseInt(x, 2)));
}
function totp(secret, step) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', decode32(secret)).update(b).digest(),
    o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}
function constant(a, b) {
  const x = Buffer.from(String(a)),
    y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
async function authenticate(pool, email, password, code, now = Date.now()) {
  return transaction(pool, async c => {
    const owner = (await c.query('SELECT * FROM platform_owners WHERE email=$1 AND active FOR UPDATE', [String(email).trim().toLowerCase()])).rows[0];
    const fallback = '$2b$10$7EqJtq98hPqEX7fNZaFWoO5G1txjheN5Uv4P5cSRlaNHQgxCOrZHe';
    if (!(await bcrypt.compare(String(password), owner?.password_hash || fallback)) || !owner) throw fail(401, 'Credenciales o segundo factor incorrectos.', 'OWNER_LOGIN_INVALID');
    const step = Math.floor(now / 30000),
      secret = unseal(owner.totp_secret);
    let match = -1;
    for (const n of [step - 1, step, step + 1]) if (n > Number(owner.last_totp_step) && constant(totp(secret, n), code)) match = n;
    const recovery = owner.recovery_hashes || [],
      index = recovery.indexOf(hash(String(code)));
    if (match < 0 && index < 0) throw fail(401, 'Credenciales o segundo factor incorrectos.', 'OWNER_LOGIN_INVALID');
    if (index >= 0) {
      recovery.splice(index, 1);
      await c.query('UPDATE platform_owners SET recovery_hashes=$2 WHERE id=$1', [owner.id, JSON.stringify(recovery)]);
    } else await c.query('UPDATE platform_owners SET last_totp_step=$2 WHERE id=$1', [owner.id, match]);
    const token = random(),
      csrf = random();
    await c.query('DELETE FROM platform_sessions WHERE expires_at<now()');
    await c.query("INSERT INTO platform_sessions(token_hash,owner_id,csrf_token,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')", [hash(token), owner.id, csrf]);
    await audit(c, owner.id, 'owner.login', owner.id);
    return {
      token,
      csrf,
      owner: {
        id: owner.id,
        email: owner.email
      }
    };
  });
}
function requireOwner(pool) {
  return async (req, res, next) => {
    try {
      const token = req.cookies?.platform_session;
      if (!token) throw fail(401, 'Inicia sesión en el portal del propietario.', 'OWNER_AUTH_REQUIRED');
      const s = (await pool.query('SELECT s.*,o.email FROM platform_sessions s JOIN platform_owners o ON o.id=s.owner_id WHERE token_hash=$1 AND expires_at>now() AND o.active', [hash(token)])).rows[0];
      if (!s) throw fail(401, 'La sesión expiró.', 'OWNER_SESSION_EXPIRED');
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !constant(req.get('X-Platform-CSRF') || '', s.csrf_token)) throw fail(403, 'Actualiza la sesión e intenta nuevamente.', 'CSRF_INVALID');
      req.owner = {
        id: s.owner_id,
        email: s.email
      };
      req.ownerSession = s;
      next();
    } catch (e) {
      next(e);
    }
  };
}
function sameOrigin(req, res, next) {
  if (req.get('Sec-Fetch-Site') === 'cross-site') return next(fail(403, 'Origen no permitido.', 'ORIGIN_INVALID'));
  const origin = req.get('origin');
  if (origin && origin !== new URL(process.env.PLATFORM_PUBLIC_URL || 'https://labg40.com').origin) return next(fail(403, 'Origen no permitido.', 'ORIGIN_INVALID'));
  next();
}
module.exports = {
  hash,
  random,
  seal,
  unseal,
  base32,
  totp,
  constant,
  authenticate,
  requireOwner,
  sameOrigin
};
