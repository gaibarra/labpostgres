// Read-only historical projection: never replace recorded units/ranges with today's catalogue.
const { AppError } = require('../utils/errors');
const pick = (object, keys) => keys.map(key => object?.[key]).find(value => value !== null && value !== undefined && value !== '');
function numericValue(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string' || !/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim())) return null;
  const value = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}
function projectResults(orders, studies = [], parameters = []) {
  const studyMap = new Map();
  for (const study of studies) for (const key of [study.id, study.name, study.code, study.clave]) if (key) studyMap.set(String(key), study);
  const paramMap = new Map(parameters.map(p => [String(p.id), p]));
  const out = [];
  for (const order of orders) {
    if (!order.results || typeof order.results !== 'object' || Array.isArray(order.results)) continue;
    for (const [studyKey, entries] of Object.entries(order.results)) {
      const study = studyMap.get(studyKey);
      const values = Array.isArray(entries) ? entries.map((value, i) => [String(i), value]) : entries && typeof entries === 'object' ? Object.entries(entries) : [];
      for (const [entryKey, value] of values) {
        const entry = value && typeof value === 'object' ? value : { valor: value };
        const recordedParameterId = pick(entry, ['parametroId', 'parameterId', 'parameter_id', 'idParametro', 'paramId', 'parametroID']);
        const parameterId = recordedParameterId || entryKey;
        const param = paramMap.get(String(parameterId));
        const raw = pick(entry, ['valor', 'value', 'resultado', 'result', 'valor_obtenido', 'valorObtenido', 'texto', 'text', 'valorTexto', 'valor_texto']);
        if (raw === undefined || typeof raw === 'object') continue;
        const unit = pick(entry, ['unit', 'unidad', 'units']) || null;
        const reference = pick(entry, ['refRange', 'reference_range_text', 'valorReferencia', 'referenceRange', 'rango_referencia']);
        const refRange = typeof reference === 'string' || typeof reference === 'number' ? String(reference) : null;
        const method = pick(entry, ['method', 'metodo']) || null;
        const snapshot = entry.snapshot_version === 1;
        const studyId = study?.id || studyKey;
        out.push({ orderId: order.id, date: order.order_date, folio: order.folio, status: order.status,
          studyId, studyName: entry.study_name || study?.name || 'Estudio histórico sin identificar',
          parameterId: String(parameterId), parameterName: pick(entry, ['parameter_name', 'parameterName', 'parametroNombre', 'nombreParametro', 'nombre', 'name']) || param?.name || 'Parámetro histórico sin identificar',
          result: String(raw), numericValue: numericValue(raw), unit, refRange, method,
          metadataSource: snapshot ? 'snapshot' : unit || refRange ? 'recorded' : 'unavailable',
          // Missing historical units make numerical comparison unsafe.
          seriesKey: unit && recordedParameterId ? JSON.stringify([studyId, String(parameterId), unit, method]) : null });
      }
    }
  }
  return out;
}
async function getPatientHistory(db, patientId, { publicView = false } = {}) {
  const { rows: patients } = await db.query(`SELECT id, full_name, date_of_birth, sex, record_number, archived_at${publicView ? '' : ", email, COALESCE(to_jsonb(p)->>'phone',to_jsonb(p)->>'phone_number') AS phone_number, address, clinical_history"} FROM patients p WHERE id=$1`, [patientId]);
  if (!patients[0] || (publicView && patients[0].archived_at)) throw new AppError(404, 'Expediente no disponible', 'PATIENT_NOT_FOUND');
  const statuses = publicView ? ['Reportada', 'Entregada'] : ['Concluida', 'Reportada', 'Entregada'];
  const [orders, studies, params, lab] = await Promise.all([
    db.query(`SELECT id, folio, order_date, status, results FROM work_orders WHERE patient_id=$1 AND status=ANY($2::text[]) ORDER BY order_date DESC, id DESC`, [patientId, statuses]),
    db.query('SELECT id, name, code FROM analysis'),
    db.query('SELECT id, name FROM analysis_parameters'),
    db.query(`SELECT lab_info->>'name' AS name, lab_info->>'phone' AS phone, regional_settings->>'timeZone' AS timezone FROM lab_configuration ORDER BY created_at ASC LIMIT 1`)
  ]);
  const results = projectResults(orders.rows, studies.rows, params.rows);
  return { patient: patients[0], results, orders: orders.rows.map(({ results: omitted, ...order }) => order), lab: lab.rows[0] || {}, generatedAt: new Date().toISOString() };
}
module.exports = { numericValue, projectResults, getPatientHistory };
