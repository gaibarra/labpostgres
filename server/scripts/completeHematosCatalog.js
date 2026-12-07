const { Pool } = require('pg');
const { createHash, randomUUID } = require('crypto');
const path = require('path');
const fs = require('fs');
const { CATALOG_COLUMNS, tenantConnectionOptions, validateCatalog } = require('../services/tenantCatalog');
const rules = require('./data/hematosCompletion');

const OPERATION = 'hematos_catalog_completion_20261206_v1';
const EDITABLE = new Set(['indications', 'sample_type', 'sample_container']);
const empty = value => value == null || (typeof value === 'string' && !value.trim());
const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
const hash = value => createHash('sha256').update(canonical(value)).digest('hex');
const specHash = hash(rules);

async function snapshot(client) {
  const tables = {};
  for (const [table, columns] of Object.entries(CATALOG_COLUMNS)) {
    tables[table] = (await client.query(`SELECT ${columns.map(c => `"${c}"`).join(',')} FROM public.${table} ORDER BY id`)).rows;
  }
  validateCatalog(tables);
  return tables;
}

function buildPlan(tables) {
  validateCatalog(tables);
  const get = code => {
    const matches = tables.analysis.filter(a => a.code === code && a.active);
    if (matches.length !== 1) throw new Error(`Estudio activo ausente o ambiguo: ${code}`);
    return matches[0];
  };
  const patches = new Map();
  const changes = [];
  const patch = (study, field, value, source) => {
    if (!EDITABLE.has(field)) throw new Error(`Campo no permitido: ${field}`);
    if (study[field] === value) return;
    if (!patches.has(study.id)) patches.set(study.id, { id: study.id, code: study.code, name: study.name, before: {}, after: {}, sources: {} });
    const entry = patches.get(study.id);
    entry.before[field] = study[field];
    entry.after[field] = value;
    entry.sources[field] = source;
  };
  for (const [code, rule] of Object.entries(rules.indications)) {
    const study = get(code);
    if (empty(study.indications)) patch(study, 'indications', rule.text, rules.sources[rule.source]);
  }
  for (const [code, rule] of Object.entries(rules.samples)) {
    const study = get(code);
    for (const field of ['sample_type', 'sample_container']) {
      if (empty(study[field])) patch(study, field, rule[field], rules.sources[rule.source] || 'Catálogo local: estudios tiroideos en suero');
    }
  }
  const coombs = get('COOMBSDIRECTO');
  if (coombs.sample_type === 'Suero' && coombs.sample_container === 'Tubo Amarillo') {
    patch(coombs, 'sample_type', 'Sangre total con EDTA', rules.sources.coombs);
    patch(coombs, 'sample_container', 'Tubo con EDTA', rules.sources.coombs);
  } else if (coombs.sample_type !== 'Sangre total con EDTA' || coombs.sample_container !== 'Tubo con EDTA') {
    throw new Error('La muestra de Coombs directo cambió; no se sobrescribirá una definición distinta');
  }
  for (const [code, definitions] of Object.entries(rules.parameters)) {
    const study = get(code);
    if (tables.analysis_parameters.some(p => p.analysis_id === study.id)) continue;
    const parameters = [];
    for (const definition of definitions) {
      if (!definition.copy) {
        parameters.push({ ...definition, ranges: [], provenance: 'Plantilla de captura; sin intervalos ni interpretación automática' });
        continue;
      }
      const source = get(definition.copy);
      let originals = tables.analysis_parameters.filter(p => p.analysis_id === source.id)
        .sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999) || a.id.localeCompare(b.id));
      if (definition.names) originals = definition.names.map(name => {
        const found = originals.filter(p => p.name === name);
        if (found.length !== 1) throw new Error(`Parámetro origen ausente o ambiguo: ${source.code}/${name}`);
        return found[0];
      });
      if (!originals.length) throw new Error(`Sin parámetros de origen: ${source.code}`);
      for (const original of originals) {
        parameters.push({ name: original.name, unit: original.unit, decimal_places: original.decimal_places,
          ranges: tables.analysis_reference_ranges.filter(r => r.parameter_id === original.id)
            .map(({ id, parameter_id, ...range }) => range),
          provenance: { studyId: source.id, code: source.code, parameterId: original.id } });
      }
    }
    if (new Set(parameters.map(p => p.name)).size !== parameters.length) throw new Error(`Parámetros duplicados: ${code}`);
    changes.push({ id: study.id, code, name: study.name, parameters: parameters.map((p, index) => ({ ...p, position: index + 1 })) });
  }
  return { operation: OPERATION, specHash, patches: [...patches.values()].sort((a, b) => a.id.localeCompare(b.id)),
    parameterStudies: changes.sort((a, b) => a.id.localeCompare(b.id)), deferred: rules.deferred,
    proposedTimes: rules.proposedTimes, sources: rules.sources };
}

