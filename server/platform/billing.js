const {
  transaction,
  audit,
  enqueue,
  fail
} = require('./db');
const {
  anniversary
} = require('./calendar');
async function lockContract(c, id) {
  const r = (await c.query('SELECT c.*,t.slug FROM platform_contracts c JOIN tenants t ON t.id=c.tenant_id WHERE tenant_id=$1 FOR UPDATE OF c', [id])).rows[0];
  if (!r) throw fail(404, 'Laboratorio no encontrado.', 'CONTRACT_NOT_FOUND');
  return r;
}
function chargeable(s) {
  return ['trial', 'active'].includes(s.state);
}
async function issueDue(c, s, now = new Date()) {
  if (!chargeable(s) || !s.anchor_at) return;
  let n = s.next_cycle,
    price = s.price_cents;
  let iterations = 0;
  while (anniversary(s.anchor_at, n, s.timezone) <= now && iterations++ < 120) {
    if (s.next_price_cents !== null) {
      price = s.next_price_cents;
      s.next_price_cents = null;
    }
    const start = anniversary(s.anchor_at, n, s.timezone),
      end = anniversary(s.anchor_at, n + 1, s.timezone);
    await c.query("INSERT INTO platform_invoices(tenant_id,period_start,period_end,amount_cents,status) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [s.tenant_id, start, end, price, price === 0 ? 'paid' : 'open']);
    n++;
  }
  await c.query("UPDATE platform_contracts SET next_cycle=$2,price_cents=$3,next_price_cents=$4,state=CASE WHEN trial_ends_at<=$5 THEN 'active' ELSE state END,updated_at=now() WHERE tenant_id=$1", [s.tenant_id, n, price, s.next_price_cents, now]);
  if (price !== s.price_cents && s.provider_id) await enqueue(c, 'provider_update', `price:${s.tenant_id}:${n}`, {
    tenant_id: s.tenant_id
  });
}
async function activate(pool, id, owner, now = new Date()) {
  return transaction(pool, async c => {
    const s = await lockContract(c, id);
    if (!['unmanaged', 'preparation'].includes(s.state)) throw fail(409, 'Este laboratorio ya tiene un acuerdo comercial.', 'ALREADY_ACTIVATED');
    if (s.slug.toLowerCase() === 'hematos') throw fail(409, 'Hematos está exento permanentemente.', 'TENANT_EXEMPT');
    const end = anniversary(now, 3, s.timezone);
    await c.query("UPDATE platform_contracts SET state='trial',access_mode='full',activated_at=$2,anchor_at=$2,trial_ends_at=$3,next_cycle=3,updated_at=now() WHERE tenant_id=$1", [id, now, end]);
    await audit(c, owner, 'contract.activate', id, {
      trial_ends_at: end,
      price_cents: s.price_cents
    });
    await c.query("UPDATE platform_prospects SET stage='onboarding',updated_at=now() WHERE tenant_id=$1", [id]);
    return {
      trial_ends_at: end
    };
  });
}
async function suspend(pool, id, owner, reason, now = new Date()) {
  return transaction(pool, async c => {
    const s = await lockContract(c, id);
    if (s.state === 'exempt' || s.slug.toLowerCase() === 'hematos') throw fail(409, 'Hematos está exento permanentemente.', 'TENANT_EXEMPT');
    if (!chargeable(s)) throw fail(409, 'El laboratorio no tiene un contrato activo.', 'CONTRACT_STATE');
    await issueDue(c, s, now);
    await c.query("UPDATE platform_contracts SET state='suspended',access_mode='read_only',suspended_at=$2,suspension_reason=$3,provider_sync=$4,updated_at=now() WHERE tenant_id=$1", [id, now, reason, s.provider_id ? 'pause_pending' : 'none']);
    if (s.provider_id) await enqueue(c, 'provider_update', `pause:${id}:${now.toISOString()}`, {
      tenant_id: id
    });
    await audit(c, owner, 'contract.suspend', id, {
      reason
    });
    return {
      provider_pause_pending: !!s.provider_id
    };
  });
}
async function reactivate(pool, id, owner, now = new Date()) {
  return transaction(pool, async c => {
    const s = await lockContract(c, id);
    if (s.state !== 'suspended') throw fail(409, 'El laboratorio no está suspendido.', 'CONTRACT_STATE');
    if (s.provider_sync === 'pause_pending') throw fail(409, 'Primero debe confirmarse la pausa en Mercado Pago.', 'PROVIDER_PAUSE_PENDING');
    const debt = (await c.query('SELECT count(*)::int AS n FROM platform_invoices WHERE tenant_id=$1 AND paid_cents<amount_cents', [id])).rows[0].n;
    if (debt) throw fail(409, 'Regulariza los períodos pendientes antes de reactivar.', 'DEBT_PENDING');
    const paid = (await c.query("SELECT period_end FROM platform_invoices WHERE tenant_id=$1 AND status='paid' AND period_end>$2 ORDER BY period_end DESC LIMIT 1", [id, now])).rows[0];
    const anchor = paid ? paid.period_end : now;
    // The remaining trial survives a temporary pause, but is never extended.
    const stillTrial = s.trial_ends_at && new Date(s.trial_ends_at) > now;
    await c.query("UPDATE platform_contracts SET state=$2,access_mode='full',anchor_at=$3,next_cycle=$4,suspended_at=NULL,suspension_reason=NULL,provider_sync=$5,updated_at=now() WHERE tenant_id=$1", [id, stillTrial ? 'trial' : 'active', stillTrial ? s.anchor_at : anchor, stillTrial ? 3 : 0, s.provider_id ? 'resume_pending' : 'none']);
    if (!stillTrial && !paid) await issueDue(c, {
      ...s,
      state: 'active',
      anchor_at: anchor,
      next_cycle: 0
    }, now);
    if (s.provider_id) await enqueue(c, 'provider_update', `resume:${id}:${now.toISOString()}`, {
      tenant_id: id
    });
    await audit(c, owner, 'contract.reactivate', id);
  });
}
async function setPrice(pool, id, price, owner) {
  return transaction(pool, async c => {
    const s = await lockContract(c, id);
    if (s.state === 'exempt') throw fail(409, 'Laboratorio exento.', 'TENANT_EXEMPT');
    await issueDue(c, s);
    if (['unmanaged', 'preparation'].includes(s.state)) await c.query('UPDATE platform_contracts SET price_cents=$2 WHERE tenant_id=$1', [id, price]);else {
      await c.query('UPDATE platform_contracts SET next_price_cents=$2 WHERE tenant_id=$1', [id, price]);
      if (s.provider_id) {
        const processing = (await c.query("SELECT 1 FROM platform_invoices WHERE tenant_id=$1 AND paid_cents<amount_cents AND period_end>now()", [id])).rowCount;
        if (processing) throw fail(409, 'Primero concilia el cobro del período actual para cambiar la siguiente mensualidad.', 'PRICE_PAYMENT_PENDING');
        await c.query("UPDATE platform_contracts SET provider_sync='price_pending' WHERE tenant_id=$1", [id]);
        await enqueue(c, 'provider_update', `price-change:${id}:${require('crypto').randomUUID()}`, {
          tenant_id: id
        });
      }
    }
    await audit(c, owner, 'contract.price', id, {
      price_cents: price,
      effective: 'next_unissued_period'
    });
  });
}
async function tick(pool, now = new Date()) {
  const ids = (await pool.query("SELECT tenant_id FROM platform_contracts WHERE state IN ('trial','active')")).rows;
  for (const {
    tenant_id: id
  } of ids) await transaction(pool, async c => {
    const s = await lockContract(c, id);
    await issueDue(c, s, now);
    const days = Math.ceil((new Date(s.trial_ends_at) - now) / 86400000);
    for (const threshold of [15, 7, 1]) if (s.state === 'trial' && days <= threshold && days >= 0) await alert(c, id, `trial_${threshold}`, `trial:${id}:${threshold}`, `El período gratuito termina en ${days} día(s).`);
    const owed = (await c.query('SELECT count(*)::int AS n FROM platform_invoices WHERE tenant_id=$1 AND paid_cents<amount_cents', [id])).rows[0].n;
    if (owed) await alert(c, id, 'overdue', `debt:${id}:${now.toISOString().slice(0, 10)}`, `${owed} período(s) pendiente(s). La suspensión requiere decisión del propietario.`);
  });
}
async function alert(c, id, kind, key, message) {
  await c.query('INSERT INTO platform_alerts(tenant_id,kind,dedupe_key,message) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [id, kind, key, message]);
}
module.exports = {
  lockContract,
  issueDue,
  activate,
  suspend,
  reactivate,
  setPrice,
  tick,
  alert
};
