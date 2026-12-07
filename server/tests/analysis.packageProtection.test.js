const { Pool } = require('pg');
const { randomUUID } = require('crypto');
const { readFileSync } = require('fs');
const path = require('path');
const { userInfo } = require('os');
const express = require('express');
const request = require('supertest');
const { deleteAnalysisHandler, deleteAnalysis, PACKAGE_CONSTRAINT } = require('../services/deleteAnalysis');
const { errorResponse } = require('../utils/errors');
const { repairHematosCatalog, IDS, REPLACEMENTS, LIPID_COMPONENTS, INR_COMPONENT } = require('../scripts/repairHematosCatalog');

function appFor(pool) {
  const app = express();
  app.delete('/analysis/:id', deleteAnalysisHandler(() => pool));
  app.use((error, req, res, next) => res.status(error.status || 500).json(errorResponse(error)));
  return app;
}

test('API returns 409 with package names without attempting a delete', async () => {
  const pool = { query: vi.fn().mockResolvedValue({ rows: [{ id: randomUUID(), name: 'Perfil Geriátrico' }] }) };
  const response = await request(appFor(pool)).delete(`/analysis/${randomUUID()}`);
  expect(response.status).toBe(409);
  expect(response.body.code).toBe('ANALYSIS_IN_PACKAGE');
  expect(response.body.message).toContain('Perfil Geriátrico');
  expect(pool.query).toHaveBeenCalledTimes(1);
});

test('API translates an FK conflict after its pre-check into the same actionable 409', async () => {
  const pool = { query: vi.fn()
    .mockResolvedValueOnce({ rows: [] })
    .mockRejectedValueOnce(Object.assign(new Error('constraint'), { code: '23503', constraint: PACKAGE_CONSTRAINT }))
    .mockResolvedValueOnce({ rows: [{ id: randomUUID(), name: 'Paquete concurrente' }] }) };
  const response = await request(appFor(pool)).delete(`/analysis/${randomUUID()}`);
  expect(response.status).toBe(409);
  expect(response.body.message).toContain('Paquete concurrente');
});

test('API preserves not-found behavior for unused missing studies', async () => {
  const pool = { query: vi.fn().mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rowCount: 0 }) };
  expect((await request(appFor(pool)).delete(`/analysis/${randomUUID()}`)).status).toBe(404);
});