function affected(tables, ids) {
  const studies = new Set(ids);
  const parameters = tables.analysis_parameters.filter(p => studies.has(p.analysis_id));
  const parameterIds = new Set(parameters.map(p => p.id));
  return { analysis: tables.analysis.filter(a => studies.has(a.id)), analysis_parameters: parameters,
    analysis_reference_ranges: tables.analysis_reference_ranges.filter(r => parameterIds.has(r.parameter_id)) };
}

function summary(plan) {
  const fields = {};
  for (const patch of plan.patches) for (const key of Object.keys(patch.after)) fields[key] = (fields[key] || 0) + 1;
  return { operation: OPERATION, hash: hash(plan), fields, parameterStudies: plan.parameterStudies.length,
    parameters: plan.parameterStudies.reduce((sum, s) => sum + s.parameters.length, 0),
    copiedRanges: plan.parameterStudies.reduce((sum, s) => sum + s.parameters.reduce((n, p) => n + p.ranges.length, 0), 0),
    deferred: plan.deferred, unpublishedTimeProposals: Object.keys(plan.proposedTimes).length };
}

async function completeHematosCatalog(client, { apply = false, expectedHash } = {}) {
  await client.query(apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await client.query("SET LOCAL statement_timeout = '30s'");
    if (apply) {
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query('LOCK TABLE analysis, analysis_parameters, analysis_reference_ranges, analysis_packages, analysis_package_items IN SHARE ROW EXCLUSIVE MODE');
    }
    const before = await snapshot(client);
    const prior = (await client.query('SELECT id, details FROM system_audit_logs WHERE action=$1', [OPERATION])).rows;
    if (prior.length) {
      if (prior.length !== 1 || prior[0].details.specHash !== specHash) throw new Error('Auditoría previa incompatible');
      if (hash(affected(before, prior[0].details.ids)) !== hash(prior[0].details.after)) throw new Error('El catálogo cambió después de esta actualización; no se reaplicará');
      await client.query('COMMIT');
      return { operation: OPERATION, alreadyApplied: true, auditId: prior[0].id, ...prior[0].details.summary };
    }
    const plan = buildPlan(before);
    const report = summary(plan);
    if (!apply) { await client.query('COMMIT'); return { preview: true, ...report, plan }; }
    if (!expectedHash || expectedHash !== report.hash) throw new Error('Se requiere el hash de una vista previa vigente; el plan no coincide');
    const ids = [...new Set([...plan.patches.map(p => p.id), ...plan.parameterStudies.map(s => s.id)])].sort();
    const insertedParameterIds = [];
    const insertedRangeIds = [];
    for (const patch of plan.patches) {
      const fields = Object.keys(patch.after);
      const result = await client.query(`UPDATE analysis SET ${fields.map((f, i) => `"${f}"=$${i + 1}`).join(',')} WHERE id=$${fields.length + 1}`,
        [...fields.map(f => patch.after[f]), patch.id]);
      if (result.rowCount !== 1) throw new Error(`No se actualizó ${patch.code}`);
    }
    for (const study of plan.parameterStudies) {
      for (const p of study.parameters) {
        const id = randomUUID(); insertedParameterIds.push(id);
        await client.query('INSERT INTO analysis_parameters(id,analysis_id,name,unit,decimal_places,position) VALUES($1,$2,$3,$4,$5,$6)',
          [id, study.id, p.name, p.unit, p.decimal_places, p.position]);
        for (const range of p.ranges) {
          const rangeId = randomUUID(); insertedRangeIds.push(rangeId);
          const columns = CATALOG_COLUMNS.analysis_reference_ranges;
          const row = { ...range, id: rangeId, parameter_id: id };
          await client.query(`INSERT INTO analysis_reference_ranges (${columns.map(c => `"${c}"`).join(',')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(',')})`, columns.map(c => row[c] ?? null));
        }
      }
    }
    const after = await snapshot(client);
    // Verify all mutations and prove all other catalog values (including prices,
    // packages, turnaround times and existing ranges) remained unchanged.
    const expected = JSON.parse(JSON.stringify(before));
    for (const patch of plan.patches) Object.assign(expected.analysis.find(a => a.id === patch.id), patch.after);
    const withoutNew = { ...after,
      analysis_parameters: after.analysis_parameters.filter(p => !insertedParameterIds.includes(p.id)),
      analysis_reference_ranges: after.analysis_reference_ranges.filter(r => !insertedRangeIds.includes(r.id)) };
    if (hash(expected) !== hash(withoutNew)) throw new Error('Se detectaron cambios inesperados en el catálogo');
    for (const study of plan.parameterStudies) {
      const params = after.analysis_parameters.filter(p => p.analysis_id === study.id).sort((a, b) => a.position - b.position);
      const actual = params.map(({ id, analysis_id, ...p }) => ({ ...p, ranges: after.analysis_reference_ranges.filter(r => r.parameter_id === id).map(({ id, parameter_id, ...r }) => r).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) }));
      const intended = study.parameters.map(({ provenance, ranges, ...p }) => ({ ...p, ranges: [...ranges].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) }));
      // Object property order is not significant in the semantic comparison.
      if (canonical(actual) !== canonical(intended)) throw new Error(`Verificación de parámetros falló: ${study.code}`);
    }
    const details = { operation: OPERATION, specHash, ids, summary: report, plan,
      before: affected(before, ids), after: affected(after, ids), source: 'Actualización del catálogo solicitada por el usuario; plazos propuestos no publicados' };
    const audit = (await client.query("INSERT INTO system_audit_logs(action,entity,details) VALUES($1,'catalog',$2) RETURNING id", [OPERATION, details])).rows[0];
    await client.query('COMMIT');
    return { applied: true, auditId: audit.id, ...report };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function main() {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
  const args = process.argv.slice(2);
  if (args.some(a => a !== '--apply' && !a.startsWith('--expect=') && !a.startsWith('--report='))) throw new Error('Argumento no soportado');
  const value = key => args.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3);
  const clean = v => typeof v === 'string' ? v.replace(/^'(.*)'$/, '$1') : v;
  const master = new Pool({ host: process.env.MASTER_PGHOST || process.env.PGHOST, port: process.env.MASTER_PGPORT || process.env.PGPORT || 5432,
    user: process.env.MASTER_PGUSER || process.env.PGUSER, password: clean(process.env.MASTER_PGPASSWORD || process.env.PGPASSWORD),
    database: process.env.MASTER_PGDATABASE || process.env.MASTER_DB || 'lab_master', connectionTimeoutMillis: 10000,
    options: '-c default_transaction_read_only=on' });
  try {
    const { rows } = await master.query("SELECT db_name FROM tenants WHERE slug='hematos' AND status='active'");
    if (rows.length !== 1) throw new Error('Hematos no está registrado y activo');
    const pool = new Pool(tenantConnectionOptions(rows[0].db_name));
    try {
      const client = await pool.connect();
      try {
        const result = await completeHematosCatalog(client, { apply: args.includes('--apply'), expectedHash: value('expect') });
        if (value('report')) fs.writeFileSync(value('report'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
        const { plan, ...report } = result;
        console.log(JSON.stringify(report, null, 2));
      } finally { client.release(); }
    } finally { await pool.end(); }
  } finally { await master.end(); }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { buildPlan, completeHematosCatalog, snapshot, summary, hash, OPERATION };
