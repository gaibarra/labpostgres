const express = require('express');
const {
  rateLimit
} = require('express-rate-limit');
const {
  z
} = require('zod');
const bcrypt = require('bcryptjs');
const {
  db,
  transaction,
  audit,
  enqueue,
  fail
} = require('./db');
const security = require('./security');
const billing = require('./billing');
const mp = require('./mercadopago');
const directory = require('./directory');
const directorySearch = require('./directorySearch');
const uuid = z.string().uuid();
const safeUrl = z.string().url().refine(v => v.startsWith('https://')).or(z.literal('')).nullable();
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const publicBase = () => process.env.PLATFORM_PUBLIC_URL || 'https://labg40.com';
const pageOffset = req => z.coerce.number().int().min(0).max(10000000).parse(req.query.offset || 0);
const stages = ['located', 'verified', 'presented', 'contacted', 'interested', 'demo', 'onboarding', 'active', 'later', 'lost'];
function errors(err, req, res, next) {
  if (err instanceof z.ZodError) return res.status(400).json({
    error: 'Revisa los campos indicados.',
    code: 'VALIDATION',
    details: err.issues.map(i => ({
      field: i.path.join('.'),
      message: i.message
    }))
  });
  if (err.code === '23505') return res.status(409).json({
    error: 'Ya existe un registro con esa identidad.',
    code: 'DUPLICATE'
  });
  const status = err.status || 500;
  res.status(status).json({
    error: err.status ? err.message : 'No fue posible completar la operación. Revisa el estado y vuelve a intentarlo.',
    code: err.code && /^[A-Z_0-9]+$/.test(err.code) ? err.code : 'PLATFORM_ERROR'
  });
}
const provisionInput = z.object({
  prospect_id: uuid,
  slug: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
  admin_email: z.string().email()
});
async function queueProvision(c, b, owner) {
  const p = (await c.query('SELECT * FROM platform_prospects WHERE id=$1 FOR UPDATE', [b.prospect_id])).rows[0];
  if (!p || !['verified', 'presented', 'contacted', 'interested', 'demo', 'onboarding'].includes(p.stage) || p.tenant_id || p.parent_id) throw fail(409, 'Verifica el prospecto, su organización y que aún no tenga laboratorio.', 'PROSPECT_NOT_READY');
  const provision = (await c.query('INSERT INTO platform_provisions(prospect_id,slug,db_name,city_id,admin_email) VALUES($1,$2,$3,$4,$5) RETURNING *', [p.id, b.slug, `lab_${b.slug}`, p.city_id, b.admin_email.toLowerCase()])).rows[0];
  await enqueue(c, 'provision', `provision:${provision.id}`, {
    provision_id: provision.id
  });
  await audit(c, owner, 'tenant.prepare', provision.id, {
    slug: b.slug
  });
  return provision;
}
function createPlatformRouter(pool = db(), resolveTenant = id => require('../services/tenantResolver').getTenantPool(id)) {
  const r = express.Router();
  r.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  r.use(security.sameOrigin);
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 12,
    standardHeaders: true,
    legacyHeaders: false
  });
  r.post('/session', loginLimiter, wrap(async (req, res) => {
    const b = z.object({
      email: z.string().email(),
      password: z.string().min(1).max(1024),
      code: z.string().min(6).max(100)
    }).parse(req.body);
    const result = await security.authenticate(pool, b.email, b.password, b.code);
    res.cookie('platform_session', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api/platform',
      maxAge: 8 * 3600000
    });
    res.json({
      owner: result.owner,
      csrf: result.csrf
    });
  }));
  r.use(security.requireOwner(pool));
  r.get('/session', wrap(async (req, res) => res.json({
    owner: req.owner,
    csrf: req.ownerSession.csrf_token
  })));
  r.delete('/session', wrap(async (req, res) => {
    await pool.query('DELETE FROM platform_sessions WHERE token_hash=$1', [req.ownerSession.token_hash]);
    res.clearCookie('platform_session', {
      path: '/api/platform'
    });
    res.json({
      ok: true
    });
  }));
  r.get('/overview', wrap(async (req, res) => {
    const [contracts, invoices, alerts, tasks, jobs] = await Promise.all([pool.query('SELECT state,count(*)::int AS count FROM platform_contracts GROUP BY state'), pool.query('SELECT COALESCE(sum(amount_cents-paid_cents) FILTER(WHERE amount_cents>paid_cents),0)::bigint AS debt_cents,COALESCE(sum(paid_cents),0)::bigint AS collected_cents FROM platform_invoices'), pool.query('SELECT a.*,t.slug FROM platform_alerts a JOIN tenants t ON t.id=a.tenant_id WHERE resolved_at IS NULL ORDER BY created_at DESC LIMIT 50'), pool.query('SELECT q.*,p.name FROM platform_tasks q JOIN platform_prospects p ON p.id=q.prospect_id WHERE completed_at IS NULL ORDER BY due_at LIMIT 50'), pool.query("SELECT state,count(*)::int AS count FROM platform_jobs GROUP BY state")]);
    res.json({
      contracts: contracts.rows,
      finances: invoices.rows[0],
      alerts: alerts.rows,
      tasks: tasks.rows,
      jobs: jobs.rows
    });
  }));
  r.get('/settings', wrap(async (req, res) => res.json({
    ...(await pool.query('SELECT * FROM platform_settings WHERE id')).rows[0],
    mercadopago: mp.readiness(),
    denue_configured: !!process.env.DENUE_API_TOKEN,
    provision_configured: !!process.env.PROVISION_PGUSER
  })));
  r.patch('/settings', wrap(async (req, res) => {
    const b = z.object({
      default_price_cents: z.number().int().min(0).max(100000000),
      video_url: safeUrl
    }).parse(req.body);
    await transaction(pool, async c => {
      await c.query('UPDATE platform_settings SET default_price_cents=$1,video_url=$2,updated_at=now() WHERE id', [b.default_price_cents, b.video_url || null]);
      await audit(c, req.owner.id, 'settings.update', null, b);
    });
    res.json({
      ok: true
    });
  }));
  r.get('/tenants', wrap(async (req, res) => res.json((await pool.query(`SELECT t.id,t.slug,t.status,c.*,u.measured_at,u.metrics,u.error_code AS usage_error,(SELECT COALESCE(sum(greatest(i.amount_cents-i.paid_cents,0)),0) FROM platform_invoices i WHERE i.tenant_id=t.id) AS debt_cents FROM tenants t LEFT JOIN platform_contracts c ON c.tenant_id=t.id LEFT JOIN platform_usage u ON u.tenant_id=t.id ORDER BY t.created_at DESC LIMIT 500`)).rows)));
  r.patch('/tenants/:id/city', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id),
      cityId = uuid.parse(req.body.city_id);
    await transaction(pool, async c => {
      const s = await billing.lockContract(c, id);
      if (s.activated_at) throw fail(409, 'La zona comercial queda fijada al activar el acuerdo.', 'COMMERCIAL_ZONE_FROZEN');
      const city = (await c.query('SELECT * FROM platform_cities WHERE id=$1', [cityId])).rows[0];
      if (!city) throw fail(404, 'Ciudad no encontrada.', 'CITY_NOT_FOUND');
      const tenant = await resolveTenant(id);
      await tenant.query('UPDATE platform_local_policy SET timezone=$1 WHERE id', [city.timezone]);
      await c.query('UPDATE platform_contracts SET city_id=$2,timezone=$3 WHERE tenant_id=$1', [id, cityId, city.timezone]);
      await audit(c, req.owner.id, 'contract.city', id, {
        city_id: cityId
      });
    });
    res.json({
      ok: true
    });
  }));
  r.post('/tenants/:id/activate', wrap(async (req, res) => res.json(await billing.activate(pool, uuid.parse(req.params.id), req.owner.id))));
  r.post('/tenants/:id/suspend', wrap(async (req, res) => {
    const reason = z.string().trim().min(5).max(1000).parse(req.body.reason);
    res.json(await billing.suspend(pool, uuid.parse(req.params.id), req.owner.id, reason));
  }));
  r.post('/tenants/:id/reactivate', wrap(async (req, res) => {
    await billing.reactivate(pool, uuid.parse(req.params.id), req.owner.id);
    res.json({
      ok: true
    });
  }));
  r.patch('/tenants/:id/price', wrap(async (req, res) => {
    await billing.setPrice(pool, uuid.parse(req.params.id), z.number().int().min(0).max(100000000).parse(req.body.price_cents), req.owner.id);
    res.json({
      ok: true
    });
  }));
  r.patch('/tenants/:id/limits', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id),
      limits = z.object({
        users: z.number().int().min(1).max(100000).nullable(),
        branches: z.number().int().min(1).max(100000).nullable(),
        monthly_orders: z.number().int().min(0).max(100000000).nullable(),
        storage_bytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable()
      }).parse(req.body);
    await transaction(pool, async c => {
      const s = await billing.lockContract(c, id);
      await c.query("UPDATE platform_contracts SET limits=$2,limits_sync='pending' WHERE tenant_id=$1", [id, limits]);
      await enqueue(c, 'limits', `limits:${id}:${require('crypto').randomUUID()}`, {
        tenant_id: id
      });
      await audit(c, req.owner.id, 'contract.limits', id, limits);
    });
    res.json({
      ok: true
    });
  }));
  r.patch('/tenants/:id/adoption', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id),
      b = z.object({
        settings_reviewed: z.boolean(),
        prices_reviewed: z.boolean(),
        report_reviewed: z.boolean(),
        migration_reviewed: z.boolean()
      }).parse(req.body);
    await transaction(pool, async c => {
      await c.query('UPDATE platform_contracts SET adoption=adoption||$2::jsonb WHERE tenant_id=$1', [id, JSON.stringify({
        ...b,
        reviewed_at: new Date().toISOString()
      })]);
      await audit(c, req.owner.id, 'adoption.review', id, b);
    });
    res.json({
      ok: true
    });
  }));
  r.post('/tenants/:id/invitation', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id),
      email = z.string().email().parse(req.body.email).toLowerCase();
    const token = security.random();
    await transaction(pool, async c => {
      await billing.lockContract(c, id);
      const initial = (await c.query('SELECT admin_email FROM platform_provisions WHERE tenant_id=$1', [id])).rows[0];
      if (!initial || initial.admin_email.toLowerCase() !== email) throw fail(409, 'La invitación corresponde al administrador inicial registrado.', 'INVITATION_EMAIL');
      await c.query('UPDATE platform_invitations SET used_at=now() WHERE tenant_id=$1 AND used_at IS NULL', [id]);
      await c.query("INSERT INTO platform_invitations(tenant_id,email,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '7 days')", [id, email, security.hash(token)]);
      await audit(c, req.owner.id, 'invitation.create', id, {
        email
      });
    });
    res.json({
      url: `${publicBase()}/activar-laboratorio#${token}`,
      expires_in_days: 7
    });
  }));
  r.post('/tenants/:id/directory-preview', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id),
      s = (await pool.query('SELECT city_id FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
    if (!s?.city_id) throw fail(409, 'Selecciona primero la ciudad del laboratorio.', 'CITY_REQUIRED');
    res.json(await directory.seedDirectory(pool, await resolveTenant(id), s.city_id));
  }));
  r.post('/tenants/:id/directory-import', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id),
      s = (await pool.query('SELECT city_id FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
    if (!s?.city_id) throw fail(409, 'Falta ciudad.', 'CITY_REQUIRED');
    const report = await directory.seedDirectory(pool, await resolveTenant(id), s.city_id, {
      apply: true
    });
    await audit(pool, req.owner.id, 'tenant.directory_import', id, report);
    res.json(report);
  }));
  r.get('/invoices', wrap(async (req, res) => res.json((await pool.query('SELECT i.*,t.slug FROM platform_invoices i JOIN tenants t ON t.id=i.tenant_id ORDER BY period_start DESC LIMIT 500')).rows)));
  r.get('/payments', wrap(async (req, res) => res.json((await pool.query('SELECT p.*,t.slug FROM platform_payments p JOIN platform_invoices i ON i.id=p.invoice_id JOIN tenants t ON t.id=i.tenant_id ORDER BY p.created_at DESC LIMIT 500')).rows)));
  r.get('/cities', wrap(async (req, res) => res.json((await pool.query('SELECT c.*,(SELECT count(*) FROM platform_directory d WHERE d.city_id=c.id) AS entries,(SELECT count(*) FROM platform_directory d WHERE d.city_id=c.id AND review_status=\'verified\') AS verified FROM platform_cities c ORDER BY c.state,c.name')).rows)));
  r.post('/cities', wrap(async (req, res) => {
    const b = z.object({
      name: z.string().trim().min(2).max(150),
      state: z.string().min(2).max(150),
      state_code: z.string().regex(/^\d{2}$/),
      municipality_code: z.string().regex(/^\d{3}$/),
      locality_code: z.string().regex(/^\d{4}$/),
      timezone: z.string().refine(v => {
        try {
          new Intl.DateTimeFormat('es', {
            timeZone: v
          });
          return true;
        } catch {
          return false;
        }
      })
    }).parse(req.body);
    const row = (await pool.query('INSERT INTO platform_cities(name,state,state_code,municipality_code,locality_code,timezone) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', Object.values(b))).rows[0];
    await audit(pool, req.owner.id, 'city.create', row.id);
    res.status(201).json(row);
  }));
  r.get('/directory', wrap(async (req, res) => {
    const id = uuid.parse(req.query.city_id);
    const terms = directorySearch.terms(req.query.q || '');
    res.json((await pool.query(`SELECT d.*,
      (SELECT count(*) FROM platform_directory x WHERE x.city_id=d.city_id AND lower(x.name)=lower(d.name) AND x.id<>d.id) AS possible_duplicates
      FROM platform_directory d JOIN platform_cities c ON c.id=d.city_id
      WHERE d.city_id=$1 AND ($2::text='' OR d.review_status=$2)
      AND ${directorySearch.predicate}
      ORDER BY d.review_status,d.name,d.id LIMIT 250 OFFSET $3`, [
      id, z.enum(['pending', 'verified', 'rejected', '']).parse(req.query.status || ''), pageOffset(req), terms
    ])).rows);
  }));
  r.post('/directory/import', wrap(async (req, res) => res.json(await directory.importEntries(pool, uuid.parse(req.body.city_id), req.body.entries, req.owner.id))));
  r.put('/directory/:id', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id),
      e = directory.entrySchema.parse(req.body);
    await transaction(pool, async c => {
      const result = await c.query("UPDATE platform_directory SET kind=$2,name=$3,specialty=$4,address=$5,phone=$6,email=$7,website=$8,source=$9,source_id=$10,source_url=$11,notes=$12,review_status='pending',revision=revision+1 WHERE id=$1 RETURNING id", [id, e.kind, e.name, e.specialty || null, e.address || null, e.phone || null, e.email || null, e.website || null, e.source, e.source_id, e.source_url, e.notes || null]);
      if (!result.rowCount) throw fail(404, 'Registro no encontrado.', 'DIRECTORY_NOT_FOUND');
      await audit(c, req.owner.id, 'directory.edit', id);
    });
    res.json({
      ok: true
    });
  }));
  r.patch('/directory/:id', wrap(async (req, res) => res.json(await directory.verifyEntry(pool, uuid.parse(req.params.id), z.enum(['verified', 'rejected', 'pending']).parse(req.body.status), req.owner.id))));
  r.post('/cities/:id/denue', wrap(async (req, res) => {
    if (!process.env.DENUE_API_TOKEN) throw fail(503, 'Configura DENUE_API_TOKEN en el servidor.', 'DENUE_NOT_CONFIGURED');
    const id = uuid.parse(req.params.id);
    res.status(202).json(await transaction(pool, async c => {
      const imp = (await c.query("INSERT INTO platform_imports(city_id,source) VALUES($1,'DENUE') RETURNING *", [id])).rows[0];
      await enqueue(c, 'denue', `denue:${imp.id}:1`, {
        import_id: imp.id
      });
      await audit(c, req.owner.id, 'denue.request', id);
      return imp;
    }));
  }));
  r.get('/imports', wrap(async (req, res) => res.json((await pool.query('SELECT i.*,c.name AS city_name FROM platform_imports i JOIN platform_cities c ON c.id=i.city_id ORDER BY created_at DESC LIMIT 100')).rows)));
  r.get('/prospects', wrap(async (req, res) => res.json((await pool.query("SELECT p.*,c.name AS city_name,(SELECT min(due_at) FROM platform_tasks q WHERE q.prospect_id=p.id AND completed_at IS NULL) AS next_followup FROM platform_prospects p JOIN platform_cities c ON c.id=p.city_id WHERE ($1::text='' OR p.stage=$1) AND (p.name ILIKE $2 OR c.name ILIKE $2) ORDER BY updated_at DESC,p.id LIMIT 100 OFFSET $3", [z.enum([...stages, '']).parse(req.query.stage || ''), '%' + z.string().max(150).parse(req.query.q || '') + '%', pageOffset(req)])).rows)));
  r.post('/prospects', wrap(async (req, res) => {
    const b = z.object({
      city_id: uuid,
      name: z.string().min(2).max(250),
      email: z.string().email().or(z.literal('')),
      phone: z.string().max(80),
      address: z.string().max(1000),
      website: safeUrl,
      source_url: z.string().url().refine(v => /^https?:/.test(v))
    }).parse(req.body);
    const p = (await pool.query('INSERT INTO platform_prospects(city_id,name,email,phone,address,website,source_url) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *', Object.values(b))).rows[0];
    await audit(pool, req.owner.id, 'prospect.create', p.id);
    res.status(201).json(p);
  }));
  r.patch('/prospects/:id', wrap(async (req, res) => {
    const b = z.object({
      stage: z.enum(stages),
      notes: z.string().max(10000),
      contact_name: z.string().max(250).nullable(),
      current_software: z.string().max(250).nullable(),
      email: z.string().email().or(z.literal('')).optional(),
      phone: z.string().max(80).optional(),
      reason: z.string().max(1000).nullable(),
      parent_id: uuid.nullable().optional()
    }).refine(v => !['lost', 'later'].includes(v.stage) || !!v.reason?.trim(), {
      message: 'Indica el motivo de cierre o seguimiento posterior.'
    }).parse(req.body);
    const id = uuid.parse(req.params.id);
    if (b.parent_id === id) throw fail(400, 'Una sucursal no puede ser su propia matriz.', 'PARENT_INVALID');
    await transaction(pool, async c => {
      await c.query('SELECT pg_advisory_xact_lock(917402)');
      if (b.parent_id) {
        const parents = await c.query('WITH RECURSIVE chain AS (SELECT id,parent_id FROM platform_prospects WHERE id=$1 UNION SELECT p.id,p.parent_id FROM platform_prospects p JOIN chain c ON p.id=c.parent_id) SELECT id FROM chain WHERE id=$2', [b.parent_id, id]);
        if (parents.rowCount) throw fail(409, 'La agrupación produciría una referencia circular.', 'PARENT_CYCLE');
      }
      await c.query('UPDATE platform_prospects SET stage=$2,notes=$3,contact_name=$4,current_software=$5,reason=$6,parent_id=$7,email=COALESCE($8,email),phone=COALESCE($9,phone),updated_at=now() WHERE id=$1', [id, b.stage, b.notes, b.contact_name, b.current_software, b.reason, b.parent_id || null, b.email ?? null, b.phone ?? null]);
      await c.query('INSERT INTO platform_activities(prospect_id,kind,note,owner_id) VALUES($1,$2,$3,$4)', [id, 'stage', b.stage + (b.reason ? `: ${b.reason}` : ''), req.owner.id]);
      await audit(c, req.owner.id, 'prospect.update', id, {
        stage: b.stage
      });
    });
    res.json({
      ok: true
    });
  }));
  r.get('/prospects/:id/activities', wrap(async (req, res) => res.json((await pool.query('SELECT * FROM platform_activities WHERE prospect_id=$1 ORDER BY created_at DESC LIMIT 100', [uuid.parse(req.params.id)])).rows)));
  r.post('/prospects/:id/activities', wrap(async (req, res) => {
    const b = z.object({
      kind: z.enum(['call', 'meeting', 'email', 'whatsapp', 'note', 'demo']),
      note: z.string().trim().min(1).max(4000)
    }).parse(req.body);
    await pool.query('INSERT INTO platform_activities(prospect_id,kind,note,owner_id) VALUES($1,$2,$3,$4)', [uuid.parse(req.params.id), b.kind, b.note, req.owner.id]);
    res.json({
      ok: true
    });
  }));
  r.post('/prospects/:id/tasks', wrap(async (req, res) => {
    const b = z.object({
      title: z.string().trim().min(2).max(250),
      due_at: z.string().datetime()
    }).parse(req.body);
    res.status(201).json((await pool.query('INSERT INTO platform_tasks(prospect_id,title,due_at) VALUES($1,$2,$3) RETURNING *', [uuid.parse(req.params.id), b.title, b.due_at])).rows[0]);
  }));
  r.patch('/tasks/:id', wrap(async (req, res) => {
    await pool.query('UPDATE platform_tasks SET completed_at=now() WHERE id=$1', [uuid.parse(req.params.id)]);
    res.json({
      ok: true
    });
  }));
  r.post('/prospects/:id/presentation', wrap(async (req, res) => {
    const token = security.random();
    const result = await pool.query("UPDATE platform_prospects SET presentation_token_hash=$2,presentation_expires_at=now()+interval '30 days' WHERE id=$1 RETURNING name", [uuid.parse(req.params.id), security.hash(token)]);
    if (!result.rowCount) throw fail(404, 'Prospecto inexistente.', 'PROSPECT_NOT_FOUND');
    await audit(pool, req.owner.id, 'presentation.create', req.params.id);
    res.json({
      url: `${publicBase()}/conoce-labg40#${token}`,
      message: `Hola, ${result.rows[0].name}. Conoce LabG40: órdenes, resultados y gestión de tu laboratorio en una sola aplicación. Incluye tres meses de adaptación sin costo desde la activación comercial. Nos gustaría mostrarte una demostración.`
    });
  }));
  r.post('/provisions/batch', wrap(async (req, res) => {
    const entries = z.array(provisionInput).min(1).max(20).parse(req.body.entries);
    if (new Set(entries.map(x => x.prospect_id)).size !== entries.length) throw fail(400, 'No repitas prospectos en el lote.', 'BATCH_DUPLICATE');
    const result = await transaction(pool, async c => {
      const rows = [];
      for (const entry of [...entries].sort((a, b) => a.prospect_id.localeCompare(b.prospect_id))) rows.push(await queueProvision(c, entry, req.owner.id));
      return rows;
    });
    res.status(202).json(result);
  }));
  r.post('/provisions', wrap(async (req, res) => {
    const b = provisionInput.parse(req.body);
    res.status(202).json(await transaction(pool, c => queueProvision(c, b, req.owner.id)));
  }));
  r.get('/provisions', wrap(async (req, res) => res.json((await pool.query('SELECT * FROM platform_provisions ORDER BY created_at DESC LIMIT 100')).rows)));
  r.get('/jobs', wrap(async (req, res) => res.json((await pool.query('SELECT id,kind,state,attempts,error_code,result,created_at,updated_at FROM platform_jobs ORDER BY created_at DESC LIMIT 200')).rows)));
  r.post('/jobs/:id/retry', wrap(async (req, res) => {
    const result = await pool.query("UPDATE platform_jobs SET state='pending',run_after=now(),error_code=NULL WHERE id=$1 AND state IN ('failed','review') RETURNING id", [uuid.parse(req.params.id)]);
    if (!result.rowCount) throw fail(409, 'Este trabajo no requiere reintento.', 'JOB_NOT_RETRYABLE');
    await audit(pool, req.owner.id, 'job.retry', req.params.id);
    res.json({
      ok: true
    });
  }));
  r.get('/audit', wrap(async (req, res) => res.json((await pool.query('SELECT a.*,o.email AS owner_email FROM platform_audit a LEFT JOIN platform_owners o ON o.id=a.owner_id ORDER BY a.id DESC LIMIT 250')).rows)));
  r.patch('/alerts/:id', wrap(async (req, res) => {
    await pool.query('UPDATE platform_alerts SET resolved_at=now() WHERE id=$1', [uuid.parse(req.params.id)]);
    res.json({
      ok: true
    });
  }));
  r.use(errors);
  return r;
}
function createPublicRouter(pool = db(), resolveTenant = id => require('../services/tenantResolver').getTenantPool(id)) {
  const r = express.Router();
  r.use(rateLimit({
    windowMs: 15 * 60000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false
  }));
  r.use(security.sameOrigin);
  r.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });
  r.post('/presentation', wrap(async (req, res) => {
    const token = z.string().min(30).max(100).parse(req.body.token);
    const p = (await pool.query('SELECT id,name FROM platform_prospects WHERE presentation_token_hash=$1 AND presentation_expires_at>now()', [security.hash(token)])).rows[0];
    if (!p) throw fail(404, 'Presentación no disponible.', 'PRESENTATION_EXPIRED');
    const settings = (await pool.query('SELECT video_url,default_price_cents FROM platform_settings WHERE id')).rows[0];
    res.json({
      name: p.name,
      ...settings
    });
  }));
  r.post('/presentation/open', wrap(async (req, res) => {
    await pool.query('UPDATE platform_prospects SET presentation_opens=presentation_opens+1 WHERE presentation_token_hash=$1 AND presentation_expires_at>now()', [security.hash(z.string().min(30).max(100).parse(req.body.token))]);
    res.json({
      ok: true
    });
  }));
  r.post('/activate', wrap(async (req, res) => {
    const b = z.object({
      token: z.string().min(30).max(100),
      password: z.string().min(12).max(200)
    }).parse(req.body);
    const hash = await bcrypt.hash(b.password, 12);
    const result = await transaction(pool, async c => {
      const invite = (await c.query('SELECT * FROM platform_invitations WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE', [security.hash(b.token)])).rows[0];
      if (!invite) throw fail(400, 'La invitación expiró o ya fue utilizada.', 'INVITATION_INVALID');
      const tenant = await resolveTenant(invite.tenant_id);
      const updated = await tenant.query('UPDATE users SET password_hash=$2,token_version=COALESCE(token_version,1)+1 WHERE lower(email)=lower($1) RETURNING id', [invite.email, hash]);
      if (updated.rowCount !== 1) throw fail(409, 'Cuenta inicial no disponible.', 'INVITATION_ACCOUNT');
      await c.query('UPDATE platform_invitations SET used_at=now() WHERE id=$1', [invite.id]);
      await c.query('UPDATE platform_contracts SET adoption=adoption||jsonb_build_object(\'invitation_accepted_at\',now()) WHERE tenant_id=$1', [invite.tenant_id]);
      return (await c.query('SELECT slug FROM tenants WHERE id=$1', [invite.tenant_id])).rows[0];
    });
    res.json({
      login_url: `/login?tenant=${encodeURIComponent(result.slug)}`
    });
  }));
  r.use(errors);
  return r;
}
function createWebhookRouter(pool = db()) {
  const r = express.Router();
  r.post('/', wrap(async (req, res) => {
    if (!mp.verifySignature(req)) throw fail(401, 'Firma no válida.', 'MP_SIGNATURE_INVALID');
    const topic = req.body.type || req.query.type;
    if (!['payment', 'subscription_preapproval', 'subscription_authorized_payment', 'topic_chargebacks_wh'].includes(topic)) return res.sendStatus(200);
    const resource = String(req.query['data.id']);
    if (req.body.data?.id && String(req.body.data.id).toLowerCase() !== resource.toLowerCase()) throw fail(400, 'Identificador inconsistente.', 'MP_RESOURCE_MISMATCH');
    await transaction(pool, async c => {
      const event = (await c.query('INSERT INTO platform_webhooks(topic,resource_id,request_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [topic, resource, req.get('x-request-id')])).rows[0];
      if (event) await enqueue(c, 'webhook', `webhook:${event.id}`, {
        topic,
        resource_id: resource
      });
    });
    res.sendStatus(200);
  }));
  r.use(errors);
  return r;
}
function createSubscriptionRouter(pool = db()) {
  const r = express.Router();
  r.use(require('../middleware/auth'));
  r.use((req, res, next) => {
    if (req.user.role !== 'Administrador') return next(fail(403, 'Solo el administrador puede gestionar la suscripción.', 'ADMIN_REQUIRED'));
    next();
  });
  r.get('/', wrap(async (req, res) => {
    const id = req.auth.tenant_id;
    const s = (await pool.query('SELECT c.*,t.slug FROM platform_contracts c JOIN tenants t ON t.id=c.tenant_id WHERE tenant_id=$1', [id])).rows[0];
    const invoices = (await pool.query('SELECT i.*,c.url AS checkout_url FROM platform_invoices i LEFT JOIN platform_checkouts c ON c.invoice_id=i.id WHERE tenant_id=$1 ORDER BY period_start DESC', [id])).rows;
    res.set('Cache-Control', 'no-store').json({
      contract: s,
      invoices,
      mercadopago: mp.readiness()
    });
  }));
  r.use(security.sameOrigin);
  r.use((req, res, next) => {
    if (req.get('X-Subscription-Action') !== '1') return next(fail(403, 'Solicitud inválida.', 'CSRF_INVALID'));
    next();
  });
  r.post('/authorize', wrap(async (req, res) => res.json(await mp.startSubscription(pool, req.auth.tenant_id, z.string().email().parse(req.body.email)))));
  r.post('/invoices/:id/checkout', wrap(async (req, res) => res.json(await mp.requestCheckout(pool, req.auth.tenant_id, uuid.parse(req.params.id)))));
  r.use(errors);
  return r;
}
module.exports = {
  createPlatformRouter,
  createPublicRouter,
  createWebhookRouter,
  createSubscriptionRouter,
  errors,
  stages
};
