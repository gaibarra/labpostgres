const crypto = require('node:crypto');
const {
  fail,
  transaction,
  enqueue
} = require('./db');
const {
  constant
} = require('./security');
const {
  cents,
  anniversary
} = require('./calendar');
const {
  lockContract,
  issueDue,
  alert
} = require('./billing');
function configuration() {
  return {
    token: process.env.LABG40_MP_ACCESS_TOKEN,
    secret: process.env.LABG40_MP_WEBHOOK_SECRET,
    collector: process.env.LABG40_MP_COLLECTOR_ID,
    live: process.env.LABG40_MP_LIVE === '1',
    enabled: process.env.PLATFORM_BILLING_ENABLED === '1',
    base: process.env.PLATFORM_PUBLIC_URL || 'https://labg40.com'
  };
}
function readiness() {
  const c = configuration();
  return {
    enabled: c.enabled,
    credentials: !!c.token,
    signature: !!c.secret,
    collector: !!c.collector,
    environment: c.live ? 'production' : 'sandbox'
  };
}
async function api(path, method = 'GET', body, key) {
  const c = configuration();
  if (!c.token || !c.collector) throw fail(503, 'Mercado Pago aún no está configurado.', 'MP_NOT_CONFIGURED');
  if (method !== 'GET' && !c.enabled) throw fail(503, 'Los cobros están deshabilitados hasta verificar la integración.', 'BILLING_DISABLED');
  let response;
  try {
    response = await fetch(`https://api.mercadopago.com${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${c.token}`,
        'Content-Type': 'application/json',
        ...(key ? {
          'X-Idempotency-Key': key
        } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    throw fail(503, 'No se pudo confirmar la operación con Mercado Pago.', 'MP_UNCERTAIN');
  }
  if (!response.ok) throw fail(502, 'Mercado Pago no confirmó la operación.', 'MP_HTTP_' + response.status);
  return response.json();
}
function verifySignature(req, secret = configuration().secret) {
  if (!secret) return false;
  const id = req.query['data.id'],
    requestId = req.get('x-request-id'),
    signature = req.get('x-signature') || '';
  if (typeof id !== 'string' || !id || !requestId) return false;
  const parts = Object.fromEntries(signature.split(',').map(v => v.trim().split('=')));
  if (!/^\d+$/.test(parts.ts || '') || !/^\w{64}$/.test(parts.v1 || '')) return false;
  const manifest = `id:${id.toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  return constant(crypto.createHmac('sha256', secret).update(manifest).digest('hex'), parts.v1);
}
function verifyMerchant(resource) {
  const c = configuration();
  if (String(resource.collector_id) !== String(c.collector) || typeof resource.live_mode !== 'boolean' || resource.live_mode !== c.live) throw fail(409, 'Recurso de cobro ajeno a esta integración.', 'MP_MERCHANT_MISMATCH');
}
function checkoutUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && ['www.mercadopago.com.mx', 'www.mercadopago.com', 'sandbox.mercadopago.com.mx', 'sandbox.mercadopago.com'].includes(u.hostname)) return u.href;
  } catch {}
  throw fail(502, 'URL de pago no válida.', 'MP_URL_INVALID');
}
async function startSubscription(pool, id, email) {
  return transaction(pool, async c => {
    const s = await lockContract(c, id);
    if (!['trial', 'active'].includes(s.state)) throw fail(409, 'Activa el acuerdo comercial antes de autorizar el pago.', 'CONTRACT_STATE');
    if (!configuration().enabled) throw fail(503, 'Los cobros todavía no están habilitados.', 'BILLING_DISABLED');
    if (s.price_cents === 0) throw fail(409, 'Este acuerdo no requiere pago.', 'ZERO_FEE');
    if (['cancelled', 'canceled'].includes(s.provider_status)) throw fail(409, 'La autorización fue cancelada. Contacta al propietario para renovarla.', 'MANDATE_CANCELLED');
    if (s.provider_id) return {
      url: s.checkout_url,
      status: s.provider_status
    };
    await c.query('UPDATE platform_contracts SET payer_email=$2,provider_sync=\'creating\' WHERE tenant_id=$1', [id, email]);
    const job = await enqueue(c, 'provider_create', `subscription:${id}`, {
      tenant_id: id
    });
    return {
      job_id: job.id,
      status: job.state
    };
  });
}
async function createSubscription(pool, job) {
  const id = job.payload.tenant_id;
  let s = (await pool.query('SELECT * FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
  if (!s || s.provider_id) return;
  if (!['trial', 'active'].includes(s.state)) throw fail(409, 'Contrato no activo.', 'CONTRACT_STATE');
  const reference = `labg40:tenant:${id}`;
  // A lost HTTP response must be reconciled by reference before another creation attempt.
  const existing = await api(`/preapproval/search?external_reference=${encodeURIComponent(reference)}`);
  let remote = (existing.results || []).filter(x => x.external_reference === reference && !['cancelled', 'canceled'].includes(x.status));
  if (remote.length > 1) throw fail(409, 'Hay suscripciones duplicadas; revisa Mercado Pago.', 'MP_DUPLICATE_REVIEW');
  if (!remote.length) {
    let cycle = s.next_cycle,
      start = anniversary(s.anchor_at, cycle, s.timezone);
    while (start <= new Date()) start = anniversary(s.anchor_at, ++cycle, s.timezone);
    const body = {
      reason: 'LabG40 · servicio mensual',
      external_reference: reference,
      payer_email: s.payer_email,
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        start_date: start.toISOString(),
        transaction_amount: (s.next_price_cents ?? s.price_cents) / 100,
        currency_id: 'MXN'
      },
      back_url: `${configuration().base}/suscripcion`,
      status: 'pending'
    };
    remote = [await api('/preapproval', 'POST', body, job.id)];
  }
  const r = remote[0];
  if (String(r.collector_id) !== String(configuration().collector) || r.external_reference !== reference) throw fail(409, 'Suscripción no reconocida.', 'MP_MERCHANT_MISMATCH');
  const recurring = r.auto_recurring;
  if (!recurring || recurring.frequency !== 1 || recurring.frequency_type !== 'months' || recurring.currency_id !== 'MXN' || cents(recurring.transaction_amount) !== (s.next_price_cents ?? s.price_cents) || !Number.isFinite(Date.parse(recurring.start_date)) || new Date(recurring.start_date) < new Date(s.trial_ends_at)) throw fail(409, 'Revisa importe, recurrencia y primer vencimiento del mandato.', 'MP_SCHEDULE_MISMATCH');
  await pool.query("UPDATE platform_contracts SET provider_id=$2,checkout_url=$3,provider_status=$4,provider_starts_at=$5,provider_sync='confirmed' WHERE tenant_id=$1", [id, String(r.id), checkoutUrl(r.init_point), r.status, recurring.start_date]);
  // Suspension may have happened while the provider request was in flight.
  s = (await pool.query('SELECT * FROM platform_contracts WHERE tenant_id=$1', [id])).rows[0];
  if (s.state === 'suspended') {
    await pool.query("UPDATE platform_contracts SET provider_sync='pause_pending' WHERE tenant_id=$1", [id]);
    await enqueue(pool, 'provider_update', `race-pause:${job.id}`, {
      tenant_id: id
    });
  }
}
async function updateSubscription(pool, job) {
  const s = (await pool.query('SELECT * FROM platform_contracts WHERE tenant_id=$1', [job.payload.tenant_id])).rows[0];
  if (!s?.provider_id) return;
  const body = s.state === 'suspended' ? {
    status: 'paused'
  } : {
    status: s.provider_status === 'paused' ? 'authorized' : s.provider_status,
    auto_recurring: {
      transaction_amount: (s.next_price_cents ?? s.price_cents) / 100,
      currency_id: 'MXN'
    }
  };
  if (s.provider_sync === 'resume_pending') {
    let n = s.next_cycle,
      next = anniversary(s.anchor_at, n, s.timezone);
    while (next <= new Date()) next = anniversary(s.anchor_at, ++n, s.timezone);
    body.next_payment_date = next.toISOString();
  }
  const remote = await api(`/preapproval/${encodeURIComponent(s.provider_id)}`, 'PUT', body, job.id);
  if (String(remote.id) !== String(s.provider_id) || String(remote.collector_id) !== String(configuration().collector) || remote.external_reference !== `labg40:tenant:${s.tenant_id}`) throw fail(409, 'No coincide la suscripción.', 'MP_SUBSCRIPTION_MISMATCH');
  if (remote.status !== body.status) throw fail(502, 'El cambio sigue pendiente de confirmación.', 'MP_UPDATE_PENDING');
  if (body.auto_recurring && (!remote.auto_recurring || remote.auto_recurring.currency_id !== 'MXN' || cents(remote.auto_recurring.transaction_amount) !== cents(body.auto_recurring.transaction_amount))) throw fail(502, 'El importe sigue pendiente de confirmación.', 'MP_UPDATE_PENDING');
  if (body.next_payment_date && new Date(remote.next_payment_date).getTime() !== new Date(body.next_payment_date).getTime()) throw fail(502, 'La siguiente fecha de cobro sigue pendiente de confirmación.', 'MP_UPDATE_PENDING');
  await pool.query('UPDATE platform_contracts SET provider_status=$2,provider_sync=\'confirmed\' WHERE tenant_id=$1 AND state=$3', [s.tenant_id, remote.status, s.state]);
}
async function requestCheckout(pool, tenantId, invoiceId) {
  return transaction(pool, async c => {
    await lockContract(c, tenantId);
    const i = (await c.query('SELECT * FROM platform_invoices WHERE id=$1 AND tenant_id=$2 FOR UPDATE', [invoiceId, tenantId])).rows[0];
    if (!i || i.paid_cents >= i.amount_cents) throw fail(409, 'Este período no tiene saldo pendiente.', 'INVOICE_SETTLED');
    if (i.status === 'processing') throw fail(409, 'Hay un pago en proceso. Espera su confirmación.', 'PAYMENT_PROCESSING');
    if (i.paid_cents > 0) throw fail(409, 'El pago parcial requiere conciliación antes de un nuevo intento.', 'PAYMENT_REVIEW');
    // Avoid charging a cycle the active subscription is already collecting.
    const s = (await c.query('SELECT * FROM platform_contracts WHERE tenant_id=$1', [tenantId])).rows[0];
    if (s.provider_id && !['paused', 'cancelled', 'canceled'].includes(s.provider_status) && (!s.provider_starts_at || new Date(i.period_end) > new Date(s.provider_starts_at))) throw fail(409, 'Este período está asignado al cobro automático.', 'RECURRING_PROCESSING');
    const co = (await c.query('INSERT INTO platform_checkouts(invoice_id) VALUES($1) ON CONFLICT(invoice_id) DO UPDATE SET invoice_id=excluded.invoice_id RETURNING *', [i.id])).rows[0];
    await enqueue(c, 'checkout', `checkout:${co.id}`, {
      checkout_id: co.id
    });
    return co;
  });
}
async function createCheckout(pool, job) {
  const row = (await pool.query('SELECT c.*,i.tenant_id,i.amount_cents,i.paid_cents,i.status AS invoice_status FROM platform_checkouts c JOIN platform_invoices i ON i.id=c.invoice_id WHERE c.id=$1', [job.payload.checkout_id])).rows[0];
  if (!row || row.url) return;
  if (row.paid_cents || row.invoice_status === 'processing') throw fail(409, 'Conciliación requerida.', 'PAYMENT_REVIEW');
  const r = await api('/checkout/preferences', 'POST', {
    items: [{
      id: row.invoice_id,
      title: 'LabG40 · mensualidad pendiente',
      quantity: 1,
      unit_price: row.amount_cents / 100,
      currency_id: 'MXN'
    }],
    external_reference: `labg40:invoice:${row.invoice_id}`,
    notification_url: `${configuration().base}/api/billing/mercadopago/webhook`,
    back_urls: {
      success: `${configuration().base}/suscripcion`,
      pending: `${configuration().base}/suscripcion`,
      failure: `${configuration().base}/suscripcion`
    }
  }, job.id);
  await pool.query("UPDATE platform_checkouts SET provider_id=$2,url=$3,state='ready' WHERE id=$1", [row.id, String(r.id), checkoutUrl(configuration().live ? r.init_point : r.sandbox_init_point || r.init_point)]);
}
async function reconcilePayment(pool, p, invoiceId) {
  verifyMerchant(p);
  const amount = cents(p.transaction_amount),
    refunded = cents(p.transaction_amount_refunded || 0);
  if (p.currency_id !== 'MXN' || refunded > amount || !p.date_last_updated || !Number.isFinite(Date.parse(p.date_last_updated))) throw fail(409, 'Importe o moneda no válidos.', 'MP_PAYMENT_MISMATCH');
  return transaction(pool, async c => {
    const invoice = (await c.query('SELECT * FROM platform_invoices WHERE id=$1 FOR UPDATE', [invoiceId])).rows[0];
    if (!invoice || invoice.amount_cents !== amount) throw fail(409, 'El importe no corresponde al período.', 'MP_AMOUNT_MISMATCH');
    if (![`labg40:invoice:${invoice.id}`, `labg40:tenant:${invoice.tenant_id}`].includes(p.external_reference)) throw fail(409, 'Referencia no válida.', 'MP_REFERENCE_MISMATCH');
    const old = (await c.query('SELECT * FROM platform_payments WHERE provider_id=$1', [String(p.id)])).rows[0];
    if (old && old.invoice_id !== invoiceId) throw fail(409, 'Pago vinculado a otro período.', 'MP_PAYMENT_MISMATCH');
    if (old && new Date(old.provider_updated_at) >= new Date(p.date_last_updated)) return;
    const net = p.status === 'approved' ? amount - refunded : 0;
    await c.query('INSERT INTO platform_payments(provider_id,invoice_id,status,amount_cents,refunded_cents,net_cents,provider_updated_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(provider_id) DO UPDATE SET status=excluded.status,refunded_cents=excluded.refunded_cents,net_cents=excluded.net_cents,provider_updated_at=excluded.provider_updated_at', [String(p.id), invoiceId, p.status, amount, refunded, net, p.date_last_updated]);
    await c.query('INSERT INTO platform_payment_events(provider_id,status,amount_cents,refunded_cents,provider_updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [String(p.id), p.status, amount, refunded, p.date_last_updated]);
    const sums = (await c.query("SELECT COALESCE(sum(net_cents),0)::int AS paid,bool_or(status IN ('pending','in_process','authorized')) AS processing FROM platform_payments WHERE invoice_id=$1", [invoiceId])).rows[0];
    await c.query('UPDATE platform_invoices SET paid_cents=$2,status=$3 WHERE id=$1', [invoiceId, sums.paid, sums.paid >= amount ? 'paid' : sums.processing ? 'processing' : 'open']);
    if (['rejected', 'charged_back', 'refunded'].includes(p.status)) await alert(c, invoice.tenant_id, 'payment_issue', `payment:${p.id}:${p.date_last_updated}`, `Pago ${p.status}. Revisa la conciliación del período.`);
    if (sums.paid > amount) await alert(c, invoice.tenant_id, 'overpayment', `overpayment:${invoiceId}`, 'Se detectó un excedente; requiere conciliación.');
  });
}
async function processWebhook(pool, job) {
  const {
    topic,
    resource_id: id
  } = job.payload;
  if (topic === 'topic_chargebacks_wh') {
    const chargeback = await api(`/v1/chargebacks/${encodeURIComponent(id)}`);
    const ids = chargeback.payments || [];
    if (!Array.isArray(ids) || !ids.length) throw fail(409, 'Contracargo pendiente de vincular.', 'MP_LINK_PENDING');
    for (const p of ids) {
      const paymentId = String(typeof p === 'object' ? p.id : p);
      if (!/^\d+$/.test(paymentId)) throw fail(409, 'Pago no reconocido.', 'MP_RESOURCE_MISMATCH');
      await enqueue(pool, 'webhook', `chargeback:${id}:${paymentId}:${job.id}`, {
        topic: 'payment',
        resource_id: paymentId
      });
    }
    return;
  }
  if (topic === 'subscription_preapproval') {
    const r = await api(`/preapproval/${encodeURIComponent(id)}`);
    const s = (await pool.query('SELECT * FROM platform_contracts WHERE provider_id=$1', [String(r.id)])).rows[0];
    if (!s) throw fail(409, 'Suscripción pendiente de vincular.', 'MP_LINK_PENDING');
    if (r.external_reference !== `labg40:tenant:${s.tenant_id}` || String(r.collector_id) !== String(configuration().collector) || r.auto_recurring?.currency_id !== 'MXN' || ![s.price_cents, s.next_price_cents].includes(cents(r.auto_recurring.transaction_amount))) throw fail(409, 'Suscripción no coincide.', 'MP_SUBSCRIPTION_MISMATCH');
    if (!r.last_modified || !Number.isFinite(Date.parse(r.last_modified))) throw fail(409, 'Falta versión de suscripción.', 'MP_VERSION_MISSING');
    await pool.query('UPDATE platform_contracts SET provider_status=$2,provider_updated_at=$3 WHERE tenant_id=$1 AND (provider_updated_at IS NULL OR provider_updated_at<$3)', [s.tenant_id, r.status, r.last_modified]);
    if (s.state === 'suspended' && !['paused', 'cancelled', 'canceled'].includes(r.status)) await enqueue(pool, 'provider_update', `enforce-pause:${id}:${r.last_modified}`, {
      tenant_id: s.tenant_id
    });
    return;
  }
  if (topic === 'subscription_authorized_payment') {
    const a = await api(`/authorized_payments/${encodeURIComponent(id)}`);
    if (!a.payment?.id) return;
    const s = (await pool.query('SELECT * FROM platform_contracts WHERE provider_id=$1', [String(a.preapproval_id)])).rows[0];
    if (!s || a.external_reference !== `labg40:tenant:${s.tenant_id}`) throw fail(409, 'Factura de suscripción desconocida.', 'MP_REFERENCE_MISMATCH');
    await transaction(pool, async c => {
      const contract = await lockContract(c, s.tenant_id);
      await issueDue(c, contract);
    });
    if (!a.debit_date || !Number.isFinite(Date.parse(a.debit_date))) throw fail(409, 'Falta fecha del período.', 'MP_PERIOD_MISSING');
    const inv = (await pool.query('SELECT id FROM platform_invoices WHERE tenant_id=$1 AND period_start<=$2 AND period_end>$2', [s.tenant_id, a.debit_date])).rows[0];
    if (!inv) throw fail(409, 'Período no emitido; revisar cobro.', 'MP_PERIOD_MISSING');
    const p = await api(`/v1/payments/${encodeURIComponent(a.payment.id)}`);
    await reconcilePayment(pool, p, inv.id);
    await pool.query('INSERT INTO platform_charge_links(payment_id,invoice_id,authorized_payment_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [String(p.id), inv.id, String(a.id)]);
    return;
  }
  if (topic === 'payment') {
    const p = await api(`/v1/payments/${encodeURIComponent(id)}`);
    let invoiceId;
    if (/^labg40:invoice:[a-f0-9-]{36}$/.test(p.external_reference || '')) invoiceId = p.external_reference.split(':')[2];else invoiceId = (await pool.query('SELECT invoice_id FROM platform_charge_links WHERE payment_id=$1', [String(p.id)])).rows[0]?.invoice_id;
    if (!invoiceId) throw fail(409, 'Esperando la factura de suscripción.', 'MP_LINK_PENDING');
    await reconcilePayment(pool, p, invoiceId);
    return;
  }
  throw fail(400, 'Evento no soportado.', 'MP_TOPIC_UNSUPPORTED');
}
module.exports = {
  api,
  configuration,
  readiness,
  verifySignature,
  verifyMerchant,
  checkoutUrl,
  startSubscription,
  createSubscription,
  updateSubscription,
  requestCheckout,
  createCheckout,
  reconcilePayment,
  processWebhook
};
