const express = require('express');
const { pool } = require('../db');
const auth = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { AppError } = require('../utils/errors');
const { audit } = require('../middleware/audit');

const router = express.Router();
function activePool(req){ return req.tenantPool || pool; }

// Cache simple de columnas de work_orders para queries financieros.
const financeWorkOrderColsCache = new WeakMap(); // Set<string>
async function ensureFinanceWorkOrderCols(req, forceRefresh=false){
  const tenantPool=activePool(req);
  if(forceRefresh) financeWorkOrderColsCache.delete(tenantPool);
  if(financeWorkOrderColsCache.has(tenantPool)) return financeWorkOrderColsCache.get(tenantPool);
  let financeWorkOrderCols;
  try {
    const { rows } = await activePool(req).query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='work_orders'`);
    financeWorkOrderCols = new Set(rows.map(r=>r.column_name));
  } catch(e){
    console.warn('[finance] No se pudieron introspectar columnas work_orders', e.code || e.message);
    // Conjunto superset para permitir selects condicionales
  financeWorkOrderCols = new Set(['id','folio','patient_id','referring_entity_id','order_date','created_at','status','total_price','selected_items','anticipo','descuento','subtotal']);
  }
  financeWorkOrderColsCache.set(tenantPool,financeWorkOrderCols);
  return financeWorkOrderCols;
}

// Cache de tablas disponibles para soportar diferencias legacy (referring_entities vs referrers)
const financeTablesCache = new WeakMap(); // Set<string>
async function ensureFinanceTables(req, forceRefresh=false){
  const tenantPool=activePool(req);
  if(forceRefresh) financeTablesCache.delete(tenantPool);
  if(financeTablesCache.has(tenantPool)) return financeTablesCache.get(tenantPool);
  let financeTables;
  try {
    const { rows } = await activePool(req).query(`SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname='public'`);
    financeTables = new Set(rows.map(r=>r.tablename));
  } catch(e){
    console.warn('[finance] No se pudieron obtener tablas', e.code || e.message);
    financeTables = new Set();
  }
  financeTablesCache.set(tenantPool,financeTables);
  return financeTables;
}

// Cache columnas de expenses para soportar variaciones (concept vs description, provider, notes)
const expenseColsCache = new WeakMap(); // Set<string>
async function ensureExpenseCols(req, forceRefresh=false){
  const tenantPool=activePool(req);
  if(forceRefresh) expenseColsCache.delete(tenantPool);
  if(expenseColsCache.has(tenantPool)) return expenseColsCache.get(tenantPool);
  let expenseCols;
  try {
    const { rows } = await activePool(req).query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='expenses'`);
    expenseCols = new Set(rows.map(r=>r.column_name));
  } catch(e){
    console.warn('[finance] No se pudieron introspectar columnas expenses', e.code || e.message);
    expenseCols = new Set(['id','expense_date','concept','category','amount','created_at','description','provider','notes']);
  }
  expenseColsCache.set(tenantPool,expenseCols);
  return expenseCols;
}

// Cache columnas de payments para soportar diferencias (legacy sin work_order_id / notes)
const paymentsColsCache = new WeakMap(); // Set<string>
async function ensurePaymentsCols(req, forceRefresh=false){
  const tenantPool=activePool(req);
  if(forceRefresh) paymentsColsCache.delete(tenantPool);
  if(paymentsColsCache.has(tenantPool)) return paymentsColsCache.get(tenantPool);
  let paymentsCols;
  try {
    const { rows } = await activePool(req).query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='payments'`);
    paymentsCols = new Set(rows.map(r=>r.column_name));
  } catch(e){
    console.warn('[finance] No se pudieron introspectar columnas payments', e.code || e.message);
    paymentsCols = new Set(['id','work_order_id','patient_id','amount','method','payment_date','created_at','notes']);
  }
  paymentsColsCache.set(tenantPool,paymentsCols);
  return paymentsCols;
}

function asPositiveNumber(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || !/^\d{1,11}(\.\d{1,3})?$/.test(String(value))) return null;
  return parsed;
}

function toNullableDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function getMovementSignedDelta(movementType, quantityValue) {
  const qty = Number(quantityValue || 0);
  if (movementType === 'out' || movementType === 'waste') return -Math.abs(qty);
  return Math.abs(qty);
}

async function computePurchasePaymentTotals(client, purchaseId) {
  const { rows } = await client.query(
    'SELECT COALESCE(SUM(amount),0) AS paid_amount FROM supplier_payments WHERE purchase_id=$1',
    [purchaseId]
  );
  return Number(rows[0]?.paid_amount || 0);
}

function resolvePurchaseStatus(currentStatus, totalAmount, paidAmount) {
  if (currentStatus === 'cancelled') return 'cancelled';
  if (paidAmount >= (totalAmount - 0.009)) return 'paid';
  if (paidAmount > 0) return 'partial';
  return 'pending';
}

router.use(require('./financeLedger'));

router.get('/suppliers', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const { is_active } = req.query;
    const params = [];
    let where = '';
    if (typeof is_active !== 'undefined') {
      params.push(is_active === 'true');
      where = `WHERE is_active = $${params.length}`;
    }
    const { rows } = await activePool(req).query(
      `SELECT * FROM suppliers ${where} ORDER BY name ASC LIMIT 1000`,
      params
    );
    res.json(rows);
  } catch (e) {
    console.error('[SUPPLIERS_LIST_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error listando proveedores', 'SUPPLIERS_LIST_FAIL'));
  }
});

router.post('/suppliers', auth, requirePermission('finance', 'manage_suppliers'), audit('create', 'supplier', (req,r)=>r.locals?.createdId, (req)=>({ body: req.body })), async (req, res, next) => {
  const { name, contact_name, email, phone, payment_terms_days, notes, is_active } = req.body || {};
  if (!name || !String(name).trim()) return next(new AppError(400, 'name es requerido', 'SUPPLIER_REQUIRED_NAME'));
  try {
    const { rows } = await activePool(req).query(
      `INSERT INTO suppliers(name, contact_name, email, phone, payment_terms_days, notes, is_active)
       VALUES($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [
        String(name).trim(),
        contact_name || null,
        email || null,
        phone || null,
        Number.isFinite(Number(payment_terms_days)) ? Number(payment_terms_days) : null,
        notes || null,
        typeof is_active === 'boolean' ? is_active : true
      ]
    );
    res.locals.createdId = rows[0].id;
    res.status(201).json(rows[0]);
  } catch (e) {
    console.error('[SUPPLIER_CREATE_FAIL]', { code: e.code, message: e.message });
    if (e.code === '23505') return next(new AppError(409, 'Proveedor ya existe', 'SUPPLIER_DUPLICATED'));
    next(new AppError(500, 'Error creando proveedor', 'SUPPLIER_CREATE_FAIL'));
  }
});

