import React, { useEffect, useState } from 'react';
import { History, Download, Eye } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/apiClient';
import { triggerBlobDownload } from '@/utils/safeDownload';
import { AdminPage, useAdminAccess, AccessState, ErrorPanel, Field, AdminDialog, Pagination } from './shared/AdminUI';
const cell = value => {
  const text = String(value ?? '');
  return '"' + (/^[=+@\-\t\r]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"';
};
const label = action => ({
  'user.created': 'Usuario creado',
  'user.updated': 'Usuario actualizado',
  'role.updated': 'Rol actualizado',
  'branch.created': 'Sucursal creada',
  'branch.updated': 'Sucursal actualizada',
  'configuration.updated': 'Configuración actualizada'
})[action] || action;
export default function SystemAuditLog() {
  const auth = useAdminAccess();
  const [rows, setRows] = useState([]),
    [actors, setActors] = useState([]),
    [entities, setEntities] = useState([]),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [actor, setActor] = useState(''),
    [entity, setEntity] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [page, setPage] = useState(1),
    [meta, setMeta] = useState({
      total: 0,
      page: 1,
      totalPages: 1
    }),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [refresh, setRefresh] = useState(0),
    [detail, setDetail] = useState(null),
    [exporting, setExporting] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (!auth.access?.view_audit_log) return;
    let live = true;
    Promise.all([apiClient.get('/audit/actors'), apiClient.get('/audit/entities')]).then(([a, e]) => {
      if (live) {
        setActors(a);
        setEntities(e);
      }
    }).catch(e => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [auth.access]);
  const params = new URLSearchParams({
    page: String(page - 1),
    pageSize: '25',
    search: query
  });
  if (actor) params.set('user', actor);
  if (entity) params.set('entity', entity);
  if (from) params.set('from', new Date(`${from}T00:00:00Z`).toISOString());
  if (to) params.set('to', new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400000).toISOString());
  const url = params.toString();
  useEffect(() => {
    if (!auth.access?.view_audit_log) return;
    let live = true;
    setLoading(true);
    apiClient.get(`/audit?${url}`).then(r => {
      if (live) {
        setRows(r.items);
        setMeta({
          total: r.total,
          page: r.page + 1,
          totalPages: Math.max(1, Math.ceil(r.total / r.pageSize))
        });
        setError('');
      }
    }).catch(e => {
      if (live) setError(e.message);
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [auth.access, url, refresh]);
  const exportPage = async () => {
    setExporting(true);
    try {
      const result = await apiClient.get(`/audit?${url}&export=1`);
      const csv = [['Fecha UTC', 'Usuario', 'Acción', 'Módulo', 'Registro', 'Detalles'], ...result.items.map(r => [r.created_at, r.user_name, label(r.action), r.entity, r.entity_id, JSON.stringify(r.details)])].map(r => r.map(cell).join(',')).join('\r\n');
      triggerBlobDownload(new Blob(['\uFEFF' + csv], {
        type: 'text/csv;charset=utf-8'
      }), `auditoria-pagina-${page}.csv`);
    } catch (e) {
      setError(e.message);
    } finally {
      setExporting(false);
    }
  };
  return <AdminPage title="Auditoría del sistema" description="Consulta quién realizó cada cambio y conserva el historial del laboratorio." icon={History} actions={auth.access?.export_audit && <Button className="lab-hero-button" onClick={exportPage} disabled={exporting || !rows.length}><Download className="h-4 w-4 mr-2" />{exporting ? 'Exportando…' : 'Exportar página'}</Button>}><AccessState {...auth} permission="view_audit_log"><section className="lab-panel p-5"><div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3"><Field label="Buscar"><Input placeholder="Acción o registro" value={search} onChange={e => setSearch(e.target.value)} /></Field><Field label="Usuario"><select value={actor} onChange={e => {
              setActor(e.target.value);
              setPage(1);
            }}><option value="">Todos</option>{actors.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field><Field label="Módulo"><select value={entity} onChange={e => {
              setEntity(e.target.value);
              setPage(1);
            }}><option value="">Todos</option>{entities.map(e => <option key={e.entity} value={e.entity}>{e.entity}</option>)}</select></Field><Field label="Desde (UTC)"><Input type="date" value={from} onChange={e => {
              setFrom(e.target.value);
              setPage(1);
            }} /></Field><Field label="Hasta (UTC)"><Input type="date" value={to} min={from} onChange={e => {
              setTo(e.target.value);
              setPage(1);
            }} /></Field></div></section>
 <section className="lab-panel overflow-hidden">{error ? <ErrorPanel error={error} retry={() => setRefresh(n => n + 1)} /> : loading ? <p className="p-8" role="status">Cargando movimientos…</p> : !rows.length ? <p className="p-8 text-muted-foreground">No hay movimientos para los filtros seleccionados.</p> : <><div className="hidden md:block overflow-auto"><table className="lab-admin-table"><thead><tr><th>Fecha UTC</th><th>Usuario</th><th>Movimiento</th><th>Módulo</th><th>Detalle</th></tr></thead><tbody>{rows.map(r => <tr key={r.id}><td>{new Date(r.created_at).toLocaleString('es-MX', {
                      timeZone: 'UTC'
                    })}</td><td>{r.user_name}</td><td>{label(r.action)}{r.details?.source === 'client' && <p className="text-xs text-muted-foreground">Evento de interfaz</p>}</td><td>{r.entity || 'General'}</td><td><Button variant="outline" size="sm" aria-label={`Ver detalle de ${label(r.action)}`} onClick={() => setDetail(r)}><Eye className="h-4 w-4 mr-2" />Ver</Button></td></tr>)}</tbody></table></div><div className="md:hidden divide-y">{rows.map(r => <article className="p-4 space-y-2" key={r.id}><p className="font-medium break-words">{label(r.action)}</p><p className="text-sm">{r.user_name}</p><div className="flex justify-between gap-2 items-center"><time className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString('es-MX', {
                    timeZone: 'UTC'
                  })} UTC</time><Button variant="outline" size="sm" onClick={() => setDetail(r)}>Ver detalle</Button></div></article>)}</div></>}<Pagination meta={meta} onPage={setPage} loading={loading} /></section></AccessState>
 {detail && <AdminDialog title={label(detail.action)} description={`${detail.user_name} · ${new Date(detail.created_at).toLocaleString('es-MX', {
      timeZone: 'UTC'
    })} UTC`} onClose={() => setDetail(null)}><p className="text-sm break-all">Registro: {detail.entity_id || 'Sin referencia'}</p>{detail.details?.before !== undefined || detail.details?.after !== undefined ? <div className="lab-admin-grid">{[['before', 'Antes'], ['after', 'Después']].map(([key, title]) => <div key={key}><h3 className="font-semibold mb-2">{title}</h3><pre className="text-xs whitespace-pre-wrap break-words rounded-xl border p-3 max-h-80 overflow-y-auto">{JSON.stringify(detail.details[key], null, 2)}</pre></div>)}</div> : <pre className="text-xs whitespace-pre-wrap break-words border rounded-xl p-3 max-h-80 overflow-y-auto">{JSON.stringify(detail.details, null, 2)}</pre>}</AdminDialog>}</AdminPage>;
}
