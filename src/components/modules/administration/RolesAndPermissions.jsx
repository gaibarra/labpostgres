import React, { useEffect, useState } from 'react';
import { ShieldCheck, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiClient } from '@/lib/apiClient';
import { AdminPage, useAdminAccess, AccessState, ErrorPanel, Field, ConfirmClose, useUnsaved, actionLabel } from './shared/AdminUI';
export default function RolesAndPermissions() {
  const auth = useAdminAccess();
  const [rows, setRows] = useState([]),
    [catalog, setCatalog] = useState([]),
    [selected, setSelected] = useState(null),
    [draft, setDraft] = useState(null),
    [dirty, setDirty] = useState(false),
    [switchTo, setSwitchTo] = useState(null),
    [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [refresh, setRefresh] = useState(0);
  useUnsaved(dirty);
  useEffect(() => {
    if (!auth.access?.manage_roles) return;
    let live = true;
    Promise.all([apiClient.get('/roles'), apiClient.get('/roles/catalog')]).then(([r, c]) => {
      if (live) {
        setRows(r);
        setCatalog(c);
        setError('');
        if (!selected && r[0]) {
          setSelected(r[0].role_name);
          setDraft(r[0]);
        }
      }
    }).catch(e => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [auth.access, refresh, selected]);
  const choose = name => {
    if (name === '__reload') {
      setSelected(null);
      setDraft(null);
      setDirty(false);
      setRefresh(n => n + 1);
      return;
    }
    setSelected(name);
    setDraft(rows.find(r => r.role_name === name));
    setDirty(false);
    setMessage('');
  };
  const set = patch => {
    setDraft(d => ({
      ...d,
      ...patch
    }));
    setDirty(true);
    setMessage('');
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = {
        label: draft.label || draft.role_name,
        color_class: ['teal', 'blue', 'violet', 'amber', 'slate'].includes(draft.color_class) ? draft.color_class : 'teal',
        expected_version: draft.revision
      };
      if (draft.role_name !== 'Administrador') payload.permissions = draft.permissions;
      const row = await apiClient.put(`/roles/${encodeURIComponent(draft.role_name)}`, payload);
      setRows(r => r.map(x => x.role_name === row.role_name ? row : x));
      setDraft(row);
      setDirty(false);
      setMessage('Rol guardado. Los permisos se comprobarán en la siguiente operación del usuario.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const modules = catalog.filter(m => `${m.label} ${m.actions.map(actionLabel).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  return <AdminPage title="Roles y permisos" description="Define las tareas disponibles para cada equipo del laboratorio." icon={ShieldCheck}><AccessState {...auth} permission="manage_roles">{error && <ErrorPanel error={error} retry={() => dirty ? setSwitchTo('__reload') : choose('__reload')} />}<section className="lab-panel p-5 space-y-5"><div className="lab-admin-grid"><Field label="Rol a configurar"><select value={selected || ''} onChange={e => dirty ? setSwitchTo(e.target.value) : choose(e.target.value)}>{rows.map(r => <option key={r.role_name} value={r.role_name}>{r.label || r.role_name}</option>)}</select></Field><Field label="Buscar módulo o permiso"><Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Ej. Cotizaciones, resultados, usuarios" /></Field></div>
 {draft && <><div className="lab-admin-grid"><Field label="Nombre visible"><Input maxLength="100" value={draft.label || draft.role_name} onChange={e => set({
                label: e.target.value
              })} /></Field><Field label="Color de identificación"><select value={['teal', 'blue', 'violet', 'amber', 'slate'].includes(draft.color_class) ? draft.color_class : 'teal'} onChange={e => set({
                color_class: e.target.value
              })}>{[['teal', 'Verde'], ['blue', 'Azul'], ['violet', 'Violeta'], ['amber', 'Ámbar'], ['slate', 'Gris']].map(([v, l]) => <option value={v} key={v}>{l}</option>)}</select></Field></div>
 {draft.role_name === 'Administrador' && <p className="rounded-xl border p-4 text-sm">Administrador conserva acceso completo. Puedes cambiar su nombre visible y color.</p>}
 <div className="space-y-4">{modules.map(m => <fieldset key={m.key} className="border rounded-xl p-4"><legend className="px-2 font-semibold text-sm">{m.label}</legend><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{m.actions.map(action => <label className="text-sm flex items-start gap-2" key={action}><input className="mt-1" type="checkbox" disabled={draft.role_name === 'Administrador'} checked={draft.role_name === 'Administrador' || (draft.permissions?.[m.key] || []).includes(action)} onChange={e => {
                    const current = draft.permissions?.[m.key] || [];
                    set({
                      permissions: {
                        ...draft.permissions,
                        [m.key]: e.target.checked ? [...current, action] : current.filter(a => a !== action)
                      }
                    });
                  }} /><span>{actionLabel(action)}</span></label>)}</div></fieldset>)}</div>
 {!modules.length && <p className="text-muted-foreground">No hay permisos que coincidan con la búsqueda.</p>}<footer className="lab-admin-save"><p className="text-sm text-muted-foreground" role="status">{message || (dirty ? 'Hay cambios sin guardar.' : 'Sin cambios pendientes.')}</p><Button disabled={busy || !dirty} onClick={save}><Save className="mr-2 h-4 w-4" />{busy ? 'Guardando…' : 'Guardar rol'}</Button></footer></>}
 </section></AccessState>{switchTo && <ConfirmClose onStay={() => setSwitchTo(null)} onDiscard={() => {
      choose(switchTo);
      setSwitchTo(null);
    }} />}</AdminPage>;
}
