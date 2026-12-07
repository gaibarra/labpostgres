const { Pool } = require('pg');
const { randomUUID, createHash } = require('crypto');

// Explicit allowlist: never read or copy patients, orders, users or negotiated prices.
const CATALOG_COLUMNS = {
  analysis: ['id', 'code', 'clave', 'name', 'category', 'price', 'active', 'description', 'indications', 'sample_type', 'sample_container', 'processing_time_hours', 'general_units'],
  analysis_parameters: ['id', 'analysis_id', 'name', 'unit', 'position', 'decimal_places'],
  analysis_reference_ranges: ['id', 'parameter_id', 'sex', 'age_min', 'age_max', 'age_min_unit', 'lower', 'upper', 'text_value', 'notes', 'unit', 'method'],
  analysis_packages: ['id', 'name', 'description', 'price'],
  analysis_package_items: ['id', 'package_id', 'item_id', 'item_type', 'position'],
};

// These five missing-analysis links were explicitly approved for omission from new
// copies. Keep Hematos unchanged; repaired links are copied normally. Other broken
// references still require review instead of silently shrinking future packages.
const HEMATOS_OMITTED_COMPONENTS = new Map([
  ['44fea361-c86a-4b97-aa9e-3b8b5cd8a5ad', 'f5a34d84-1e42-4546-8cf8-3a2086cdce17'],
  ['cf892b95-d219-408a-92e0-2caa7b765400', '030a0334-78c5-4f06-988e-768354e65b49'],
  ['83448582-e949-491f-b1d3-3b5c4e944a2d', '030a0334-78c5-4f06-988e-768354e65b49'],
  ['93e04f97-9454-4840-9f9a-b694575000a0', '2fd231b1-93e8-45a5-93a4-a818bc9ef165'],
  ['96e420c1-691a-420f-8f7a-3f83f46fcd3e', 'f8625134-ed65-4e7c-8d83-a0c18ed0bde4'],
]);

const quote = name => `"${name.replace(/"/g, '""')}"`;
const clean = value => typeof value === 'string' ? value.replace(/^'(.*)'$/, '$1') : value;

function tenantConnectionOptions(database, env = process.env) {
  return {
    host: env.TENANT_PGHOST || env.PGHOST,
    port: env.TENANT_PGPORT || env.PGPORT || 5432,
    user: env.TENANT_PGUSER || env.PGUSER,
    password: clean(env.TENANT_PGPASSWORD || env.PGPASSWORD),
    database,
    max: 1,
    connectionTimeoutMillis: 10000,
  };
}

function validateCatalog(tables) {
  const ids = {};
  for (const table of Object.keys(CATALOG_COLUMNS)) {
    if (!Array.isArray(tables[table])) throw new Error(`Catálogo incompleto: falta ${table}`);
    ids[table] = new Set(tables[table].map(row => row.id));
    if (ids[table].has(null) || ids[table].has(undefined) || ids[table].size !== tables[table].length) {
      throw new Error(`Identificadores inválidos o duplicados en ${table}`);
    }
  }
  if (!tables.analysis.length || !tables.analysis_packages.length) {
    throw new Error('El catálogo maestro debe contener análisis y paquetes');
  }
  const broken = [];
  const packageNames = new Map(tables.analysis_packages.map(row => [row.id, row.name]));
  function requireRef(table, id, context) {
    if (!ids[table].has(id)) broken.push(`${context}: ${id}`);
  }
  for (const row of tables.analysis_parameters) requireRef('analysis', row.analysis_id, 'analysis_parameters');
  for (const row of tables.analysis_reference_ranges) requireRef('analysis_parameters', row.parameter_id, 'analysis_reference_ranges');
  for (const row of tables.analysis_package_items) {
    requireRef('analysis_packages', row.package_id, 'analysis_package_items.package_id');
    const itemTable = { analysis: 'analysis', package: 'analysis_packages' }[row.item_type];
    if (!itemTable) throw new Error(`Tipo de componente no soportado: ${row.item_type}`);
    requireRef(itemTable, row.item_id, `paquete ${packageNames.get(row.package_id) || row.package_id}, posición ${row.position}`);
  }
  if (broken.length) throw new Error(`Referencias huérfanas en el catálogo maestro (${broken.length}): ${broken.join('; ')}`);
}

function prepareMasterCatalog(rawTables, source) {
  const analysisIds = new Set(rawTables.analysis.map(row => row.id));
  const packages = new Map(rawTables.analysis_packages.map(row => [row.id, row.name]));
  const omitted = [];
  const tables = { ...rawTables, analysis_package_items: rawTables.analysis_package_items.filter(row => {
    const approved = source.slug.toLowerCase() === 'hematos'
      && row.item_type === 'analysis'
      && HEMATOS_OMITTED_COMPONENTS.get(row.id) === row.item_id
      && !analysisIds.has(row.item_id);
    if (!approved) return true;
    omitted.push({ componentId: row.id, packageId: row.package_id, packageName: packages.get(row.package_id), missingAnalysisId: row.item_id, position: row.position });
    return false;
  }) };
  validateCatalog(tables);
  return { tables, omitted, sourceCounts: Object.fromEntries(Object.entries(rawTables).map(([name, rows]) => [name, rows.length])) };
}

