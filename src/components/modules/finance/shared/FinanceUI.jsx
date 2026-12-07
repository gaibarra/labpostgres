import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Wallet, RefreshCw } from 'lucide-react';
import { SectionHero } from '@/components/ui/section-hero';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { apiClient } from '@/lib/apiClient';
import '@/styles/finance.css';
export const money = v => new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN'
}).format(Number(v) || 0);
export const today = () => new Date().toLocaleDateString('en-CA');
export function useFinanceAccess() {
  const [access, setAccess] = useState(null);
  useEffect(() => {
    let live = true;
    apiClient.get('/finance/access').then(r => {
      if (live) setAccess(r);
    }).catch(() => {
      if (live) setAccess({});
    });
    return () => {
      live = false;
    };
  }, []);
  return access;
}
export function FinancePage({
  title,
  description,
  children,
  actions,
  home = false
}) {
  return <main className="lab-experience lab-tone-teal lab-page lab-finance space-y-6">{!home && <Button asChild variant="ghost"><Link to="/finance"><ArrowLeft className="h-4 w-4 mr-2" />Finanzas</Link></Button>}<SectionHero title={title} eyebrow="CONTROL FINANCIERO" icon={Wallet} actions={actions}><p className="lab-hero-description">{description}</p></SectionHero>{children}</main>;
}
export function ErrorPanel({
  error,
  retry
}) {
  return <div role="alert" className="lab-panel p-5"><p>{error}</p>{retry && <Button variant="outline" onClick={retry} className="mt-3"><RefreshCw className="h-4 w-4 mr-2" />Reintentar</Button>}</div>;
}
export function Field({
  label,
  children
}) {
  return <label className="flex flex-col gap-2 min-w-0 text-sm font-medium"><span>{label}</span>{children}</label>;
}
export function Period({
  value,
  onChange
}) {
  return <div className="grid grid-cols-2 gap-3"><Field label="Desde"><input type="date" value={value.from} onChange={e => onChange({
        ...value,
        from: e.target.value
      })} /></Field><Field label="Hasta"><input type="date" value={value.to} min={value.from || undefined} onChange={e => onChange({
        ...value,
        to: e.target.value
      })} /></Field></div>;
}
export function Pagination({
  meta,
  onPage,
  busy
}) {
  if (!meta) return null;
  return <div className="border-t p-4 flex flex-wrap justify-between items-center gap-3 text-sm"><span>{meta.total} registros · Página {meta.page} de {meta.totalPages}</span><div className="flex gap-2"><Button variant="outline" disabled={busy || meta.page <= 1} onClick={() => onPage(meta.page - 1)}>Anterior</Button><Button variant="outline" disabled={busy || meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>Siguiente</Button></div></div>;
}
export function KPI({
  label,
  value,
  detail
}) {
  return <div className="lab-kpi"><p className="text-sm text-muted-foreground">{label}</p><strong className="block text-2xl lab-kpi-value mt-2">{money(value)}</strong>{detail && <p className="text-xs text-muted-foreground mt-2">{detail}</p>}</div>;
}
export function FinanceDialog({
  title,
  description,
  children,
  onClose,
  busy = false,
  dirty = false
}) {
  const [confirm, setConfirm] = useState(false);
  const close = () => {
    if (busy) return;
    if (dirty) setConfirm(true);else onClose();
  };
  return <><Dialog open onOpenChange={v => {
      if (!v) close();
    }}><DialogContent className="lab-experience lab-tone-teal lab-finance lab-finance-dialog max-w-2xl max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{children}<Button variant="ghost" disabled={busy} onClick={close}>Cerrar</Button></DialogContent></Dialog>{confirm && <FinanceDialog title="¿Descartar los cambios?" description="La información capturada todavía no se ha guardado." onClose={() => setConfirm(false)}><Button variant="outline" onClick={() => setConfirm(false)}>Seguir editando</Button><Button onClick={onClose}>Descartar cambios</Button></FinanceDialog>}</>;
}
