import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiClient } from '@/lib/apiClient';
import { useSettings } from '@/contexts/SettingsContext';
import { FinancePage, Field, ErrorPanel, FinanceDialog } from './shared/FinanceUI';
export default function TaxConfiguration() {
  const settings = useSettings();
  const [saved, setSaved] = useState(null),
    [draft, setDraft] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false),
    [message, setMessage] = useState('');
  useEffect(() => {
    apiClient.get('/config/administration').then(r => {
      setSaved(r);
      setDraft({
        ivaRate: 0,
        pricesIncludeIva: false,
        regimenFiscal: '',
        ...r.taxSettings
      });
    }).catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    const warn = e => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const change = (k, v) => {
    setDraft(d => ({
      ...d,
      [k]: v
    }));
    setDirty(true);
    setMessage('');
  };
  const save = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await apiClient.put('/config/section/taxSettings', {
        value: {
          ...draft,
          ivaRate: Number(draft.ivaRate)
        },
        expected_version: saved.revision
      });
      setSaved(r);
      setDraft(r.taxSettings);
      setDirty(false);
      setError('');
      setMessage('Preferencias fiscales guardadas.');
      await settings.refreshSettings?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return <FinancePage title="Configuración fiscal" description="Revisa las preferencias fiscales del laboratorio. Los importes históricos permanecen como fueron registrados.">{error && <ErrorPanel error={error} />} {draft && <form onSubmit={save} className="lab-panel p-5 space-y-5"><p className="text-sm text-muted-foreground">Estas preferencias no recalculan órdenes ni activan el timbrado de CFDI.</p><div className="grid sm:grid-cols-2 gap-4"><Field label="Tasa de IVA configurada (%)"><Input required type="number" min="0" max="100" step="0.01" value={draft.ivaRate} onChange={e => change('ivaRate', e.target.value)} /></Field><Field label="Clave de régimen fiscal"><Input maxLength={50} value={draft.regimenFiscal || ''} onChange={e => change('regimenFiscal', e.target.value)} /></Field></div><label className="flex gap-2 text-sm"><input type="checkbox" checked={draft.pricesIncludeIva} onChange={e => change('pricesIncludeIva', e.target.checked)} />Los precios configurados incluyen IVA</label><p className="text-sm" role="status">{message || (dirty ? 'Hay cambios sin guardar.' : 'Sin cambios pendientes.')}</p><div className="flex flex-wrap gap-3"><Button type="button" variant="outline" disabled={!dirty || busy} onClick={() => setDiscard(true)}>Descartar cambios</Button><Button type="submit" disabled={!dirty || busy}>{busy ? 'Guardando…' : 'Guardar preferencias'}</Button></div></form>}{discard && <FinanceDialog title="¿Descartar los cambios?" description="Se recuperarán los últimos valores guardados." onClose={() => setDiscard(false)}><Button onClick={() => {
        setDraft({
          ivaRate: 0,
          pricesIncludeIva: false,
          ...saved.taxSettings
        });
        setDirty(false);
        setDiscard(false);
      }}>Descartar cambios</Button></FinanceDialog>}</FinancePage>;
}
