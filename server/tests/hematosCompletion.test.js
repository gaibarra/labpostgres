const { Pool } = require('pg');
const { randomUUID } = require('crypto');
const { userInfo } = require('os');
const rules = require('../scripts/data/hematosCompletion');
const { CATALOG_COLUMNS } = require('../services/tenantCatalog');
const { buildPlan, completeHematosCatalog, snapshot, summary, hash } = require('../scripts/completeHematosCatalog');

function fixture() {
  const codes = new Set([...Object.keys(rules.indications), ...Object.keys(rules.parameters), ...Object.keys(rules.samples), 'COOMBSDIRECTO', 'UNCHANGED']);
  for (const definitions of Object.values(rules.parameters)) for (const d of definitions) if (d.copy) codes.add(d.copy);
  const tables = Object.fromEntries(Object.keys(CATALOG_COLUMNS).map(t => [t, []]));
  for (const code of codes) tables.analysis.push({ id: randomUUID(), code, clave: code, name: code, category: 'Test', price: '99.00', active: true,
    description: 'Original description', indications: null, sample_type: null, sample_container: null, processing_time_hours: 24, general_units: null });
  Object.assign(tables.analysis.find(a => a.code === 'COOMBSDIRECTO'), { sample_type: 'Suero', sample_container: 'Tubo Amarillo' });
  for (const code of Object.keys(rules.proposedTimes)) {
    const study = tables.analysis.find(a => a.code === code);
    if (study) study.processing_time_hours = null;
  }
  const sourceNames = new Map();
  for (const definitions of Object.values(rules.parameters)) for (const d of definitions) {
    if (!d.copy) continue;
    if (!sourceNames.has(d.copy)) sourceNames.set(d.copy, new Set());
    for (const name of d.names || [`Marker ${d.copy}`]) sourceNames.get(d.copy).add(name);
  }
  for (const [code, names] of sourceNames) {
    let position = 0;
    for (const name of names) {
      const parameter = { id: randomUUID(), analysis_id: tables.analysis.find(a => a.code === code).id, name, unit: 'test-unit', decimal_places: 2, position: ++position };
      tables.analysis_parameters.push(parameter);
      tables.analysis_reference_ranges.push({ id: randomUUID(), parameter_id: parameter.id, sex: 'Ambos', age_min: 0, age_max: 120, age_min_unit: 'años', lower: '1', upper: '2', text_value: null, notes: 'Existing local reference', unit: 'test-unit', method: 'Existing local method' });
    }
  }
  tables.analysis_packages.push({ id: randomUUID(), name: 'Preserved package', description: null, price: '150.00' });
  tables.analysis_package_items.push({ id: randomUUID(), package_id: tables.analysis_packages[0].id, item_id: tables.analysis[0].id, item_type: 'analysis', position: 1 });
  for (const rows of Object.values(tables)) rows.sort((a, b) => a.id.localeCompare(b.id));
  return tables;
}

describe('Hematos completion planning', () => {
  test('fills only missing metadata, preserves configured parameters and leaves uncertain fields unresolved', () => {
    const tables = fixture();
    const existing = tables.analysis.find(a => a.code === 'DENGUE');
    existing.indications = 'Own instructions';
    const gas = tables.analysis.find(a => a.code === 'GASOMETRIAARTERIALOV');
    tables.analysis_parameters.push({ id: randomUUID(), analysis_id: gas.id, name: 'Existing result', unit: null, decimal_places: null, position: 1 });
    const plan = buildPlan(tables);
    expect(plan.patches.some(p => p.id === existing.id)).toBe(false);
    expect(plan.parameterStudies.some(s => s.id === gas.id)).toBe(false);
    expect(plan.parameterStudies).toHaveLength(26);
    expect(plan.deferred).toHaveLength(4);
    expect(Object.keys(plan.proposedTimes)).toHaveLength(12);
    expect(plan.patches.every(p => !('processing_time_hours' in p.after))).toBe(true);
    expect(plan.patches.some(p => p.code === 'CITOQUIMICO' && 'sample_type' in p.after)).toBe(false);
    expect(plan.parameterStudies.flatMap(s => s.parameters).filter(p => typeof p.provenance === 'string').every(p => p.ranges.length === 0)).toBe(true);
  });

  test('rejects missing source parameters and does not reinterpret an unexpected Coombs sample', () => {
    const tables = fixture();
    const bh = tables.analysis.find(a => a.code === 'BH');
    const param = tables.analysis_parameters.find(p => p.analysis_id === bh.id && p.name === 'Eritrocitos');
    param.name = 'Changed analyte';
    expect(() => buildPlan(tables)).toThrow('origen ausente');
    param.name = 'Eritrocitos';
    tables.analysis.find(a => a.code === 'COOMBSDIRECTO').sample_type = 'Other sample';
    expect(() => buildPlan(tables)).toThrow('Coombs directo cambió');
  });
});