router.put('/suppliers/:id', auth, requirePermission('finance', 'manage_suppliers'), audit('update', 'supplier', (req)=>req.params.id, (req)=>({ body: req.body })), async (req, res, next) => {
  const { name, contact_name, email, phone, payment_terms_days, notes, is_active } = req.body || {};
  const updates = [];
  const values = [];

  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'name')) {
    const cleanedName = String(name || '').trim();
    if (!cleanedName) return next(new AppError(400, 'name es requerido', 'SUPPLIER_REQUIRED_NAME'));
    updates.push(`name = $${updates.length + 1}`);
    values.push(cleanedName);
  }
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'contact_name')) {
    updates.push(`contact_name = $${updates.length + 1}`);
    values.push(contact_name || null);
  }
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'email')) {
    updates.push(`email = $${updates.length + 1}`);
    values.push(email || null);
  }
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'phone')) {
    updates.push(`phone = $${updates.length + 1}`);
    values.push(phone || null);
  }
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'payment_terms_days')) {
    updates.push(`payment_terms_days = $${updates.length + 1}`);
    values.push(Number.isFinite(Number(payment_terms_days)) ? Number(payment_terms_days) : null);
  }
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'notes')) {
    updates.push(`notes = $${updates.length + 1}`);
    values.push(notes || null);
  }
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'is_active')) {
    updates.push(`is_active = $${updates.length + 1}`);
    values.push(Boolean(is_active));
  }

  if (!updates.length) return next(new AppError(400, 'Nada para actualizar', 'SUPPLIER_NO_UPDATE_FIELDS'));

  try {
    values.push(req.params.id);
    const { rows } = await activePool(req).query(
      `UPDATE suppliers
       SET ${updates.join(', ')}, updated_at = now()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );
    if (!rows[0]) return next(new AppError(404, 'Proveedor no encontrado', 'SUPPLIER_NOT_FOUND'));
    res.json(rows[0]);
  } catch (e) {
    console.error('[SUPPLIER_UPDATE_FAIL]', { code: e.code, message: e.message });
    if (e.code === '23505') return next(new AppError(409, 'Proveedor ya existe', 'SUPPLIER_DUPLICATED'));
    next(new AppError(500, 'Error actualizando proveedor', 'SUPPLIER_UPDATE_FAIL'));
  }
});

router.delete('/suppliers/:id', auth, requirePermission('finance', 'manage_suppliers'), audit('delete', 'supplier', (req)=>req.params.id), async (req, res, next) => {
  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');
    const supplierLookup = await client.query('SELECT id FROM suppliers WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!supplierLookup.rowCount) throw new AppError(404, 'Proveedor no encontrado', 'SUPPLIER_NOT_FOUND');

    const usage = await client.query(
      `SELECT
        (SELECT COUNT(*) FROM reagent_purchases WHERE supplier_id = $1)::int AS purchases_count,
        (SELECT COUNT(*) FROM reagent_lots WHERE supplier_id = $1)::int AS lots_count,
        (SELECT COUNT(*) FROM supplier_payments WHERE supplier_id = $1)::int AS payments_count`,
      [req.params.id]
    );
    const hasUsage = Number(usage.rows[0]?.purchases_count || 0) > 0
      || Number(usage.rows[0]?.lots_count || 0) > 0
      || Number(usage.rows[0]?.payments_count || 0) > 0;

    if (hasUsage) {
      await client.query('UPDATE suppliers SET is_active=false, updated_at=now() WHERE id=$1', [req.params.id]);
      await client.query('COMMIT');
      return res.status(200).json({ id: req.params.id, deleted: false, deactivated: true });
    }

    await client.query('DELETE FROM suppliers WHERE id=$1', [req.params.id]);
    await client.query('COMMIT');
    return res.status(204).send();
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[SUPPLIER_DELETE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error eliminando proveedor', 'SUPPLIER_DELETE_FAIL'));
  } finally {
    client.release();
  }
});

router.get('/reagents', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const { is_active } = req.query;
    const params = [];
    let where = '';
    if (typeof is_active !== 'undefined') {
      params.push(is_active === 'true');
      where = `WHERE r.is_active = $${params.length}`;
    }
    const { rows } = await activePool(req).query(
      `SELECT
        r.*,
        COALESCE(SUM(rl.quantity_available), 0) AS stock_available
      FROM reagents r
      LEFT JOIN reagent_lots rl ON rl.reagent_id = r.id
      ${where}
      GROUP BY r.id
      ORDER BY r.name ASC
      LIMIT 1000`,
      params
    );
    res.json(rows);
  } catch (e) {
    console.error('[REAGENTS_LIST_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error listando reactivos', 'REAGENTS_LIST_FAIL'));
  }
});

router.post('/reagents', auth, requirePermission('finance', 'manage_reagents'), audit('create', 'reagent', (req,r)=>r.locals?.createdId, (req)=>({ body: req.body })), async (req, res, next) => {
  const { name, catalog_code, presentation, unit, min_stock, max_stock, storage_conditions, notes, is_active } = req.body || {};
  if (!name || !String(name).trim()) return next(new AppError(400, 'name es requerido', 'REAGENT_REQUIRED_NAME'));
  const minStockValue = Number.isFinite(Number(min_stock)) ? Number(min_stock) : 0;
  const maxStockValue = Number.isFinite(Number(max_stock)) ? Number(max_stock) : minStockValue;
  if (maxStockValue < minStockValue) {
    return next(new AppError(400, 'max_stock debe ser mayor o igual a min_stock', 'REAGENT_INVALID_STOCK_LEVELS'));
  }
  try {
    const { rows } = await activePool(req).query(
      `INSERT INTO reagents(name, catalog_code, presentation, unit, min_stock, max_stock, storage_conditions, notes, is_active)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        String(name).trim(),
        catalog_code || null,
        presentation || null,
        unit || 'unidad',
        minStockValue,
        maxStockValue,
        storage_conditions || null,
        notes || null,
        typeof is_active === 'boolean' ? is_active : true
      ]
    );
    res.locals.createdId = rows[0].id;
    res.status(201).json(rows[0]);
  } catch (e) {
    console.error('[REAGENT_CREATE_FAIL]', { code: e.code, message: e.message });
    if (e.code === '23505') return next(new AppError(409, 'Reactivo ya existe', 'REAGENT_DUPLICATED'));
    next(new AppError(500, 'Error creando reactivo', 'REAGENT_CREATE_FAIL'));
  }
});

