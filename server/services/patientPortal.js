const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { AppError } = require('../utils/errors');
const scrypt = promisify(crypto.scrypt);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const invalid = () => new AppError(401, 'El enlace o el código no son válidos, han vencido o están temporalmente bloqueados. Solicita ayuda al laboratorio.', 'PORTAL_ACCESS_INVALID');
async function issueAccess(db, patientId, actorId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const code = String(crypto.randomInt(10000000, 100000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = (await scrypt(code, salt, 32)).toString('hex');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const patient = await client.query('SELECT id FROM patients WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [patientId]);
    if (!patient.rowCount) throw new AppError(404, 'Paciente activo no encontrado', 'PATIENT_NOT_FOUND');
    await client.query('UPDATE patient_portal_access SET revoked_at=now() WHERE patient_id=$1 AND revoked_at IS NULL', [patientId]);
    const { rows } = await client.query(`INSERT INTO patient_portal_access(patient_id, token_hash, code_salt, code_hash, expires_at, created_by)
      VALUES($1,$2,$3,$4,now()+interval '30 days',$5) RETURNING id, expires_at`, [patientId, hash(token), salt, digest, actorId]);
    await client.query(`INSERT INTO patient_record_events(patient_id, action, actor_id) VALUES($1,'portal_issued',$2)`, [patientId, actorId]);
    await client.query('COMMIT');
    return { ...rows[0], token, code };
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
}
async function startSession(db, token, code) {
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token) || typeof code !== 'string' || !/^\d{8}$/.test(code)) throw invalid();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`SELECT a.*, (a.locked_until > now()) AS locked FROM patient_portal_access a
      JOIN patients p ON p.id=a.patient_id WHERE a.token_hash=$1 AND a.revoked_at IS NULL AND a.expires_at>now()
      AND p.archived_at IS NULL FOR UPDATE OF a`, [hash(token)]);
    const access = rows[0];
    if (!access || access.locked) { await client.query('ROLLBACK'); throw invalid(); }
    const digest = await scrypt(code, access.code_salt, 32);
    if (!crypto.timingSafeEqual(digest, Buffer.from(access.code_hash, 'hex'))) {
      await client.query(`UPDATE patient_portal_access SET
        failed_attempts=CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN 1 ELSE failed_attempts+1 END,
        locked_until=CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN NULL WHEN failed_attempts+1>=5 THEN now()+interval '15 minutes' ELSE NULL END
        WHERE id=$1`, [access.id]);
      await client.query('COMMIT');
      throw invalid();
    }
    const session = crypto.randomBytes(32).toString('base64url');
    await client.query('UPDATE patient_portal_access SET failed_attempts=0, locked_until=NULL WHERE id=$1', [access.id]);
    await client.query('DELETE FROM patient_portal_sessions WHERE expires_at<=now()');
    await client.query(`INSERT INTO patient_portal_sessions(token_hash, access_id, expires_at) VALUES($1,$2,LEAST($3,now()+interval '30 minutes'))`, [hash(session), access.id, access.expires_at]);
    await client.query(`INSERT INTO patient_record_events(patient_id, action) VALUES($1,'portal_login')`, [access.patient_id]);
    await client.query('COMMIT');
    return session;
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
}
async function sessionPatient(db, token, { details = false } = {}) {
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) throw invalid();
  const { rows } = await db.query(`SELECT a.patient_id, LEAST(s.expires_at,a.expires_at) AS expires_at FROM patient_portal_sessions s JOIN patient_portal_access a ON a.id=s.access_id
    JOIN patients p ON p.id=a.patient_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.expires_at>now()
    AND a.revoked_at IS NULL AND p.archived_at IS NULL`, [hash(token)]);
  if (!rows[0]) throw invalid();
  return details ? rows[0] : rows[0].patient_id;
}
async function revokeAccess(db, patientId, actorId) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const patient = await client.query('SELECT id FROM patients WHERE id=$1 FOR UPDATE', [patientId]);
    if (!patient.rowCount) throw new AppError(404, 'Paciente no encontrado', 'PATIENT_NOT_FOUND');
    await client.query('UPDATE patient_portal_access SET revoked_at=now() WHERE patient_id=$1 AND revoked_at IS NULL', [patientId]);
    await client.query(`INSERT INTO patient_record_events(patient_id, action, actor_id) VALUES($1,'portal_revoked',$2)`, [patientId, actorId]);
    await client.query('COMMIT');
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
}
module.exports = { issueAccess, startSession, sessionPatient, revokeAccess, hash };
