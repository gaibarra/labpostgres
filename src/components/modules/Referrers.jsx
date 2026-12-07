import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Users } from 'lucide-react';
import EmptyState from '@/components/ui/EmptyState';
import { apiClient } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import ReferrerPortalManagement from './referrers/ReferrerPortalManagement';
import ReferrersHeader from './referrers/ReferrersHeader';
import ReferrersTable from './referrers/ReferrersTable';
import ReferrersCardView from './referrers/ReferrersCardView';
import ReferrerFormDialog from './referrers/ReferrerFormDialog';
import DeleteReferrerDialog from './referrers/DeleteReferrerDialog';
import ReferrerHelpDialog from './referrers/ReferrerHelpDialog';
import PriceListModal from './referrers/PriceListModal';
import ReferrerPriceListPDFModal from './referrers/ReferrerPriceListPDFModal';

export default function Referrers() {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState('directory');
  const [permissions, setPermissions] = useState(null);
  const [accessError, setAccessError] = useState('');
  const [referrers, setReferrers] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [form, setForm] = useState(undefined);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [sheetData, setSheetData] = useState(null);
  const [sheetError, setSheetError] = useState('');
  const [sheetLoading, setSheetLoading] = useState(false);
  const sheetRequest = useRef(0);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    apiClient.get('/referrers/access').then(data => { if (alive) {setPermissions(data);setAccessError('');} }).catch(e => { if(alive) setAccessError(e.message); });
    return () => { alive = false; };
  }, [user, refresh]);
  useEffect(() => { const timer = setTimeout(() => {setQuery(search.trim());setPage(1);}, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    if (!permissions?.read) return;
    let alive = true;
    setLoading(true);setError('');
    const params = new URLSearchParams({search:query,entity_type:type,page:String(page),pageSize:String(pageSize)});
    apiClient.get(`/referrers?${params}`).then(result => {
      if (!alive) return;
      const count = result.page?.total || 0;
      setReferrers(result.data || []);setTotal(count);
      if (page > Math.max(1,Math.ceil(count/pageSize))) setPage(Math.max(1,Math.ceil(count/pageSize)));
    }).catch(e => { if(alive) setError(e.message); }).finally(() => { if(alive) setLoading(false); });
    return () => {alive=false;};
  }, [permissions?.read, query, type, page, pageSize, refresh]);
  const loadSheet = useCallback(async selected => {
    const request = ++sheetRequest.current;
    setSheetLoading(true);setSheetError('');
    try { const data = await apiClient.get(`/referrers/${selected.id}/prices`); if(request===sheetRequest.current) setSheetData(data); }
    catch(e) {if(request===sheetRequest.current) setSheetError(e.message);}
    finally {if(request===sheetRequest.current) setSheetLoading(false);}
  }, []);
  const openSheet = (referrer, mode) => {setSheetData(null);setSheet({id:referrer.id,name:referrer.name,mode});loadSheet(referrer);};
  const closeSheet = () => {sheetRequest.current++;setSheet(null);setSheetData(null);};
  const save = async data => {
    setBusy(true);
    const {id,...fields} = data;
    try {
      if(id) await apiClient.put(`/referrers/${id}`,fields); else await apiClient.post('/referrers',fields);
      setForm(undefined);setRefresh(v=>v+1);toast({title:id?'Referente actualizado':'Referente registrado'});
    } finally {setBusy(false);}
  };
  const remove = async () => {
    setBusy(true);
    try {await apiClient.delete(`/referrers/${deleting.id}`);setDeleting(null);setRefresh(v=>v+1);toast({title:'Referente eliminado'});}
    catch(e) {toast({title:'No se pudo eliminar',description:e.status===409?'Este referente tiene órdenes o cotizaciones y se conserva para proteger su historial.':e.message,variant:'destructive'});}
    finally {setBusy(false);}
  };
  const rowProps = {referrers, permissions, onEdit:setForm, onDelete:setDeleting, onPrices:r=>openSheet(r,'prices'), onPDF:r=>openSheet(r,'pdf'), onQuote:r=>navigate(`/quotes?referrerId=${r.id}`)};
  return <div className="lab-experience lab-page lab-referrers lab-tone-teal space-y-6">
    <ReferrersHeader showFilters={tab==='directory'} search={search} onSearch={setSearch} type={type} onType={v=>{setType(v);setPage(1);}} permissions={permissions} onNew={()=>setForm(null)} onHelp={()=>setHelp(true)} />
    {permissions?.manage_portal && <div className="flex flex-wrap gap-2" role="tablist" aria-label="Gestión de referentes"><Button role="tab" aria-selected={tab==='directory'} variant={tab==='directory'?'default':'outline'} onClick={()=>setTab('directory')}>Directorio</Button><Button role="tab" aria-selected={tab==='portal'} variant={tab==='portal'?'default':'outline'} onClick={()=>setTab('portal')}>Acceso a resultados</Button></div>}
    {tab==='portal'&&permissions?.manage_portal ? <ReferrerPortalManagement/> : <>
    {accessError ? <div className="lab-panel p-6" role="alert">No se pudieron consultar tus permisos. <Button variant="outline" onClick={()=>setRefresh(v=>v+1)}>Reintentar</Button></div> : permissions && !permissions.read ? <div className="lab-panel p-6">No tienes permiso para consultar referentes.</div> : <section className="lab-panel overflow-hidden" aria-label="Directorio de referentes">
      <div className="lab-panel-heading flex flex-wrap items-center justify-between gap-3 p-4"><div><h2 className="font-semibold">Directorio de referentes</h2><p className="text-sm text-muted-foreground">Datos de contacto, tarifas y cotizaciones en un solo lugar.</p></div><span className="lab-status">{total} referentes</span></div>
      {loading ? <div className="flex justify-center gap-3 p-12" role="status"><Loader2 className="h-5 w-5 animate-spin text-primary" />Cargando referentes…</div> : error ? <div className="p-8 space-y-3" role="alert"><p>No se pudo cargar el directorio. {error}</p><Button variant="outline" onClick={()=>setRefresh(v=>v+1)}>Reintentar</Button></div> : !referrers.length ? <div className="text-center p-4 space-y-3"><EmptyState icon={Users} className="lab-referrer-empty" title={query||type?'Sin coincidencias':'Aún no hay referentes'} description={query||type?'Prueba otro nombre, teléfono o tipo.':'Registra un médico o institución para gestionar sus tarifas.'}/>{(query||type)&&<Button variant="outline" onClick={()=>{setSearch('');setQuery('');setType('');setPage(1);}}>Limpiar filtros</Button>}</div> : <><div className="hidden md:block"><ReferrersTable {...rowProps}/></div><div className="md:hidden"><ReferrersCardView {...rowProps}/></div></>}
      <div className="flex flex-wrap gap-3 justify-between items-center border-t p-4 text-sm"><span>{total ? `${(page-1)*pageSize+1}–${Math.min(page*pageSize,total)} de ${total}` : '0 referentes'}</span><div className="flex flex-wrap items-center gap-2"><label htmlFor="ref-page-size">Por página</label><select id="ref-page-size" className="rounded-md border bg-background p-2" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1);}}>{[25,50,100].map(n=><option key={n}>{n}</option>)}</select><Button variant="outline" size="sm" disabled={page===1||loading} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span aria-live="polite">{page} / {Math.max(1,Math.ceil(total/pageSize))}</span><Button variant="outline" size="sm" disabled={page*pageSize>=total||loading} onClick={()=>setPage(p=>p+1)}>Siguiente</Button></div></div>
    </section>}
    </>}
    <ReferrerFormDialog isOpen={form!==undefined} referrer={form} onOpenChange={open=>{if(!open)setForm(undefined);}} onSave={save} isSubmitting={busy}/>
    <DeleteReferrerDialog isOpen={!!deleting} onOpenChange={open=>{if(!open&&!busy)setDeleting(null);}} referrerToDelete={deleting} onConfirmDelete={remove} isSubmitting={busy}/>
    <ReferrerHelpDialog open={help} onOpenChange={setHelp}/>
    {sheet?.mode==='prices'&&<PriceListModal isOpen onOpenChange={open=>{if(!open)closeSheet();}} name={sheet.name} data={sheetData} loading={sheetLoading} error={sheetError} canUpdate={permissions?.update} onRetry={()=>loadSheet(sheet)} onSaved={()=>{loadSheet(sheet);setRefresh(v=>v+1);}}/>}
    {sheet?.mode==='pdf'&&<ReferrerPriceListPDFModal isOpen onOpenChange={open=>{if(!open)closeSheet();}} name={sheet.name} data={sheetData} loading={sheetLoading} error={sheetError} onRetry={()=>loadSheet(sheet)}/>}
  </div>;
}
