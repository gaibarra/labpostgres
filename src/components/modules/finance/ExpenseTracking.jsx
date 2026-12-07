import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiClient } from '@/lib/apiClient';
import { FinancePage, FinanceDialog, Field, Period, KPI, ErrorPanel, money, today, useFinanceAccess } from './shared/FinanceUI';
function ExpenseEditor({
  expense,
  onClose,
  onSaved
}) {
  const [form, setForm] = useState(expense ? {
      ...expense,
      expense_date: String(expense.expense_date).slice(0, 10)
    } : {
      expense_date: today(),
      description: '',
      category: 'Operación',
      amount: '',
      provider: '',
      notes: ''
    }),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [error, setError] = useState('');
  const change = (k, v) => {
    setForm(f => ({
      ...f,
      [k]: v
    }));
    setDirty(true);
  };
  const save = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const body = {
        ...form,
        amount: String(form.amount),
        provider: form.provider || '',
        notes: form.notes || '',
        expected_version: expense?.revision
      };
      if (expense) await apiClient.put(`/finance/expenses/${expense.id}`, body);else await apiClient.post('/finance/expenses', body);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return <FinanceDialog title={expense ? 'Editar gasto' : 'Registrar gasto'} description="Registra un egreso efectivamente pagado. Los pagos de compras de reactivos se capturan en Reactivos para evitar duplicarlos." onClose={onClose} dirty={dirty} busy={busy}><form onSubmit={save} className="space-y-4"><div className="grid sm:grid-cols-2 gap-4">{[['expense_date', 'Fecha', 'date'], ['description', 'Concepto', 'text'], ['category', 'Categoría', 'text'], ['amount', 'Importe pagado (MXN)', 'number'], ['provider', 'Proveedor', 'text'], ['notes', 'Notas', 'text']].map(([key, label, type]) => <Field label={label} key={key}><Input required={['expense_date', 'description', 'category', 'amount'].includes(key)} type={type} min={type === 'number' ? '0.01' : undefined} step={type === 'number' ? '0.01' : undefined} value={form[key] || ''} onChange={e => change(key, e.target.value)} /></Field>)}</div>{error && <ErrorPanel error={error} />}<Button disabled={busy} type="submit">{busy ? 'Guardando…' : 'Guardar gasto'}</Button></form></FinanceDialog>;
}
export default function ExpenseTracking() {
  const access = useFinanceAccess();
  const [period, setPeriod] = useState({
      from: today().slice(0, 8) + '01',
      to: today()
    }),
    [rows, setRows] = useState([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [editor, setEditor] = useState(undefined),
    [voiding, setVoiding] = useState(null),
    [reason, setReason] = useState(''),
    [voidError, setVoidError] = useState(''),
    [saving, setSaving] = useState(false),
    [showVoided, setShowVoided] = useState(false);
  useEffect(() => {
    let live = true;
    setBusy(true);
    apiClient.get(`/finance/expenses?${new URLSearchParams({
      ...period,
      includeVoided: showVoided ? '1' : '0'
    })}`).then(r => {
      if (live) {
        setRows(r);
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
  }, [period, refresh, showVoided]);
  const reload = () => {
    setEditor(undefined);
    setVoiding(null);
    setRefresh(n => n + 1);
  };
  const cancel = async e => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiClient.post(`/finance/expenses/${voiding.id}/void`, {
        reason,
        expected_version: voiding.revision
      });
      reload();
    } catch (e) {
      setVoidError(e.message);
    } finally {
      setSaving(false);
    }
  };
  return <FinancePage title="Control de gastos" description="Registra egresos, revisa sus comprobantes y conserva el historial de correcciones." actions={access?.create_expense && <Button className="lab-hero-button" onClick={() => setEditor(null)}>Registrar gasto</Button>}><section className="lab-panel p-4 space-y-3"><Period value={period} onChange={setPeriod} /><label className="text-sm flex gap-2"><input type="checkbox" checked={showVoided} onChange={e => setShowVoided(e.target.checked)} />Incluir gastos anulados</label></section>{error ? <ErrorPanel error={error} retry={() => setRefresh(n => n + 1)} /> : <><KPI label="Egresos vigentes del periodo" value={rows.filter(r => !r.voided_at).reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0) / 100} /><section className="lab-panel overflow-hidden">{busy ? <p role="status" className="p-8">Cargando gastos…</p> : !rows.length ? <p className="p-8">No hay gastos registrados en este periodo.</p> : <div className="finance-table"><table><thead><tr><th>Fecha</th><th>Concepto / proveedor</th><th>Categoría</th><th className="money">Importe</th><th>Acciones</th></tr></thead><tbody>{rows.map(r => <tr key={r.id}><td>{String(r.expense_date).slice(0, 10)}</td><td>{r.description}<p className="text-xs text-muted-foreground">{r.provider}</p>{r.voided_at && <p className="text-xs">Anulado: {r.void_reason}</p>}</td><td>{r.category}</td><td className="money">{money(r.amount)}</td><td>{!r.voided_at && <div className="flex gap-2">{access?.update_expense && <Button size="sm" variant="outline" onClick={() => setEditor(r)}>Editar</Button>}{access?.delete_expense && <Button size="sm" variant="outline" onClick={() => {
                      setReason('');
                      setVoidError('');
                      setVoiding(r);
                    }}>Anular</Button>}</div>}</td></tr>)}</tbody></table></div>}</section></>}{editor !== undefined && <ExpenseEditor expense={editor} onClose={() => setEditor(undefined)} onSaved={reload} />} {voiding && <FinanceDialog title="Anular gasto" description="El registro se conserva en auditoría y deja de sumar al flujo de caja." onClose={() => setVoiding(null)} busy={saving} dirty={!!reason}><p>{voiding.description} · {money(voiding.amount)}</p><form onSubmit={cancel} className="space-y-4"><Field label="Motivo de anulación"><Input required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></Field>{voidError && <ErrorPanel error={voidError} />}<Button disabled={saving} type="submit">Confirmar anulación</Button></form></FinanceDialog>}</FinancePage>;
}
