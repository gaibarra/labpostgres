import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Megaphone, RefreshCw } from 'lucide-react';
import { SectionHero } from '@/components/ui/section-hero';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { apiClient } from '@/lib/apiClient';
import '@/styles/marketing.css';
export const STAGES = {nuevo:'Nuevo',contactado:'Contactado',calificado:'Calificado',propuesta:'Propuesta',ganado:'Ganado',perdido:'Perdido'};
export const AUDIENCES = {particular:'Paciente particular',referente:'Referente',institucion:'Institución o empresa'};
export const SOURCES = {manual:'Captura directa',google_organico:'Búsqueda orgánica',google_maps:'Google Maps',google_ads:'Google Ads',facebook:'Facebook',instagram:'Instagram',whatsapp:'WhatsApp',visita:'Visita comercial',evento:'Evento',recomendacion:'Recomendación',otro:'Otro'};
export const money = value => new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(Number(value)||0);
export const dateTime = value => value ? new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : 'Sin fecha';
export function useMarketingData(url) {
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 useEffect(()=>{let live=true;setLoading(true);setError('');apiClient.get(url).then(result=>{if(live)setData(result);}).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[url,revision]);
 return {data,error,loading,reload:()=>setRevision(v=>v+1)};
}
export function MarketingPage({title,description,children,actions,home=false}) {
 return <main className="lab-experience lab-tone-teal lab-page lab-marketing space-y-6">{!home&&<Button asChild variant="ghost"><Link to="/marketing"><ArrowLeft className="mr-2 h-4 w-4"/>Marketing y crecimiento</Link></Button>}<SectionHero icon={Megaphone} eyebrow="CRECIMIENTO DEL LABORATORIO" title={title} actions={actions}><p className="lab-hero-description">{description}</p></SectionHero>{children}</main>;
}
export function MarketingError({error,retry}) {return <div role="alert" className="lab-panel p-5 space-y-3"><p>{error}</p>{retry&&<Button variant="outline" onClick={retry}><RefreshCw className="h-4 w-4 mr-2"/>Reintentar</Button>}</div>;}
export function Field({label,children}) {return <label className="min-w-0 grid gap-2 text-sm font-medium"><span>{label}</span>{children}</label>;}
export function KPI({label,value,detail}) {return <div className="lab-kpi"><p className="text-sm text-muted-foreground">{label}</p><strong className="lab-kpi-value block text-2xl mt-2">{value??'Sin datos'}</strong>{detail&&<p className="text-xs text-muted-foreground mt-2">{detail}</p>}</div>;}
export function MarketingDialog({title,description,children,onClose,busy=false,dirty=false}) {
 const [confirm,setConfirm]=useState(false);
 const close=()=>{if(!busy){if(dirty)setConfirm(true);else onClose();}};
 return <><Dialog open onOpenChange={v=>{if(!v)close();}}><DialogContent className="lab-experience lab-tone-teal lab-marketing max-w-4xl max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{children}<Button type="button" variant="ghost" disabled={busy} onClick={close}>Cerrar</Button></DialogContent></Dialog>{confirm&&<MarketingDialog title="¿Descartar cambios?" description="Todavía hay información sin guardar." onClose={()=>setConfirm(false)}><Button onClick={()=>setConfirm(false)}>Seguir editando</Button><Button variant="outline" onClick={onClose}>Descartar cambios</Button></MarketingDialog>}</>;
}
export function Choices({values,...props}) {return <select {...props}>{Object.entries(values).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>;}
export function Empty({children}) {return <div className="lab-empty-state p-8 text-center text-muted-foreground">{children}</div>;}
