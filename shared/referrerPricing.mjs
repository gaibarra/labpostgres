// One pricing rule for studies and packages. Missing prices are never free prices.
export const isParticular = referrer => referrer?.name?.trim().toLowerCase() === 'particular';
export function numericPrice(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}
export function ownPrice(list, type, id) {
  const entries = list?.[type === 'study' ? 'studies' : 'packages'];
  const entry = Array.isArray(entries) ? entries.find(item => item.itemId === id) : null;
  return numericPrice(entry?.price);
}
export function resolveReferrerPrice(referrer, particular, type, id) {
  const own = ownPrice(referrer?.listaprecios, type, id);
  const base = ownPrice(particular?.listaprecios, type, id);
  return {
    ownPrice: own, particularPrice: base,
    price: own ?? base,
    source: own !== null ? (isParticular(referrer) ? 'particular' : 'own') : base !== null ? 'particular' : 'missing',
  };
}
export const priceSourceLabel = { own: 'Propia', particular: 'Particular', missing: 'Sin tarifa' };
export const formatPrice = value => value === null || value === undefined ? 'Sin tarifa' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(value);
