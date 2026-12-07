#!/usr/bin/env node
/**
 * provisionTenant.js
 * Crea una base de datos para un nuevo laboratorio (tenant), aplica migraciones iniciales
 * y lo registra en la DB master.
 * Requisitos:
 *  - Variables MASTER_PG* configuradas para acceder al master.
 *  - Hematos activo en master y accesible con TENANT_PG* (o PG*).
 *  - El rol TENANT_PGUSER (o PGUSER) debe tener CREATEDB. Solo acepta bases nuevas.
 * Uso:
 *  node server/scripts/provisionTenant.js --slug=labdemo --email=admin@demo.com --password='Secret123' [--plan=premium]
 */
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const path = require('path');
const { loadMasterCatalog, copyCatalog, tenantConnectionOptions } = require('../services/tenantCatalog');
// Cargar .env (busca en root)
try { require('dotenv').config({ path: path.resolve(__dirname, '../../.env') }); } catch(_) { try { require('dotenv').config(); } catch(_) { /* ignore */ } }
function clean(val){
  if (typeof val === 'string' && /^'.*'$/.test(val)) return val.slice(1,-1); // remove surrounding single quotes
  return val;
}

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {};
  for (const a of args) {
    const m = a.match(/^--([^=]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

async function main(){
  if(process.env.PLATFORM_ENABLED==='1')return require('../platform/provisionCli').provisionFromCli(parseArgs());
  const { slug, email, password, plan='standard', verify='1', autofix='1' } = parseArgs();
  if (!slug || !email || !password) {
    console.error('Faltan argumentos. Ejemplo: --slug=labdemo --email=admin@demo.com --password="Secret123"');
    process.exit(1);
  }
  if (!/^[a-z0-9][a-z0-9_-]{0,58}$/i.test(slug)) throw new Error('Slug de tenant inválido');
  const dbName = `lab_${slug.replace(/[^a-z0-9_]/gi,'').toLowerCase()}`;
  const masterPool = new Pool({
    host: process.env.MASTER_PGHOST || process.env.PGHOST,
    port: process.env.MASTER_PGPORT || process.env.PGPORT || 5432,
    user: process.env.MASTER_PGUSER || process.env.PGUSER,
    password: clean(process.env.MASTER_PGPASSWORD || process.env.PGPASSWORD),
    database: process.env.MASTER_PGDATABASE || process.env.MASTER_DB || 'lab_master',
    max: 1,
    connectionTimeoutMillis: 10000,
  });
  try {
    const existing = await masterPool.query('SELECT id FROM tenants WHERE lower(slug)=lower($1) OR db_name=$2', [slug, dbName]);
    if (existing.rows.length) throw new Error('El tenant ya está registrado; la carga inicial no modifica tenants existentes');
    const snapshot = await loadMasterCatalog(masterPool);
    if (dbName === snapshot.source.db_name) throw new Error('El destino no puede ser el catálogo maestro Hematos');
    console.log('[PROVISION] Catálogo maestro: %s (%s)', snapshot.source.slug, snapshot.source.db_name);

    // A new database is mandatory: do not run migrations/backfills against an existing tenant.
    const adminPool = new Pool(tenantConnectionOptions(process.env.TENANT_ADMIN_DATABASE || 'postgres'));
    try {
      const { rows } = await adminPool.query('SELECT 1 FROM pg_database WHERE datname=$1', [dbName]);
      if (rows.length) throw new Error(`La base ${dbName} ya existe; no se sobrescribe`);
      await adminPool.query(`CREATE DATABASE "${dbName}"`);
      console.log('[PROVISION] DB creada: %s', dbName);
    } finally {
      await adminPool.end();
    }
    let catalogReport;
    let targetVersion = 0;
    const tenantConnection = new Pool(tenantConnectionOptions(dbName));
    let tenantPool;
    // 2. Preparar el esquema en la base nueva antes de copiar el catálogo.
    try {
      tenantPool = await tenantConnection.connect();
      await tenantPool.query('CREATE TABLE IF NOT EXISTS _tenant_bootstrap (installed_at timestamptz DEFAULT now())');
      // Ejecutar migraciones SQL simples en scripts/migrations
      const fs = require('fs');
      const migDir = path.resolve(__dirname, 'migrations');
      if (!fs.existsSync(migDir)) throw new Error('Faltan las migraciones iniciales');
      if (fs.existsSync(migDir)) {
        const files = fs.readdirSync(migDir).filter(f=>/\.sql$/i.test(f)).sort();
        for (const f of files){
          const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
          if (sql.trim()) {
            try {
              await tenantPool.query(sql);
              console.log('[PROVISION] Migración aplicada', f);
            } catch(me){
              throw new Error(`Falló migración ${f}: ${me.message}`);
            }
          }
        }
      }
      // Semilla de catálogo de antibióticos (si tabla existe) para soporte de Antibiograma
      try {
        const { seedAntibiotics } = require('./seedAntibiotics');
        await seedAntibiotics(dbName);
      } catch (abErr) {
        console.warn('[PROVISION] Semilla de antibióticos no aplicada:', abErr.message);
      }
      // Ejecutar migraciones multi-tenant SOLO para este nuevo tenant (sql/tenant_migrations)
      // Evita depender del estado 'active' en master o de ejecuciones globales.
      try {
        const tenantMigDir = path.resolve(__dirname, '../../sql/tenant_migrations');
        if (fs.existsSync(tenantMigDir)) {
          const migFiles = fs.readdirSync(tenantMigDir)
            .filter(f => /^\d{3}_.+\.sql$/.test(f))
            .sort();
          for (const f of migFiles) {
            const ver = parseInt(f.slice(0,3), 10) || 0;
            const sql = fs.readFileSync(path.join(tenantMigDir, f), 'utf8');
            try {
              await tenantPool.query('BEGIN');
              await tenantPool.query(sql);
              await tenantPool.query('COMMIT');
              targetVersion = Math.max(targetVersion, ver);
              console.log('[PROVISION][TENANT-MIG] aplicada %s -> v%d', f, ver);
            } catch (e) {
              await tenantPool.query('ROLLBACK').catch(()=>{});
              console.error('[PROVISION][TENANT-MIG] ERROR en %s: %s', f, e.message);
              throw e;
            }
          }
        } else {
          throw new Error(`Faltan las migraciones tenant: ${tenantMigDir}`);
        }
      } catch (e) {
        throw new Error(`Migraciones por-tenant fallaron: ${e.message}`);
      }

      // Copy exactly the master catalog. No JSON seeds, profile generation or clinical backfills.
      catalogReport = await copyCatalog(tenantPool, snapshot);
      console.log('[PROVISION] Catálogo de Hematos copiado:', JSON.stringify(catalogReport));

      // Paso de consolidación final: asegurar columnas críticas de work_orders para evitar primer-uso sin persistencia.
      try {
        await tenantPool.query(`DO $$BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='work_orders' AND table_schema='public') THEN
            -- results jsonb
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='results') THEN
              ALTER TABLE work_orders ADD COLUMN results jsonb;
            END IF;
            -- validation_notes text
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='validation_notes') THEN
              ALTER TABLE work_orders ADD COLUMN validation_notes text;
            END IF;
            -- institution_reference text (puede que no esté en migraciones antiguas)
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='institution_reference') THEN
              ALTER TABLE work_orders ADD COLUMN institution_reference text;
            END IF;
            -- Subtotales y campos financieros (por si se creó antes de consolidación)
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='subtotal') THEN
              ALTER TABLE work_orders ADD COLUMN subtotal numeric(12,2);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='descuento') THEN
              ALTER TABLE work_orders ADD COLUMN descuento numeric(12,2);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='anticipo') THEN
              ALTER TABLE work_orders ADD COLUMN anticipo numeric(12,2);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='notas') THEN
              ALTER TABLE work_orders ADD COLUMN notas text;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='report_extra_description') THEN
              ALTER TABLE work_orders ADD COLUMN report_extra_description text;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='report_extra_diagnosis') THEN
              ALTER TABLE work_orders ADD COLUMN report_extra_diagnosis text;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='report_extra_notes') THEN
              ALTER TABLE work_orders ADD COLUMN report_extra_notes text;
            END IF;
          END IF;
        END$$;`);
        console.log('[PROVISION] Consolidación work_orders columnas verificada');
      } catch (ccErr) {
        console.warn('[PROVISION] Consolidación work_orders falló:', ccErr.message);
      }
      // Asegurar columnas adicionales que pueden faltar en work_orders (results_finalized, receipt_generated)
      try {
        await tenantPool.query(`DO $$BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='work_orders' AND table_schema='public') THEN
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='results_finalized') THEN
              ALTER TABLE work_orders ADD COLUMN results_finalized boolean DEFAULT false;
            END IF;
            IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='work_orders' AND column_name='receipt_generated') THEN
              ALTER TABLE work_orders ADD COLUMN receipt_generated boolean DEFAULT false;
            END IF;
          END IF;
        END$$;`);
        console.log('[PROVISION] work_orders columnas extendidas verificadas');
      } catch(e){ console.warn('[PROVISION] No se pudieron asegurar columnas extendidas work_orders:', e.message); }

      // Crear tabla de auditoría proactivamente (soporta esquema legacy con columna 'timestamp')
      try {
        await tenantPool.query(`CREATE TABLE IF NOT EXISTS system_audit_logs (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          action text NOT NULL,
          details jsonb,
          performed_by uuid
        );`);
        // Asegurar columnas opcionales
        await tenantPool.query(`DO $$BEGIN
          IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='system_audit_logs' AND column_name='entity') THEN
            ALTER TABLE system_audit_logs ADD COLUMN entity text;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='system_audit_logs' AND column_name='entity_id') THEN
            ALTER TABLE system_audit_logs ADD COLUMN entity_id text;
          END IF;
          -- Normalizar created_at: si existe 'timestamp' y falta 'created_at', renombrar
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='system_audit_logs' AND column_name='timestamp')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='system_audit_logs' AND column_name='created_at') THEN
            ALTER TABLE system_audit_logs RENAME COLUMN "timestamp" TO created_at;
          END IF;
          -- Si no existe ninguna, añadir created_at
          IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='system_audit_logs' AND column_name='created_at') THEN
            ALTER TABLE system_audit_logs ADD COLUMN created_at timestamptz DEFAULT now();
          END IF;
        END$$;`);
        await tenantPool.query(`CREATE INDEX IF NOT EXISTS idx_audit_action ON system_audit_logs(action);`);
        await tenantPool.query(`CREATE INDEX IF NOT EXISTS idx_audit_created ON system_audit_logs(created_at DESC);`);
        await tenantPool.query(`CREATE INDEX IF NOT EXISTS idx_audit_entity ON system_audit_logs(entity);`);
        console.log('[PROVISION] Auditoría lista');
      } catch(e){ console.warn('[PROVISION] Auditoría no pudo inicializarse:', e.message); }

      const ensureRolesAndPerms = async () => {
        const expected = {
          Administrador: ['create','read_all','enter_results','update_status','validate_results','print_report','send_report'],
          Laboratorista: ['read_all','enter_results','update_status'],
          Recepcionista: ['create','read_all','update_status','print_report','send_report']
        };
        const res = await tenantPool.query('SELECT role_name, permissions FROM roles_permissions');
        const present = new Map(res.rows.map(r=>[r.role_name, r.permissions || {}]));
        const summary = [];
        for (const [role, needed] of Object.entries(expected)) {
          let changed = false;
          if (!present.has(role)) {
            if (autofix === '1') {
              await tenantPool.query('INSERT INTO roles(role_name,label,color_class) VALUES($1,$2,$3) ON CONFLICT (role_name) DO NOTHING', [role, role, 'bg-slate-100 text-slate-800']);
              await tenantPool.query('INSERT INTO roles_permissions(role_name, permissions, is_system_role) VALUES($1,$2,true) ON CONFLICT (role_name) DO NOTHING', [role, { orders: needed, patients: ['read'] }]);
              changed = true;
            }
            summary.push({ role, status: changed ? 'created' : 'missing_created_disabled', missing: needed });
            continue;
          }
          const perms = present.get(role);
          const currentOrders = Array.isArray(perms.orders) ? perms.orders.slice() : [];
          const missing = needed.filter(p=>!currentOrders.includes(p));
          if (missing.length && autofix === '1') {
            const merged = Array.from(new Set([...currentOrders, ...missing]));
              perms.orders = merged;
              await tenantPool.query('UPDATE roles_permissions SET permissions=$2 WHERE role_name=$1', [role, perms]);
              changed = true;
          }
          summary.push({ role, status: changed ? 'patched' : 'ok', missing: missing.filter(m=>!currentOrders.includes(m)) });
        }
        return summary;
      };

      let verificationReport = null;
      if (verify === '1') {
        try {
          const columnsCheck = await tenantPool.query(`SELECT column_name FROM information_schema.columns WHERE table_name='work_orders'`);
          const cols = columnsCheck.rows.map(r=>r.column_name);
          const requiredCols = ['results','validation_notes','institution_reference','results_finalized','receipt_generated','report_extra_description','report_extra_diagnosis','report_extra_notes'];
          const missingCols = requiredCols.filter(c=>!cols.includes(c));
          const rolesReport = await ensureRolesAndPerms();
          // Verificación global de metadatos en analysis (no sólo últimas filas)
          const { rows: mc } = await tenantPool.query(`
            SELECT COUNT(*)::int AS c
            FROM analysis
            WHERE COALESCE(NULLIF(TRIM(description), ''), '') = ''
               OR COALESCE(NULLIF(TRIM(sample_type), ''), '') = ''
               OR COALESCE(NULLIF(TRIM(sample_container), ''), '') = ''
               OR processing_time_hours IS NULL
          `);
          const missingCount = mc[0]?.c ?? 0;
          verificationReport = { missingCols, rolesReport, analysisMetadataMissing: missingCount };
          if (missingCols.length) {
            console.warn('[PROVISION][VERIFY] Columnas faltantes:', missingCols.join(','));
          }
          console.log('[PROVISION][VERIFY] Metadatos analysis faltantes (global):', missingCount);
          console.log('[PROVISION][VERIFY] Reporte:', JSON.stringify(verificationReport));
          if (missingCount > 0) {
            console.warn('[PROVISION][VERIFY] Se conservan los metadatos del maestro sin aplicar defaults clínicos.');
          }
        } catch(e){ console.warn('[PROVISION][VERIFY] Error verificación:', e.message); }
      }

    } finally {
      if (tenantPool) tenantPool.release();
      await tenantConnection.end();
    }
    // 3. Registrar en master (tenants + tenant_admins) asegurando status=active y db_version correcto
    const pwHash = await bcrypt.hash(password, 10);
    try {
      await masterPool.query('BEGIN');
      const tRes = await masterPool.query(
        `INSERT INTO tenants(slug, db_name, plan, status, db_version)
         VALUES($1,$2,$3,$4,$5)
         RETURNING id`,
        [slug, dbName, plan, 'active', targetVersion]
      );
      const tenantId = tRes.rows[0].id;
      await masterPool.query(
        'INSERT INTO tenant_admins(tenant_id, email, password_hash, role) VALUES($1,$2,$3,$4) ON CONFLICT (tenant_id, email) DO NOTHING',
        [tenantId, email, pwHash, 'owner']
      );
      await masterPool.query(
        'INSERT INTO tenant_events(tenant_id, event_type, meta) VALUES($1,$2,$3)',
        [tenantId, 'provisioned', JSON.stringify({ slug, dbName, plan, catalog: catalogReport })]
      );
      await masterPool.query('COMMIT');
      console.log('[PROVISION] Listo. tenant_id=%s (status=active, db_version=%d)', tenantId, targetVersion);
    } catch (e) {
      await masterPool.query('ROLLBACK');
      throw new Error(`Error registrando tenant en master: ${e.message}`);
    }
  } finally {
    await masterPool.end();
  }
}

if (require.main === module) {
  main().catch(e => { console.error('[PROVISION]', e.message); process.exitCode = 1; });
}
