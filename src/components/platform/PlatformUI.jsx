import React, { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
export const money = n => new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN'
}).format(Number(n || 0) / 100);
export const date = v => v ? new Intl.DateTimeFormat('es-MX', {
  dateStyle: 'medium',
  timeStyle: 'short'
}).format(new Date(v)) : 'Sin fecha';
export const STAGES = {
  located: 'Localizado',
  verified: 'Verificado',
  presented: 'Presentación enviada',
  contacted: 'Contactado',
  interested: 'Interesado',
  demo: 'Demostración',
  onboarding: 'Adaptación',
  active: 'Cliente activo',
  later: 'Retomar después',
  lost: 'No interesado'
};
export const STATES = {
  unmanaged: 'Sin acuerdo iniciado',
  preparation: 'En preparación',
  trial: 'Tres meses gratuitos',
  active: 'Activo',
  suspended: 'Solo consulta',
  exempt: 'Exento permanente',
  pending: 'Pendiente',
  running: 'En proceso',
  done: 'Completado',
  failed: 'Fallido',
  review: 'Requiere revisión',
  ready: 'Listo',
  creating: 'Creando',
  queued: 'En cola',
  open: 'Pendiente de pago',
  paid: 'Pagado',
  processing: 'Pago en proceso',
  verified: 'Verificado',
  rejected: 'Descartado'
};
export const label = v => STATES[v] || STAGES[v] || v;
export function Field({
  label: caption,
  children
}) {
  const id = useId();
  return <label className="platform-field" htmlFor={id}><span>{caption}</span>{React.cloneElement(children, {
      id
    })}</label>;
}
export function Notice({
  children,
  error = false
}) {
  return <div role={error ? 'alert' : 'status'} className={`platform-notice ${error ? 'platform-error' : ''}`}>{children}</div>;
}
export function Empty({
  children
}) {
  return <div className="platform-empty">{children || 'Todavía no hay registros.'}</div>;
}
export function Badge({
  value
}) {
  return <span className={`platform-badge ${['failed', 'review', 'suspended', 'open'].includes(value) ? 'platform-badge-attention' : ''}`}>{label(value)}</span>;
}
export function Metric({
  title,
  value,
  detail
}) {
  return <article className="lab-kpi p-5"><p className="text-sm text-muted-foreground">{title}</p><strong className="block text-3xl mt-2 tracking-tight">{value}</strong>{detail && <p className="mt-2 text-xs text-muted-foreground">{detail}</p>}</article>;
}
export function FormDialog({
  title,
  description,
  fields,
  submit = 'Guardar',
  onSubmit,
  onClose
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return <Dialog open onOpenChange={open => {
    if (!open && !busy) onClose();
  }}><DialogContent className="lab-experience platform-dialog max-w-xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description || 'Completa los datos para continuar.'}</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={async e => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const f = new FormData(e.currentTarget),
          values = {};
        for (const field of fields) {
          const raw = f.get(field.name);
          values[field.name] = field.type === 'checkbox' ? raw === 'on' : field.type === 'number' ? raw === '' ? null : Number(raw) : raw;
        }
        try {
          await onSubmit(values);
          onClose();
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }}>
 {fields.map(f => <Field key={f.name} label={f.label}>{f.options ? <select name={f.name} defaultValue={f.value ?? ''} required={f.required}>{Object.entries(f.options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select> : f.type === 'textarea' ? <textarea name={f.name} rows={f.rows || 4} defaultValue={f.value || ''} required={f.required} maxLength={f.maxLength || 10000} /> : <input name={f.name} type={f.type || 'text'} defaultValue={f.type === 'checkbox' ? undefined : f.value ?? ''} defaultChecked={f.type === 'checkbox' ? !!f.value : undefined} required={f.required} min={f.min} max={f.max} step={f.step} placeholder={f.placeholder} pattern={f.pattern} maxLength={f.maxLength || 1000} />}</Field>)}
 {error && <Notice error>{error}</Notice>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy}>{busy ? 'Guardando…' : submit}</Button></div></form></DialogContent></Dialog>;
}
export function DetailDialog({
  title,
  children,
  onClose,
  description
}) {
  return <Dialog open onOpenChange={o => !o && onClose()}><DialogContent className="lab-experience platform-dialog max-w-3xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description || 'Información y acciones disponibles.'}</DialogDescription></DialogHeader>{children}</DialogContent></Dialog>;
}
export function useResource(api, path, revision) {
  const [state, setState] = useState({
    loading: true,
    data: null,
    error: null
  });
  useEffect(() => {
    let live = true;
    setState(s => ({
      ...s,
      loading: true,
      error: null
    }));
    api(path).then(data => {
      if (live) setState({
        data,
        error: null,
        loading: false
      });
    }).catch(e => {
      if (live) setState({
        data: null,
        error: e.message,
        loading: false
      });
    });
    return () => {
      live = false;
    };
  }, [api, path, revision]);
  return state;
}
export function Resource({
  state,
  children
}) {
  if (state.loading) return <p role="status" className="p-6">Cargando información…</p>;
  if (state.error) return <Notice error>{state.error}</Notice>;
  return children(state.data);
}
