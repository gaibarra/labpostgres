const cents = value => Math.round((Number(value) || 0) * 100);
export function buildBillingData(input) {
  const groupedData = {};
  let total = 0;
  const orders = input.map(order => {
    const saved = cents(order.total_price);
    let items = order.selected_items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    const lines = (Array.isArray(items) ? items : []).map(item => {
      const quantity = Number(item.quantity ?? item.cantidad ?? 1);
      const amount = item.line_total !== undefined ? cents(item.line_total) : cents(Number(item.precio ?? item.price ?? item.final_price ?? 0) * quantity);
      return {
        nombre: `${item.nombre || item.name || item.item_name || 'Servicio'}${quantity !== 1 ? ` × ${quantity}` : ''}`,
        precio: amount / 100
      };
    });
    if (!lines.length) lines.push({
      nombre: 'Servicios registrados en la orden',
      precio: saved / 100
    });
    const adjustment = saved - lines.reduce((sum, line) => sum + cents(line.precio), 0);
    if (adjustment) lines.push({
      nombre: adjustment < 0 ? 'Descuento / ajuste de la orden' : 'Ajuste del total registrado',
      precio: adjustment / 100
    });
    const normalized = {
      ...order,
      selected_items: lines,
      total_price: saved / 100
    };
    const key = order.patient_id || `order:${order.id}`;
    if (!groupedData[key]) groupedData[key] = {
      name: order.patient_name || order.patient?.full_name || 'Paciente sin identificar',
      orders: [],
      subtotal: 0
    };
    groupedData[key].orders.push(normalized);
    groupedData[key].subtotal = (cents(groupedData[key].subtotal) + saved) / 100;
    total += saved;
    return normalized;
  });
  return {
    orders,
    groupedData,
    grandTotal: total / 100
  };
}