const host = process.env.CATALOG_TEST_PGHOST;
describe.skipIf(!host)('package protection and Hematos repair in isolated PostgreSQL', () => {
  let admin, pool;
  const database = 'analysis_protection_test';
  const root = path.resolve(__dirname, '../..');
  const migration = readFileSync(path.join(root, 'sql/20261206_protect_packaged_analysis.sql'), 'utf8');
  const options = { host, port: Number(process.env.CATALOG_TEST_PGPORT || 55467), user: userInfo().username, max: 6 };
  const oldLipidIds = [randomUUID(), IDS.ldl, REPLACEMENTS[1].old, '2fd231b1-93e8-45a5-93a4-a818bc9ef165', randomUUID(), randomUUID()];

  beforeAll(async () => {
    if (!host.startsWith('/tmp/labg40-catalog-pg.')) throw new Error('A disposable cluster under /tmp is required');
    admin = new Pool({ ...options, database: 'postgres' });
    await admin.query(`CREATE DATABASE ${database}`);
    pool = new Pool({ ...options, database });
    await pool.query(`
      CREATE TABLE analysis(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text UNIQUE,name text,active boolean DEFAULT true,sample_type text);
      CREATE TABLE analysis_packages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text);
      CREATE TABLE analysis_parameters(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),analysis_id uuid REFERENCES analysis(id) ON DELETE CASCADE,name text,unit text,position int,decimal_places int);
      CREATE TABLE analysis_reference_ranges(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),parameter_id uuid REFERENCES analysis_parameters(id) ON DELETE CASCADE,sex text,age_min int,age_max int,age_min_unit text,lower numeric,upper numeric,text_value text,notes text,unit text,method text);
      CREATE TABLE analysis_package_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),package_id uuid REFERENCES analysis_packages(id) ON DELETE CASCADE,item_id uuid,item_type text DEFAULT 'analysis',position int,UNIQUE(package_id,position));
      CREATE TABLE system_audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),action text,entity text,details jsonb);
    `);
    const ids = [IDS.albumin, IDS.hdl, IDS.lipidStudy, IDS.pt, IDS.ldl, IDS.separateInr, oldLipidIds[0], oldLipidIds[4], oldLipidIds[5]];
    for (const id of ids) await pool.query('INSERT INTO analysis(id,code,name,sample_type) VALUES($1,$2,$2,$3)', [id, id, 'Suero']);
    for (const [id, name] of [[IDS.geriatric, 'Perfil Geriátrico'], [IDS.lipidPackage, 'Perfil Lipídico'], [IDS.preoperative, 'Perfil Preoperatorio']]) await pool.query('INSERT INTO analysis_packages VALUES($1,$2)', [id, name]);
    for (const [index, replacement] of REPLACEMENTS.entries()) await pool.query('INSERT INTO analysis_package_items(id,package_id,item_id,position) VALUES($1,$2,$3,$4)', [replacement.component, replacement.package, replacement.old, index + 1]);
    await pool.query('INSERT INTO analysis_package_items(id,package_id,item_id,position) VALUES($1,$2,$3,9)', [INR_COMPONENT, IDS.preoperative, IDS.separateInr]);
    for (let i = 0; i < 6; i++) await pool.query('INSERT INTO analysis_package_items(id,package_id,item_id,position) VALUES($1,$2,$3,$4)', [LIPID_COMPONENTS[i], IDS.lipidPackage, oldLipidIds[i], i + 1]);
    await pool.query("INSERT INTO analysis_parameters VALUES($1,$2,'Colesterol LDL','mg/dL',2,2),($3,$4,'INR',NULL,0,0)", [IDS.ldlParameter, IDS.lipidStudy, IDS.ptInrParameter, IDS.pt]);
    await pool.query("INSERT INTO analysis_reference_ranges(id,parameter_id,lower,upper,unit,method) VALUES(gen_random_uuid(),$1,0,100,'mg/dL','Método existente')", [IDS.ldlParameter]);
    await pool.query(migration);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`); await admin.end(); }
  });

  test('migration protects valid members despite legacy orphans and can be applied twice', async () => {
    expect(migration).toBe(readFileSync(path.join(root, 'sql/tenant_migrations/021_protect_packaged_analysis.sql'), 'utf8'));
    await pool.query(migration);
    await expect(pool.query('DELETE FROM analysis WHERE id=$1', [IDS.ldl])).rejects.toMatchObject({ code: '23503', constraint: PACKAGE_CONSTRAINT });
    await expect(pool.query('INSERT INTO analysis_package_items(package_id,item_id,position) VALUES($1,$2,99)', [IDS.geriatric, randomUUID()])).rejects.toMatchObject({ code: '23503' });
    expect((await pool.query('SELECT 1 FROM analysis WHERE id=$1', [IDS.ldl])).rowCount).toBe(1);
  });

  test('HTTP rejects a packaged study and permits deletion after it is removed from all packages', async () => {
    const id = randomUUID();
    await pool.query('INSERT INTO analysis(id,code,name) VALUES($1,$2,$2)', [id, id]);
    await pool.query('INSERT INTO analysis_parameters(analysis_id,name) VALUES($1,$2)', [id, 'Child must survive blocked delete']);
    await pool.query('INSERT INTO analysis_package_items(package_id,item_id,position) VALUES($1,$2,99)', [IDS.geriatric, id]);
    const response = await request(appFor(pool)).delete(`/analysis/${id}`);
    expect(response.status).toBe(409);
    expect(response.body.details.packages[0].name).toBe('Perfil Geriátrico');
    expect((await pool.query('SELECT 1 FROM analysis_parameters WHERE analysis_id=$1', [id])).rowCount).toBe(1);
    await pool.query('DELETE FROM analysis_package_items WHERE item_id=$1', [id]);
    expect((await request(appFor(pool)).delete(`/analysis/${id}`)).status).toBe(204);
  });

  test('concurrent package insertion prevents the study deletion after the pre-check', async () => {
    const id = randomUUID();
    await pool.query('INSERT INTO analysis(id,code,name) VALUES($1,$2,$2)', [id, id]);
    const writer = await pool.connect();
    try {
      await writer.query('BEGIN');
      await writer.query('INSERT INTO analysis_package_items(package_id,item_id,position) VALUES($1,$2,98)', [IDS.geriatric, id]);
      const deletion = deleteAnalysis(pool, id).then(() => null, error => error);
      await new Promise(resolve => setTimeout(resolve, 50));
      await writer.query('COMMIT');
      expect(await deletion).toMatchObject({ code: 'ANALYSIS_IN_PACKAGE', status: 409 });
      expect((await pool.query('SELECT 1 FROM analysis WHERE id=$1', [id])).rowCount).toBe(1);
    } finally {
      await writer.query('ROLLBACK'); writer.release();
      await pool.query('DELETE FROM analysis_package_items WHERE item_id=$1', [id]);
      await pool.query('DELETE FROM analysis WHERE id=$1', [id]);
    }
  });

  test('repairs the three packages, preserves studies and old snapshots, and is repeatable', async () => {
    const client = await pool.connect();
    try {
      const count = (await client.query('SELECT count(*)::int AS n FROM analysis')).rows[0].n;
      const oldItems = (await client.query('SELECT * FROM analysis_package_items ORDER BY id')).rows;
      expect((await repairHematosCatalog(client)).preview).toBe(true);
      expect((await client.query('SELECT * FROM analysis_package_items ORDER BY id')).rows).toEqual(oldItems);
      const result = await repairHematosCatalog(client, { apply: true });
      expect(result).toMatchObject({ applied: true, studiesDeleted: 0, orphans: 0 });
      expect((await client.query('SELECT count(*)::int AS n FROM analysis')).rows[0].n).toBe(count);
      const audit = (await client.query('SELECT details FROM system_audit_logs WHERE id=$1', [result.auditId])).rows[0].details;
      expect(audit.before.items).toHaveLength(10);
      expect(audit.after.items).toHaveLength(4);
      expect((await client.query("SELECT convalidated FROM pg_constraint WHERE conname=$1", [PACKAGE_CONSTRAINT])).rows[0].convalidated).toBe(true);
      expect((await repairHematosCatalog(client, { apply: true })).alreadyApplied).toBe(true);
      expect((await client.query('SELECT count(*)::int AS n FROM system_audit_logs')).rows[0].n).toBe(1);
      await expect(client.query('DELETE FROM analysis WHERE id=$1', [IDS.pt])).rejects.toMatchObject({ code: '23503' });
    } finally { client.release(); }
  });
});