router.put('/reagents/:id', auth, requirePermission('finance', 'manage_reagents'), audit('update', 'reagent', (req)=>req.params.id, (req)=>({ body: req.body })), async (req, res, next) => {
  const payload = req.body || {};
  const updates = [];
  const values = [];

  if (Object.prototype.hasOwnProperty.call(payload, 'name')) {
    const cleanedName = String(payload.name || '').trim();
    if (!cleanedName) return next(new AppError(400, 'name es requerido', 'REAGENT_REQUIRED_NAME'));
    updates.push(`name = $${updates.length + 1}`);
    values.push(cleanedName);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'catalog_code')) {
    updates.push(`catalog_code = $${updates.length + 1}`);
    values.push(payload.catalog_code || null);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'presentation')) {
    updates.push(`presentation = $${updates.length + 1}`);
    values.push(payload.presentation || null);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'unit')) {
    updates.push(`unit = $${updates.length + 1}`);
    values.push(payload.unit || 'unidad');
  }

  let minStockValue;
  let maxStockValue;
  if (Object.prototype.hasOwnProperty.call(payload, 'min_stock')) {
    minStockValue = Number.isFinite(Number(payload.min_stock)) ? Number(payload.min_stock) : 0;
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'max_stock')) {
    maxStockValue = Number.isFinite(Number(payload.max_stock)) ? Number(payload.max_stock) : 0;
  }

  if (typeof minStockValue !== 'undefined' || typeof maxStockValue !== 'undefined') {
    const current = await activePool(req).query('SELECT min_stock, max_stock FROM reagents WHERE id=$1', [req.params.id]);
    if (!current.rowCount) return next(new AppError(404, 'Reactivo no encontrado', 'REAGENT_NOT_FOUND'));
    const resolvedMin = typeof minStockValue !== 'undefined' ? minStockValue : Number(current.rows[0].min_stock || 0);
    const resolvedMax = typeof maxStockValue !== 'undefined' ? maxStockValue : Number(current.rows[0].max_stock || resolvedMin);
    if (resolvedMax < resolvedMin) {
      return next(new AppError(400, 'max_stock debe ser mayor o igual a min_stock', 'REAGENT_INVALID_STOCK_LEVELS'));
    }
    if (typeof minStockValue !== 'undefined') {
      updates.push(`min_stock = $${updates.length + 1}`);
      values.push(resolvedMin);
    }
    if (typeof maxStockValue !== 'undefined') {
      updates.push(`max_stock = $${updates.length + 1}`);
      values.push(resolvedMax);
    }
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'storage_conditions')) {
    updates.push(`storage_conditions = $${updates.length + 1}`);
    values.push(payload.storage_conditions || null);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'notes')) {
    updates.push(`notes = $${updates.length + 1}`);
    values.push(payload.notes || null);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'is_active')) {
    updates.push(`is_active = $${updates.length + 1}`);
    values.push(Boolean(payload.is_active));
  }

  if (!updates.length) return next(new AppError(400, 'Nada para actualizar', 'REAGENT_NO_UPDATE_FIELDS'));

  try {
    values.push(req.params.id);
    const { rows } = await activePool(req).query(
      `UPDATE reagents
       SET ${updates.join(', ')}, updated_at = now()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );
    if (!rows[0]) return next(new AppError(404, 'Reactivo no encontrado', 'REAGENT_NOT_FOUND'));
    res.json(rows[0]);
  } catch (e) {
    console.error('[REAGENT_UPDATE_FAIL]', { code: e.code, message: e.message });
    if (e.code === '23505') return next(new AppError(409, 'Reactivo ya existe', 'REAGENT_DUPLICATED'));
    next(new AppError(500, 'Error actualizando reactivo', 'REAGENT_UPDATE_FAIL'));
  }
});

router.delete('/reagents/:id', auth, requirePermission('finance', 'manage_reagents'), audit('delete', 'reagent', (req)=>req.params.id), async (req, res, next) => {
  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');
    const reagentLookup = await client.query('SELECT id FROM reagents WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!reagentLookup.rowCount) throw new AppError(404, 'Reactivo no encontrado', 'REAGENT_NOT_FOUND');

    const usage = await client.query(
      `SELECT
        (SELECT COUNT(*) FROM reagent_purchase_items WHERE reagent_id = $1)::int AS purchase_items_count,
        (SELECT COUNT(*) FROM reagent_lots WHERE reagent_id = $1)::int AS lots_count,
        (SELECT COUNT(*) FROM reagent_inventory_movements WHERE reagent_id = $1)::int AS movements_count`,
      [req.params.id]
    );
    const hasUsage = Number(usage.rows[0]?.purchase_items_count || 0) > 0
      || Number(usage.rows[0]?.lots_count || 0) > 0
      || Number(usage.rows[0]?.movements_count || 0) > 0;

    if (hasUsage) {
      await client.query('UPDATE reagents SET is_active=false, updated_at=now() WHERE id=$1', [req.params.id]);
      await client.query('COMMIT');
      return res.status(200).json({ id: req.params.id, deleted: false, deactivated: true });
    }

    await client.query('DELETE FROM reagents WHERE id=$1', [req.params.id]);
    await client.query('COMMIT');
    return res.status(204).send();
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[REAGENT_DELETE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error eliminando reactivo', 'REAGENT_DELETE_FAIL'));
  } finally {
    client.release();
  }
});

router.get('/reagents/lots', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const onlyAvailable = req.query.only_available !== 'false';
    const params = [];
    let where = '';
    if (onlyAvailable) {
      params.push(0);
      where = `WHERE rl.quantity_available > $${params.length}`;
    }

    const { rows } = await activePool(req).query(
      `SELECT
        rl.id,
        rl.reagent_id,
        r.name AS reagent_name,
        rl.lot_number,
        rl.expiry_date,
        rl.quantity_available,
        rl.unit_cost,
        rl.received_at,
        s.name AS supplier_name
      FROM reagent_lots rl
      JOIN reagents r ON r.id = rl.reagent_id
      LEFT JOIN suppliers s ON s.id = rl.supplier_id
      ${where}
      ORDER BY r.name ASC, rl.expiry_date ASC NULLS LAST, rl.received_at DESC`,
      params
    );
    res.json(rows);
  } catch (e) {
    console.error('[REAGENT_LOTS_LIST_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error listando lotes de reactivos', 'REAGENT_LOTS_LIST_FAIL'));
  }
});

router.get('/inventory/movements', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const { reagent_id, lot_id, movement_type, from, to } = req.query;
    const limit = Math.min(Math.max(Number(req.query.limit || 200), 1), 1000);
    const where = [];
    const params = [];

    if (reagent_id) {
      params.push(reagent_id);
      where.push(`rim.reagent_id = $${params.length}`);
    }
    if (lot_id) {
      params.push(lot_id);
      where.push(`rim.lot_id = $${params.length}`);
    }
    if (movement_type) {
      params.push(movement_type);
      where.push(`rim.movement_type = $${params.length}`);
    }
    if (from) {
      params.push(from);
      where.push(`rim.movement_date >= $${params.length}`);
    }
    if (to) {
      params.push(to);
      where.push(`rim.movement_date <= $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    params.push(limit);

    const { rows } = await activePool(req).query(
      `SELECT
        rim.id,
        rim.reagent_id,
        r.name AS reagent_name,
        rim.lot_id,
        rl.lot_number,
        rim.movement_type,
        rim.quantity,
        rim.unit_cost,
        rim.movement_date,
        rim.reference_type,
        rim.reference_id,
        rim.notes,
        rim.created_at
      FROM reagent_inventory_movements rim
      JOIN reagents r ON r.id = rim.reagent_id
      LEFT JOIN reagent_lots rl ON rl.id = rim.lot_id
      ${whereSql}
      ORDER BY rim.movement_date DESC, rim.created_at DESC
      LIMIT $${params.length}`,
      params
    );

    res.json(rows);
  } catch (e) {
    console.error('[INVENTORY_MOVEMENTS_LIST_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error listando movimientos de inventario', 'INVENTORY_MOVEMENTS_LIST_FAIL'));
  }
});

