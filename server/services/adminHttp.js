const {
  z
} = require('zod');
const {
  AppError
} = require('../utils/errors');
const ap = req => req.tenantPool || require('../db').pool;
const wrap = fn => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof z.ZodError) return next(new AppError(400, e.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '), 'ADMIN_INVALID'));
    if (e.code === '23505') return next(new AppError(409, 'Ya existe un registro con esos datos.', 'ADMIN_DUPLICATE'));
    next(e);
  }
};
const pagination = query => ({
  page: Math.max(1, parseInt(query.page) || 1),
  size: Math.min(100, Math.max(1, parseInt(query.pageSize) || 25))
});
module.exports = {
  ap,
  wrap,
  pagination
};