async function readCatalog(client, { validate = true } = {}) {
  // One consistent snapshot even if Hematos is edited while a tenant is provisioned.
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    const tables = {};
    for (const [table, columns] of Object.entries(CATALOG_COLUMNS)) {
      const { rows } = await client.query(`SELECT ${columns.map(quote).join(', ')} FROM public.${quote(table)} ORDER BY id`);
      tables[table] = rows;
    }
    if (validate) validateCatalog(tables);
    await client.query('COMMIT');
    return tables;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function loadMasterCatalog(masterPool, { sourceSlug = 'hematos', env = process.env } = {}) {
  const { rows } = await masterPool.query(
    'SELECT id, slug, db_name, status FROM tenants WHERE lower(slug) = lower($1)', [sourceSlug]
  );
  if (rows.length !== 1 || rows[0].status !== 'active') {
    throw new Error(`El tenant maestro ${sourceSlug} no existe, es ambiguo o no está activo`);
  }
  const source = rows[0];
  const pool = new Pool({
    ...tenantConnectionOptions(source.db_name, env),
    options: '-c default_transaction_read_only=on -c statement_timeout=30000',
  });
  try {
    const client = await pool.connect();
    try {
      const rawTables = await readCatalog(client, { validate: false });
      return { source, ...prepareMasterCatalog(rawTables, source) };
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

function remapCatalog(tables) {
  validateCatalog(tables);
  const maps = Object.fromEntries(Object.keys(CATALOG_COLUMNS).map(table => [
    table, new Map(tables[table].map(row => [row.id, randomUUID()])),
  ]));
  const copied = {};
  for (const table of Object.keys(CATALOG_COLUMNS)) {
    copied[table] = tables[table].map(row => {
      const copy = { ...row, id: maps[table].get(row.id) };
      if (table === 'analysis_parameters') copy.analysis_id = maps.analysis.get(row.analysis_id);
      if (table === 'analysis_reference_ranges') copy.parameter_id = maps.analysis_parameters.get(row.parameter_id);
      if (table === 'analysis_package_items') {
        copy.package_id = maps.analysis_packages.get(row.package_id);
        copy.item_id = maps[row.item_type === 'analysis' ? 'analysis' : 'analysis_packages'].get(row.item_id);
      }
      return copy;
    });
  }
  return copied;
}

async function copyCatalog(client, snapshot) {
  const tables = remapCatalog(snapshot.tables);
  const { rows: db } = await client.query('SELECT current_database() AS name');
  if (db[0].name === snapshot.source.db_name) throw new Error('No se puede cargar el catálogo sobre el tenant maestro');
  const counts = Object.fromEntries(Object.entries(tables).map(([table, rows]) => [table, rows.length]));
  const report = {
    sourceTenantId: snapshot.source.id,
    sourceSlug: snapshot.source.slug,
    sourceDatabase: snapshot.source.db_name,
    fingerprint: createHash('sha256').update(JSON.stringify(snapshot.tables)).digest('hex'),
    sourceCounts: snapshot.sourceCounts || counts,
    omitted: snapshot.omitted || [],
    counts,
  };
  await client.query('BEGIN');
  try {
    // Prevent concurrent initial loads and refuse to merge into an existing catalog.
    await client.query(`LOCK TABLE ${Object.keys(CATALOG_COLUMNS).map(t => `public.${quote(t)}`).join(', ')} IN EXCLUSIVE MODE`);
    for (const table of Object.keys(CATALOG_COLUMNS)) {
      const { rows } = await client.query(`SELECT 1 FROM public.${quote(table)} LIMIT 1`);
      if (rows.length) throw new Error(`El catálogo destino no está vacío: ${table}`);
    }
    for (const [table, columns] of Object.entries(CATALOG_COLUMNS)) {
      for (let offset = 0; offset < tables[table].length; offset += 100) {
        const batch = tables[table].slice(offset, offset + 100);
        const values = [];
        const tuples = batch.map(row => `(${columns.map(column => {
          values.push(row[column] ?? null);
          return `$${values.length}`;
        }).join(', ')})`);
        await client.query(`INSERT INTO public.${quote(table)} (${columns.map(quote).join(', ')}) VALUES ${tuples.join(', ')}`, values);
      }
      const { rows } = await client.query(`SELECT count(*)::int AS count FROM public.${quote(table)}`);
      if (rows[0].count !== counts[table]) throw new Error(`Conteo de copia incorrecto: ${table}`);
    }
    await client.query(`CREATE TABLE IF NOT EXISTS public._tenant_catalog_bootstrap (
      id boolean PRIMARY KEY DEFAULT true CHECK (id),
      copied_at timestamptz NOT NULL DEFAULT now(),
      provenance jsonb NOT NULL
    )`);
    await client.query('INSERT INTO public._tenant_catalog_bootstrap (provenance) VALUES ($1)', [report]);
    await client.query('COMMIT');
    return report;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

module.exports = { CATALOG_COLUMNS, HEMATOS_OMITTED_COMPONENTS, tenantConnectionOptions, loadMasterCatalog, readCatalog, copyCatalog, remapCatalog, validateCatalog, prepareMasterCatalog };
