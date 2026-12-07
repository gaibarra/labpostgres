/**
 * tenantResolver.js
 * Multi-tenant helper (one PostgreSQL database per laboratory / tenant).
 * - Master DB (configured via MASTER_PG* env vars) stores tenants + admins.
 * - Each request carries a tenantId (from JWT after login against master).
 * - We lazy-create and cache a pg.Pool per tenant database.
 */
// Converted to CommonJS to match rest of codebase.
const { Pool } = require('pg');

const DEFAULT_CACHE_LIMIT = 20;
const DEFAULT_CACHE_TTL_MS = 60_000; // 1 min metadata refresh
const MAX_CACHE_SIZE = Math.max(parseInt(process.env.TENANT_POOL_CACHE_MAX || `${DEFAULT_CACHE_LIMIT}`, 10) || DEFAULT_CACHE_LIMIT, 1);
const CACHE_TTL_MS = Math.max(parseInt(process.env.TENANT_POOL_CACHE_TTL_MS || `${DEFAULT_CACHE_TTL_MS}`, 10) || DEFAULT_CACHE_TTL_MS, 5_000);

let metricsModule = null;
function emitEvictionMetric(reason) {
  if (!metricsModule) {
    try {
      metricsModule = require('../metrics');
    } catch (err) {
      metricsModule = {};
    }
  }
  if (typeof metricsModule.incTenantPoolEviction === 'function') {
    try {
      metricsModule.incTenantPoolEviction(reason);
    } catch (_) {
      /* ignore metric errors */
    }
  }
}

// Master DB config (DO NOT point these to a tenant DB)
const masterPool = new Pool({
  host: process.env.MASTER_PGHOST || process.env.PGHOST,
  port: process.env.MASTER_PGPORT || process.env.PGPORT || 5432,
  user: process.env.MASTER_PGUSER || process.env.PGUSER,
  password: process.env.MASTER_PGPASSWORD || process.env.PGPASSWORD,
  database: process.env.MASTER_PGDATABASE || process.env.MASTER_DB || 'lab_master',
  max: 5,
  idleTimeoutMillis: 30000
});

// Cache: tenantId -> { pool, dbName, status, dbVersion, cachedAt, lastUsed }
const tenantCache = new Map();
const evictionStats = { total: 0, byReason: {} };

function recordEviction(reason, tenantId, entry) {
  evictionStats.total += 1;
  evictionStats.byReason[reason] = (evictionStats.byReason[reason] || 0) + 1;
  emitEvictionMetric(reason);
  if (entry?.pool) {
    entry.pool.end().catch(err => {
      console.warn('[tenantResolver] pool.end() falló para', tenantId, reason, err?.message || err);
    });
  }
}

function evictTenantEntry(tenantId, reason = 'lru') {
  const entry = tenantCache.get(tenantId);
  if (!entry) return;
  tenantCache.delete(tenantId);
  recordEviction(reason, tenantId, entry);
}

function touchTenantEntry(tenantId, entry) {
  entry.lastUsed = Date.now();
  tenantCache.delete(tenantId);
  tenantCache.set(tenantId, entry);
}

function enforcePoolLimit(guardTenantId) {
  if (!Number.isFinite(MAX_CACHE_SIZE) || MAX_CACHE_SIZE <= 0) return;
  while (tenantCache.size > MAX_CACHE_SIZE) {
    const iterator = tenantCache.entries().next();
    if (iterator.done) break;
    const [oldestId] = iterator.value;
    if (oldestId === guardTenantId && tenantCache.size === 1) break;
    evictTenantEntry(oldestId, 'lru');
  }
}

function getTenantPoolStats() {
  return {
    size: tenantCache.size,
    maxSize: MAX_CACHE_SIZE,
    ttlMs: CACHE_TTL_MS,
    evictions: evictionStats.total,
    evictionsByReason: { ...evictionStats.byReason }
  };
}

async function fetchTenantRecord(tenantId) {
  const { rows } = await masterPool.query(
    'SELECT id, slug, db_name, status, db_version FROM tenants WHERE id = $1',
    [tenantId]
  );
  if (!rows.length) throw new Error('TENANT_NOT_FOUND');
  const t = rows[0];
  if (t.status !== 'active') throw new Error('TENANT_INACTIVE');
  return t;
}

function buildTenantPool(dbName) {
  return new Pool({
    host: process.env.TENANT_PGHOST || process.env.PGHOST || '127.0.0.1',
    port: process.env.TENANT_PGPORT || process.env.PGPORT || 5432,
    user: process.env.TENANT_PGUSER || process.env.PGUSER,
    password: process.env.TENANT_PGPASSWORD || process.env.PGPASSWORD,
    database: dbName,
    max: Number(process.env.TENANT_POOL_MAX || 10),
    idleTimeoutMillis: 30000
  });
}

