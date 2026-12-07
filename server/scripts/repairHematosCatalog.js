const { Pool } = require('pg');
const path = require('path');
const { tenantConnectionOptions } = require('../services/tenantCatalog');

const OPERATION = 'hematos_catalog_repair_20261206';
const IDS = {
  geriatric: '16029ce8-c607-4556-bebe-0701f219588f',
  lipidPackage: 'b1fb847b-1279-4913-9446-c849d8cdf87d',
  preoperative: '64d070e6-9384-4505-9c71-c8eb962ad21c',
  albumin: '461f45b1-34d8-4a4a-a02d-23fc6f253d66',
  hdl: '53a632a1-e726-4400-8925-5bfad8757718',
  lipidStudy: '79c045b8-7af6-4949-b141-b848a1ca601a',
  pt: 'e62ab9a4-08d2-4d79-8c49-6ac2edd10cf3',
  ldl: '45ebdec2-fe95-45d3-ad4e-36eae8dbfc0b',
  separateInr: '6e121357-8064-46dc-aa62-d908f8542d46',
  ldlParameter: 'f9f45839-c5af-48a3-afdc-74ea6091e98a',
  ptInrParameter: 'c7b6e05a-4295-4f00-8548-dea3d765785e',
};
const REPLACEMENTS = [
  { component: '44fea361-c86a-4b97-aa9e-3b8b5cd8a5ad', package: IDS.geriatric, old: 'f5a34d84-1e42-4546-8cf8-3a2086cdce17', target: IDS.albumin },
  { component: 'cf892b95-d219-408a-92e0-2caa7b765400', package: IDS.geriatric, old: '030a0334-78c5-4f06-988e-768354e65b49', target: IDS.hdl },
  { component: '96e420c1-691a-420f-8f7a-3f83f46fcd3e', package: IDS.preoperative, old: 'f8625134-ed65-4e7c-8d83-a0c18ed0bde4', target: IDS.pt },
];
const LIPID_COMPONENTS = [
  '0d075705-d3df-44b8-b7e8-85ebe67d48f2', '2d9ecbe2-9774-4793-af9f-2de779f62256',
  '83448582-e949-491f-b1d3-3b5c4e944a2d', '93e04f97-9454-4840-9f9a-b694575000a0',
  'a6ce394e-3e10-40c9-bc64-4b585ee39af8', 'fb4c294f-7068-453d-9902-9fb4aedd6769',
];
const INR_COMPONENT = 'f269ded0-c28c-441d-a4c7-992882d699db';

async function capture(client) {
  const packageIds = [IDS.geriatric, IDS.lipidPackage, IDS.preoperative];
  const studyIds = [IDS.albumin, IDS.hdl, IDS.lipidStudy, IDS.pt, IDS.ldl, IDS.separateInr];
  const data = {};
  data.packages = (await client.query('SELECT * FROM analysis_packages WHERE id=ANY($1::uuid[]) ORDER BY id', [packageIds])).rows;
  data.items = (await client.query('SELECT * FROM analysis_package_items WHERE package_id=ANY($1::uuid[]) ORDER BY package_id,position', [packageIds])).rows;
  data.analyses = (await client.query('SELECT * FROM analysis WHERE id=ANY($1::uuid[]) ORDER BY id', [studyIds])).rows;
  data.parameters = (await client.query('SELECT * FROM analysis_parameters WHERE analysis_id=ANY($1::uuid[]) ORDER BY analysis_id,position,id', [studyIds])).rows;
  data.ranges = (await client.query('SELECT r.* FROM analysis_reference_ranges r JOIN analysis_parameters p ON p.id=r.parameter_id WHERE p.analysis_id=ANY($1::uuid[]) ORDER BY r.id', [studyIds])).rows;
  return data;
}

