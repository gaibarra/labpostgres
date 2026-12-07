import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiClient } from '@/lib/apiClient';
import { FinancePage, FinanceDialog, Field, Period, KPI, Pagination, ErrorPanel, money, useFinanceAccess } from './shared/FinanceUI';
function Payment({
  order,
  onClose,
  onSaved
}) {
  const [amount, setAmount] = useState(''),
    [method, setMethod] = useState('Efectivo'),
    [notes, setNotes] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  const pending = useRef(false);
  const save = async e => {
    e.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await apiClient.post('/finance/payments', {
        work_order_id: order.id,
        amount,
        method,
        notes,
        request_id: key.current
      });
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return <FinanceDialog title={`Registrar abono · ${order.folio}`} description="El abono se aplica al saldo actual de la orden y se registra con la fecha de recepción." onClose={onClose} busy={busy} dirty={!!amount || !!notes}><KPI label="Saldo pendiente" value={order.balance} /><form onSubmit={save} className="space-y-4"><Field label="Importe recibido (MXN)"><Input required type="number" min="0.01" step="0.01" max={order.balance} value={amount} onChange={e => setAmount(e.target.value)} /></Field><Field label="Forma de pago"><select value={method} onChange={e => setMethod(e.target.value)}>{['Efectivo', 'Tarjeta', 'Transferencia', 'Otro'].map(v => <option key={v}>{v}</option>)}</select></Field><Field label="Referencia o nota"><Input maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} /></Field>{error && <ErrorPanel error={error} />}<Button type="submit" disabled={busy}>{busy ? 'Registrando…' : 'Confirmar abono'}</Button></form></FinanceDialog>;
}
export default function AccountsReceivable() {
  const access = useFinanceAccess();
  const [period, setPeriod] = useState({
      from: '',
      to: ''
    }),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('pending'),
    [page, setPage] = useState(1),
    [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [order, setOrder] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    let live = true;
    setBusy(true);
    const params = new URLSearchParams({
      ...period,
      search: query,
      status,
      page: String(page),
      pageSize: '25'
    });
    apiClient.get(`/finance/receivables?${params}`).then(r => {
      if (live) {
        setData(r);
        setError('');
      }
    }).catch(e => {
      if (live) setError(e.message);
    }).finally(() => {
      if (live) setBusy(false);
    });
    return () => {
      live = false;
    };
  }, [period, query, status, page, refresh]);
  return <FinancePage title="Cuentas por cobrar" description="Consulta todos los saldos pendientes, incluidos los de órdenes antiguas. Registra cada abono una sola vez."><section className="lab-panel p-4 grid md:grid-cols-3 gap-4"><Field label="Buscar orden o paciente"><Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Folio, paciente o referente" /></Field><Field label="Estado de la cuenta"><select value={status} onChange={e => {
          setStatus(e.target.value);
          setPage(1);
        }}><option value="pending">Con saldo pendiente</option><option value="paid">Liquidadas</option><option value="">Todas</option></select></Field><Period value={period} onChange={p => {
        setPeriod(p);
        setPage(1);
      }} /></section>{error ? <ErrorPanel error={error} retry={() => setRefresh(n => n + 1)} /> : <>{data && <div className="grid sm:grid-cols-2 gap-4"><KPI label="Saldo pendiente de la selección" value={data.summary.pending} /><KPI label="Cobrado de estas órdenes" value={data.summary.paid} detail="Anticipos y abonos acumulados; no representa los cobros del periodo." /></div>}<section className="lab-panel overflow-hidden">{busy ? <p role="status" className="p-8">Cargando cuentas…</p> : !data?.data.length ? <p className="p-8">No hay cuentas que coincidan con los filtros.</p> : <div className="finance-table"><table><thead><tr><th>Orden / paciente</th><th>Referente</th><th className="money">Total</th><th className="money">Pagado</th><th className="money">Saldo</th><th>Acción</th></tr></thead><tbody>{data.data.map(o => <tr key={o.id}><td><strong>{o.folio}</strong><p>{o.patient_name || 'Sin paciente'}</p></td><td>{o.referrer_name || 'Particular'}</td><td className="money">{money(o.total_price)}</td><td className="money">{money(o.paid_amount)}</td><td className="money">{money(o.balance)}</td><td>{o.balance > 0 && access?.create_payment && <Button size="sm" onClick={() => setOrder(o)}>Registrar abono</Button>}</td></tr>)}</tbody></table></div>}<Pagination meta={data?.meta} onPage={setPage} busy={busy} /></section></>}{order && <Payment order={order} onClose={() => setOrder(null)} onSaved={() => {
      setOrder(null);
      setRefresh(n => n + 1);
    }} />}</FinancePage>;
}