async function getTenantPool(tenantId) {
  let cached = tenantCache.get(tenantId);
  const now = Date.now();
  if (cached && (now - cached.cachedAt) < CACHE_TTL_MS) {
    touchTenantEntry(tenantId, cached);
    return cached.pool;
  }
  const rec = await fetchTenantRecord(tenantId);
  if (cached && cached.dbName === rec.db_name && cached.status === rec.status) {
    cached.cachedAt = now;
    cached.dbVersion = rec.db_version;
    touchTenantEntry(tenantId, cached);
    return cached.pool;
  }
  if (cached) {
    const reason = cached.dbName !== rec.db_name ? 'db_changed' : 'status_changed';
    evictTenantEntry(tenantId, reason);
    cached = null;
  }
  const pool = buildTenantPool(rec.db_name);
  const entry = { pool, dbName: rec.db_name, status: rec.status, dbVersion: rec.db_version, cachedAt: now, lastUsed: now };
  tenantCache.set(tenantId, entry);
  touchTenantEntry(tenantId, entry);
  enforcePoolLimit(tenantId);
  return pool;
}

// Helper to run a function with a client
async function withTenant(tenantId, fn) {
  const pool = await getTenantPool(tenantId);
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

// Simple provisioning action (DB creation is left to external script / superuser)
async function registerTenant({ slug, dbName, adminEmail, passwordHash, plan = 'standard' }) {
  const client = await masterPool.connect();
  try {
    await client.query('BEGIN');
    try {
      const tRes = await client.query(
        'INSERT INTO tenants(slug, db_name, plan) VALUES($1,$2,$3) RETURNING id',
        [slug, dbName, plan]
      );
      const tenantId = tRes.rows[0].id;
      await client.query(
        'INSERT INTO tenant_admins(tenant_id, email, password_hash, role) VALUES ($1,$2,$3,$4)',
        [tenantId, adminEmail, passwordHash, 'owner']
      );
      await client.query(
        'INSERT INTO tenant_events(tenant_id, event_type, meta) VALUES ($1,$2,$3)',
        [tenantId, 'provisioned', JSON.stringify({ slug, dbName })]
      );
      await client.query('COMMIT');
      return { tenantId };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  } finally { client.release(); }
}

// Middleware example (expects req.auth.tenant_id from auth layer)
function tenantMiddleware() {
  return async (req, res, next) => {
    // Accept several possible claim names for compatibility
    const tenantId = req.auth?.tenant_id || req.auth?.tenantId || req.user?.tenant_id || req.user?.tenantId;
    if (!tenantId) {
      if (process.env.TENANT_DEBUG) {
        console.warn('[tenantMiddleware][NO_TENANT]', {
          hasAuth: !!req.auth,
          authKeys: req.auth ? Object.keys(req.auth) : null,
          hasUser: !!req.user
        });
      }
      return res.status(401).json({ error: 'NO_TENANT' });
    }
    try {
      req.tenantPool = await getTenantPool(tenantId);
      if(req.authToken)await require('./administration').refreshAccount(req);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

// Graceful shutdown helper
async function closeAllTenantPools() {
  const closes = [];
  for (const [tenantId, entry] of tenantCache.entries()) {
    closes.push(entry.pool.end().catch(err => {
      console.warn('[tenantResolver] pool.end() falló en shutdown para', tenantId, err?.message || err);
    }));
  }
  tenantCache.clear();
  await Promise.allSettled(closes);
  await masterPool.end();
}

// Health check (master + one optional tenant)
async function masterHealth(tenantId) {
  const { rows } = await masterPool.query('SELECT 1 as ok');
  const r = { master: rows[0].ok === 1 };
  if (tenantId) {
    try {
      const pool = await getTenantPool(tenantId);
      const t = await pool.query('SELECT 1 as ok');
      r.tenant = t.rows[0].ok === 1;
    } catch (e) {
      r.tenant = false;
    }
  }
  return r;
}

module.exports = {
  getTenantPool,
  withTenant,
  registerTenant,
  tenantMiddleware,
  closeAllTenantPools,
  masterHealth,
  // Expose a lightweight metadata fetcher for other modules (e.g., to enforce demo-only ops)
  getTenantMeta: async (tenantId) => {
    const rec = await fetchTenantRecord(tenantId);
    return { id: rec.id, slug: rec.slug, dbName: rec.db_name, status: rec.status, dbVersion: rec.db_version };
  },
  __getCache: () => tenantCache,
  getTenantPoolStats
};
