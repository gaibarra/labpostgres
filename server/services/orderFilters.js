const { AppError } = require('../utils/errors');
const { OPEN_STATUSES } = require('./dashboard');

function appendOrderFilters(query, params, filters) {
  const statuses = [...OPEN_STATUSES, 'Entregada', 'Cancelada', 'Sin estado'];
  if (query.status) {
    if (!statuses.includes(query.status)) throw new AppError(400, 'Estado inválido', 'INVALID_STATUS');
    if (query.status === 'Sin estado') filters.push('wo.status IS NULL');
    else { params.push(query.status); filters.push(`wo.status = $${params.length}`); }
  }
  for (const [field, comparison] of [['from', '>='], ['until', '<']]) {
    if (query[field]) {
      if (typeof query[field] !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(query[field]) || !Number.isFinite(Date.parse(query[field]))) {
        throw new AppError(400, 'Fecha de filtro inválida', 'INVALID_DATE');
      }
      params.push(new Date(query[field]).toISOString()); filters.push(`wo.order_date ${comparison} $${params.length}`);
    }
  }
  if (query.from && query.until && Date.parse(query.from) >= Date.parse(query.until)) throw new AppError(400, 'Intervalo inválido', 'INVALID_DATE_RANGE');
  if (query.attention === '1') { params.push(OPEN_STATUSES); filters.push(`wo.status = ANY($${params.length}::text[])`); }
}
module.exports = { appendOrderFilters };
