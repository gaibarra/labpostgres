const {
  Pool
} = require('pg');
let instance;
function db() {
  if (!instance) instance = new Pool({
    host: process.env.MASTER_PGHOST || process.env.PGHOST,
    port: process.env.MASTER_PGPORT || process.env.PGPORT || 5432,
    user: process.env.MASTER_PGUSER || process.env.PGUSER,
    password: process.env.MASTER_PGPASSWORD || process.env.PGPASSWORD,
    database: process.env.MASTER_PGDATABASE || process.env.MASTER_DB || 'lab_master',
    max: 5,
    connectionTimeoutMillis: 10000
  });
  return instance;
}
async function transaction(pool, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
async function audit(c, owner, action, id, details = {}) {
  await c.query('INSERT INTO platform_audit(owner_id,action,entity_id,details) VALUES($1,$2,$3,$4)', [owner || null, action, id || null, details]);
}
async function enqueue(c, kind, key, payload = {}) {
  return (await c.query('INSERT INTO platform_jobs(kind,dedupe_key,payload) VALUES($1,$2,$3) ON CONFLICT(dedupe_key) DO UPDATE SET dedupe_key=excluded.dedupe_key RETURNING *', [kind, key, payload])).rows[0];
}
const fail = (status, message, code) => new (require('../utils/errors').AppError)(status, message, code);
module.exports = {
  db,
  transaction,
  audit,
  enqueue,
  fail
};