function checkBefore(data) {
  if (data.packages.length !== 3 || data.analyses.length !== 6 || data.analyses.some(a => !a.active)) {
    throw new Error('Faltan paquetes o estudios activos del plan aprobado');
  }
  for (const replacement of REPLACEMENTS) {
    if (!data.items.some(i => i.id === replacement.component && i.package_id === replacement.package && i.item_id === replacement.old && i.item_type === 'analysis')) {
      throw new Error(`El componente ${replacement.component} cambió; revisar antes de aplicar`);
    }
  }
  const lipids = data.items.filter(i => i.package_id === IDS.lipidPackage);
  if (lipids.length !== 6 || lipids.some(i => !LIPID_COMPONENTS.includes(i.id))) throw new Error('La composición del paquete lipídico cambió');
  if (!data.items.some(i => i.id === INR_COMPONENT && i.package_id === IDS.preoperative && i.item_id === IDS.separateInr)) throw new Error('El INR separado cambió');
  if (data.parameters.some(p => p.analysis_id === IDS.ldl)) throw new Error('LDL ya tiene parámetros; revisar antes de completar');
  const ldl = data.parameters.find(p => p.id === IDS.ldlParameter && p.analysis_id === IDS.lipidStudy);
  if (!ldl || ldl.unit !== 'mg/dL' || !data.ranges.some(r => r.parameter_id === ldl.id)) throw new Error('Falta la definición de LDL que se reutilizará');
  if (!data.parameters.some(p => p.id === IDS.ptInrParameter && p.analysis_id === IDS.pt && p.name === 'INR')) throw new Error('Falta el INR incluido en TP');
}

async function checkAfter(client) {
  const data = await capture(client);
  for (const replacement of REPLACEMENTS) {
    if (!data.items.some(i => i.id === replacement.component && i.item_id === replacement.target)) throw new Error('No se repararon todos los vínculos');
  }
  const lipids = data.items.filter(i => i.package_id === IDS.lipidPackage);
  if (lipids.length !== 1 || lipids[0].item_id !== IDS.lipidStudy) throw new Error('El paquete lipídico no quedó consolidado');
  if (data.items.some(i => i.package_id === IDS.preoperative && i.item_id === IDS.separateInr)) throw new Error('INR duplicado en el preoperatorio');
  if (data.parameters.filter(p => p.analysis_id === IDS.ldl).length !== 1) throw new Error('LDL no quedó completo');
  if (data.parameters.find(p => p.id === IDS.ptInrParameter)?.decimal_places !== 2) throw new Error('Precisión INR incorrecta');
  if (data.analyses.find(a => a.id === IDS.pt)?.sample_type !== 'Plasma citratado') throw new Error('Muestra TP incorrecta');
  const orphans = await client.query("SELECT i.id FROM analysis_package_items i LEFT JOIN analysis a ON a.id=i.item_id WHERE i.item_type='analysis' AND a.id IS NULL");
  if (orphans.rows.length) throw new Error(`Persisten ${orphans.rows.length} componentes huérfanos`);
  return data;
}

