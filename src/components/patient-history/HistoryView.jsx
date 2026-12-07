import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HeartPulse, TrendingUp } from 'lucide-react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useLazyRecharts } from '@/hooks/useLazyRecharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const dateLabel = (value, timezone, options = { dateStyle: 'medium' }) => {
  if (!value) return 'Fecha no registrada';
  try { return new Intl.DateTimeFormat('es-MX', { timeZone: timezone || 'America/Hermosillo', ...options }).format(new Date(value)); }
  catch { return String(value).slice(0,10); }
};
function Trend({ rows, unit, timezone }) {
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const { recharts, isLoading, error } = useLazyRecharts();
  if (isLoading) return <p role="status">Preparando tu gráfica…</p>;
  if (!recharts || error) return <p>La gráfica no está disponible. Puedes consultar los valores en la lista.</p>;
  const { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } = recharts;
  const data = [...rows].sort((a,b) => new Date(a.date)-new Date(b.date)).map(r => ({ date: dateLabel(r.date,timezone), value: r.numericValue }));
  return <div className="h-64" aria-label={`Evolución en ${unit}`}><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ left: 8, right: 20, top: 10, bottom: 10 }}><CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.12} /><XAxis dataKey="date" fontSize={11} /><YAxis width={48} /><Tooltip contentStyle={{ borderRadius: 12, background: 'hsl(var(--card))', color: 'hsl(var(--foreground))', borderColor: 'hsl(var(--border))' }} /><Line dataKey="value" name={unit} type="linear" stroke="#0d9488" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} isAnimationActive={!reduceMotion} animationDuration={500} /></LineChart></ResponsiveContainer></div>;
}
export default function HistoryView({ data, publicView = false }) {
  const container = useRef(null);
  useEffect(() => {
    let previous = [];
    const prepare = () => { if (previous.length) return; previous = [...(container.current?.querySelectorAll('details') || [])].map(el => [el,el.open]); previous.forEach(([el]) => { el.open = true; }); };
    const restore = () => { previous.forEach(([el,open]) => { el.open = open; }); previous = []; };
    window.addEventListener('beforeprint',prepare); window.addEventListener('afterprint',restore);
    return () => { window.removeEventListener('beforeprint',prepare); window.removeEventListener('afterprint',restore); };
  },[]);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [series, setSeries] = useState('');
  const results = data.results || [];
  let timezone = data.lab?.timezone || 'America/Hermosillo';
  try { new Intl.DateTimeFormat('en-CA', { timeZone: timezone }); }
  catch { timezone = 'America/Hermosillo'; }
  const filtered = useMemo(() => results.filter(r => {
    const date = r.date ? new Date(r.date) : null;
    const day = date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(date) : null;
    return (!from || (day && day >= from)) && (!until || (day && day <= until)) && `${r.studyName} ${r.parameterName} ${r.folio}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  }), [results, search, from, until, timezone]);
  const groups = useMemo(() => {
    const map = new Map();
    for (const r of filtered) { const key = r.orderId || `${r.folio}:${r.date}`; if (!map.has(key)) map.set(key, { ...r, items: [] }); map.get(key).items.push(r); }
    return [...map.values()];
  }, [filtered]);
  const seriesOptions = useMemo(() => [...new Map(filtered.filter(r => r.seriesKey && Number.isFinite(r.numericValue)).map(r => [r.seriesKey, r])).values()], [filtered]);
  const chartRows = filtered.filter(r => r.seriesKey === series && Number.isFinite(r.numericValue) && r.date && Number.isFinite(new Date(r.date).getTime()));
  return <div ref={container} className="lab-experience lab-page space-y-5">
    <Card className="lab-panel lab-history-identity"><CardContent className="p-5 sm:p-6"><span className="lab-icon mb-3"><HeartPulse aria-hidden="true" className="h-5 w-5" /></span><p className="text-sm font-medium text-primary">{publicView ? 'Tu espacio de resultados' : 'Expediente del paciente'}</p>
      <h1 className="mt-1 text-2xl font-semibold break-words">{data.patient.full_name}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Expediente P{String(data.patient.record_number || '').padStart(6,'0')} · {data.orders?.length || groups.length} órdenes con resultados</p>
      <p className="mt-2 text-sm text-muted-foreground">{publicView ? 'Encuentra tus estudios, consulta cada resultado y revisa su evolución.' : 'Consulta resultados conservando su valor y metadatos registrados.'}</p>
      {data.patient.archived_at && <p className="mt-2 text-amber-700">Expediente archivado</p>}
      {publicView && !!groups.length && <Button variant="outline" className="mt-4 print:hidden" onClick={()=>window.print()}>Imprimir o guardar PDF</Button>}
      {publicView && <p className="hidden print:block mt-3 text-sm">Resumen de consulta del historial. Solicita al laboratorio los informes oficiales de tus estudios.</p>}
    </CardContent></Card>
    <section aria-label="Filtros del historial" className="lab-search-bar grid gap-3 sm:grid-cols-3 print:hidden">
      <label className="text-sm">Buscar estudio, parámetro o folio<Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Ej. glucosa" className="mt-1" /></label>
      <label className="text-sm">Desde<Input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="mt-1" /></label>
      <label className="text-sm">Hasta<Input type="date" value={until} onChange={e=>setUntil(e.target.value)} className="mt-1" /></label>
      {(search || from || until) && <Button variant="outline" onClick={()=>{setSearch('');setFrom('');setUntil('');setSeries('');}}>Quitar filtros</Button>}
    </section>
    {from && until && from>until && <p role="alert">La fecha inicial debe ser anterior a la fecha final.</p>}
    {!!seriesOptions.length && <Card className="lab-panel lab-tone-violet print:hidden"><CardHeader className="lab-panel-heading"><CardTitle className="flex items-center gap-3 text-lg"><span className="lab-icon"><TrendingUp aria-hidden="true" className="h-5 w-5" /></span>Evolución de tus resultados</CardTitle></CardHeader><CardContent>
      <label className="text-sm">Selecciona un parámetro<select value={series} onChange={e=>setSeries(e.target.value)} className="mt-2 block w-full min-w-0 rounded-md border bg-background p-2"><option value="">Elegir parámetro…</option>{seriesOptions.map(r=><option key={r.seriesKey} value={r.seriesKey}>{r.parameterName} · {r.studyName} · {r.unit}{r.method ? ` · ${r.method}` : ''}</option>)}</select></label>
      {series && chartRows.length>1 ? <Trend rows={chartRows} unit={chartRows[0].unit} timezone={timezone} /> : <p className="mt-3 text-sm text-muted-foreground">{series ? 'Necesitamos al menos dos resultados comparables para mostrar la evolución.' : 'Compara valores del mismo parámetro, estudio, unidad y método registrado.'}</p>}
    </CardContent></Card>}
    {!groups.length ? <Card><CardContent className="p-6"><h2 className="font-semibold">{results.length ? 'No hay coincidencias con estos filtros' : 'Aún no hay resultados disponibles'}</h2><p className="mt-2 text-sm text-muted-foreground">{results.length ? 'Prueba otro estudio o amplía las fechas.' : publicView ? 'Tus resultados aparecerán aquí cuando el laboratorio los publique.' : 'Este expediente aún no tiene resultados en los estados consultables.'}</p></CardContent></Card> : groups.map((group,i)=><details key={group.orderId || `${group.folio}:${group.date}`} open={i===0} className="lab-history-visit border shadow-sm print:block">
      <summary className="cursor-pointer p-4 sm:p-5 focus-visible:outline-primary"><span className="font-semibold">{dateLabel(group.date,timezone)}</span><span className="ml-3 text-sm text-muted-foreground">Folio {group.folio || 'sin folio'}</span><p className="mt-1 ml-4 text-sm text-muted-foreground">{new Set(group.items.map(r=>r.studyName)).size} estudios · {group.items.length} resultados{!publicView ? ` · ${group.status}` : ''}</p></summary>
      <div className="divide-y border-t">{group.items.map((r,index)=><article key={`${r.parameterId}:${index}`} className="grid gap-2 p-4 sm:grid-cols-[1fr_auto] sm:p-5">
        <div><p className="text-xs text-muted-foreground">{r.studyName}</p><h3 className="font-medium">{r.parameterName}</h3></div>
        <p className="text-xl font-semibold break-words">{r.result}<span className="ml-2 text-sm font-normal text-muted-foreground">{r.unit || 'Unidad no conservada'}</span></p>
        <p className="text-sm text-muted-foreground sm:col-span-2">Referencia registrada: {r.refRange || 'No conservada en este resultado'}</p>
      </article>)}</div>
    </details>)}
    <p className="text-xs text-muted-foreground">Los resultados históricos sin unidad o referencia registrada se muestran tal como se conservaron. No se completan con datos actuales del catálogo.</p>
    {publicView && <div className="rounded-xl bg-sky-50 p-5 text-sky-950 dark:bg-sky-950 dark:text-sky-100"><h2 className="font-semibold">¿Tienes alguna duda?</h2><p className="mt-1 text-sm">Tu profesional de salud puede ayudarte a interpretar los resultados junto con tus antecedentes.</p>{data.lab?.phone && <p className="mt-2 text-sm">Contacto del laboratorio: {data.lab.phone}</p>}</div>}
  </div>;
}
