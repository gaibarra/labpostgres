import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, RefreshCw } from 'lucide-react';
import { SectionHero } from '@/components/ui/section-hero';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { apiClient } from '@/lib/apiClient';
import '@/styles/administration.css';
export function AdminPage({
  title,
  description,
  icon = ShieldCheck,
  actions,
  children,
  home = false
}) {
  const navigate = useNavigate();
  const [destination, setDestination] = useState(null);
  useEffect(() => {
    const ask = e => setDestination(e.detail);
    window.addEventListener('labg40:admin-navigation', ask);
    return () => window.removeEventListener('labg40:admin-navigation', ask);
  }, []);
  return <main className="lab-experience lab-tone-teal lab-page lab-admin space-y-6">{!home && <Button asChild variant="ghost"><Link to="/administration"><ArrowLeft className="h-4 w-4 mr-2" />Administración</Link></Button>}<SectionHero title={title} eyebrow="CONTROL DEL LABORATORIO" icon={icon} actions={actions}><p className="lab-hero-description">{description}</p></SectionHero>{children}{destination && <ConfirmClose onStay={() => setDestination(null)} onDiscard={() => {
      setDestination(null);
      navigate(destination);
    }} />}</main>;
}
export function useAdminAccess() {
  const [access, setAccess] = useState(null),
    [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    apiClient.get('/administration/access').then(r => {
      if (live) {
        setAccess(r);
        setError('');
      }
    }).catch(e => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [refresh]);
  return {
    access,
    error,
    retry: () => setRefresh(n => n + 1)
  };
}
export function AccessState({
  access,
  permission,
  error,
  retry,
  children
}) {
  if (error) return <ErrorPanel error={error} retry={retry} />;
  if (!access) return <div className="lab-panel p-8" role="status">Consultando acceso…</div>;
  if (!access[permission]) return <div className="lab-panel p-8">No tienes permiso para utilizar esta sección.</div>;
  return children;
}
export function ErrorPanel({
  error,
  retry
}) {
  return <div role="alert" className="lab-panel p-5"><p>{error}</p>{retry && <Button variant="outline" onClick={retry} className="mt-3"><RefreshCw className="mr-2 h-4 w-4" />Reintentar</Button>}</div>;
}
export function Field({
  label,
  children
}) {
  return <label className="lab-admin-field"><span>{label}</span>{children}</label>;
}
export function AdminDialog({
  title,
  description,
  children,
  onClose,
  busy = false
}) {
  return <Dialog open onOpenChange={open => {
    if (!open && !busy) onClose();
  }}><DialogContent className="lab-experience lab-tone-teal lab-admin-dialog max-w-3xl max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{children}</DialogContent></Dialog>;
}
export function ConfirmClose({
  onStay,
  onDiscard
}) {
  return <AdminDialog title="¿Descartar los cambios?" description="Tus cambios todavía no se han guardado." onClose={onStay}><div className="flex justify-end gap-2"><Button variant="outline" onClick={onStay}>Seguir editando</Button><Button onClick={onDiscard}>Descartar cambios</Button></div></AdminDialog>;
}
export function Pagination({
  meta,
  onPage,
  loading = false
}) {
  return <footer className="border-t p-4 flex flex-wrap items-center justify-between gap-3"><span className="text-sm text-muted-foreground">{meta.total} registros · Página {meta.page} de {meta.totalPages}</span><div className="flex gap-2"><Button variant="outline" disabled={loading || meta.page <= 1} onClick={() => onPage(meta.page - 1)}>Anterior</Button><Button variant="outline" disabled={loading || meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>Siguiente</Button></div></footer>;
}
export function useUnsaved(dirty) {
  useEffect(() => {
    const warn = e => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const click = e => {
      const a = e.target.closest?.('a[href]');
      if (!dirty || !a || e.ctrlKey || e.metaKey || e.shiftKey || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent('labg40:admin-navigation', {
        detail: url.pathname + url.search + url.hash
      }));
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', click, true);
    };
  }, [dirty]);
}
export const actionLabel = action => ({
  create: 'Crear',
  read: 'Consultar',
  update: 'Editar',
  delete: 'Eliminar',
  view: 'Consultar',
  send: 'Registrar entrega',
  accept: 'Aceptar propuestas',
  extend: 'Ampliar vigencia',
  view_history: 'Consultar historial',
  manage_users: 'Gestionar usuarios',
  manage_roles: 'Gestionar roles',
  manage_portal: 'Gestionar acceso de referentes',
  manage_branches: 'Gestionar sucursales',
  view_audit_log: 'Consultar auditoría',
  export_audit: 'Exportar auditoría',
  enter_results: 'Capturar resultados',
  update_status: 'Actualizar órdenes',
  send_report: 'Compartir resultados',
  manage_templates: 'Gestionar plantillas',
  read_all: 'Consultar todas',
  read_assigned: 'Consultar asignadas',
  manage_suppliers: 'Gestionar proveedores',
  manage_reagents: 'Gestionar reactivos',
  manage_purchases: 'Gestionar compras',
  manage_inventory: 'Gestionar inventario',
  create_expense: 'Crear gastos',
  update_expense: 'Editar gastos',
  delete_expense: 'Eliminar gastos',
  create_payment: 'Registrar pagos',
  access_marketing_tools: 'Acceder a marketing',
  manage_campaigns: 'Gestionar campañas',
  manage_email_marketing: 'Gestionar campañas por correo',
  manage_seo_content: 'Gestionar contenido',
  manage_loyalty_programs: 'Gestionar programas de lealtad'
})[action] || action.replaceAll('_', ' ');
