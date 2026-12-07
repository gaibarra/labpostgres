import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, ShieldCheck, Settings2, Building2, History, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/apiClient';
import { AdminPage, ErrorPanel } from './administration/shared/AdminUI';
const sections = [['manage_users', 'Personal del laboratorio', 'Altas, datos de contacto y estado de las cuentas.', 'user-management', Users], ['manage_roles', 'Roles y permisos', 'Define qué tareas puede realizar cada equipo.', 'roles-permissions', ShieldCheck], ['settings', 'Configuración del laboratorio', 'Identidad, documentos, preferencias e integraciones.', 'general-settings', Settings2], ['manage_branches', 'Sucursales', 'Datos reales de las sedes y sus responsables.', 'branch-management', Building2], ['view_audit_log', 'Auditoría', 'Consulta movimientos y cambios registrados.', 'audit-log', History]];
export default function Administration() {
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    apiClient.get('/administration/overview').then(r => {
      if (live) {
        setData(r);
        setError('');
      }
    }).catch(e => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [reload]);
  const pending = [];
  if (data?.branches?.total === 0) pending.push(['Registra la primera sucursal con sus datos reales.', 'branch-management']);else if (data?.branches && data.branches.main !== 1) pending.push(['Revisa la designación de la matriz activa.', 'branch-management']);
  if (data?.configuration && !data.configuration.hasName) pending.push(['Completa el nombre del laboratorio.', 'general-settings']);
  if (data?.configuration && !data.configuration.hasContact) pending.push(['Agrega un medio de contacto del laboratorio.', 'general-settings']);
  return <AdminPage home title="Panel de Administración" description="Organiza a tu equipo, configura el laboratorio y consulta sus movimientos.">{error ? <ErrorPanel error={error} retry={() => setReload(n => n + 1)} /> : !data ? <div role="status" className="lab-panel p-8">Cargando panel…</div> : <>
 <div className="grid sm:grid-cols-3 gap-4">{data.users && <div className="lab-kpi"><p className="text-sm text-muted-foreground">Personal activo</p><strong className="lab-kpi-value text-3xl">{data.users.active}</strong><p className="text-xs text-muted-foreground mt-2">{data.users.inactive} cuentas inactivas</p></div>}{data.branches && <div className="lab-kpi"><p className="text-sm text-muted-foreground">Sucursales activas</p><strong className="lab-kpi-value text-3xl">{data.branches.active}</strong><p className="text-xs text-muted-foreground mt-2">{data.branches.total} sedes registradas</p></div>}{data.configuration && <div className="lab-kpi"><p className="text-sm text-muted-foreground">Zona horaria configurada</p><strong className="block mt-2 break-words">{data.configuration.timeZone || 'Sin definir'}</strong><p className="text-xs text-muted-foreground mt-2">Preferencias del laboratorio</p></div>}</div>
 {pending.length > 0 && <section className="lab-panel p-5"><h2 className="font-semibold mb-3">Pendientes de configuración</h2><div className="space-y-3">{pending.map(([label, path]) => <Link className="flex justify-between items-center gap-3 text-sm text-primary hover:underline" key={label} to={`/administration/${path}`}>{label}<ArrowRight className="h-4 w-4 shrink-0" /></Link>)}</div></section>}
 <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">{sections.filter(([permission]) => data.permissions[permission]).map(([key, title, description, path, Icon]) => <section className="lab-panel lab-lift p-5 flex flex-col gap-4" key={key}><div className="lab-icon"><Icon className="h-5 w-5" /></div><h2 className="font-semibold text-lg">{title}</h2><p className="text-sm text-muted-foreground flex-1">{description}</p><Button asChild variant="outline"><Link to={`/administration/${path}`}>Acceder<ArrowRight className="h-4 w-4 ml-2" /></Link></Button></section>)}</div>
 {!sections.some(([permission]) => data.permissions[permission]) && <div className="lab-panel p-6">Tu cuenta no tiene funciones administrativas asignadas.</div>}
 {data.recent && <section className="lab-panel p-5"><div className="flex justify-between items-center gap-3 mb-3"><h2 className="font-semibold">Movimientos recientes</h2><Button asChild variant="ghost"><Link to="/administration/audit-log">Ver auditoría</Link></Button></div>{!data.recent.length ? <p className="text-sm text-muted-foreground">Aún no hay movimientos registrados.</p> : data.recent.map(e => <div key={e.id} className="border-t py-3 flex flex-wrap justify-between gap-2 text-sm"><span>{e.action} · {e.user_name}</span><time className="text-muted-foreground">{new Date(e.created_at).toLocaleString('es-MX')}</time></div>)}</section>}
 </>}</AdminPage>;
}