router.get('/reagents/inventory-summary', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const { rows } = await activePool(req).query(
      `SELECT
        r.id,
        r.name,
        r.unit,
        r.min_stock,
        r.max_stock,
        COALESCE(SUM(rl.quantity_available), 0) AS stock_available,
        CASE WHEN COALESCE(SUM(rl.quantity_available), 0) < r.min_stock THEN true ELSE false END AS is_below_min_stock,
        GREATEST(r.max_stock - COALESCE(SUM(rl.quantity_available), 0), 0) AS suggested_reorder_qty
      FROM reagents r
      LEFT JOIN reagent_lots rl ON rl.reagent_id = r.id
      WHERE r.is_active = true
      GROUP BY r.id
      ORDER BY r.name ASC`
    );
    res.json(rows);
  } catch (e) {
    console.error('[INVENTORY_SUMMARY_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error consultando inventario', 'INVENTORY_SUMMARY_FAIL'));
  }
});

router.get('/reagents/expirations', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const days = Number(req.query.days || 30);
    const validDays = Number.isFinite(days) && days >= 0 ? Math.floor(days) : 30;
    const { rows } = await activePool(req).query(
      `SELECT
        rl.id,
        rl.reagent_id,
        r.name AS reagent_name,
        rl.lot_number,
        rl.expiry_date,
        rl.quantity_available,
        s.name AS supplier_name,
        CASE
          WHEN rl.expiry_date IS NULL THEN 'without_expiry'
          WHEN rl.expiry_date < CURRENT_DATE THEN 'expired'
          WHEN rl.expiry_date <= CURRENT_DATE + $1::int THEN 'expiring_soon'
          ELSE 'ok'
        END AS expiration_status
      FROM reagent_lots rl
      JOIN reagents r ON r.id = rl.reagent_id
      LEFT JOIN suppliers s ON s.id = rl.supplier_id
      WHERE rl.quantity_available > 0
        AND rl.expiry_date IS NOT NULL
      ORDER BY rl.expiry_date ASC`,
      [validDays]
    );
    res.json(rows);
  } catch (e) {
    console.error('[EXPIRATIONS_LIST_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error consultando caducidades', 'EXPIRATIONS_LIST_FAIL'));
  }
});

router.get('/purchases', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const { from, to, status, supplier_id } = req.query;
    const where = [];
    const params = [];
    if (from) { params.push(from); where.push(`rp.purchase_date >= $${params.length}`); }
    if (to) { params.push(to); where.push(`rp.purchase_date <= $${params.length}`); }
    if (status) { params.push(status); where.push(`rp.status = $${params.length}`); }
    if (supplier_id) { params.push(supplier_id); where.push(`rp.supplier_id = $${params.length}`); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { rows } = await activePool(req).query(
      `SELECT
        rp.*,
        s.name AS supplier_name,
        COALESCE(SUM(sp.amount), 0) AS paid_amount,
        GREATEST(rp.total_amount - COALESCE(SUM(sp.amount), 0), 0) AS balance_amount
      FROM reagent_purchases rp
      JOIN suppliers s ON s.id = rp.supplier_id
      LEFT JOIN supplier_payments sp ON sp.purchase_id = rp.id
      ${whereSql}
      GROUP BY rp.id, s.name
      ORDER BY rp.purchase_date DESC, rp.created_at DESC
      LIMIT 1000`,
      params
    );
    res.json(rows);
  } catch (e) {
    console.error('[PURCHASES_LIST_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error listando compras', 'PURCHASES_LIST_FAIL'));
  }
});

