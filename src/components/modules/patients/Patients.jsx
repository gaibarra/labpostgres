import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Users, UserPlus, Search, FileText, Plus } from 'lucide-react';
import { SectionHero } from '@/components/ui/section-hero';
import { apiClient } from '@/lib/apiClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Card, CardContent } from '@/components/ui/card';
import PatientForm from './PatientForm';
import PortalAccessDialog from './PortalAccessDialog';
import { birthLabel, ageLabel, recordLabel } from './patientDisplay';

export default function Patients() {
  const navigate=useNavigate(), location=useLocation();
  const [params,setParams]=useSearchParams();
  const [search,setSearch]=useState(params.get('search')||'');
  const searchTimer=useRef(null);
  const [permissions,setPermissions]=useState(null),[accessError,setAccessError]=useState('');
  const [rows,setRows]=useState([]),[total,setTotal]=useState(0),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const [editing,setEditing]=useState(null),[formOpen,setFormOpen]=useState(false),[saving,setSaving]=useState(false),[dirty,setDirty]=useState(false),[share,setShare]=useState(null),[notice,setNotice]=useState('');
  const requestId=useRef(0);
  const page=Math.max(1,Number(params.get('page'))||1), archived=params.get('archived')||'false', pageSize=15;
  const searchQuery=params.get('search')||'';
  const access=useCallback(()=>{setAccessError('');apiClient.get('/patients/access').then(setPermissions).catch(e=>setAccessError(e.message));},[]);
  useEffect(()=>{access();},[access]);
  useEffect(()=>{setSearch(searchQuery);clearTimeout(searchTimer.current);return()=>clearTimeout(searchTimer.current);},[searchQuery]);
  const changeSearch=value=>{setSearch(value);clearTimeout(searchTimer.current);searchTimer.current=setTimeout(()=>setParams(prev=>{const next=new URLSearchParams(prev);next.set('page','1');if(value.trim())next.set('search',value.trim());else next.delete('search');return next;},{replace:true}),300);};
  const load=useCallback(async()=>{
    if(!permissions?.read)return;
    const id=++requestId.current;setLoading(true);setError('');
    try{const result=await apiClient.get(`/patients?${new URLSearchParams({page:String(page),pageSize:String(pageSize),search:searchQuery,archived})}`);if(id!==requestId.current)return;setRows(result.data||[]);setTotal(result.meta?.total||0);const last=Math.max(1,Math.ceil((result.meta?.total||0)/pageSize));if(page>last)setParams(prev=>{const next=new URLSearchParams(prev);next.set('page',String(last));return next;},{replace:true});}
    catch(e){if(id===requestId.current){setError(e.message);setRows([]);}}
    finally{if(id===requestId.current)setLoading(false);}
  },[permissions,page,searchQuery,archived,setParams]);
  useEffect(()=>{load();return()=>{requestId.current++;};},[load]);
  const openForm=useCallback(patient=>{setEditing(patient);setDirty(false);setFormOpen(true);setNotice('');},[]);
  useEffect(()=>{if(params.get('action')!=='new'||!permissions)return;if(permissions.create)openForm(null);setParams(prev=>{const next=new URLSearchParams(prev);next.delete('action');return next;},{replace:true});},[params,permissions,openForm,setParams]);
  const closeForm=()=>{if(saving)return;if(dirty&&!window.confirm('Tienes cambios sin guardar. ¿Deseas descartarlos?'))return;setFormOpen(false);setDirty(false);};
  useEffect(()=>{if(!dirty)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
  const save=async(patient,newOrder)=>{if(saving)return;setSaving(true);try{const {id,...body}=patient;const result=id?await apiClient.put(`/patients/${id}`,body):await apiClient.post('/patients',body);setDirty(false);setFormOpen(false);setNotice('Paciente guardado correctamente.');if(newOrder){navigate('/orders',{state:{newPatientId:result.id}});}else await load();}catch(e){setNotice(e.message);}finally{setSaving(false);}};
  const archive=async patient=>{const archivedNext=!patient.archived_at;if(!window.confirm(archivedNext?'Se conservarán las órdenes y resultados; los accesos privados quedarán revocados. ¿Archivar paciente?':'¿Restaurar este paciente para nuevas atenciones?'))return;setSaving(true);try{await apiClient.patch(`/patients/${patient.id}/archive`,{archived:archivedNext});setNotice(archivedNext?'Paciente archivado.':'Paciente restaurado.');await load();}catch(e){setNotice(e.message);}finally{setSaving(false);}};
  const remove=async patient=>{if(!window.confirm(`¿Eliminar definitivamente a ${patient.full_name}? Solo será posible si no tiene registros asociados.`))return;setSaving(true);try{await apiClient.delete(`/patients/${patient.id}`);setNotice('Paciente eliminado.');await load();}catch(e){setNotice(e.message);}finally{setSaving(false);}};
  const setPage=value=>setParams(prev=>{const next=new URLSearchParams(prev);next.set('page',String(value));return next;});
  const phoneLink=number=>{const text=String(number||'').trim(),digits=text.replace(/\D/g,'');return text.startsWith('+')&&digits.length>=10&&digits.length<=15?`https://wa.me/${digits}`:null;};
  return <div className="lab-experience lab-page space-y-5">
    <SectionHero icon={Users} eyebrow="Atención y seguimiento" title="Pacientes" actions={permissions?.create&&<Button className="lab-hero-button" onClick={()=>openForm(null)}><UserPlus aria-hidden="true" className="mr-2 h-4 w-4" />Nuevo Paciente</Button>}>
      <p className="lab-hero-description">Cada paciente, una historia. Encuentra su expediente y continúa con su atención.</p>
    </SectionHero>
    {accessError?<div role="alert">{accessError}<Button onClick={access} variant="outline">Reintentar permisos</Button></div>:!permissions?<p role="status">Consultando permisos…</p>:!permissions.read?<p>No tienes permiso para consultar pacientes.</p>:<>
      <div className="lab-search-bar flex flex-col gap-3 sm:flex-row"><div className="relative min-w-0 flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-primary" /><Input className="pl-9" aria-label="Buscar pacientes" placeholder="Nombre, expediente, correo o teléfono…" value={search} onChange={e=>changeSearch(e.target.value)} /></div><label className="flex shrink-0 items-center gap-2 text-sm">Mostrar<select value={archived} onChange={e=>{const value=e.target.value;setParams(prev=>{const next=new URLSearchParams(prev);next.set('archived',value);next.set('page','1');return next;});}} className="rounded-md border bg-background p-2"><option value="false">Activos</option><option value="true">Archivados</option><option value="all">Todos</option></select></label></div>
      {error?<div role="alert" className="rounded border p-4">{error}<Button variant="outline" onClick={load} className="ml-3">Reintentar</Button></div>:loading?<p role="status">Buscando pacientes…</p>:!rows.length?<Card className="lab-panel"><CardContent className="p-8 text-center"><span className="lab-icon mb-3"><Users aria-hidden="true" className="h-5 w-5" /></span><h2 className="font-semibold">No se encontraron pacientes</h2><p className="mt-1 text-sm text-muted-foreground">Prueba otro nombre o revisa los expedientes archivados antes de crear uno nuevo.</p></CardContent></Card>:<div className="lab-stagger space-y-3">{rows.map(patient=>{
        const tones=['teal','blue','violet'];
        const tone=tones[Array.from(String(patient.id)).reduce((sum,char)=>sum+char.charCodeAt(0),0)%tones.length];
        const words=String(patient.full_name||'').trim().split(/\s+/);
        const initials=[words[0],words.length>1?words[words.length-1]:''].map(word=>Array.from(word||'')[0]||'').join('').toLocaleUpperCase();
        return <Card key={patient.id} className={`lab-panel lab-patient-card lab-lift lab-tone-${tone}`}><CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3"><span className="lab-avatar" aria-hidden="true">{initials||<Users className="h-5 w-5" />}</span><div className="min-w-0">
            <p className="lab-record-number">{recordLabel(patient)}{patient.archived_at?' · Archivado':''}</p>
            <Link className="lab-patient-name block break-words text-lg font-semibold hover:underline" to={`/patients/${patient.id}/history`} state={{returnTo:location.pathname+location.search}}>{patient.full_name}</Link>
            <p className="mt-1 text-sm">{birthLabel(patient.date_of_birth)}{ageLabel(patient.date_of_birth)?` · ${ageLabel(patient.date_of_birth)}`:''} · {patient.sex==='M'?'Masculino':patient.sex==='F'?'Femenino':'Sexo no registrado'}</p>
            <p className="mt-1 break-words text-sm text-muted-foreground">{patient.phone_number||'Sin teléfono'}{patient.email?` · ${patient.email}`:''}</p>
          </div></div>
        <div className="flex shrink-0 flex-wrap gap-2">{permissions.newOrder&&!patient.archived_at&&<Button size="sm" asChild><Link to="/orders" state={{newPatientId:patient.id}}><Plus aria-hidden="true" className="mr-1.5 h-4 w-4" />Nueva orden</Link></Button>}<Button size="sm" variant="outline" asChild><Link to={`/patients/${patient.id}/history`} state={{returnTo:location.pathname+location.search}}><FileText aria-hidden="true" className="mr-1.5 h-4 w-4" />Ver expediente</Link></Button>{permissions.update&&<Button size="sm" variant="outline" onClick={()=>openForm(patient)}>Editar</Button>}
          <details className="relative"><summary className="cursor-pointer rounded border px-3 py-1.5 text-sm">Más acciones</summary><div className="mt-2 flex flex-col items-start gap-2 rounded border bg-card p-3 lg:absolute lg:right-0 lg:z-20 lg:w-56">
            {permissions.shareHistory&&!patient.archived_at&&<Button size="sm" variant="ghost" onClick={()=>setShare(patient)}>Dar acceso al historial</Button>}
            {patient.email&&<a className="px-3 text-sm underline" href={`mailto:${encodeURIComponent(patient.email)}`}>Abrir correo</a>}
            {phoneLink(patient.phone_number)&&<a className="px-3 text-sm underline" href={phoneLink(patient.phone_number)} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>}
            {permissions.update&&<Button size="sm" variant="ghost" disabled={saving} onClick={()=>archive(patient)}>{patient.archived_at?'Restaurar':'Archivar'}</Button>}{permissions.delete&&<Button size="sm" variant="ghost" className="text-red-600" disabled={saving} onClick={()=>remove(patient)}>Eliminar sin registros</Button>}
          </div></details>
        </div></CardContent></Card>; })}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><p>{total?`Mostrando ${(page-1)*pageSize+1}–${Math.min(page*pageSize,total)} de ${total}`:'0 pacientes'}</p><div className="flex items-center gap-2"><Button size="sm" variant="outline" onClick={()=>setPage(page-1)} disabled={loading||page<=1}>Anterior</Button><span>Página {page} de {Math.max(1,Math.ceil(total/pageSize))}</span><Button size="sm" variant="outline" onClick={()=>setPage(page+1)} disabled={loading||page*pageSize>=total}>Siguiente</Button></div></div>
    </>}
    {notice&&!formOpen&&<p role="status" className="rounded-lg border p-3 text-sm">{notice}</p>}
    <Dialog open={formOpen} onOpenChange={open=>{if(!open)closeForm();}}><DialogContent className="lab-experience lab-patient-dialog sm:max-w-3xl"><DialogHeader><DialogTitle>{editing?'Editar paciente':'Nuevo Paciente'}</DialogTitle><DialogDescription>Confirma la identidad y los datos de contacto. El correo es opcional.</DialogDescription></DialogHeader>{notice&&<p role="alert" className="text-sm text-red-600">{notice}</p>}<PatientForm patient={editing} onSave={save} onCancel={closeForm} isLoading={saving} onDirtyChange={setDirty} canCreateOrder={permissions?.newOrder&&!editing?.archived_at} canCheckDuplicates={permissions?.read} /></DialogContent></Dialog>
    {share&&<PortalAccessDialog patient={share} onClose={()=>setShare(null)} />}
  </div>;
}
