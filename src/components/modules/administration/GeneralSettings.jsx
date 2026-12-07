import React, { useEffect, useState } from 'react';
import { Settings2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiClient } from '@/lib/apiClient';
import { useSettings } from '@/contexts/SettingsContext';
import LabInfoSettings from './general_settings/LabInfoSettings';
import ReportSettingsTab from './general_settings/ReportSettingsTab';
import IntegrationsSettingsTab from './general_settings/IntegrationsSettingsTab';
import { AdminPage, useAdminAccess, AccessState, ErrorPanel, Field, ConfirmClose, useUnsaved } from './shared/AdminUI';
const tabs = [['labInfo', 'Identidad del laboratorio'], ['reportSettings', 'Documentos y reportes'], ['uiSettings', 'Presentación'], ['regionalSettings', 'Región y horarios'], ['integrations', 'Integraciones']];
const copy = data => ({
  ...data,
  regionalSettings: {
    timeZone: 'America/Hermosillo',
    currencyCode: 'MXN',
    currencySymbol: '$',
    ...data.regionalSettings
  },
  labInfo: {
    ...data.labInfo,
    logoUrl: data.uiSettings?.logoUrl || data.labInfo?.logoUrl || ''
  }
});
export default function GeneralSettings({
  initialActiveTab = 'labInfo'
}) {
  const auth = useAdminAccess();
  const context = useSettings();
  const [saved, setSaved] = useState(null),
    [draft, setDraft] = useState(null),
    [tab, setTab] = useState(initialActiveTab),
    [dirty, setDirty] = useState(false),
    [switchTo, setSwitchTo] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [refresh, setRefresh] = useState(0),
    [editorVersion, setEditorVersion] = useState(0);
  useUnsaved(dirty);
  useEffect(() => {
    if (!auth.access?.settings) return;
    let live = true;
    apiClient.get('/config/administration').then(r => {
      if (live) {
        const value = copy(r);
        setSaved(value);
        setDraft(value);
        setDirty(false);
        setError('');
      }
    }).catch(e => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [auth.access, refresh]);
  const change = (section, key, value) => {
    if (section === 'uiSettings' && key === 'logoUrl' && tab === 'labInfo') section = 'labInfo';
    setDraft(d => ({
      ...d,
      [section]: {
        ...d[section],
        [key]: value
      }
    }));
    setDirty(true);
    setMessage('');
  };
  const choose = key => {
    setEditorVersion(n => n + 1);
    if (key === '__reload') {
      setDirty(false);
      setDraft(null);
      setRefresh(n => n + 1);
      return;
    }
    setTab(key);
    setDraft(saved);
    setDirty(false);
    setMessage('');
    setError('');
  };
  const save = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = copy(await apiClient.put(`/config/section/${tab}`, {
        expected_version: saved.revision,
        value: draft[tab]
      }));
      setSaved(r);
      setDraft(r);
      setDirty(false);
      setMessage('Sección guardada correctamente.');
      await context.refreshSettings?.().catch(() => {});
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const settings = draft ? {
    ...draft,
    uiSettings: {
      ...draft.uiSettings,
      logoUrl: tab === 'labInfo' ? draft.labInfo.logoUrl : draft.uiSettings.logoUrl
    }
  } : null;
  return <AdminPage title="Configuración del laboratorio" description="Revisa y guarda cada sección de forma independiente." icon={Settings2}><AccessState {...auth} permission="settings">{error && <ErrorPanel error={error} retry={() => dirty ? setSwitchTo('__reload') : setRefresh(n => n + 1)} />}
 <div className="lab-panel p-4 flex flex-wrap justify-between gap-3 items-center"><div><h2 className="font-semibold">Suscripción de LabG40</h2><p className="text-sm text-muted-foreground">Consulta tus condiciones comerciales, períodos y pagos.</p></div><Button variant="outline" asChild><a href="/suscripcion">Administrar suscripción</a></Button></div>
 <nav aria-label="Secciones de configuración" className="lab-panel p-3 flex flex-wrap gap-2">{tabs.map(([key, label]) => <Button key={key} variant={tab === key ? 'default' : 'ghost'} aria-current={tab === key ? 'page' : undefined} disabled={busy} onClick={() => {
          if (key !== tab) {
            if (dirty) setSwitchTo(key);else choose(key);
          }
        }}>{label}</Button>)}</nav>
 {!draft ? <p role="status">Cargando configuración…</p> : <form onSubmit={save} className="lab-panel lab-admin-settings p-4 sm:p-6 space-y-5">
 {tab === 'labInfo' && <LabInfoSettings settings={settings} handleInputChange={change} />}
 {tab === 'reportSettings' && <ReportSettingsTab settings={settings} handleInputChange={change} handleCheckboxChange={change} />}
 {tab === 'uiSettings' && <section className="space-y-4"><h2 className="text-lg font-semibold">Presentación de documentos</h2><Field label="Dirección del logotipo"><Input value={draft.uiSettings?.logoUrl || ''} onChange={e => change('uiSettings', 'logoUrl', e.target.value)} /></Field><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!draft.uiSettings?.logoIncludesLabName} onChange={e => change('uiSettings', 'logoIncludesLabName', e.target.checked)} />El logotipo ya incluye el nombre del laboratorio</label><p className="text-sm text-muted-foreground">La preferencia personal de tema se cambia desde el encabezado de la aplicación.</p></section>}
 {tab === 'regionalSettings' && <section className="space-y-5"><h2 className="text-lg font-semibold">Región y horarios</h2><div className="lab-admin-grid"><Field label="Zona horaria"><select value={draft.regionalSettings?.timeZone || 'America/Hermosillo'} onChange={e => change('regionalSettings', 'timeZone', e.target.value)}>{[...new Set([draft.regionalSettings?.timeZone, 'America/Hermosillo', 'America/Mexico_City', 'America/Cancun', 'America/Tijuana', 'America/Ciudad_Juarez', 'UTC'].filter(Boolean))].map(t => <option key={t}>{t}</option>)}</select></Field><Field label="Moneda"><Input required pattern="[A-Z]{3}" maxLength="3" value={draft.regionalSettings?.currencyCode || 'MXN'} onChange={e => change('regionalSettings', 'currencyCode', e.target.value.toUpperCase())} /></Field><Field label="Símbolo de moneda"><Input required maxLength="5" value={draft.regionalSettings?.currencySymbol || '$'} onChange={e => change('regionalSettings', 'currencySymbol', e.target.value)} /></Field></div><p className="text-sm text-muted-foreground">Cambiar la zona horaria conserva las fechas ya registradas. Los importes existentes no se convierten al cambiar la moneda.</p></section>}
 {tab === 'integrations' && <><p className="rounded-xl border p-4 text-sm">“Configurado” indica que hay datos guardados; no confirma una conexión verificada. Las claves existentes se conservan al dejar su campo vacío.</p><IntegrationsSettingsTab key={`${saved.revision}-${editorVersion}`} settings={settings} handleInputChange={change} /></>}
 <footer className="lab-admin-save"><p role="status" className="text-sm text-muted-foreground">{message || (dirty ? 'Hay cambios sin guardar en esta sección.' : 'Sin cambios pendientes.')}</p><div className="flex gap-2"><Button type="button" variant="outline" disabled={!dirty || busy} onClick={() => setSwitchTo(tab)}>Descartar cambios</Button><Button type="submit" disabled={!dirty || busy}><Save className="mr-2 h-4 w-4" />{busy ? 'Guardando…' : 'Guardar sección'}</Button></div></footer></form>}
 </AccessState>{switchTo && <ConfirmClose onStay={() => setSwitchTo(null)} onDiscard={() => {
      choose(switchTo);
      setSwitchTo(null);
    }} />}</AdminPage>;
}