async function repairHematosCatalog(client, { apply = false } = {}) {
  await client.query(apply ? 'BEGIN' : 'BEGIN READ ONLY');
  try {
    if (apply) {
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query("SET LOCAL statement_timeout = '30s'");
      await client.query('LOCK TABLE analysis, analysis_parameters, analysis_reference_ranges, analysis_packages, analysis_package_items IN SHARE ROW EXCLUSIVE MODE');
    }
    const previous = await client.query("SELECT id FROM system_audit_logs WHERE action=$1 AND details->>'operation'=$1", [OPERATION]);
    if (previous.rows.length) {
      await checkAfter(client);
      await client.query('COMMIT');
      return { operation: OPERATION, alreadyApplied: true, auditId: previous.rows[0].id };
    }
    const before = await capture(client);
    checkBefore(before);
    if (!apply) {
      await client.query('COMMIT');
      return { operation: OPERATION, preview: true, replacements: REPLACEMENTS, lipidPackage: '6 componentes -> estudio Perfil de Lípidos', removeFromPackageOnly: IDS.separateInr, completeLdlFrom: IDS.ldlParameter, inrDecimals: 2, ptSample: 'Plasma citratado' };
    }
    for (const replacement of REPLACEMENTS) {
      await client.query('UPDATE analysis_package_items SET item_id=$1 WHERE id=$2', [replacement.target, replacement.component]);
    }
    await client.query('DELETE FROM analysis_package_items WHERE package_id=$1', [IDS.lipidPackage]);
    await client.query("INSERT INTO analysis_package_items(id,package_id,item_id,item_type,position) VALUES(gen_random_uuid(),$1,$2,'analysis',1)", [IDS.lipidPackage, IDS.lipidStudy]);
    await client.query('DELETE FROM analysis_package_items WHERE id=$1', [INR_COMPONENT]);
    // Reuse the tenant's existing definition; do not invent reference intervals or a calculation formula.
    const { rows: newLdl } = await client.query(`INSERT INTO analysis_parameters(id,analysis_id,name,unit,position,decimal_places)
      SELECT gen_random_uuid(),$1,name,unit,1,decimal_places FROM analysis_parameters WHERE id=$2 RETURNING id`, [IDS.ldl, IDS.ldlParameter]);
    await client.query(`INSERT INTO analysis_reference_ranges(id,parameter_id,sex,age_min,age_max,age_min_unit,lower,upper,text_value,notes,unit,method)
      SELECT gen_random_uuid(),$1,sex,age_min,age_max,age_min_unit,lower,upper,text_value,notes,unit,method
      FROM analysis_reference_ranges WHERE parameter_id=$2`, [newLdl[0].id, IDS.ldlParameter]);
    await client.query('UPDATE analysis_parameters SET decimal_places=2 WHERE id=$1', [IDS.ptInrParameter]);
    await client.query("UPDATE analysis SET sample_type='Plasma citratado' WHERE id=$1", [IDS.pt]);
    const after = await checkAfter(client);
    await client.query('ALTER TABLE analysis_package_items VALIDATE CONSTRAINT analysis_package_items_analysis_ref_fkey');
    const { rows: audit } = await client.query(`INSERT INTO system_audit_logs(action,entity,details)
      VALUES($1,'catalog',$2) RETURNING id`, [OPERATION, { operation: OPERATION, before, after, source: 'Cambio solicitado y aprobado por el usuario' }]);
    await client.query('COMMIT');
    return { operation: OPERATION, applied: true, auditId: audit[0].id, packagesAdjusted: 3, orphans: 0, studiesDeleted: 0 };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function main() {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
  const clean = v => typeof v === 'string' ? v.replace(/^'(.*)'$/, '$1') : v;
  const master = new Pool({ host: process.env.MASTER_PGHOST || process.env.PGHOST, port: process.env.MASTER_PGPORT || process.env.PGPORT || 5432, user: process.env.MASTER_PGUSER || process.env.PGUSER, password: clean(process.env.MASTER_PGPASSWORD || process.env.PGPASSWORD), database: process.env.MASTER_PGDATABASE || process.env.MASTER_DB || 'lab_master', connectionTimeoutMillis: 10000 });
  try {
    const { rows } = await master.query("SELECT db_name FROM tenants WHERE slug='hematos' AND status='active'");
    if (rows.length !== 1) throw new Error('Hematos no está registrado y activo');
    const pool = new Pool(tenantConnectionOptions(rows[0].db_name));
    try {
      const client = await pool.connect();
      try { console.log(JSON.stringify(await repairHematosCatalog(client, { apply: process.argv.includes('--apply') }), null, 2)); }
      finally { client.release(); }
    } finally { await pool.end(); }
  } finally { await master.end(); }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { repairHematosCatalog, IDS, REPLACEMENTS, LIPID_COMPONENTS, INR_COMPONENT, OPERATION };
