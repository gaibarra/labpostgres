const { Pool } = require('pg');
const { randomUUID } = require('crypto');
const { readFileSync } = require('fs');
const { execFileSync } = require('child_process');
const path = require('path');
const { userInfo } = require('os');
const { CATALOG_COLUMNS, HEMATOS_OMITTED_COMPONENTS, remapCatalog, validateCatalog, loadMasterCatalog, readCatalog, copyCatalog, prepareMasterCatalog } = require('../services/tenantCatalog');

function fixture() {
  const analysisId = randomUUID(), parameterId = randomUUID(), packageId = randomUUID();
  return {
    analysis: [{ id: analysisId, code: 'H-01', clave: 'H-01', name: 'Estudio maestro', category: 'Hematología', price: '125.50', active: false, description: 'Descripción personalizada', indications: 'Indicaciones propias', sample_type: 'Suero', sample_container: 'Tubo', processing_time_hours: 7, general_units: 'mg/dL' }],
    analysis_parameters: [{ id: parameterId, analysis_id: analysisId, name: 'Parámetro propio', unit: 'mg/dL', position: 3, decimal_places: 2 }],
    analysis_reference_ranges: [{ id: randomUUID(), parameter_id: parameterId, sex: 'Ambos', age_min: 0, age_max: 120, age_min_unit: 'años', lower: '1.25', upper: '9.75', text_value: null, notes: 'Conservar sin recalcular', unit: 'mg/dL', method: 'Método propio' }],
    analysis_packages: [{ id: packageId, name: 'Paquete maestro', description: 'Composición personalizada', price: '99.90' }],
    analysis_package_items: [{ id: randomUUID(), package_id: packageId, item_id: analysisId, item_type: 'analysis', position: 4 }],
  };
}

function semanticCatalog(tables) {
  const analysis = new Map(tables.analysis.map(r => [r.id, r.code]));
  const params = new Map(tables.analysis_parameters.map(r => [r.id, `${analysis.get(r.analysis_id)}/${r.name}`]));
  const packages = new Map(tables.analysis_packages.map(r => [r.id, r.name]));
  return Object.fromEntries(Object.entries(tables).map(([table, rows]) => [table, rows.map(({ id, ...row }) => {
    if (row.analysis_id) row.analysis_id = analysis.get(row.analysis_id);
    if (row.parameter_id) row.parameter_id = params.get(row.parameter_id);
    if (row.package_id) row.package_id = packages.get(row.package_id);
    if (row.item_id) row.item_id = (row.item_type === 'analysis' ? analysis : packages).get(row.item_id);
    return JSON.stringify(row);
  }).sort()]));
}

describe('master catalog mapping', () => {
  test('generates independent IDs while preserving clinical values, prices, status and order', () => {
    const original = fixture();
    const before = JSON.stringify(original);
    const copy = remapCatalog(original);
    expect(semanticCatalog(copy)).toEqual(semanticCatalog(original));
    for (const table of Object.keys(CATALOG_COLUMNS)) expect(copy[table][0].id).not.toBe(original[table][0].id);
    expect(JSON.stringify(original)).toBe(before);
  });

  test('remaps nested packages and rejects dangling or unsupported components', () => {
    const original = fixture();
    const nested = { ...original.analysis_packages[0], id: randomUUID(), name: 'Paquete anidado' };
    original.analysis_packages.push(nested);
    original.analysis_package_items.push({ id: randomUUID(), package_id: nested.id, item_id: original.analysis_packages[0].id, item_type: 'package', position: 1 });
    expect(semanticCatalog(remapCatalog(original))).toEqual(semanticCatalog(original));
    original.analysis_package_items[0].item_id = randomUUID();
    expect(() => validateCatalog(original)).toThrow('huérfana');
    original.analysis_package_items[0].item_type = 'patient';
    expect(() => validateCatalog(original)).toThrow('no soportado');
  });

  test('rejects incomplete catalogs and missing or inactive Hematos instead of falling back to seeds', async () => {
    expect(() => validateCatalog({ ...fixture(), analysis: [] })).toThrow('debe contener');
    await expect(loadMasterCatalog({ query: async () => ({ rows: [] }) })).rejects.toThrow('no existe');
    await expect(loadMasterCatalog({ query: async () => ({ rows: [{ status: 'suspended' }] }) })).rejects.toThrow('no está activo');
  });

  test('omits only the five approved broken links and retains them if repaired', () => {
    const tables = fixture();
    const [id, item_id] = [...HEMATOS_OMITTED_COMPONENTS][0];
    tables.analysis_package_items.push({ id, item_id, item_type: 'analysis', package_id: tables.analysis_packages[0].id, position: 5 });
    const prepared = prepareMasterCatalog(tables, { slug: 'hematos' });
    expect(prepared.omitted).toHaveLength(1);
    expect(prepared.tables.analysis_package_items).toHaveLength(1);
    expect(tables.analysis_package_items).toHaveLength(2);
    expect(() => prepareMasterCatalog(tables, { slug: 'another-tenant' })).toThrow('huérfana');
    tables.analysis.push({ ...tables.analysis[0], id: item_id, code: 'REPAIRED' });
    expect(prepareMasterCatalog(tables, { slug: 'hematos' }).omitted).toHaveLength(0);
    expect(prepareMasterCatalog(tables, { slug: 'hematos' }).tables.analysis_package_items).toHaveLength(2);
    tables.analysis_package_items[1].item_id = randomUUID();
    expect(() => prepareMasterCatalog(tables, { slug: 'hematos' })).toThrow('huérfana');
  });
});

