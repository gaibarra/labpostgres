const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { AppError } = require('../utils/errors');
const { inTransaction } = require('./referrerPrices');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const secret = () => crypto.randomBytes(32).toString('base64url');
const invalid = () => new AppError(401, 'Acceso no válido o vencido. Verifica tus datos o solicita ayuda al laboratorio.', 'REFERRER_ACCESS_INVALID');
const accountSchema = z.object({ name:z.string().trim().min(2).max(120), email:z.string().trim().toLowerCase().email().max(254), active:z.boolean().default(true), referrerIds:z.array(z.string().uuid()).min(1).max(100) }).strict();
const passwordSchema = z.string().min(12).max(72).refine(v=>Buffer.byteLength(v,'utf8')<=72);
const uuidSchema = z.string().uuid();
const dummyHash = bcrypt.hashSync('nonexistent-account-comparison-only', 12);
async function event(db,action,{accountId=null,staffId=null,orderId=null}={}) {
 await db.query('INSERT INTO referrer_portal_events(action,account_id,staff_id,order_id) VALUES($1,$2,$3,$4)',[action,accountId,staffId,orderId]);
}
async function ensureEnabled(db) {
 const {rows}=await db.query('SELECT enabled FROM referrer_portal_settings WHERE id=true');
 if(!rows[0]?.enabled)throw new AppError(403,'El portal no está disponible. Contacta al laboratorio.','REFERRER_PORTAL_DISABLED');
}
async function saveAccount(db,input,staffId,id=null) {
 const data=accountSchema.parse(input); const ids=[...new Set(data.referrerIds)]; if(id)uuidSchema.parse(id);
 return inTransaction(db,async client=>{
  const entities=(await client.query("SELECT id FROM referring_entities WHERE id=ANY($1::uuid[]) AND entity_type IN ('Médico','Institución') FOR SHARE",[ids])).rows;
  if(entities.length!==ids.length)throw new AppError(400,'Selecciona únicamente médicos o instituciones existentes.','REFERRER_GRANT_INVALID');
  let account;
  if(id) {
   const old=(await client.query('SELECT * FROM referrer_portal_accounts WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!old)throw new AppError(404,'Cuenta no encontrada','ACCOUNT_NOT_FOUND');
   // Changing login identity requires a new activation, never transfers a password.
   account=(await client.query('UPDATE referrer_portal_accounts SET name=$2,email=$3,active=$4,password_hash=CASE WHEN email=$3 THEN password_hash ELSE NULL END WHERE id=$1 RETURNING id,name,email,active,password_hash IS NOT NULL AS activated',[id,data.name,data.email,data.active])).rows[0];
   await client.query('DELETE FROM referrer_portal_sessions WHERE account_id=$1',[id]);
   await client.query('DELETE FROM referrer_portal_tokens WHERE account_id=$1',[id]);
  } else account=(await client.query('INSERT INTO referrer_portal_accounts(name,email,active) VALUES($1,$2,$3) RETURNING id,name,email,active,false AS activated',[data.name,data.email,data.active])).rows[0];
  await client.query('DELETE FROM referrer_portal_grants WHERE account_id=$1',[account.id]);
  await client.query('INSERT INTO referrer_portal_grants(account_id,referrer_id) SELECT $1,unnest($2::uuid[])',[account.id,ids]);
  await event(client,id?'account_updated':'account_created',{accountId:account.id,staffId});
  return {...account,referrerIds:ids};
 });
}
async function issueToken(db,id,staffId) {
 uuidSchema.parse(id);
 return inTransaction(db,async client=>{
  const a=(await client.query('SELECT id FROM referrer_portal_accounts WHERE id=$1 AND active FOR UPDATE',[id])).rows[0];
  if(!a)throw new AppError(404,'Cuenta activa no encontrada','ACCOUNT_NOT_FOUND');
  const token=secret();
  await client.query('DELETE FROM referrer_portal_tokens WHERE account_id=$1',[id]);
  await client.query('DELETE FROM referrer_portal_sessions WHERE account_id=$1',[id]);
  await client.query("INSERT INTO referrer_portal_tokens(token_hash,account_id,expires_at) VALUES($1,$2,now()+interval '24 hours')",[hash(token),id]);
  await event(client,'activation_issued',{accountId:id,staffId});
  return {token,expiresInHours:24};
 });
}
async function activate(db,token,password) {
 passwordSchema.parse(password); if(typeof token!=='string'||! /^[\w-]{43}$/.test(token))throw invalid();
 const passwordHash=await bcrypt.hash(password,12);
 await inTransaction(db,async client=>{
  const a=(await client.query('SELECT a.id FROM referrer_portal_accounts a JOIN referrer_portal_tokens t ON t.account_id=a.id WHERE t.token_hash=$1 AND t.used_at IS NULL AND t.expires_at>now() AND a.active FOR UPDATE OF a,t',[hash(token)])).rows[0];
  if(!a)throw invalid();
  await client.query('UPDATE referrer_portal_accounts SET password_hash=$2,failed_attempts=0,locked_until=NULL WHERE id=$1',[a.id,passwordHash]);
  await client.query('UPDATE referrer_portal_tokens SET used_at=now() WHERE account_id=$1',[a.id]);
  await client.query('DELETE FROM referrer_portal_sessions WHERE account_id=$1',[a.id]);
  await event(client,'password_set',{accountId:a.id});
 });
}
async function login(db,email,password) {
 if(typeof email!=='string'||typeof password!=='string'||password.length>256)throw invalid();
 const token=secret();
 const result=await inTransaction(db,async client=>{
  const a=(await client.query('SELECT * FROM referrer_portal_accounts WHERE email=$1 FOR UPDATE',[email.trim().toLowerCase()])).rows[0];
  const matches=await bcrypt.compare(password,a?.password_hash||dummyHash);
  if(!a||!a.active||!a.password_hash||!matches||a.locked_until&&new Date(a.locked_until)>new Date()) {
   if(a){
    await client.query("UPDATE referrer_portal_accounts SET failed_attempts=CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN 1 ELSE failed_attempts+1 END,locked_until=CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN NULL WHEN failed_attempts>=4 AND locked_until IS NULL THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1",[a.id]);
    await event(client,'login_failed',{accountId:a.id});
   }
   return null;
  }
  await client.query('UPDATE referrer_portal_accounts SET failed_attempts=0,locked_until=NULL WHERE id=$1',[a.id]);
  await client.query("DELETE FROM referrer_portal_sessions WHERE account_id=$1 AND (expires_at<=now() OR last_seen_at<=now()-interval '30 minutes')",[a.id]);
  await client.query('INSERT INTO referrer_portal_sessions(token_hash,account_id) VALUES($1,$2)',[hash(token),a.id]);
  await event(client,'login',{accountId:a.id});
  return {id:a.id,name:a.name,email:a.email};
 });
 if(!result)throw invalid(); return {token,account:result};
}
async function session(db,token) {
 if(typeof token!=='string'||! /^[\w-]{43}$/.test(token))throw invalid();
 const {rows}=await db.query(`UPDATE referrer_portal_sessions s SET last_seen_at=now() FROM referrer_portal_accounts a
 WHERE s.token_hash=$1 AND a.id=s.account_id AND a.active AND a.password_hash IS NOT NULL
 AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes'
 RETURNING a.id,a.name,a.email,LEAST(s.expires_at,now()+interval '30 minutes') AS expires_at`,[hash(token)]);
 if(!rows[0])throw invalid();return rows[0];
}
async function changePassword(db,id,currentPassword,password) {
 passwordSchema.parse(password);if(typeof currentPassword!=='string'||currentPassword.length>256)throw invalid();
 await inTransaction(db,async client=>{
  const a=(await client.query('SELECT * FROM referrer_portal_accounts WHERE id=$1 AND active FOR UPDATE',[id])).rows[0];
  if(!a||!await bcrypt.compare(currentPassword,a.password_hash||dummyHash))throw invalid();
  await client.query('UPDATE referrer_portal_accounts SET password_hash=$2 WHERE id=$1',[id,await bcrypt.hash(password,12)]);
  await client.query('DELETE FROM referrer_portal_sessions WHERE account_id=$1',[id]);
  await client.query('DELETE FROM referrer_portal_tokens WHERE account_id=$1',[id]);
  await event(client,'password_changed',{accountId:id});
 });
}
// This predicate is used for list, detail and PDF. Never authorize via patient_id.
const visibility=`w.results_finalized IS TRUE AND w.status IN ('Reportada','Entregada')
 AND r.withdrawn_at IS NULL AND r.review_reason IS NULL AND p.archived_at IS NULL
 AND EXISTS(SELECT 1 FROM referrer_portal_accounts a JOIN referrer_portal_grants g ON g.account_id=a.id
 JOIN referring_entities e ON e.id=g.referrer_id WHERE a.id=$1 AND a.active
 AND e.entity_type IN ('Médico','Institución') AND (w.referring_entity_id=e.id OR (e.entity_type='Médico' AND w.referring_doctor_id=e.id)))`;
const joins='FROM work_orders w JOIN patients p ON p.id=w.patient_id JOIN referrer_portal_reports r ON r.order_id=w.id';
async function listOrders(db,accountId,query={}) {
 const filter=z.object({search:z.string().trim().max(120).default(''),from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),page:z.coerce.number().int().min(1).max(100000).default(1)}).parse(query);
 const values=[accountId];let where=visibility;
 const localDate="(w.order_date AT TIME ZONE COALESCE(NULLIF(r.payload#>>'{labSettings,regionalSettings,timeZone}',''),'America/Hermosillo'))::date";
 if(filter.search){values.push('%'+filter.search.replace(/[\\%_]/g,'\\$&')+'%');where+=` AND (r.payload->'patient'->>'full_name' ILIKE $${values.length} OR w.folio::text ILIKE $${values.length})`;}
 if(filter.from){values.push(filter.from);where+=` AND ${localDate} >= $${values.length}::date`;}
 if(filter.to){values.push(filter.to);where+=` AND ${localDate} <= $${values.length}::date`;}
 const total=(await db.query(`SELECT count(*)::int AS total ${joins} WHERE ${where}`,values)).rows[0].total;
 values.push((filter.page-1)*25);
 const {rows}=await db.query(`SELECT w.id,w.folio,w.order_date,r.revision,r.published_at,r.payload->'patient'->>'full_name' AS patient_name,r.payload#>>'{labSettings,regionalSettings,timeZone}' AS time_zone ${joins} WHERE ${where} ORDER BY w.order_date DESC,w.id DESC LIMIT 25 OFFSET $${values.length}`,values);
 return {data:rows,total,page:filter.page,pageSize:25};
}
async function report(db,accountId,id) {
 if(!uuidSchema.safeParse(id).success)throw new AppError(404,'Reporte no disponible','REPORT_NOT_FOUND');
 const {rows}=await db.query(`SELECT r.id,r.revision,r.published_at,r.payload ${joins} WHERE ${visibility} AND w.id=$2`,[accountId,id]);
 if(!rows[0])throw new AppError(404,'Reporte no disponible','REPORT_NOT_FOUND');return rows[0];
}
module.exports={hash,event,ensureEnabled,saveAccount,issueToken,activate,login,session,changePassword,listOrders,report};