router.post('/purchases', auth, requirePermission('finance', 'manage_purchases'), audit('create', 'reagent_purchase', (req,r)=>r.locals?.createdId, (req)=>({ body: req.body })), async (req, res, next) => {
  const { supplier_id, purchase_date, due_date, invoice_number, notes, items } = req.body || {};
  if (!supplier_id) return next(new AppError(400, 'supplier_id es requerido', 'PURCHASE_REQUIRED_SUPPLIER'));
  if (!Array.isArray(items) || !items.length) return next(new AppError(400, 'items es requerido', 'PURCHASE_REQUIRED_ITEMS'));

  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');

    const purchaseDate = toNullableDate(purchase_date) || new Date().toISOString().slice(0, 10);
    const dueDate = toNullableDate(due_date);

    const purchaseInsert = await client.query(
      `INSERT INTO reagent_purchases(supplier_id, purchase_date, due_date, invoice_number, status, subtotal, total_amount, notes, created_by)
       VALUES($1,$2,$3,$4,'pending',0,0,$5,$6)
       RETURNING *`,
      [supplier_id, purchaseDate, dueDate, invoice_number || null, notes || null, req.user?.id || null]
    );
    const purchase = purchaseInsert.rows[0];

    let subtotal = 0;
    const createdItems = [];

    for (const rawItem of items) {
      const reagentId = rawItem?.reagent_id;
      const lotNumber = rawItem?.lot_number ? String(rawItem.lot_number).trim() : '';
      const expiryDate = toNullableDate(rawItem?.expiry_date);
      const quantity = asPositiveNumber(rawItem?.quantity);
      const unitCost = Number(rawItem?.unit_cost);

      if (!reagentId || !lotNumber || !quantity || !Number.isFinite(unitCost) || unitCost < 0) {
        throw new AppError(400, 'Cada item requiere reagent_id, lot_number, quantity > 0 y unit_cost >= 0', 'PURCHASE_INVALID_ITEM');
      }

      if(!/^\d+(\.\d{1,3})?$/.test(String(rawItem.quantity))||!/^\d+(\.\d{1,4})?$/.test(String(rawItem.unit_cost)))throw new AppError(400,'Cantidad: hasta 3 decimales. Costo: hasta 4 decimales.','PURCHASE_PRECISION');
      const lineTotal = Number((await client.query('SELECT round($1::numeric*$2::numeric,2) AS total',[quantity,unitCost])).rows[0].total);
      subtotal += lineTotal;

      const itemInsert = await client.query(
        `INSERT INTO reagent_purchase_items(purchase_id, reagent_id, lot_number, expiry_date, quantity, unit_cost, line_total, notes)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING *`,
        [purchase.id, reagentId, lotNumber, expiryDate, quantity, unitCost, lineTotal, rawItem?.notes || null]
      );
      createdItems.push(itemInsert.rows[0]);

      const lotLookup = await client.query(
        `SELECT id
         FROM reagent_lots
         WHERE reagent_id = $1
           AND lot_number = $2
           AND COALESCE(expiry_date, DATE '2099-12-31') = COALESCE($3::date, DATE '2099-12-31')
         LIMIT 1
         FOR UPDATE`,
        [reagentId, lotNumber, expiryDate]
      );

      let lotId;
      if (lotLookup.rowCount) {
        lotId = lotLookup.rows[0].id;
        await client.query(
          `UPDATE reagent_lots
           SET
             quantity_received = quantity_received + $1,
             quantity_available = quantity_available + $1,
             unit_cost = $2,
             supplier_id = COALESCE($3, supplier_id),
             received_at = now()
           WHERE id = $4`,
          [quantity, unitCost, supplier_id, lotId]
        );
      } else {
        const lotInsert = await client.query(
          `INSERT INTO reagent_lots(reagent_id, supplier_id, lot_number, expiry_date, unit_cost, quantity_received, quantity_available, received_at)
           VALUES($1,$2,$3,$4,$5,$6,$6,now())
           RETURNING id`,
          [reagentId, supplier_id, lotNumber, expiryDate, unitCost, quantity]
        );
        lotId = lotInsert.rows[0].id;
      }

      await client.query(
        `INSERT INTO reagent_inventory_movements(reagent_id, lot_id, movement_type, quantity, unit_cost, movement_date, reference_type, reference_id, notes, created_by)
         VALUES($1,$2,'in',$3,$4,now(),'purchase',$5,$6,$7)`,
        [reagentId, lotId, quantity, unitCost, purchase.id, `Entrada por compra ${purchase.invoice_number || purchase.id}`, req.user?.id || null]
      );
    }

    const finalTotal = (await client.query('SELECT COALESCE(sum(line_total),0) AS total FROM reagent_purchase_items WHERE purchase_id=$1',[purchase.id])).rows[0].total;
    const purchaseUpdate = await client.query(
      `UPDATE reagent_purchases
       SET subtotal = $1, total_amount = $1, updated_at = now()
       WHERE id = $2
       RETURNING *`,
      [finalTotal, purchase.id]
    );

    await client.query('COMMIT');
    res.locals.createdId = purchase.id;
    res.status(201).json({ ...purchaseUpdate.rows[0], items: createdItems });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[PURCHASE_CREATE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error registrando compra', 'PURCHASE_CREATE_FAIL'));
  } finally {
    client.release();
  }
});

router.put('/purchases/:id', auth, requirePermission('finance', 'manage_purchases'), audit('update', 'reagent_purchase', (req)=>req.params.id, (req)=>({ body: req.body })), async (req, res, next) => {
  const payload = req.body || {};
  if(Object.hasOwn(payload,'status'))return next(new AppError(400,'El estado se calcula a partir de los pagos.','PURCHASE_DERIVED_STATUS'));
  const updates = [];
  const values = [];
  const allowedStatuses = new Set(['pending', 'partial', 'paid', 'cancelled']);

  if(Object.hasOwn(payload,'supplier_id')) return next(new AppError(400,'El proveedor de una compra recibida no puede cambiarse.','PURCHASE_SUPPLIER_LOCKED'));
  if (Object.prototype.hasOwnProperty.call(payload, 'purchase_date')) {
    const purchaseDate = toNullableDate(payload.purchase_date);
    if (!purchaseDate) return next(new AppError(400, 'purchase_date inválida', 'PURCHASE_INVALID_DATE'));
    updates.push(`purchase_date = $${updates.length + 1}`);
    values.push(purchaseDate);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'due_date')) {
    updates.push(`due_date = $${updates.length + 1}`);
    values.push(toNullableDate(payload.due_date));
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'invoice_number')) {
    updates.push(`invoice_number = $${updates.length + 1}`);
    values.push(payload.invoice_number || null);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'notes')) {
    updates.push(`notes = $${updates.length + 1}`);
    values.push(payload.notes || null);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'status')) {
    const statusValue = String(payload.status || '').trim();
    if (!allowedStatuses.has(statusValue)) return next(new AppError(400, 'status inválido', 'PURCHASE_INVALID_STATUS'));
    updates.push(`status = $${updates.length + 1}`);
    values.push(statusValue);
  }

  if (!updates.length) return next(new AppError(400, 'Nada para actualizar', 'PURCHASE_NO_UPDATE_FIELDS'));

  try {
    values.push(req.params.id);
    const { rows } = await activePool(req).query(
      `UPDATE reagent_purchases
       SET ${updates.join(', ')}, updated_at = now()
       WHERE id = $${values.length}
       RETURNING *`,
      values
    );
    if (!rows[0]) return next(new AppError(404, 'Compra no encontrada', 'PURCHASE_NOT_FOUND'));
    res.json(rows[0]);
  } catch (e) {
    console.error('[PURCHASE_UPDATE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error actualizando compra', 'PURCHASE_UPDATE_FAIL'));
  }
});

