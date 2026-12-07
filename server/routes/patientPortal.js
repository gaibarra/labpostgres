const express = require('express');
const rateLimit = require('express-rate-limit');
const { startSession, sessionPatient, hash } = require('../services/patientPortal');
const { getPatientHistory } = require('../services/patientHistory');
const { AppError } = require('../utils/errors');

function createPatientPortalRouter(resolvePool) {
  const router = express.Router();
  const cookieName = 'labg40_patient_session';
  const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/patient-portal' };
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer'); res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });
  const wrap = fn => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos. Espera unos minutos antes de volver a intentar.' } });
  router.post('/:tenant/session', limiter, wrap(async (req, res) => {
    const db = await resolvePool(req.params.tenant);
    const token = await startSession(db, req.body?.token, req.body?.code);
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: 30 * 60 * 1000 });
    res.json({ expiresInMinutes: 30 });
  }));
  router.get('/:tenant/history', wrap(async (req, res) => {
    const db = await resolvePool(req.params.tenant);
    const session = await sessionPatient(db, req.cookies?.[cookieName], { details: true });
    const patientId = session.patient_id;
    const history = await getPatientHistory(db, patientId, { publicView: true });
    await db.query(`INSERT INTO patient_record_events(patient_id, action) VALUES($1,'portal_history_read')`, [patientId]);
    res.json({ ...history, sessionExpiresAt: session.expires_at, serverTime: new Date().toISOString() });
  }));
  router.delete('/:tenant/session', wrap(async (req, res) => {
    const db = await resolvePool(req.params.tenant);
    const token = req.cookies?.[cookieName];
    if (typeof token === 'string' && token.length < 100) await db.query('DELETE FROM patient_portal_sessions WHERE token_hash=$1', [hash(token)]);
    res.clearCookie(cookieName, cookieOptions); res.status(204).send();
  }));
  return router;
}
async function resolvePortalPool(tenant) {
  if (process.env.MULTI_TENANT !== '1' && tenant === 'local') return require('../db').pool;
  if (process.env.MULTI_TENANT !== '1' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(tenant)) throw new AppError(401, 'Acceso no disponible', 'PORTAL_ACCESS_INVALID');
  const resolver = require('../services/tenantResolver');
  try { await resolver.getTenantMeta(tenant); return await resolver.getTenantPool(tenant); }
  catch { throw new AppError(401, 'Acceso no disponible', 'PORTAL_ACCESS_INVALID'); }
}
module.exports = { createPatientPortalRouter, resolvePortalPool };