// Opt-in integration tests. Never use .env or the application's configured databases.
const testHost = process.env.CATALOG_TEST_PGHOST;
describe.skipIf(!testHost)('catalog copy on isolated PostgreSQL', () => {
  let admin, sourcePool, source, snapshot;
  const root = path.resolve(__dirname, '../..');
  const options = { host: testHost, port: Number(process.env.CATALOG_TEST_PGPORT || 55467), user: userInfo().username, max: 1 };
  const childEnv = {
    ...process.env, DATABASE_URL: '', TENANT_DATABASE_URL: '',
    PGHOST: testHost, PGPORT: String(options.port), PGUSER: options.user, PGPASSWORD: '', PGDATABASE: 'postgres',
    MASTER_PGHOST: testHost, MASTER_PGPORT: String(options.port), MASTER_PGUSER: options.user, MASTER_PGPASSWORD: '', MASTER_PGDATABASE: 'catalog_master',
    TENANT_PGHOST: testHost, TENANT_PGPORT: String(options.port), TENANT_PGUSER: options.user, TENANT_PGPASSWORD: '', TENANT_ADMIN_DATABASE: 'postgres',
  };
  const databases = ['catalog_master', 'lab_hematos', 'catalog_target', 'catalog_rollback', 'lab_catalogcopy', 'lab_invalidcopy'];
  const schema = `
    CREATE TABLE analysis (id uuid PRIMARY KEY, code text UNIQUE NOT NULL, clave text, name text NOT NULL, category text, price numeric(12,2), active boolean, description text, indications text, sample_type text, sample_container text, processing_time_hours int, general_units text, created_at timestamptz DEFAULT now());
    CREATE TABLE analysis_parameters (id uuid PRIMARY KEY, analysis_id uuid NOT NULL REFERENCES analysis(id), name text, unit text, position int, decimal_places int);
    CREATE TABLE analysis_reference_ranges (id uuid PRIMARY KEY, parameter_id uuid NOT NULL REFERENCES analysis_parameters(id), sex text, age_min int, age_max int, age_min_unit text, lower numeric, upper numeric, text_value text, notes text, unit text, method text);
    CREATE TABLE analysis_packages (id uuid PRIMARY KEY, name text, description text, price numeric(12,2));
    CREATE TABLE analysis_package_items (id uuid PRIMARY KEY, package_id uuid NOT NULL REFERENCES analysis_packages(id), item_id uuid NOT NULL, item_type text, position int, UNIQUE(package_id, position));
    CREATE TABLE patients (id uuid PRIMARY KEY, name text);
  `;

  async function createDatabase(name, sql = schema) {
    await admin.query(`CREATE DATABASE "${name}"`);
    const pool = new Pool({ ...options, database: name });
    if (sql) await pool.query(sql);
    return pool;
  }

  function provision(slug) {
    return execFileSync(process.execPath, ['server/scripts/provisionTenant.js', `--slug=${slug}`, '--email=test@example.invalid', '--password=test-only-password'], { cwd: root, env: childEnv, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  }

  beforeAll(async () => {
    if (!testHost.startsWith('/tmp/labg40-catalog-pg.')) throw new Error('Use a disposable PostgreSQL cluster under /tmp/labg40-catalog-pg.*');
    admin = new Pool({ ...options, database: 'postgres' });
    sourcePool = await createDatabase('lab_hematos');
    source = await sourcePool.connect();
    const data = fixture();
    for (const [table, columns] of Object.entries(CATALOG_COLUMNS)) {
      for (const row of data[table]) await source.query(`INSERT INTO ${table} (${columns.map(c => `"${c}"`).join(',')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(',')})`, columns.map(c => row[c]));
    }
    let position = 10;
    for (const [id, missingId] of HEMATOS_OMITTED_COMPONENTS) {
      await source.query('INSERT INTO analysis_package_items VALUES ($1,$2,$3,$4,$5)', [id, data.analysis_packages[0].id, missingId, 'analysis', position++]);
    }
    await source.query("INSERT INTO patients VALUES ($1, 'Never copy operational data')", [randomUUID()]);
    const master = await createDatabase('catalog_master', readFileSync(path.join(root, 'sql/20251001_create_tenant_master_schema.sql'), 'utf8'));
    try {
      const tenant = (await master.query("INSERT INTO tenants(slug,db_name,status) VALUES ('hematos','lab_hematos','active') RETURNING id,slug,db_name,status")).rows[0];
      snapshot = { source: tenant, ...prepareMasterCatalog(await readCatalog(source, { validate: false }), tenant) };
    } finally { await master.end(); }
  });

  afterAll(async () => {
    if (source) source.release();
    if (sourcePool) await sourcePool.end();
    if (admin) {
      for (const name of databases.reverse()) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.end();
    }
  });

  test('copies all relationships atomically, records provenance and excludes operational data', async () => {
    const pool = await createDatabase('catalog_target');
    const client = await pool.connect();
    try {
      const report = await copyCatalog(client, snapshot);
      expect(report.counts.analysis).toBe(1);
      expect(report.omitted).toHaveLength(5);
      expect(report.sourceCounts.analysis_package_items).toBe(6);
      expect(semanticCatalog(await readCatalog(client))).toEqual(semanticCatalog(snapshot.tables));
      expect((await client.query('SELECT count(*)::int AS n FROM patients')).rows[0].n).toBe(0);
      expect((await client.query('SELECT provenance FROM _tenant_catalog_bootstrap')).rows[0].provenance.sourceSlug).toBe('hematos');
      await expect(copyCatalog(client, snapshot)).rejects.toThrow('no está vacío');
      expect(semanticCatalog(prepareMasterCatalog(await readCatalog(source, { validate: false }), snapshot.source).tables)).toEqual(semanticCatalog(snapshot.tables));
      expect((await source.query('SELECT count(*)::int AS n FROM analysis_package_items')).rows[0].n).toBe(6);
    } finally { client.release(); await pool.end(); }
  });

  test('rolls back every inserted table when a later insert fails and protects the source', async () => {
    await expect(copyCatalog(source, snapshot)).rejects.toThrow('tenant maestro');
    const pool = await createDatabase('catalog_rollback');
    const client = await pool.connect();
    try {
      await client.query('ALTER TABLE analysis_package_items ADD CHECK (position < 2)');
      await expect(copyCatalog(client, snapshot)).rejects.toThrow();
      for (const table of Object.keys(CATALOG_COLUMNS)) expect((await client.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n).toBe(0);
      expect((await client.query("SELECT to_regclass('public._tenant_catalog_bootstrap') AS name")).rows[0].name).toBe(null);
    } finally { client.release(); await pool.end(); }
  });

  test('provisions a complete tenant using Hematos, preserves its values and refuses a second load', async () => {
    const output = provision('catalogcopy');
    expect(output).toContain('Catálogo de Hematos copiado');
    const pool = new Pool({ ...options, database: 'lab_catalogcopy' });
    const client = await pool.connect();
    const master = new Pool({ ...options, database: 'catalog_master' });
    try {
      expect(semanticCatalog(await readCatalog(client))).toEqual(semanticCatalog(snapshot.tables));
      expect((await client.query('SELECT count(*)::int AS n FROM patients')).rows[0].n).toBe(0);
      expect((await master.query("SELECT status FROM tenants WHERE slug='catalogcopy'")).rows[0].status).toBe('active');
      expect(() => provision('catalogcopy')).toThrow();
      expect(() => provision('hematos')).toThrow();
      expect(semanticCatalog(await readCatalog(client))).toEqual(semanticCatalog(snapshot.tables));
      expect(semanticCatalog(prepareMasterCatalog(await readCatalog(source, { validate: false }), snapshot.source).tables)).toEqual(semanticCatalog(snapshot.tables));
      expect((await source.query('SELECT count(*)::int AS n FROM analysis_package_items')).rows[0].n).toBe(6);
    } finally { client.release(); await pool.end(); await master.end(); }
  }, 60000);

  test('rejects newly broken links before creating or registering a tenant', async () => {
    const itemId = randomUUID();
    await source.query('INSERT INTO analysis_package_items VALUES ($1,$2,$3,$4,$5)', [itemId, snapshot.tables.analysis_packages[0].id, randomUUID(), 'analysis', 99]);
    const master = new Pool({ ...options, database: 'catalog_master' });
    try {
      expect(() => provision('invalidcopy')).toThrow();
      expect((await admin.query("SELECT 1 FROM pg_database WHERE datname='lab_invalidcopy'")).rows).toHaveLength(0);
      expect((await master.query("SELECT 1 FROM tenants WHERE slug='invalidcopy'")).rows).toHaveLength(0);
    } finally {
      await source.query('DELETE FROM analysis_package_items WHERE id=$1', [itemId]);
      await master.end();
    }
  });
});