router.delete('/purchases/:id', auth, requirePermission('finance', 'manage_purchases'), audit('delete', 'reagent_purchase', (req)=>req.params.id), async (req, res, next) => {
  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');

    const purchaseLookup = await client.query('SELECT * FROM reagent_purchases WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!purchaseLookup.rowCount) throw new AppError(404, 'Compra no encontrada', 'PURCHASE_NOT_FOUND');

    const paymentCount = await client.query('SELECT COUNT(*)::int AS count FROM supplier_payments WHERE purchase_id=$1', [req.params.id]);
    if (Number(paymentCount.rows[0]?.count || 0) > 0) {
      throw new AppError(409, 'No se puede eliminar una compra con pagos registrados', 'PURCHASE_HAS_PAYMENTS');
    }

    const itemsResult = await client.query(
      `SELECT id, reagent_id, lot_number, expiry_date, quantity
       FROM reagent_purchase_items
       WHERE purchase_id=$1
       ORDER BY id ASC`,
      [req.params.id]
    );

    for (const item of itemsResult.rows) {
      const lotLookup = await client.query(
        `SELECT id, quantity_available
         FROM reagent_lots
         WHERE reagent_id = $1
           AND lot_number = $2
           AND COALESCE(expiry_date, DATE '2099-12-31') = COALESCE($3::date, DATE '2099-12-31')
         LIMIT 1
         FOR UPDATE`,
        [item.reagent_id, item.lot_number, item.expiry_date]
      );
      if (!lotLookup.rowCount) {
        throw new AppError(409, `No existe lote para revertir item ${item.id}`, 'PURCHASE_REVERT_LOT_NOT_FOUND');
      }
      const lot = lotLookup.rows[0];
      const currentQty = Number(lot.quantity_available || 0);
      const itemQty = Number(item.quantity || 0);
      if (currentQty + 0.0001 < itemQty) {
        throw new AppError(409, `No hay stock suficiente en lote ${item.lot_number} para revertir compra`, 'PURCHASE_REVERT_INSUFFICIENT_STOCK');
      }

      await client.query(
        'UPDATE reagent_lots SET quantity_available=$1, updated_at=now() WHERE id=$2',
        [Math.max(currentQty - itemQty, 0), lot.id]
      );
    }

    await client.query(
      `DELETE FROM reagent_inventory_movements
       WHERE reference_type = 'purchase' AND reference_id = $1`,
      [req.params.id]
    );
    await client.query('DELETE FROM reagent_purchase_items WHERE purchase_id=$1', [req.params.id]);
    await client.query('DELETE FROM reagent_purchases WHERE id=$1', [req.params.id]);

    await client.query('COMMIT');
    res.status(204).send();
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[PURCHASE_DELETE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error eliminando compra', 'PURCHASE_DELETE_FAIL'));
  } finally {
    client.release();
  }
});

router.get('/supplier-payments', auth, requirePermission('finance', 'read'), async (req, res, next) => {
  try {
    const { from, to, supplier_id } = req.query;
    const where = [];
    const params = [];
    if (from) { params.push(from); where.push(`sp.payment_date >= $${params.length}`); }
    if (to) { params.push(to); where.push(`sp.payment_date <= $${params.length}`); }
    if (supplier_id) { params.push(supplier_id); where.push(`sp.supplier_id = $${params.length}`); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { rows } = await activePool(req).query(
      `SELECT sp.*, s.name AS supplier_name, rp.invoice_number
      FROM supplier_payments sp
      JOIN suppliers s ON s.id = sp.supplier_id
      LEFT JOIN reagent_purchases rp ON rp.id = sp.purchase_id
      ${whereSql}
      ORDER BY sp.payment_date DESC, sp.created_at DESC
      LIMIT 1000`,
      params
    );
    res.json(rows);
  } catch (e) {
    console.error('[SUPPLIER_PAYMENTS_LIST_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error listando pagos a proveedores', 'SUPPLIER_PAYMENTS_LIST_FAIL'));
  }
});

router.post('/supplier-payments', auth, requirePermission('finance', 'manage_purchases'), audit('create', 'supplier_payment', (req,r)=>r.locals?.createdId, (req)=>({ body: req.body })), async (req, res, next) => {
  const { purchase_id, supplier_id, amount, payment_date, method, notes, request_id } = req.body || {};
  const amountCheck = require('../services/financeLedger').money.safeParse(amount);
  const amountValue = amountCheck.success ? Number(amountCheck.data) : null;
  if (!amountValue) return next(new AppError(400, 'amount debe ser mayor que cero', 'SUPPLIER_PAYMENT_INVALID_AMOUNT'));
  if (!purchase_id && !supplier_id) return next(new AppError(400, 'purchase_id o supplier_id es requerido', 'SUPPLIER_PAYMENT_REQUIRED_REFERENCE'));

  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');
    if(request_id){
      require('zod').z.string().uuid().parse(request_id);
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[request_id]);
      const old=(await client.query('SELECT * FROM supplier_payments WHERE request_id=$1',[request_id])).rows[0];
      if(old){if(old.purchase_id!==(purchase_id||null)||Number(old.amount)!==amountValue||(supplier_id&&old.supplier_id!==supplier_id))throw new AppError(409,'La referencia ya corresponde a otro pago.','PAYMENT_KEY_CONFLICT');await client.query('COMMIT');return res.status(200).json(old);}
    }

    let resolvedSupplierId = supplier_id || null;
    let purchase = null;

    if (purchase_id) {
      const purchaseLookup = await client.query('SELECT * FROM reagent_purchases WHERE id=$1 FOR UPDATE', [purchase_id]);
      if (!purchaseLookup.rowCount) throw new AppError(404, 'Compra no encontrada', 'PURCHASE_NOT_FOUND');
      purchase = purchaseLookup.rows[0];
      if (supplier_id && supplier_id !== purchase.supplier_id) throw new AppError(400,'La compra pertenece a otro proveedor.','SUPPLIER_MISMATCH');
      if (purchase.status === 'cancelled') throw new AppError(409,'No se puede pagar una compra cancelada.','PURCHASE_CANCELLED');
      const canPay=(await client.query('SELECT $1::numeric-COALESCE(sum(amount),0)>=$2::numeric AS allowed FROM supplier_payments WHERE purchase_id=$3',[purchase.total_amount,amountValue,purchase.id])).rows[0].allowed;
      if(!canPay)throw new AppError(409,'El pago supera el saldo de la compra.','SUPPLIER_OVERPAYMENT');
      resolvedSupplierId = resolvedSupplierId || purchase.supplier_id;
    }

    if (!resolvedSupplierId) throw new AppError(400, 'supplier_id no resuelto', 'SUPPLIER_PAYMENT_REQUIRED_SUPPLIER');

    const paymentTime=payment_date?(await require('../services/financeLedger').range(client,{from:payment_date})).start:new Date();
    const paymentInsert = await client.query(
      `INSERT INTO supplier_payments(supplier_id, purchase_id, amount, payment_date, method, notes, created_by, request_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        resolvedSupplierId,
        purchase_id || null,
        amountValue,
        paymentTime,
        method || null,
        notes || null,
        req.user?.id || null, request_id || null
      ]
    );

    if (purchase) {
      const paidAmount = await computePurchasePaymentTotals(client, purchase.id);
      const status = resolvePurchaseStatus(purchase.status, Number(purchase.total_amount || 0), paidAmount);
      await client.query('UPDATE reagent_purchases SET status=$1, updated_at=now() WHERE id=$2', [status, purchase.id]);
    }

    await client.query('COMMIT');
    res.locals.createdId = paymentInsert.rows[0].id;
    res.status(201).json(paymentInsert.rows[0]);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[SUPPLIER_PAYMENT_CREATE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error registrando pago a proveedor', 'SUPPLIER_PAYMENT_CREATE_FAIL'));
  } finally {
    client.release();
  }
});

router.post('/inventory/movements', auth, requirePermission('finance', 'manage_inventory'), audit('create', 'reagent_inventory_movement', (req,r)=>r.locals?.createdId, (req)=>({ body: req.body })), async (req, res, next) => {
  const { reagent_id, lot_id, movement_type, quantity, unit_cost, movement_date, notes } = req.body || {};
  const quantityValue = asPositiveNumber(quantity);
  if (!movement_type || !['out', 'adjustment', 'waste', 'return'].includes(String(movement_type))) {
    return next(new AppError(400, 'movement_type inválido', 'INVENTORY_INVALID_MOVEMENT_TYPE'));
  }
  if (!quantityValue) return next(new AppError(400, 'quantity debe ser mayor que cero', 'INVENTORY_INVALID_QUANTITY'));
  if (!lot_id) return next(new AppError(400, 'lot_id es requerido', 'INVENTORY_REQUIRED_LOT'));

  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');
    const lotLookup = await client.query(
      'SELECT id, reagent_id, quantity_available FROM reagent_lots WHERE id=$1 FOR UPDATE',
      [lot_id]
    );
    if (!lotLookup.rowCount) throw new AppError(404, 'Lote no encontrado', 'LOT_NOT_FOUND');
    const lot = lotLookup.rows[0];
    if(reagent_id && reagent_id!==lot.reagent_id)throw new AppError(400,'El lote pertenece a otro reactivo.','LOT_REAGENT_MISMATCH');
    const resolvedReagentId = lot.reagent_id;

    let delta = quantityValue;
    if (movement_type === 'out' || movement_type === 'waste') delta = -quantityValue;

    const currentQty = Number(lot.quantity_available || 0);
    const nextQty = currentQty + delta;
    if (nextQty < -0.0001) throw new AppError(400, 'Inventario insuficiente en lote', 'LOT_INSUFFICIENT_STOCK');

    await client.query('UPDATE reagent_lots SET quantity_available=$1 WHERE id=$2', [Math.max(nextQty, 0), lot_id]);

    const movementInsert = await client.query(
      `INSERT INTO reagent_inventory_movements(reagent_id, lot_id, movement_type, quantity, unit_cost, movement_date, reference_type, notes, created_by)
       VALUES($1,$2,$3,$4,$5,$6,'manual',$7,$8)
       RETURNING *`,
      [
        resolvedReagentId,
        lot_id,
        movement_type,
        quantityValue,
        Number.isFinite(Number(unit_cost)) ? Number(unit_cost) : null,
        movement_date || new Date().toISOString(),
        notes || null,
        req.user?.id || null
      ]
    );

    await client.query('COMMIT');
    res.locals.createdId = movementInsert.rows[0].id;
    res.status(201).json(movementInsert.rows[0]);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[INVENTORY_MOVEMENT_CREATE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error registrando movimiento de inventario', 'INVENTORY_MOVEMENT_CREATE_FAIL'));
  } finally {
    client.release();
  }
});

router.put('/inventory/movements/:id', auth, requirePermission('finance', 'manage_inventory'), audit('update', 'reagent_inventory_movement', (req)=>req.params.id, (req)=>({ body: req.body })), async (req, res, next) => {
  const allowedTypes = new Set(['out', 'adjustment', 'waste', 'return']);
  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');

    const movementLookup = await client.query(
      `SELECT *
       FROM reagent_inventory_movements
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (!movementLookup.rowCount) throw new AppError(404, 'Movimiento no encontrado', 'INVENTORY_MOVEMENT_NOT_FOUND');
    const movement = movementLookup.rows[0];
    if (movement.reference_type && movement.reference_type !== 'manual') {
      throw new AppError(409, 'Solo se pueden editar movimientos manuales', 'INVENTORY_MOVEMENT_NOT_EDITABLE');
    }

    const payload = req.body || {};
    const nextLotId = payload.lot_id || movement.lot_id;
    const nextMovementType = payload.movement_type || movement.movement_type;
    const nextQuantity = Object.prototype.hasOwnProperty.call(payload, 'quantity')
      ? asPositiveNumber(payload.quantity)
      : Number(movement.quantity || 0);

    if (!nextLotId) throw new AppError(400, 'lot_id es requerido', 'INVENTORY_REQUIRED_LOT');
    if (!allowedTypes.has(String(nextMovementType))) {
      throw new AppError(400, 'movement_type inválido', 'INVENTORY_INVALID_MOVEMENT_TYPE');
    }
    if (!nextQuantity) throw new AppError(400, 'quantity debe ser mayor que cero', 'INVENTORY_INVALID_QUANTITY');

    const lotIdsToLock = movement.lot_id === nextLotId ? [nextLotId] : [movement.lot_id, nextLotId];
    const lotsLookup = await client.query(
      'SELECT id, reagent_id, quantity_available FROM reagent_lots WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [lotIdsToLock]
    );
    const lotsMap = new Map(lotsLookup.rows.map((row) => [row.id, row]));
    const oldLot = lotsMap.get(movement.lot_id);
    const newLot = lotsMap.get(nextLotId);
    if (!oldLot || !newLot) throw new AppError(404, 'Lote no encontrado', 'LOT_NOT_FOUND');

    const oldSigned = getMovementSignedDelta(movement.movement_type, movement.quantity);
    const newSigned = getMovementSignedDelta(nextMovementType, nextQuantity);

    if (movement.lot_id === nextLotId) {
      const currentQty = Number(oldLot.quantity_available || 0);
      const nextQty = currentQty - oldSigned + newSigned;
      if (nextQty < -0.0001) throw new AppError(400, 'Inventario insuficiente en lote', 'LOT_INSUFFICIENT_STOCK');
      await client.query('UPDATE reagent_lots SET quantity_available=$1, updated_at=now() WHERE id=$2', [Math.max(nextQty, 0), oldLot.id]);
    } else {
      const oldCurrent = Number(oldLot.quantity_available || 0);
      const newCurrent = Number(newLot.quantity_available || 0);
      const oldNext = oldCurrent - oldSigned;
      const newNext = newCurrent + newSigned;
      if (oldNext < -0.0001 || newNext < -0.0001) throw new AppError(400, 'Inventario insuficiente en lote', 'LOT_INSUFFICIENT_STOCK');
      await client.query('UPDATE reagent_lots SET quantity_available=$1, updated_at=now() WHERE id=$2', [Math.max(oldNext, 0), oldLot.id]);
      await client.query('UPDATE reagent_lots SET quantity_available=$1, updated_at=now() WHERE id=$2', [Math.max(newNext, 0), newLot.id]);
    }

    const movementUpdate = await client.query(
      `UPDATE reagent_inventory_movements
       SET
         reagent_id = $1,
         lot_id = $2,
         movement_type = $3,
         quantity = $4,
         unit_cost = $5,
         movement_date = $6,
         notes = $7,
         updated_at = now()
       WHERE id = $8
       RETURNING *`,
      [
        newLot.reagent_id,
        nextLotId,
        nextMovementType,
        nextQuantity,
        Object.prototype.hasOwnProperty.call(payload, 'unit_cost')
          ? (Number.isFinite(Number(payload.unit_cost)) ? Number(payload.unit_cost) : null)
          : movement.unit_cost,
        payload.movement_date || movement.movement_date,
        Object.prototype.hasOwnProperty.call(payload, 'notes') ? (payload.notes || null) : movement.notes,
        movement.id
      ]
    );

    await client.query('COMMIT');
    res.json(movementUpdate.rows[0]);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[INVENTORY_MOVEMENT_UPDATE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error actualizando movimiento de inventario', 'INVENTORY_MOVEMENT_UPDATE_FAIL'));
  } finally {
    client.release();
  }
});

router.delete('/inventory/movements/:id', auth, requirePermission('finance', 'manage_inventory'), audit('delete', 'reagent_inventory_movement', (req)=>req.params.id), async (req, res, next) => {
  const poolRef = activePool(req);
  const client = await poolRef.connect();
  try {
    await client.query('BEGIN');

    const movementLookup = await client.query(
      `SELECT *
       FROM reagent_inventory_movements
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (!movementLookup.rowCount) throw new AppError(404, 'Movimiento no encontrado', 'INVENTORY_MOVEMENT_NOT_FOUND');
    const movement = movementLookup.rows[0];
    if (movement.reference_type && movement.reference_type !== 'manual') {
      throw new AppError(409, 'Solo se pueden eliminar movimientos manuales', 'INVENTORY_MOVEMENT_NOT_DELETABLE');
    }

    const lotLookup = await client.query(
      'SELECT id, quantity_available FROM reagent_lots WHERE id=$1 FOR UPDATE',
      [movement.lot_id]
    );
    if (!lotLookup.rowCount) throw new AppError(404, 'Lote no encontrado', 'LOT_NOT_FOUND');
    const lot = lotLookup.rows[0];

    const signed = getMovementSignedDelta(movement.movement_type, movement.quantity);
    const currentQty = Number(lot.quantity_available || 0);
    const nextQty = currentQty - signed;
    if (nextQty < -0.0001) throw new AppError(400, 'Inventario insuficiente para revertir eliminación', 'LOT_INSUFFICIENT_STOCK');

    await client.query('UPDATE reagent_lots SET quantity_available=$1, updated_at=now() WHERE id=$2', [Math.max(nextQty, 0), lot.id]);
    await client.query('DELETE FROM reagent_inventory_movements WHERE id=$1', [movement.id]);

    await client.query('COMMIT');
    res.status(204).send();
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) return next(e);
    console.error('[INVENTORY_MOVEMENT_DELETE_FAIL]', { code: e.code, message: e.message });
    next(new AppError(500, 'Error eliminando movimiento de inventario', 'INVENTORY_MOVEMENT_DELETE_FAIL'));
  } finally {
    client.release();
  }
});

// Income report endpoint (aggregated)
router.get('/income-report', auth, requirePermission('finance','read'), async (req,res,next)=>{
  const attempt = async (retry=false)=>{
    const { from, to, status } = req.query;
    if (!from || !to) return next(new AppError(400,'from y to requeridos','INCOME_RANGE_REQUIRED'));
    const cols = await ensureFinanceWorkOrderCols(req, retry);
    const tables = await ensureFinanceTables(req, retry);
    const dateColumn = cols.has('order_date') ? 'order_date' : (cols.has('created_at') ? 'created_at' : 'created_at');
    const hasStatus = cols.has('status');
    const selectParts = ['wo.id'];
    if (cols.has('folio')) selectParts.push('wo.folio');
    selectParts.push(`wo.${dateColumn} AS order_date`);
    if (cols.has('total_price')) selectParts.push('wo.total_price');
    if (cols.has('selected_items')) selectParts.push('wo.selected_items');
  if (cols.has('institution_reference')) selectParts.push('wo.institution_reference');
    // Normalizar id de institución / referente (referring_entity_id vs referrer_id)
    if (cols.has('referring_entity_id') || cols.has('referrer_id')) {
      if (cols.has('referring_entity_id') && cols.has('referrer_id')) {
        selectParts.push('COALESCE(wo.referring_entity_id, wo.referrer_id) AS referring_entity_id');
      } else if (cols.has('referring_entity_id')) {
        selectParts.push('wo.referring_entity_id');
      } else {
        selectParts.push('wo.referrer_id AS referring_entity_id');
      }
    }
    if (cols.has('patient_id')) selectParts.push('wo.patient_id');
    // Decidir tabla de referrers
    let refJoin = '';
    if (tables.has('referrers')) {
      if (cols.has('referring_entity_id')) refJoin = 'LEFT JOIN referrers r ON r.id = wo.referring_entity_id';
      else if (cols.has('referrer_id')) refJoin = 'LEFT JOIN referrers r ON r.id = wo.referrer_id';
      else refJoin = '/* referrers table present but no FK column detected */';
    } else if (tables.has('referring_entities')) {
      if (cols.has('referring_entity_id')) refJoin = 'LEFT JOIN referring_entities r ON r.id = wo.referring_entity_id';
      else if (cols.has('referrer_id')) refJoin = 'LEFT JOIN referring_entities r ON r.id = wo.referrer_id';
      else refJoin = '/* referring_entities table present but no FK column detected */';
  } else refJoin = '/* no referrers table present */';
    const validStatuses = (status ? status.split(',') : ['Reportada','Concluida']).filter(Boolean);
    const params=[from,to];
    let where = `wo.${dateColumn} BETWEEN $1 AND $2`;
    if (hasStatus && validStatuses.length){
      params.push(validStatuses);
      where += ` AND wo.status = ANY($${params.length}::text[])`;
    }
    const hasRefTable = /JOIN\s+(referrers|referring_entities)\s+r/i.test(refJoin);
    const finalSelect = [ ...selectParts, 'p.full_name AS patient_name', hasRefTable ? 'r.name AS referrer_name' : 'NULL::text AS referrer_name' ].join(', ');
    const q = `SELECT ${finalSelect}
      FROM work_orders wo
      LEFT JOIN patients p ON p.id = wo.patient_id
      ${refJoin}
      WHERE ${where}`;
    const { rows } = await activePool(req).query(q, params);
    // Si no se pudo filtrar por status en SQL (columna faltante) filtrar en memoria si existe en rows
    if(!hasStatus && validStatuses.length){
      return rows.filter(r=> validStatuses.includes(r.status));
    }
    return rows;
  };
  try {
    const rows = await attempt(false);
    return res.json(rows);
  } catch(e){
    if(e.code === '42703' || e.code === '42P01' || /does not exist/i.test(e.message||'')){
      try {
        const rows = await attempt(true);
        return res.json(rows);
      } catch(e2){ console.error('[INCOME_REPORT_FAIL_RETRY]', { code: e2.code, message: e2.message }); return next(new AppError(500,'Error generando income report','INCOME_REPORT_FAIL')); }
    }
    console.error('[INCOME_REPORT_FAIL]', { code: e.code, message: e.message }); return next(new AppError(500,'Error generando income report','INCOME_REPORT_FAIL'));
  }
});

module.exports = router;