const host = process.env.COMPLETION_TEST_PGHOST;
describe.skipIf(!host)('Hematos completion transaction on disposable PostgreSQL', () => {
  let pool, client;
  const schema = `
    CREATE TABLE analysis (id uuid PRIMARY KEY,code text UNIQUE,clave text,name text,category text,price numeric(10,2),active boolean,description text,indications text,sample_type text,sample_container text,processing_time_hours int,general_units text);
    CREATE TABLE analysis_parameters(id uuid PRIMARY KEY,analysis_id uuid REFERENCES analysis(id),name text,unit text,position int,decimal_places int);
    CREATE TABLE analysis_reference_ranges(id uuid PRIMARY KEY,parameter_id uuid REFERENCES analysis_parameters(id),sex text,age_min int,age_max int,age_min_unit text,lower numeric,upper numeric,text_value text,notes text,unit text,method text);
    CREATE TABLE analysis_packages(id uuid PRIMARY KEY,name text,description text,price numeric(10,2));
    CREATE TABLE analysis_package_items(id uuid PRIMARY KEY,package_id uuid REFERENCES analysis_packages(id),item_id uuid,item_type text,position int);
    CREATE TABLE system_audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),action text,entity text,details jsonb);
  `;
  beforeAll(async () => {
    if (!host.startsWith('/tmp/labg40-completion-pg.')) throw new Error('Use a disposable /tmp/labg40-completion-pg.* cluster');
    pool = new Pool({ host, port: Number(process.env.COMPLETION_TEST_PGPORT || 55468), user: userInfo().username, database: 'postgres', max: 1 });
    client = await pool.connect();
    await client.query(schema);
  });
  beforeEach(async () => {
    await client.query('TRUNCATE analysis,analysis_parameters,analysis_reference_ranges,analysis_packages,analysis_package_items,system_audit_logs CASCADE');
    const data = fixture();
    for (const [table, columns] of Object.entries(CATALOG_COLUMNS)) for (const row of data[table]) {
      await client.query(`INSERT INTO ${table} (${columns.map(c => `"${c}"`).join(',')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(',')})`, columns.map(c => row[c] ?? null));
    }
  });
  afterAll(async () => { if (client) client.release(); if (pool) await pool.end(); });

  test('preview is read-only; apply preserves existing data, copies local ranges and is idempotent', async () => {
    const before = await snapshot(client);
    const preview = await completeHematosCatalog(client);
    expect(await snapshot(client)).toEqual(before);
    const result = await completeHematosCatalog(client, { apply: true, expectedHash: preview.hash });
    expect(result.applied).toBe(true);
    expect(result.parameterStudies).toBe(27);
    const after = await snapshot(client);
    expect(after.analysis_packages).toEqual(before.analysis_packages);
    expect(after.analysis_package_items).toEqual(before.analysis_package_items);
    expect(after.analysis.map(a => [a.id, a.price, a.processing_time_hours])).toEqual(before.analysis.map(a => [a.id, a.price, a.processing_time_hours]));
    expect(after.analysis_parameters.length - before.analysis_parameters.length).toBe(result.parameters);
    expect(after.analysis_reference_ranges.length - before.analysis_reference_ranges.length).toBe(result.copiedRanges);
    const again = await completeHematosCatalog(client, { apply: true });
    expect(again.alreadyApplied).toBe(true);
    expect(await snapshot(client)).toEqual(after);
    const audit = (await client.query('SELECT details FROM system_audit_logs')).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].details.before.analysis.length).toBeGreaterThan(0);
    await client.query("UPDATE analysis SET indications='Later edit' WHERE code='DENGUE'");
    await expect(completeHematosCatalog(client, { apply: true })).rejects.toThrow('cambió después');
  });

  test('refuses stale plans before mutation', async () => {
    const preview = await completeHematosCatalog(client);
    await client.query("UPDATE analysis SET indications='Concurrent edit' WHERE code='DENGUE'");
    const before = await snapshot(client);
    await expect(completeHematosCatalog(client, { apply: true, expectedHash: preview.hash })).rejects.toThrow('plan no coincide');
    expect(await snapshot(client)).toEqual(before);
    expect((await client.query('SELECT * FROM system_audit_logs')).rowCount).toBe(0);
  });

  test('rolls back metadata and all inserts when a later insert fails', async () => {
    await client.query("ALTER TABLE analysis_parameters ADD CONSTRAINT test_reject_hcg CHECK (name <> 'hCG en orina (cualitativa)')");
    try {
      const before = await snapshot(client);
      const preview = await completeHematosCatalog(client);
      expect(preview.hash).toBe(hash(buildPlan(before)));
      expect(summary(preview.plan).parameters).toBeGreaterThan(0);
      await expect(completeHematosCatalog(client, { apply: true, expectedHash: preview.hash })).rejects.toThrow('test_reject_hcg');
      expect(await snapshot(client)).toEqual(before);
      expect((await client.query('SELECT * FROM system_audit_logs')).rowCount).toBe(0);
    } finally { await client.query('ALTER TABLE analysis_parameters DROP CONSTRAINT test_reject_hcg'); }
  });
});
