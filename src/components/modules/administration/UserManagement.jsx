import React, { useEffect, useState } from 'react';
import { Users, Plus, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/apiClient';
import { AdminPage, useAdminAccess, AccessState, ErrorPanel, Field, AdminDialog, ConfirmClose, Pagination, useUnsaved, actionLabel } from './shared/AdminUI';
function UserEditor({
  user,
  roles,
  onClose,
  onSaved
}) {
  const [form, setForm] = useState(user || {
      first_name: '',
      last_name: '',
      email: '',
      password: '',
      role: '',
      is_active: true
    }),
    [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false),
    [review, setReview] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [effective, setEffective] = useState(null);
  useUnsaved(dirty);
  const set = (key, value) => {
    setForm(f => ({
      ...f,
      [key]: value
    }));
    setDirty(true);
    setError('');
  };
  const close = () => dirty ? setDiscard(true) : onClose();
  useEffect(() => {
    if (!user) return;
    let live = true;
    apiClient.get(`/users/${user.id}/access`).then(r => {
      if (live) setEffective(r);
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [user]);
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = {
        ...form,
        expected_version: user?.revision
      };
      if (user) await apiClient.put(`/users/${user.id}`, payload);else await apiClient.post('/users', payload);
      onSaved();
    } catch (e) {
      setError(e.message);
      setReview(false);
    } finally {
      setBusy(false);
    }
  };
  return <><AdminDialog title={user ? 'Editar usuario' : 'Nuevo usuario'} description="El rol determina las tareas disponibles para esta cuenta." onClose={close} busy={busy}><form onSubmit={e => {
        e.preventDefault();
        if (user && (user.role !== form.role || user.is_active !== form.is_active)) setReview(true);else save();
      }} className="space-y-5"><div className="lab-admin-grid">
 {[['first_name', 'Nombre'], ['last_name', 'Apellido'], ['email', 'Correo']].map(([key, label]) => <Field label={label} key={key}><Input required type={key === 'email' ? 'email' : 'text'} disabled={!!user && key === 'email'} value={form[key] || ''} onChange={e => set(key, e.target.value)} maxLength="180" /></Field>)}
 {!user && <Field label="Contraseña inicial"><Input required type="password" minLength="8" autoComplete="new-password" value={form.password} onChange={e => set('password', e.target.value)} /><span className="text-xs text-muted-foreground">Al menos 8 caracteres.</span></Field>}
 <Field label="Rol"><select required value={form.role} onChange={e => set('role', e.target.value)}><option value="">Selecciona un rol</option>{roles.map(r => <option key={r.role_name} value={r.role_name}>{r.label || r.role_name}</option>)}</select></Field>
 </div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={e => set('is_active', e.target.checked)} />Cuenta activa</label><p className="text-sm text-muted-foreground">Desactivar la cuenta conserva sus registros e impide utilizar sus sesiones anteriores.</p>
 {effective && user?.role === form.role && <details className="border rounded-xl p-3"><summary className="cursor-pointer text-sm font-medium">Permisos actuales</summary>{effective.fullAccess ? <p className="text-sm mt-2">Acceso completo de administrador.</p> : effective.catalog.filter(m => effective.permissions[m.key]?.length).map(m => <div className="mt-3 text-sm" key={m.key}><strong>{m.label}</strong><p className="text-muted-foreground">{effective.permissions[m.key].map(actionLabel).join(' · ')}</p></div>)}</details>}
 {error && <p role="alert" className="text-destructive text-sm">{error}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar usuario'}</Button></div></form></AdminDialog>
 {discard && <ConfirmClose onStay={() => setDiscard(false)} onDiscard={onClose} />}{review && <AdminDialog title="Revisar cambio de acceso" description="Las sesiones anteriores de esta cuenta dejarán de ser válidas." onClose={() => setReview(false)} busy={busy}><p>Rol: {user.role} → {form.role}</p><p>Estado: {form.is_active ? 'Activo' : 'Inactivo'}</p><div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setReview(false)} disabled={busy}>Volver</Button><Button onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Aplicar cambio'}</Button></div></AdminDialog>}</>;
}
export default function UserManagement() {
  const auth = useAdminAccess();
  const [rows, setRows] = useState([]),
    [roles, setRoles] = useState([]),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [role, setRole] = useState(''),
    [status, setStatus] = useState(''),
    [page, setPage] = useState(1),
    [meta, setMeta] = useState({
      total: 0,
      page: 1,
      totalPages: 1
    }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0),
    [editor, setEditor] = useState(undefined);
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (!auth.access?.manage_users) return;
    let live = true;
    apiClient.get('/roles/options').then(r => {
      if (live) setRoles(r);
    }).catch(e => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [auth.access]);
  useEffect(() => {
    if (!auth.access?.manage_users) return;
    let live = true;
    setLoading(true);
    apiClient.get(`/users?page=${page}&pageSize=25&search=${encodeURIComponent(query)}&role=${encodeURIComponent(role)}&status=${status}`).then(r => {
      if (live) {
        setRows(r.data);
        setMeta(r.meta);
        setError('');
        if (page > r.meta.totalPages) setPage(r.meta.totalPages);
      }
    }).catch(e => {
      if (live) setError(e.message);
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [auth.access, page, query, role, status, refresh]);
  return <AdminPage title="Personal del laboratorio" description="Gestiona las cuentas y conserva la trazabilidad del trabajo de tu equipo." icon={Users} actions={auth.access?.manage_users && <Button className="lab-hero-button" onClick={() => setEditor(null)}><Plus className="h-4 w-4 mr-2" />Nuevo usuario</Button>}><AccessState {...auth} permission="manage_users"><section className="lab-panel overflow-hidden"><div className="p-4 flex flex-wrap gap-3 lab-search-bar"><div className="relative flex-1 min-w-[180px]"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Buscar usuarios" placeholder="Nombre, correo o rol" className="pl-9" value={search} onChange={e => setSearch(e.target.value)} /></div><select aria-label="Filtrar por rol" value={role} onChange={e => {
            setRole(e.target.value);
            setPage(1);
          }}><option value="">Todos los roles</option>{roles.map(r => <option key={r.role_name}>{r.role_name}</option>)}</select><select aria-label="Filtrar por estado" value={status} onChange={e => {
            setStatus(e.target.value);
            setPage(1);
          }}><option value="">Todos los estados</option><option value="active">Activos</option><option value="inactive">Inactivos</option></select></div>
 {error ? <ErrorPanel error={error} retry={() => setRefresh(n => n + 1)} /> : loading ? <p className="p-8" role="status">Cargando usuarios…</p> : !rows.length ? <p className="p-8 text-muted-foreground">No hay usuarios que coincidan con los filtros.</p> : <><div className="hidden md:block overflow-auto"><table className="lab-admin-table"><thead><tr><th>Usuario</th><th>Rol</th><th>Estado</th><th>Último acceso</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>{rows.map(u => <tr key={u.id}><td><p className="font-medium">{u.full_name}</p><p className="text-muted-foreground text-xs">{u.email}</p></td><td><span className="lab-role-tag" data-color={roles.find(r => r.role_name === u.role)?.color_class}>{roles.find(r => r.role_name === u.role)?.label || u.role}</span></td><td><span className="lab-admin-status" data-inactive={!u.is_active}>{u.is_active ? 'Activo' : 'Inactivo'}</span></td><td>{u.last_login_at ? new Date(u.last_login_at).toLocaleString('es-MX') : 'Sin acceso registrado'}</td><td><Button variant="outline" size="sm" onClick={() => setEditor(u)}>Editar</Button></td></tr>)}</tbody></table></div><div className="md:hidden divide-y">{rows.map(u => <article key={u.id} className="p-4 space-y-2"><p className="font-semibold">{u.full_name}</p><p className="text-sm break-all">{u.email}</p><div className="flex justify-between items-center gap-3"><span className="text-sm">{u.role} · {u.is_active ? 'Activo' : 'Inactivo'}</span><Button variant="outline" size="sm" onClick={() => setEditor(u)}>Editar</Button></div></article>)}</div></>}
 <Pagination meta={meta} onPage={setPage} loading={loading} /></section></AccessState>{editor !== undefined && <UserEditor user={editor} roles={roles} onClose={() => {
      setEditor(undefined);
      setRefresh(n => n + 1);
    }} onSaved={() => {
      setEditor(undefined);
      setRefresh(n => n + 1);
    }} />}</AdminPage>;
}
