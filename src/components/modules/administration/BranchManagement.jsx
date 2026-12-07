import React, { useEffect, useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/apiClient';
import { AdminPage, useAdminAccess, AccessState, ErrorPanel, Field, AdminDialog, ConfirmClose, useUnsaved } from './shared/AdminUI';
const empty = () => ({
  name: '',
  address: '',
  city: '',
  state: '',
  zip_code: '',
  country: 'México',
  phone: '',
  email: '',
  manager_name: '',
  operating_hours: '',
  folio_prefix: '',
  is_active: true,
  is_main: false
});
function Editor({
  branch,
  onClose,
  onSaved
}) {
  const [form, setForm] = useState(Object.fromEntries(Object.entries(empty()).map(([key, value]) => [key, branch?.[key] ?? value]))),
    [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useUnsaved(dirty);
  const close = () => dirty ? setDiscard(true) : onClose();
  const set = (key, value) => {
    setForm(f => ({
      ...f,
      [key]: value
    }));
    setDirty(true);
  };
  const save = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = {
        ...form,
        expected_version: branch?.revision
      };
      if (branch) await apiClient.put(`/branches/${branch.id}`, payload);else await apiClient.post('/branches', payload);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return <><AdminDialog title={branch ? 'Editar sucursal' : 'Nueva sucursal'} description="Registra la sede y sus datos de contacto reales." onClose={close} busy={busy}><form onSubmit={save} className="space-y-5"><div className="lab-admin-grid">{[['name', 'Nombre de la sucursal', true], ['address', 'Dirección', true], ['city', 'Ciudad', true], ['state', 'Estado'], ['zip_code', 'Código postal'], ['country', 'País'], ['phone', 'Teléfono', true], ['email', 'Correo'], ['manager_name', 'Responsable'], ['operating_hours', 'Horario de atención'], ['folio_prefix', 'Identificador de la sede']].map(([key, label, required]) => <Field key={key} label={label}><Input required={required} type={key === 'email' ? 'email' : 'text'} value={form[key] || ''} onChange={e => set(key, e.target.value)} maxLength={key === 'folio_prefix' ? 15 : 300} /></Field>)}</div><div className="flex flex-wrap gap-5"><label className="text-sm flex gap-2"><input type="checkbox" checked={form.is_active} onChange={e => set('is_active', e.target.checked)} />Sucursal activa</label><label className="text-sm flex gap-2"><input type="checkbox" checked={form.is_main} onChange={e => set('is_main', e.target.checked)} />Designar como matriz</label></div><p className="text-sm text-muted-foreground">El identificador organiza este directorio; no cambia los folios de las órdenes. Solo puede existir una matriz activa.</p>{error && <p role="alert" className="text-destructive text-sm">{error}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={close} disabled={busy}>Cancelar</Button><Button disabled={busy} type="submit">{busy ? 'Guardando…' : 'Guardar sucursal'}</Button></div></form></AdminDialog>{discard && <ConfirmClose onStay={() => setDiscard(false)} onDiscard={onClose} />}</>;
}
export default function BranchManagement() {
  const auth = useAdminAccess();
  const [rows, setRows] = useState([]),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [refresh, setRefresh] = useState(0),
    [search, setSearch] = useState(''),
    [status, setStatus] = useState(''),
    [editor, setEditor] = useState(undefined);
  useEffect(() => {
    if (!auth.access?.manage_branches) return;
    let live = true;
    setLoading(true);
    apiClient.get('/branches').then(r => {
      if (live) {
        setRows(r);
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
  }, [auth.access, refresh]);
  const filtered = rows.filter(b => `${b.name} ${b.city} ${b.manager_name}`.toLowerCase().includes(search.toLowerCase()) && (!status || status === 'active' === b.is_active));
  return <AdminPage title="Sucursales" description="Organiza las sedes, los contactos y los responsables de tu laboratorio." icon={Building2} actions={auth.access?.manage_branches && <Button className="lab-hero-button" onClick={() => setEditor(null)}><Plus className="h-4 w-4 mr-2" />Nueva sucursal</Button>}><AccessState {...auth} permission="manage_branches"><section className="lab-panel p-4 flex flex-wrap gap-3"><Input className="flex-1 min-w-[180px]" aria-label="Buscar sucursales" placeholder="Nombre, ciudad o responsable" value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Filtrar sucursales" value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos los estados</option><option value="active">Activas</option><option value="inactive">Inactivas</option></select></section>{error ? <ErrorPanel error={error} retry={() => setRefresh(n => n + 1)} /> : loading ? <p role="status">Cargando sucursales…</p> : !filtered.length ? <div className="lab-panel text-center p-10"><Building2 className="h-8 w-8 mx-auto mb-3 text-primary" /><h2 className="font-semibold">{rows.length ? 'No hay coincidencias' : 'Aún no hay sucursales registradas'}</h2><p className="text-sm text-muted-foreground mt-2">{rows.length ? 'Prueba con otros filtros.' : 'Registra tu matriz con su ubicación y datos reales.'}</p></div> : <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">{filtered.map(b => <article key={b.id} className="lab-panel p-5 flex flex-col gap-3"><div className="flex justify-between items-start gap-2"><h2 className="font-semibold text-lg">{b.name}</h2><span className="lab-admin-status" data-inactive={!b.is_active}>{b.is_active ? 'Activa' : 'Inactiva'}</span></div>{b.is_main && <p className="text-sm text-primary font-medium">Matriz</p>}<p className="text-sm text-muted-foreground">{[b.address, b.city, b.state].filter(Boolean).join(', ')}</p><p className="text-sm">{b.manager_name || 'Responsable sin definir'}</p><p className="text-sm break-all">{[b.phone, b.email].filter(Boolean).join(' · ')}</p><p className="text-xs text-muted-foreground flex-1">{b.operating_hours || 'Horario sin definir'}</p><Button variant="outline" onClick={() => setEditor(b)}>Editar sucursal</Button></article>)}</div>}</AccessState>{editor !== undefined && <Editor branch={editor} onClose={() => {
      setEditor(undefined);
      setRefresh(n => n + 1);
    }} onSaved={() => {
      setEditor(undefined);
      setRefresh(n => n + 1);
    }} />}</AdminPage>;
}
