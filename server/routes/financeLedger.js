const express = require('express');
const {
  z
} = require('zod');
const auth = require('../middleware/auth');
const {
  requirePermission
} = require('../middleware/permissions');
const {
  ap,
  wrap
} = require('../services/adminHttp');
const ledger = require('../services/financeLedger');
const {
  AppError
} = require('../utils/errors');
const router = express.Router();
router.use(auth);
router.get('/access', wrap(async (req, res) => {
  const result = {};
  for (const action of ['read', 'create_payment', 'create_expense', 'update_expense', 'delete_expense', 'manage_suppliers', 'manage_reagents', 'manage_purchases', 'manage_inventory']) result[action] = await new Promise((resolve, reject) => requirePermission('finance', action)(req, res, e => !e ? resolve(true) : e.status === 403 ? resolve(false) : reject(e)));
  result.settings = await new Promise((resolve, reject) => requirePermission('settings', 'update')(req, res, e => !e ? resolve(true) : e.status === 403 ? resolve(false) : reject(e)));
  res.json(result);
}));
router.get('/receivables', requirePermission('finance', 'read'), wrap(async (req, res) => res.json(await ledger.listReceivables(ap(req), req.query))));
router.get('/cash-flow', requirePermission('finance', 'read'), wrap(async (req, res) => res.json(await ledger.cashFlow(ap(req), req.query))));
router.get('/overview', requirePermission('finance', 'read'), wrap(async (req, res) => {
  const [cash, ar] = await Promise.all([ledger.cashFlow(ap(req), req.query), ledger.listReceivables(ap(req), {
    page: '1',
    status: 'pending'
  })]);
  res.json({
    cash: cash.summary,
    receivables: ar.summary,
    timezone: cash.timezone
  });
}));
router.post('/payments', requirePermission('finance', 'create_payment'), wrap(async (req, res) => res.status(201).json(await ledger.payment(ap(req), req))));
router.get('/expenses', requirePermission('finance', 'read'), wrap(async (req, res) => {
  const values = [];
  const filters = [req.query.includeVoided === '1' ? 'true' : 'voided_at IS NULL'];
  for (const key of ['from', 'to']) if (req.query[key]) {
    values.push(ledger.date.parse(req.query[key].slice(0, 10)));
    filters.push(`expense_date ${key === 'from' ? '>=' : '<='} $${values.length}::date`);
  }
  if (req.query.category && req.query.category !== 'all') {
    values.push(String(req.query.category));
    filters.push(`category=$${values.length}`);
  }
  const {
    rows
  } = await ap(req).query(`SELECT *,COALESCE(concept,to_jsonb(expenses)->>'description') AS description FROM expenses WHERE ${filters.join(' AND ')} ORDER BY expense_date DESC,id`, values);
  res.json(rows);
}));
router.post('/expenses', requirePermission('finance', 'create_expense'), wrap(async (req, res) => res.status(201).json(await ledger.expense(ap(req), req))));
router.put('/expenses/:id', requirePermission('finance', 'update_expense'), wrap(async (req, res) => res.json(await ledger.expense(ap(req), req, z.string().uuid().parse(req.params.id)))));
router.post('/expenses/:id/void', requirePermission('finance', 'delete_expense'), wrap(async (req, res) => res.json(await ledger.voidExpense(ap(req), req))));
router.delete('/expenses/:id', requirePermission('finance', 'delete_expense'), (_req, _res, next) => next(new AppError(405, 'Anula el gasto indicando el motivo para conservar su historial.', 'EXPENSE_VOID_REQUIRED')));
module.exports = router;
