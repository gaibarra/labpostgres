import React, { useEffect, useState } from 'react';
import { apiClient } from '@/lib/apiClient';
import { FinancePage, Period, KPI, Pagination, ErrorPanel, money, today } from './shared/FinanceUI';
export default function CashFlow({
  incomeOnly = false
}) {
  const [period, setPeriod] = useState(() => ({
      from: today().slice(0, 8) + '01',
      to: today()
    })),
    [page, setPage] = useState(1),
    [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    setBusy(true);
    apiClient.get(`/finance/cash-flow?${new URLSearchParams({
      ...period,
      page: String(page),
      ...(incomeOnly ? {
        type: 'income'
      } : {})
    })}`).then(r => {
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
  }, [period, page, incomeOnly, refresh]);
  return <FinancePage title={incomeOnly ? 'Ingresos cobrados' : 'Flujo de caja'} description={incomeOnly ? 'Consulta anticipos y abonos recibidos en el periodo, incluidos los de órdenes aún pendientes.' : 'Entradas y salidas registradas por su fecha de movimiento. Las compras a crédito se reflejan cuando se pagan.'}><section className="lab-panel p-4"><Period value={period} onChange={v => {
        setPeriod(v);
        setPage(1);
      }} /><p className="text-xs text-muted-foreground mt-3">Zona horaria: {data?.timezone || 'del laboratorio'}. Los anticipos históricos usan la fecha de la orden; los abonos usan su fecha de pago.</p></section>{error ? <ErrorPanel error={error} retry={() => setRefresh(n => n + 1)} /> : <>{data && <div className="grid sm:grid-cols-3 gap-4"><KPI label="Ingresos cobrados" value={data.summary.income} />{!incomeOnly && <><KPI label="Egresos registrados" value={data.summary.expenses} /><KPI label="Movimiento neto del periodo" value={data.summary.net} detail="No equivale al saldo bancario ni incluye un saldo inicial." /></>}</div>}<section className="lab-panel overflow-hidden">{busy ? <p className="p-8" role="status">Cargando movimientos…</p> : !data?.data.length ? <p className="p-8">No hay movimientos en este periodo.</p> : <div className="finance-table"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Tipo</th><th className="money">Importe (MXN)</th></tr></thead><tbody>{data.data.map(t => <tr key={t.id}><td>{t.day}</td><td>{t.description}</td><td>{t.type === 'income' ? 'Entrada' : 'Salida'}</td><td className="money">{money(t.amount)}</td></tr>)}</tbody></table></div>}<Pagination meta={data?.meta} onPage={setPage} busy={busy} /></section></>}</FinancePage>;
}
