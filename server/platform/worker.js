const {
  transaction,
  db,
  fail
} = require('./db');
const billing = require('./billing');
const mp = require('./mercadopago');
const {
  monthRange
} = require('./calendar');
const {
  runProvision
} = require('./provision');
const {
  importDenue
} = require('./directory');
async function usage(pool, resolveTenant = id => require('../services/tenantResolver').getTenantPool(id), now = new Date()) {
  const contracts = (await pool.query('SELECT c.*,t.slug FROM platform_contracts c JOIN tenants t ON t.id=c.tenant_id WHERE t.status=\'active\' AND NOT EXISTS(SELECT 1 FROM platform_usage u WHERE u.tenant_id=t.id AND u.measured_at>now()-interval \'15 minutes\' AND u.error_code IS NULL)')).rows;
  for (const s of contracts) try {
    const tenant = await resolveTenant(s.tenant_id),
      [start, end] = monthRange(now, s.timezone);
    const r = (await tenant.query(`SELECT (SELECT count(*) FROM users WHERE is_active)::int AS users,(SELECT count(*) FROM branches WHERE is_active)::int AS branches,(SELECT count(*) FROM platform_order_usage WHERE created_at>=$1 AND created_at<$2)::int AS monthly_orders,(SELECT COALESCE(sum(size_bytes),0) FROM platform_files)::bigint AS storage_bytes,pg_database_size(current_database()) AS database_bytes,(SELECT count(*) FROM users WHERE last_login_at IS NOT NULL)::int AS staff_joined,(SELECT count(*) FROM work_orders WHERE created_at>=$3)::int AS real_orders,(SELECT count(*) FROM work_orders WHERE created_at>=$3 AND results_finalized)::int AS finalized_reports,(SELECT count(DISTINCT(created_at AT TIME ZONE $4)::date) FROM work_orders WHERE created_at>=greatest($3,now()-interval '30 days'))::int AS active_days`, [start, end, s.activated_at || '9999-01-01', s.timezone])).rows[0];
    await pool.query('INSERT INTO platform_usage(tenant_id,measured_at,metrics,error_code) VALUES($1,$2,$3,NULL) ON CONFLICT(tenant_id) DO UPDATE SET measured_at=excluded.measured_at,metrics=excluded.metrics,error_code=NULL', [s.tenant_id, now, r]);
  } catch (e) {
    await pool.query('INSERT INTO platform_usage(tenant_id,error_code) VALUES($1,$2) ON CONFLICT(tenant_id) DO UPDATE SET error_code=excluded.error_code', [s.tenant_id, 'USAGE_UNAVAILABLE']);
  }
}
async function applyLimits(pool, job, resolveTenant = id => require('../services/tenantResolver').getTenantPool(id)) {
  return transaction(pool, async c => {
    const s = await billing.lockContract(c, job.payload.tenant_id);
    const tenant = await resolveTenant(s.tenant_id);
    await tenant.query('UPDATE platform_local_policy SET limits=$1,timezone=$2 WHERE id', [s.limits, s.timezone]);
    await c.query("UPDATE platform_contracts SET limits_sync='confirmed' WHERE tenant_id=$1", [s.tenant_id]);
  });
}
async function claim(pool) {
  return transaction(pool, async c => {
    // A crash can leave a remote operation uncertain. Recovery uses the same job/idempotency identity.
    await c.query("UPDATE platform_jobs SET state='pending',run_after=now(),locked_at=NULL WHERE state='running' AND locked_at<now()-interval '30 minutes'");
    const row = (await c.query("SELECT * FROM platform_jobs WHERE state='pending' AND run_after<=now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1")).rows[0];
    if (!row) return;
    await c.query("UPDATE platform_jobs SET state='running',attempts=attempts+1,locked_at=now(),updated_at=now() WHERE id=$1", [row.id]);
    return {
      ...row,
      attempts: row.attempts + 1
    };
  });
}
async function runOne(pool, handlers = {}) {
  const job = await claim(pool);
  if (!job) return false;
  try {
    const fn = handlers[job.kind] || {
      limits: applyLimits,
      provision: runProvision,
      denue: importDenue,
      provider_create: mp.createSubscription,
      provider_update: mp.updateSubscription,
      checkout: mp.createCheckout,
      webhook: mp.processWebhook
    }[job.kind];
    if (!fn) throw fail(400, 'Tipo de trabajo no reconocido.', 'JOB_KIND');
    const result = await fn(pool, job);
    await pool.query("UPDATE platform_jobs SET state='done',result=$2,error_code=NULL,locked_at=NULL,updated_at=now() WHERE id=$1", [job.id, result || {}]);
  } catch (e) {
    const review = /REVIEW|MISMATCH|DUPLICATE|INVALID|MISSING/.test(e.code || '');
    const state = review ? 'review' : job.attempts >= 8 ? 'failed' : 'pending';
    await pool.query("UPDATE platform_jobs SET state=$2,error_code=$3,locked_at=NULL,run_after=now()+($4*interval '1 second'),updated_at=now() WHERE id=$1", [job.id, state, /^[A-Z_0-9]+$/.test(e.code || '') ? e.code : 'JOB_FAILED', Math.min(3600, 30 * 2 ** job.attempts)]);
  }
  return true;
}
async function run() {
  const pool = db(),
    lock = await pool.connect();
  try {
    const locked = (await lock.query('SELECT pg_try_advisory_lock(917401) AS ok')).rows[0].ok;
    if (!locked) return;
    await billing.tick(pool);
    await usage(pool);
    for (let n = 0; n < 100; n++) if (!(await runOne(pool))) break;
  } finally {
    await lock.query('SELECT pg_advisory_unlock(917401)').catch(() => {});
    lock.release();
  }
}
module.exports = {
  usage,
  claim,
  runOne,
  run,
  applyLimits
};
