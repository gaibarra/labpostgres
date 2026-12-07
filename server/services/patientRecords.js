const { AppError } = require('../utils/errors');
async function archivePatient(db, id, archived, actorId) {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query('UPDATE patients SET archived_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1 RETURNING id, archived_at', [id, archived]);
    if (!rows[0]) throw new AppError(404, 'Paciente no encontrado', 'PATIENT_NOT_FOUND');
    if (archived) await c.query('UPDATE patient_portal_access SET revoked_at=now() WHERE patient_id=$1 AND revoked_at IS NULL', [id]);
    await c.query('INSERT INTO patient_record_events(patient_id, action, actor_id) VALUES($1,$2,$3)', [id, archived ? 'archived' : 'restored', actorId]);
    await c.query('COMMIT'); return rows[0];
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
}
async function deletePatient(db, id) {
  try {
    const { rowCount } = await db.query('DELETE FROM patients WHERE id=$1', [id]);
    if (!rowCount) throw new AppError(404, 'Paciente no encontrado', 'PATIENT_NOT_FOUND');
  } catch (err) {
    if (err.code === '23503') throw new AppError(409, 'Este paciente tiene registros asociados. Puedes archivarlo para conservar su expediente.', 'PATIENT_HAS_RECORDS');
    throw err;
  }
}
async function createOrderForActivePatient(db, patientId, sql, values) {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    // Serialize with archival so an archived patient cannot acquire a new order.
    const { rows } = await c.query('SELECT archived_at FROM patients WHERE id=$1 FOR UPDATE', [patientId]);
    if (!rows[0]) throw new AppError(404, 'Paciente no encontrado', 'PATIENT_NOT_FOUND');
    if (rows[0].archived_at) throw new AppError(409, 'Restaura el expediente antes de registrar una orden.', 'PATIENT_ARCHIVED');
    const result = await c.query(sql, values);
    await c.query('COMMIT');
    return result;
  } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
}
module.exports = { archivePatient, deletePatient, createOrderForActivePatient };
