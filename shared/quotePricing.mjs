// Shared by the API and editor. Money is rounded in cents, once per unit/line.
export const quoteStatuses = ['Borrador', 'Emitida', 'Enviada', 'Aceptada', 'Rechazada', 'Cancelada', 'Expirada'];
export const customerTypes = ['Institución pública', 'Institución privada', 'Profesional independiente', 'Empresa', 'Particular'];
export function cents(value) {
  if (value === '' || value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) < 0) throw new Error('Indica un importe válido, mayor o igual a cero.');
  const result = Math.round((Number(value) + Number.EPSILON) * 100);
  if (result > 9999999999) throw new Error('El importe supera el límite permitido.');
  return result;
}
function discount(base, mode, value) {
  if (mode === 'percent') {
    if (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100) throw new Error('El descuento debe estar entre 0 y 100%.');
    return Math.round(base * Number(value) / 100);
  }
  const amount = cents(value ?? 0);
  if (amount > base) throw new Error('El descuento no puede superar el importe.');
  return amount;
}
export function calculateQuote(input) {
  const mode = input.mode || 'services';
  if (!['services', 'tariff'].includes(mode)) throw new Error('Modalidad de cotización inválida.');
  const seen = new Set();
  const items = (input.items || []).map((item, position) => {
    const key = `${item.item_type}:${item.item_id}`;
    if (seen.has(key)) throw new Error('Agrupa las cantidades del mismo concepto en una sola partida.');
    seen.add(key);
    const base = cents(item.base_price);
    const discountMode = item.discount_mode || 'price';
    if (!['price', 'amount', 'percent'].includes(discountMode)) throw new Error('Tipo de descuento inválido.');
    const value = item.discount_value ?? (discountMode === 'price' ? item.final_price ?? item.base_price : 0);
    const final = discountMode === 'price' ? cents(value) : base - discount(base, discountMode, value);
    const quantity = item.quantity === null || item.quantity === '' ? null : Number(item.quantity ?? 1);
    if ((mode === 'services' && quantity === null) || (quantity !== null && (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000000))) throw new Error('La cantidad debe ser un entero entre 1 y 1,000,000.');
    const line = quantity === null ? null : final * quantity;
    if (line > 999999999999) throw new Error('El importe de la partida supera el límite permitido.');
    return {...item, position: position + 1, quantity, base_price: base / 100, discount_mode: discountMode, discount_value: Number(value), final_price: final / 100, discount_amount: Math.max(0, base-final) / 100, discount_percent: base ? Math.round(Math.max(0, base-final) / base * 10000) / 100 : 0, line_total: line === null ? null : line / 100};
  });
  const complete = items.every(i => i.quantity !== null);
  const subtotal = items.reduce((sum, i) => sum + (i.line_total === null ? 0 : Math.round(i.line_total*100)), 0);
  if (subtotal > 999999999999) throw new Error('El total supera el límite permitido.');
  const discountMode = input.discount_mode || 'amount';
  if (!['amount', 'percent'].includes(discountMode)) throw new Error('Tipo de descuento global inválido.');
  const value = input.discount_value ?? input.descuento ?? 0;
  if (mode === 'tariff' && Number(value) !== 0) throw new Error('En un tarifario negocia el precio de cada concepto; no hay descuento global.');
  const amount = discount(subtotal, discountMode, value);
  return {items, subtotal: subtotal/100, descuento: amount/100, descuento_percent: subtotal ? Math.round(amount/subtotal*10000)/100 : 0, total_price:(subtotal-amount)/100, has_estimate: complete && items.length > 0, discount_mode: discountMode, discount_value:Number(value)};
}
export function effectiveQuoteStatus(quote, now = Date.now()) {
  return ['Emitida', 'Enviada'].includes(quote.status) && quote.expires_at && new Date(quote.expires_at).getTime() < now ? 'Expirada' : quote.status;
}
