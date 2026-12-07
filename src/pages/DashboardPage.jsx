import React, { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, ArrowUpRight, CalendarDays, CheckCircle2, Clock3, FlaskConical, PackageCheck, RefreshCw, Search, Users, Layers3, Stethoscope } from 'lucide-react';
import { SectionHero } from '@/components/ui/section-hero';
import { useMediaQuery } from '@/hooks/useMediaQuery';

import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useDashboardStats } from '@/hooks/useDashboardStats';
import { useLazyRecharts } from '@/hooks/useLazyRecharts';
import { QuickActions, StatusBreakdown, ValueKPIs } from '@/components/dashboard';

const metricVisuals = { 'orders-today': ['blue', CalendarDays], pending: ['amber', Clock3], processing: ['violet', FlaskConical], concluded: ['teal', CheckCircle2], ready: ['emerald', PackageCheck] };
const catalogVisuals = { patients: ['teal', Users], studies: ['blue', FlaskConical], packages: ['violet', Layers3], referrers: ['emerald', Stethoscope] };
const statusTones = { Pendiente: 'amber', Procesando: 'violet', Concluida: 'teal', Reportada: 'blue', Entregada: 'emerald', Cancelada: 'amber' };

function SectionError({ label, retry }) {
  return <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
    <p>No se pudo actualizar {label}. Los datos de esta sección no están disponibles.</p>
    <Button onClick={() => retry()} variant="outline" size="sm" className="mt-2">Reintentar {label}</Button>
  </div>;
}
function OrdersList({ orders, attention, isLoading, context }) {
  const time = date => date ? new Intl.DateTimeFormat('es-MX', { timeZone: context.timeZone || 'America/Hermosillo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(date)) : '—';
  const age = date => {
    if (!date) return '—';
    const hours = Math.max(0, Math.floor((new Date(context.generatedAt || Date.now()) - new Date(date)) / 3600000));
    return hours < 1 ? 'Menos de 1 h' : hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d ${hours % 24} h`;
  };
  return <div className="overflow-x-auto"><Table>
    <TableHeader><TableRow><TableHead>Folio</TableHead><TableHead>Paciente</TableHead><TableHead>Estado</TableHead><TableHead>{attention ? 'Antigüedad' : 'Fecha de orden'}</TableHead><TableHead>Acción</TableHead></TableRow></TableHeader>
    <TableBody>{isLoading ? <TableRow><TableCell colSpan={5}>Cargando órdenes…</TableCell></TableRow> : !orders.length ?
      <TableRow><TableCell colSpan={5}>{attention ? 'No hay órdenes pendientes por atender' : 'Sin órdenes recientes'}</TableCell></TableRow> : orders.map(order => {
        const to = `/orders?search=${encodeURIComponent(order.id)}&highlight=${order.id}#order-${order.id}`;
        return <TableRow key={order.id}>
          <TableCell><Link className="text-primary underline" to={to}>{order.folio || 'Sin folio'}</Link></TableCell>
          <TableCell className="min-w-[160px]">{order.patient_name || order.patient?.full_name || '—'}</TableCell>
          <TableCell><span className={`lab-status lab-tone-${statusTones[order.status] || 'blue'}`}>{order.status || 'Sin estado'}</span></TableCell>
          <TableCell title={time(order.order_date)}>{attention ? age(order.order_date) : time(order.order_date)}</TableCell>
          <TableCell><Button variant="outline" size="sm" asChild><Link to={to}>Ver orden</Link></Button></TableCell>
        </TableRow>;
      })}</TableBody>
  </Table></div>;
}
function ActivityChart({ data }) {
  const gradientId = useId();
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const { recharts, isLoading, error } = useLazyRecharts();
  if (isLoading) return <p role="status">Cargando gráfica…</p>;
  if (error || !recharts) return <p>La gráfica no está disponible. Consulta el detalle diario.</p>;
  const { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } = recharts;
  return <div aria-label="Gráfica de órdenes por día"><ResponsiveContainer width="100%" height={230}>
    <BarChart data={data}><defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#14b8a6" /><stop offset="100%" stopColor="#2563eb" /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" opacity={0.12} />
      <XAxis dataKey="date" tickFormatter={value => value.slice(5)} fontSize={11} minTickGap={25} />
      <YAxis allowDecimals={false} width={35} /><Tooltip contentStyle={{ borderRadius: 12, background: 'hsl(var(--card))', color: 'hsl(var(--foreground))', borderColor: 'hsl(var(--border))' }} cursor={{ fill: 'hsl(var(--primary) / .06)' }} /><Bar dataKey="orders" name="Órdenes" fill={`url(#${gradientId})`} radius={[5, 5, 0, 0]} isAnimationActive={!reduceMotion} animationDuration={550} />
    </BarChart>
  </ResponsiveContainer></div>;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState('');
  const d = useDashboardStats(user, days);
  const { permissions: p, context, stats } = d;
  const orderLink = filters => `/orders?${new URLSearchParams(Object.fromEntries(Object.entries({ ...filters, ...(filters.from || filters.until ? { timeZone: context.timeZone } : {}) }).filter(([, value]) => value != null)))}`;
  const periodLink = status => orderLink({ from: context.since, until: context.until, status });
  const userName = [user?.profile?.first_name, user?.profile?.last_name].filter(Boolean).join(' ') || user?.email;
  const operational = [
    ['orders-today', 'Órdenes de Hoy', stats?.ordersToday, 'Todas las órdenes del día', orderLink({ from: context.today, until: context.until })],
    ['pending', 'Pendientes', stats?.pending, 'Todas las fechas', orderLink({ status: 'Pendiente', until: context.until })],
    ['processing', 'En proceso', stats?.processing, 'Todas las fechas', orderLink({ status: 'Procesando', until: context.until })],
    ['concluded', 'Concluidas', stats?.concluded, 'Pendientes de reportar', orderLink({ status: 'Concluida', until: context.until })],
    ['ready', 'Por entregar', stats?.ready, 'Órdenes reportadas', orderLink({ status: 'Reportada', until: context.until })]
  ];
  const catalog = [
    ['patients', 'patientsRead', 'Pacientes Registrados', '/patients'], ['studies', 'studiesRead', 'Estudios Disponibles', '/studies'],
    ['packages', 'packagesRead', 'Paquetes Disponibles', '/packages'], ['referrers', 'referrersRead', 'Médicos Referentes', '/referrers']
  ].filter(([, permission]) => p[permission]);
  return <div className="lab-experience lab-page space-y-6">
    <SectionHero icon={Activity} eyebrow="Tu laboratorio, en un vistazo" title="Dashboard Principal" actions={<>
      <label className="text-sm">Periodo <select value={days} onChange={e => setDays(Number(e.target.value))} className="ml-2 p-2">
        {[7, 30, 90].map(value => <option key={value} value={value}>Últimos {value} días</option>)}
      </select></label>
      <Button onClick={d.mutate} disabled={d.isRefreshing} variant="outline" size="sm" className="lab-hero-button"><RefreshCw aria-hidden="true" className={`mr-2 h-4 w-4 ${d.isRefreshing ? 'animate-spin' : ''}`} />Actualizar</Button>
    </>}>
      <p className="lab-hero-description break-words">{context.labName || 'Laboratorio'} · {userName}{user?.profile?.role ? ` (${user.profile.role})` : ''}</p>
      {context.localDate && <p className="lab-hero-meta">{context.localDate} · {context.timeZone}</p>}
    </SectionHero>
    {d.accessError ? <SectionError label="permisos del dashboard" retry={d.mutate} /> : d.isLoadingAccess ? <p role="status">Cargando dashboard…</p> : <>
      <QuickActions permissions={p} />
      {p.ordersRead && <form onSubmit={e => { e.preventDefault(); if (search.trim()) navigate(orderLink({ search: search.trim() })); }} className="lab-search-bar flex gap-2">
        <Input aria-label="Buscar por folio o paciente" placeholder="Buscar por folio o paciente…" value={search} onChange={e => setSearch(e.target.value)} />
        <Button type="submit" variant="outline" disabled={!search.trim()}><Search className="mr-2 h-4 w-4" />Buscar</Button>
      </form>}
      {p.ordersRead && <>
        {d.statsError ? <SectionError label="actividad" retry={d.retry.stats} /> : <>
          <div className="lab-stagger grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 xl:grid-cols-5">{operational.map(([id, label, value, description, to]) => {
            const [tone, Icon] = metricVisuals[id];
            return <Link key={id} to={to} aria-label={`${label}. Ir a la sección`} className={`lab-kpi lab-lift lab-tone-${tone}`}>
              <div className="mb-3 flex items-center justify-between"><span className="lab-icon"><Icon aria-hidden="true" className="h-5 w-5" /></span><ArrowUpRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" /></div>
              <p className="text-sm font-medium">{label}</p><p data-testid={`stat-${id}`} className="lab-kpi-value my-1 text-3xl font-bold">{d.isLoadingStats ? '…' : value ?? '—'}</p><p className="text-xs text-muted-foreground">{description}</p>
            </Link>;
          })}</div>
          {stats?.generatedAt && <p className="text-xs text-muted-foreground">Actividad actualizada: {new Intl.DateTimeFormat('es-MX', { timeZone: stats.timeZone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(stats.generatedAt))}. Actualización automática cada minuto.</p>}
        </>}
        <Card className="lab-panel"><CardHeader className="lab-panel-heading flex flex-row flex-wrap items-center justify-between gap-2"><div><CardTitle className="text-lg">Por atender</CardTitle><p className="mt-1 text-sm text-muted-foreground">Las 10 órdenes abiertas más antiguas · todas las fechas</p></div><Button asChild variant="outline" size="sm"><Link to={orderLink({ attention: '1', until: context.until })}>Ver pendientes</Link></Button></CardHeader><CardContent>
          {d.attentionError ? <SectionError label="pendientes" retry={d.retry.attention} /> : <OrdersList orders={d.attentionOrders} attention isLoading={d.isLoadingAttention} context={context} />}
        </CardContent></Card>
        {!d.statsError && <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lab-panel lab-tone-blue lg:col-span-2"><CardHeader className="lab-panel-heading"><CardTitle className="text-lg">Órdenes por día · últimos {days} días</CardTitle><p className="text-sm text-muted-foreground">{stats?.ordersPeriod ?? '—'} órdenes · incluye canceladas</p></CardHeader><CardContent>
            {d.isLoadingStats ? <p>Cargando actividad…</p> : <><ActivityChart data={stats?.dailyOrders || []} /><details className="mt-3"><summary className="cursor-pointer text-sm text-primary">Ver detalle diario</summary><ul className="mt-2 grid max-h-52 grid-cols-2 gap-2 overflow-auto text-sm">{stats?.dailyOrders?.map(row => <li key={row.date}>{row.date}: {row.orders}</li>)}</ul></details></>}
            <p className="mt-4 text-sm">Reportadas o entregadas: <strong>{stats?.completionRate == null ? '—' : `${stats.completionRate}%`}</strong> de las órdenes del periodo, incluyendo canceladas en el total.</p>
          </CardContent></Card>
          <StatusBreakdown {...stats?.statusSummary} isLoading={d.isLoadingStats} statusLink={periodLink} />
        </div>}
      </>}
      {p.financeRead && (d.financeError ? <SectionError label="finanzas" retry={d.retry.finance} /> : <ValueKPIs finance={d.finance} isLoading={d.isLoadingFinance} days={days} />)}
      {p.ordersRead && <Card className="lab-panel"><CardHeader className="lab-panel-heading"><CardTitle className="text-lg">Órdenes Recientes</CardTitle></CardHeader><CardContent>
        {d.recentError ? <SectionError label="órdenes recientes" retry={d.retry.recent} /> : <OrdersList orders={d.recentOrders} isLoading={d.isLoadingRecent} context={context} />}
      </CardContent></Card>}
      {p.ordersRead && !d.statsError && !!stats?.topStudies?.length && <Card className="lab-panel"><CardHeader className="lab-panel-heading"><CardTitle className="text-lg">Estudios y paquetes más solicitados</CardTitle><p className="text-sm text-muted-foreground">Últimos {days} días · apariciones en órdenes no canceladas · no desglosa componentes de paquetes</p></CardHeader><CardContent><ul className="space-y-2">{stats.topStudies.map((item, i) => <li key={`${item.type}:${item.id || i}`} className="flex justify-between gap-4 rounded-lg bg-primary/5 px-3 py-3 text-sm"><span>{item.study_name} <span className="text-muted-foreground">({item.type === 'package' ? 'Paquete' : item.type === 'study' ? 'Estudio' : 'Sin clasificar'})</span></span><strong>{item.count}</strong></li>)}</ul></CardContent></Card>}
      {!!catalog.length && <section aria-label="Resumen de registros"><h2 className="mb-3 text-lg font-semibold">Catálogo y registros</h2><div className="lab-stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{catalog.map(([id, , label, to]) => {
        const [tone, Icon] = catalogVisuals[id];
        return <div key={id} className={`lab-panel lab-tone-${tone} flex items-start gap-3 border p-4`}><span className="lab-icon"><Icon aria-hidden="true" className="h-5 w-5" /></span><div><Link aria-label={`${label}. Ir a la sección`} to={to} className="text-sm font-medium hover:underline">{label}</Link><p data-testid={`stat-${id}`} className="lab-kpi-value mt-1 text-2xl font-semibold">{d.isLoadingCounts ? '…' : d.counts[id]?.error ? 'No disponible' : d.counts[id]?.value ?? '—'}</p>{d.counts[id]?.error && <Button variant="ghost" size="sm" onClick={() => d.retry.counts()}>Reintentar conteos</Button>}</div></div>;
      })}</div></section>}
      {!Object.values(p).some(Boolean) && <p>No tienes permisos para consultar los módulos del dashboard.</p>}
    </>}
  </div>;
}
