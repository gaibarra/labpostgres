import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, ShieldCheck, LogOut, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SectionHero } from '@/components/ui/section-hero';

export default function ReferrerPortalPage() {
 const tenant=window.location.pathname.split('/')[2]||'';
 const base=`/api/referrer-portal/${encodeURIComponent(tenant)}`;
 const [activation,setActivation]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get('activar')||'');
 const [account,setAccount]=useState(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState(''),[query,setQuery]=useState('');
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[page,setPage]=useState(1);
 const [refresh,setRefresh]=useState(0);
 const [list,setList]=useState(null),[detail,setDetail]=useState(null),[changing,setChanging]=useState(false);
 const timer=useRef(),epoch=useRef(0);
 const clear=useCallback(()=>{epoch.current++;setAccount(null);setList(null);setDetail(null);setChanging(false);setBusy(false);clearTimeout(timer.current);},[]);
 const request=useCallback(async(path,options={})=>{
  const generation=epoch.current;
  const response=await fetch(base+path,{credentials:'same-origin',cache:'no-store',...options,headers:{'Content-Type':'application/json','X-Referrer-Portal':'1',...options.headers}});
  if(generation===epoch.current&&(response.status===401||response.status===403)){clear();}
  if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'No se pudo completar la consulta.');}
  const expiry=response.headers.get('X-Portal-Session-Expires-At');
  if(expiry&&generation===epoch.current){clearTimeout(timer.current);timer.current=setTimeout(()=>{clear();setNotice('Tu sesión venció. Inicia sesión nuevamente.');},Math.max(0,new Date(expiry)-Date.now()));}
  return response;
 },[base,clear]);
 useEffect(()=>{
  window.history.replaceState(null,'',window.location.pathname);
  const controller=new AbortController();
  if(!activation)request('/session',{signal:controller.signal}).then(r=>r.json()).then(r=>setAccount(r.account)).catch(e=>{if(e.name!=='AbortError'&&!e.message.includes('Acceso no válido'))setError(e.message);}).finally(()=>setReady(true));else setReady(true);
  return()=>{controller.abort();clearTimeout(timer.current);};
 },[request]); // activation is consumed once; never persist its secret.
 useEffect(()=>{const id=setTimeout(()=>{setQuery(search.trim());setPage(1);},300);return()=>clearTimeout(id);},[search]);
 useEffect(()=>{
  if(!account)return;
  const controller=new AbortController();const generation=epoch.current;setList(null);setError('');
  const params=new URLSearchParams({search:query,page:String(page)});if(from)params.set('from',from);if(to)params.set('to',to);
  request(`/orders?${params}`,{signal:controller.signal}).then(r=>r.json()).then(data=>{if(generation===epoch.current)setList(data);}).catch(e=>{if(e.name!=='AbortError')setError(e.message);});
  return()=>controller.abort();
 },[account,query,page,from,to,refresh,request]);
 useEffect(()=>{const restored=e=>{if(e.persisted){clear();setNotice('Inicia sesión nuevamente para consultar resultados.');}};window.addEventListener('pageshow',restored);return()=>window.removeEventListener('pageshow',restored);},[clear]);
 const signIn=async event=>{
  event.preventDefault();setBusy(true);setError('');setNotice('');const data=new FormData(event.currentTarget);
  try{
   if(activation){if(data.get('password')!==data.get('confirm'))throw new Error('Las contraseñas no coinciden.');await request('/activate',{method:'POST',body:JSON.stringify({token:activation,password:data.get('password')})});setActivation('');setNotice('Contraseña guardada. Ya puedes iniciar sesión.');}
   else{const response=await request('/session',{method:'POST',body:JSON.stringify({email:data.get('email'),password:data.get('password')})});setAccount((await response.json()).account);setPage(1);}
  }catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const open=async id=>{
  setBusy(true);setError('');setDetail(null);const generation=epoch.current;
  try{const r=await request(`/orders/${id}`);const data=await r.json();if(epoch.current===generation)setDetail(data);}catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const download=async()=>{
  setBusy(true);setError('');const generation=epoch.current;
  try{const response=await request(`/orders/${detail.id}/pdf`);const blob=await response.blob();if(generation!==epoch.current)return;
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`reporte-${String(detail.folio).replace(/[^\w-]/g,'_')}-v${detail.revision}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setDetail(null);setError(e.message);}finally{setBusy(false);}
 };
 const password=async event=>{
  event.preventDefault();setBusy(true);setError('');const data=new FormData(event.currentTarget);
  try{if(data.get('password')!==data.get('confirm'))throw new Error('Las contraseñas no coinciden.');await request('/password',{method:'POST',body:JSON.stringify({currentPassword:data.get('currentPassword'),password:data.get('password')})});clear();setNotice('Contraseña actualizada. Inicia sesión nuevamente.');}catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const date=(value,timeZone)=>value?new Date(value).toLocaleDateString('es-MX',{timeZone:timeZone||'America/Hermosillo'}):'—';
 return <main className="lab-experience lab-page lab-tone-teal min-h-screen bg-muted/40 p-4 sm:p-8"><div className="mx-auto max-w-6xl space-y-6">
  <SectionHero icon={ShieldCheck} eyebrow="Portal de referentes" title={detail?.lab?.name||'Resultados de tus referidos'} actions={account&&<div className="flex flex-wrap gap-2"><Button className="lab-hero-button" variant="outline" onClick={()=>{setChanging(v=>!v);setDetail(null);}}>Cambiar contraseña</Button><Button className="lab-hero-button" variant="outline" onClick={async()=>{try{await request('/session',{method:'DELETE'});}catch(e){setError(e.message);}finally{clear();}}}><LogOut className="mr-2 h-4 w-4"/>Cerrar sesión</Button></div>}>
   <p>{account?`${account.name} · Consulta de resultados validados`:'Acceso personal para médicos e instituciones autorizados por el laboratorio.'}</p>
  </SectionHero>
  {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{error}</div>}
  {notice&&<div role="status" className="lab-panel p-4">{notice}</div>}
  {!ready?<p role="status">Comprobando sesión…</p>:!account?<form key={activation?'activate':'login'} onSubmit={signIn} className="lab-panel mx-auto max-w-md space-y-5 p-6">
   <h2 className="text-xl font-semibold">{activation?'Establece tu contraseña':'Iniciar sesión'}</h2>
   {!activation&&<div><Label htmlFor="portal-email">Correo electrónico</Label><Input id="portal-email" name="email" type="email" autoComplete="username" required maxLength={254}/></div>}
   <div><Label htmlFor="portal-password">Contraseña{activation?' (mínimo 12 caracteres)':''}</Label><Input id="portal-password" name="password" type="password" autoComplete={activation?'new-password':'current-password'} minLength={activation?12:undefined} maxLength={72} required/></div>
   {activation&&<div><Label htmlFor="portal-confirm">Confirma tu contraseña</Label><Input id="portal-confirm" name="confirm" type="password" autoComplete="new-password" required/></div>}
   <Button type="submit" disabled={busy} className="w-full">{busy?'Espera un momento…':activation?'Guardar contraseña':'Entrar'}</Button>
   <p className="text-sm text-muted-foreground">Para obtener acceso o recuperar tu contraseña, solicita un enlace personal al laboratorio. El enlace vence en 24 horas.</p>
  </form>:changing?<form onSubmit={password} className="lab-panel max-w-lg space-y-4 p-6"><h2 className="text-xl font-semibold">Cambiar contraseña</h2>{[['currentPassword','Contraseña actual'],['password','Nueva contraseña (mínimo 12 caracteres)'],['confirm','Confirma la nueva contraseña']].map(([name,label])=><div key={name}><Label htmlFor={name}>{label}</Label><Input id={name} name={name} type="password" autoComplete={name==='currentPassword'?'current-password':'new-password'} minLength={name==='currentPassword'?undefined:12} maxLength={72} required/></div>)}<Button disabled={busy}>Guardar y cerrar sesiones</Button></form>:detail?<section className="lab-panel space-y-5 p-4 sm:p-6">
   <div className="flex flex-wrap items-center justify-between gap-3"><Button variant="outline" onClick={()=>setDetail(null)}>Volver a resultados</Button><Button onClick={download} disabled={busy}><Download className="mr-2 h-4 w-4"/>Descargar PDF</Button></div>
   <div><h2 className="text-xl font-semibold">{detail.patient.full_name}</h2><p className="text-muted-foreground">Folio {detail.folio} · {date(detail.order_date,detail.lab?.timeZone)} · Versión {detail.revision}</p><p className="text-sm">Sexo: {detail.patient.sex||'—'} · Nacimiento: {String(detail.patient.date_of_birth||'—').slice(0,10)}</p></div>
   {detail.studies.map(study=><section key={study.id}><h3 className="mb-2 font-semibold text-primary">{study.name}</h3><div className="hidden overflow-x-auto sm:block"><table className="w-full text-left text-sm"><thead className="bg-muted/40"><tr>{['Parámetro','Resultado','Unidad','Referencia'].map(t=><th key={t} className="p-3">{t}</th>)}</tr></thead><tbody>{study.results.map((r,i)=><tr key={i} className="border-t"><td className="p-3">{r.name}</td><td className="p-3 font-semibold">{String(r.value)}</td><td className="p-3">{r.unit||'—'}</td><td className="whitespace-pre-line p-3">{r.reference||'No aplica'}</td></tr>)}</tbody></table></div><div className="space-y-3 sm:hidden">{study.results.map((r,i)=><div key={i} className="rounded-xl border p-3"><h4 className="font-semibold">{r.name}</h4><p className="my-1 text-lg font-semibold">{String(r.value)} <span className="text-sm font-normal text-muted-foreground">{r.unit||''}</span></p><p className="whitespace-pre-line text-sm"><span className="text-muted-foreground">Referencia: </span>{r.reference||'No aplica'}</p></div>)}</div></section>)}
   {!!detail.antibiogram.length&&<section><h3 className="font-semibold">Antibiograma</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Aislamiento / organismo','Antibiótico','Medición','Interpretación','Notas'].map(t=><th className="p-3" key={t}>{t}</th>)}</tr></thead><tbody>{detail.antibiogram.map((r,i)=><tr key={i} className="border-t"><td className="p-3">{r.isolate} · {r.organism}<p>{r.specimen} · {r.method} · {r.standard} {r.standardVersion}</p></td><td className="p-3">{r.antibiotic}</td><td className="p-3">{r.measure} {r.value} {r.unit}</td><td className="p-3">{r.interpretation}</td><td className="p-3">{r.comments}</td></tr>)}</tbody></table></div></section>}
   {Object.entries(detail.notes).filter(([,v])=>v).map(([key,v])=><p key={key} className="whitespace-pre-line"><strong>{({description:'Descripción',diagnosis:'Diagnóstico',notes:'Observaciones'})[key]}: </strong>{v}</p>)}
  </section>:<section className="lab-panel overflow-hidden">
   <div className="flex flex-wrap gap-4 border-b p-4"><div className="min-w-48 flex-1"><Label htmlFor="portal-search">Paciente o folio</Label><Input id="portal-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar resultados" maxLength={120}/></div><div><Label htmlFor="portal-from">Desde</Label><Input id="portal-from" type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></div><div><Label htmlFor="portal-to">Hasta</Label><Input id="portal-to" type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(1);}}/></div></div>
   {!list?<p className="p-8" role="status">{error?<><span>No se pudieron cargar los resultados. </span><Button variant="outline" onClick={()=>setRefresh(v=>v+1)}>Reintentar</Button></>:'Cargando resultados…'}</p>:!list.data.length?<div className="p-10 text-center"><FileText className="mx-auto mb-3 h-8 w-8 text-primary"/><h2 className="font-semibold">Sin resultados disponibles</h2><p className="text-sm text-muted-foreground">Aquí aparecerán los reportes validados de las órdenes que te correspondan.</p></div>:<ul className="divide-y">{list.data.map(order=><li key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><h3 className="font-semibold">{order.patient_name}</h3><p className="text-sm text-muted-foreground">{order.folio} · {date(order.order_date,order.time_zone)} · Versión {order.revision}</p></div><Button variant="outline" disabled={busy} onClick={()=>open(order.id)}>Ver resultados</Button></li>)}</ul>}
   <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-sm"><span>{list?.total||0} reportes disponibles</span><div className="flex items-center gap-3"><Button variant="outline" disabled={page<=1||!list} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span>Página {page}</span><Button variant="outline" disabled={!list||page*25>=list.total} onClick={()=>setPage(p=>p+1)}>Siguiente</Button></div></div>
  </section>}
 </div></main>;
}
