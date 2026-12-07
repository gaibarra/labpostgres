import React, { useEffect, useState } from 'react';
import { HeartPulse, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import HistoryView from '@/components/patient-history/HistoryView';

export default function PatientPortalPage() {
  const tenant = window.location.pathname.split('/')[2];
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('access') || '');
  const [code,setCode]=useState('');
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [checking,setChecking]=useState(true);
  const request = async (path, options={}) => {
    const response = await fetch(`/api/patient-portal/${encodeURIComponent(tenant)}/${path}`, { credentials:'same-origin', cache:'no-store', ...options, headers:{'Content-Type':'application/json',...options.headers} });
    const result=response.status===204 ? null : await response.json();
    if (!response.ok) throw new Error(result?.error || 'No se pudo completar la solicitud.');
    return result;
  };
  useEffect(()=>{
    const meta=document.createElement('meta');meta.name='referrer';meta.content='no-referrer';document.head.appendChild(meta);
    document.title='Mis resultados | Laboratorio';
    // Remove credentials from the address bar immediately; never persist them in storage.
    window.history.replaceState(null,'',window.location.pathname);
    let active=true;
    // An invitation always asks for its code; do not show a different patient's previous session.
    if (token) { setChecking(false); return ()=>{ active=false;meta.remove(); }; }
    request('history').then(result=>{if(active)setData(result);}).catch(()=>{}).finally(()=>{if(active)setChecking(false);});
    return ()=>{active=false;meta.remove();};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{
    if (!data) return;
    const remaining = new Date(data.sessionExpiresAt) - new Date(data.serverTime);
    const timeout=setTimeout(()=>{setData(null);setError('Tu sesión terminó. Abre de nuevo el enlace del laboratorio para continuar.');},Number.isFinite(remaining) ? Math.max(0,remaining) : 30*60*1000);
    return ()=>clearTimeout(timeout);
  },[data]);
  const login=async e=>{e.preventDefault();setBusy(true);setError('');try{await request('session',{method:'POST',body:JSON.stringify({token,code})});setCode('');setData(await request('history'));}catch(err){setError(err.message);}finally{setBusy(false);}};
  const logout=async()=>{setBusy(true);try{await request('session',{method:'DELETE'});setData(null);setError('Sesión cerrada. Puedes volver a entrar con tu enlace y código.');}catch{setError('No se pudo cerrar la sesión. Intenta de nuevo.');}finally{setBusy(false);}};
  return <div className="lab-experience lab-portal min-h-screen">
    <header className="lab-portal-header px-4 py-4 print:hidden"><div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3"><strong className="flex items-center gap-3"><span className="lab-icon"><HeartPulse aria-hidden="true" className="h-5 w-5" /></span>{data?.lab?.name || 'Mi historial de laboratorio'}</strong>{data&&<Button variant="outline" onClick={logout} disabled={busy}>Cerrar sesión</Button>}</div></header>
    <main className="mx-auto max-w-4xl px-4 py-8">
      {checking ? <p role="status">Preparando tu espacio…</p> : data ? <><HistoryView data={data} publicView /><p className="mt-6 text-xs text-muted-foreground">Por privacidad, la sesión dura hasta 30 minutos. Cierra sesión al terminar en dispositivos compartidos.</p>{error&&<p role="alert" className="mt-3">{error}</p>}</> : <section className="lab-panel lab-portal-welcome lab-page mx-auto max-w-md rounded-2xl border p-6 sm:p-8">
        <span className="lab-icon mb-5 h-14 w-14"><ShieldCheck aria-hidden="true" className="h-7 w-7" /></span><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">Bienvenido a tu espacio</p><h1 className="text-2xl font-semibold tracking-tight">Tus resultados, a tu alcance</h1><p className="mt-3 text-sm text-muted-foreground">Ingresa el código de 8 dígitos que te entregó el laboratorio junto con tu enlace privado.</p>
        <form onSubmit={login} className="mt-6 space-y-4"><label className="block text-sm font-medium">Código de acceso<Input type="password" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,8))} minLength={8} maxLength={8} required disabled={busy || !token} className="mt-2 text-xl tracking-widest" /></label>
          <Button type="submit" className="w-full" disabled={busy || !token || code.length!==8}>{busy ? 'Abriendo tu historial…' : 'Ver mis resultados'}</Button></form>
        {!token&&<p className="mt-4 text-sm">Abre el enlace completo que te proporcionó el laboratorio. Si venció, solicita uno nuevo.</p>}
        {error&&<p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        <p className="mt-6 text-xs text-muted-foreground">El enlace vence a los 30 días. Solo podrás consultar los resultados publicados de tu expediente.</p>
      </section>}
    </main>
  </div>;
}
