const { AppError } = require('../utils/errors');
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pricing = () => import('../../shared/referrerPricing.mjs');
function validPrice(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && Number.isSafeInteger(Math.round(value * 100)) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
}
function validateChange(change) {
  if (!['study', 'package'].includes(change.type) || !uuidPattern.test(change.itemId || '') || (change.price !== null && !validPrice(change.price))) {
    throw new AppError(400, 'Concepto o precio inválido. Usa un importe no negativo con hasta dos decimales.', 'INVALID_PRICE');
  }
  if (Object.hasOwn(change, 'expectedPrice') && change.expectedPrice !== null && (typeof change.expectedPrice !== 'number' || !Number.isFinite(change.expectedPrice) || change.expectedPrice < 0)) throw new AppError(400, 'Precio anterior inválido', 'INVALID_PRICE');
}
async function changePrices(client, referrerId, changes, { checkExpected = false, checkCatalog = true, actorId = null } = {}) {
  changes.forEach(validateChange);
  const { rows } = await client.query('SELECT * FROM referring_entities WHERE id=$1 FOR UPDATE', [referrerId]);
  if (!rows[0]) throw new AppError(404, 'Referente no encontrado', 'REFERRER_NOT_FOUND');
  const { ownPrice } = await pricing();
  const original = rows[0].listaprecios || {};
  const list = { ...original, studies: [...(Array.isArray(original.studies) ? original.studies : [])], packages: [...(Array.isArray(original.packages) ? original.packages : [])] };
  for (const change of changes) {
    if (checkExpected && (!Object.hasOwn(change, 'expectedPrice') || ownPrice(list, change.type, change.itemId) !== change.expectedPrice)) throw new AppError(409, 'Otra persona modificó esta tarifa. Recarga los precios y revisa el cambio antes de guardar.', 'PRICE_CONFLICT');
    if (checkCatalog && change.price !== null) {
      const table = change.type === 'study' ? 'analysis' : 'analysis_packages';
      const found = await client.query(`SELECT id FROM ${table} WHERE id=$1`, [change.itemId]);
      if (!found.rows[0]) throw new AppError(404, 'El concepto ya no existe en el catálogo', 'PRICE_ITEM_NOT_FOUND');
    }
    const key = change.type === 'study' ? 'studies' : 'packages';
    list[key] = list[key].filter(item => item.itemId !== change.itemId);
    if (change.price !== null) list[key].push({ itemId: change.itemId, itemType: change.type, price: change.price });
  }
  const updated = await client.query('UPDATE referring_entities SET listaprecios=$1 WHERE id=$2 RETURNING *', [list, referrerId]);
  await client.query('INSERT INTO system_audit_logs(action,entity,entity_id,details,performed_by) VALUES($1,$2,$3,$4,$5)', ['update_prices','referrer',referrerId,{changes:changes.map(c=>({type:c.type,itemId:c.itemId,before:ownPrice(original,c.type,c.itemId),after:c.price}))},actorId]);
  return updated.rows[0];
}
async function inTransaction(pool, work) {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function effectivePrices(pool, id) {
  // Single statement provides one consistent snapshot for the entire price sheet.
  const { rows } = await pool.query(`SELECT row_to_json(r) AS referrer,
    (SELECT row_to_json(p) FROM referring_entities p WHERE LOWER(TRIM(p.name))='particular' ORDER BY p.id LIMIT 1) AS particular,
    COALESCE((SELECT json_agg(s ORDER BY s.name,s.id) FROM (SELECT a.id,a.name,COALESCE(to_jsonb(a)->>'clave',to_jsonb(a)->>'code') AS clave FROM analysis a) s),'[]'::json) AS studies,
    COALESCE((SELECT json_agg(p ORDER BY p.name,p.id) FROM (SELECT id,name FROM analysis_packages) p),'[]'::json) AS packages
    FROM referring_entities r WHERE r.id=$1`, [id]);
  if (!rows[0]) throw new AppError(404, 'Referente no encontrado', 'REFERRER_NOT_FOUND');
  const { resolveReferrerPrice } = await pricing();
  const { referrer, particular, studies, packages } = rows[0];
  return { referrer, items: [...studies.map(s => ({ ...s, type: 'study' })), ...packages.map(p => ({ ...p, type: 'package' }))].map(item => ({ ...item, ...resolveReferrerPrice(referrer, particular, item.type, item.id) })) };
}
module.exports = { validPrice, changePrices, inTransaction, effectivePrices };
