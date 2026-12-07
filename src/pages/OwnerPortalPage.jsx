import React, { useCallback, useEffect, useState } from 'react';
import { Building2, BarChart3, Users, MapPin, CreditCard, ListTodo, Settings2, ShieldCheck, LogOut, RefreshCw, Plus, ArrowUpRight, Activity, Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SectionHero } from '@/components/ui/section-hero';
import { Badge, DetailDialog, Empty, Field, FormDialog, Metric, Notice, Resource, STAGES, date, label, money, useResource } from '@/components/platform/PlatformUI';
import '@/styles/platform.css';
const NAV = [['overview', 'Resumen', BarChart3], ['prospects', 'Prospectos', Users], ['directory', 'Directorio por ciudad', MapPin], ['tenants', 'Laboratorios', Building2], ['billing', 'Suscripciones y pagos', CreditCard], ['operations', 'Trabajos y seguimiento', ListTodo], ['settings', 'Configuración', Settings2], ['audit', 'Auditoría', ShieldCheck]];
async function request(path, {
  method = 'GET',
  body,
  csrf
} = {}) {
  const r = await fetch(`/api/platform${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(csrf ? {
        'X-Platform-CSRF': csrf
      } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  let data;
  try {
    data = await r.json();
  } catch {
    throw new Error('El portal todavía no está habilitado en este servidor.');
  }
  if (!r.ok) throw Object.assign(new Error(data.error || 'No fue posible completar la operación.'), {
    status: r.status
  });
  return data;
}
export default function OwnerPortalPage() {
  const [session, setSession] = useState(null),
    [checking, setChecking] = useState(true),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState('overview'),
    [revision, setRevision] = useState(0),
    [form, setForm] = useState(null),
    [detail, setDetail] = useState(null),
    [notice, setNotice] = useState(''),
    [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    request('/session').then(setSession).catch(e => {
      if (e.status !== 401) setError(e.message);
    }).finally(() => setChecking(false));
  }, []);
  const api = useCallback((path, options) => request(path, {
    ...options,
    csrf: session?.csrf
  }).catch(e => {
    if (e.status === 401) setSession(null);
    throw e;
  }), [session?.csrf]);
  const refresh = () => setRevision(v => v + 1);
  const act = async (path, body = {}, method = 'POST') => {
    setBusy(true);
    setError('');
    try {
      const data = await api(path, {
        method,
        body
      });
      refresh();
      return data;
    } catch (e) {
      setError(e.message);
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const action = (...args) => act(...args).catch(() => {});
  const openForm = (title, fields, onSubmit, description, submit) => setForm({
    title,
    fields,
    onSubmit,
    description,
    submit
  });
  const context = {
    api,
    revision,
    act,
    action,
    openForm,
    setDetail,
    setNotice,
    busy,
    refresh
  };
  if (checking) return <main className="lab-experience platform-auth"><p role="status">Comprobando acceso…</p></main>;
  if (!session) return <main className="lab-experience platform-auth"><div className="lab-panel platform-login"><ShieldCheck className="h-9 w-9 text-primary" /><p className="lab-hero-eyebrow mt-5">LABG40 · PROPIETARIO</p><h1 className="text-2xl font-bold mt-2">Administra el crecimiento</h1><p className="text-muted-foreground mt-2 mb-6">Acceso independiente para gestionar laboratorios, adaptación y suscripciones.</p><form className="space-y-4" onSubmit={async e => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setBusy(true);
        setError('');
        try {
          setSession(await request('/session', {
            method: 'POST',
            body: Object.fromEntries(data)
          }));
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }}><Field label="Correo del propietario"><input name="email" type="email" autoComplete="username" required /></Field><Field label="Contraseña"><input name="password" type="password" autoComplete="current-password" required /></Field><Field label="Código del autenticador o de recuperación"><input name="code" autoComplete="one-time-code" required /></Field>{error && <Notice error>{error}</Notice>}<Button disabled={busy} className="w-full">{busy ? 'Verificando…' : 'Entrar al portal'}</Button></form><p className="mt-5 text-xs text-muted-foreground">La cuenta del propietario se configura en el servidor. Las cuentas de administrador de un laboratorio tienen su propio acceso.</p></div></main>;
  const current = NAV.find(n => n[0] === tab);
  return <div className="lab-experience platform-shell"><aside className={`platform-sidebar ${navOpen ? 'is-open' : ''}`}><a href="/propietario" className="platform-brand"><span className="platform-mark"><Building2 /></span><span>LabG40<small>Portal del propietario</small></span></a><nav aria-label="Administración de la plataforma">{NAV.map(([id, text, Icon]) => <button key={id} onClick={() => {
          setTab(id);
          setDetail(null);
          setError('');
          setNotice('');
          setNavOpen(false);
        }} aria-current={tab === id ? 'page' : undefined}><Icon className="h-4 w-4" />{text}</button>)}</nav><div className="platform-owner"><p>{session.owner.email}</p><Button variant="ghost" onClick={async () => {
          try {
            await api('/session', {
              method: 'DELETE'
            });
            setSession(null);
          } catch (e) {
            setError(e.message);
          }
        }}><LogOut className="h-4 w-4 mr-2" />Cerrar sesión</Button></div></aside><main className="platform-main"><div className="platform-topbar"><Button variant="outline" className="platform-menu" onClick={() => setNavOpen(v => !v)} aria-expanded={navOpen}><Menu className="h-4 w-4 mr-2" />Menú</Button><span>Plataforma / {current[1]}</span><Button variant="ghost" onClick={refresh} disabled={busy}><RefreshCw className="h-4 w-4 mr-2" />Actualizar</Button></div><SectionHero icon={current[2]} eyebrow="LABG40 · ADMINISTRACIÓN CENTRAL" title={current[1]}><p>{{
            overview: 'Una vista del crecimiento, la adaptación y la salud comercial de tu plataforma.',
            prospects: 'Convierte cada contacto en una relación con un siguiente paso claro.',
            directory: 'Prepara la red local de cada laboratorio con datos verificables.',
            tenants: 'Acompaña a cada laboratorio desde su preparación hasta su operación.',
            billing: 'Tres meses para adaptarse. Cobros mensuales y condiciones por laboratorio.',
            operations: 'Supervisa procesos pendientes y mantén al día cada seguimiento.',
            settings: 'Define las condiciones comerciales y verifica tus integraciones.',
            audit: 'Consulta quién realizó cada cambio en la administración central.'
          }[tab]}</p></SectionHero>{error && <Notice error>{error}</Notice>}{notice && <Notice>{notice}</Notice>}
 <div className="space-y-6 mt-6">{tab === 'overview' && <Overview {...context} />} {tab === 'prospects' && <Prospects {...context} />} {tab === 'directory' && <Directory {...context} />} {tab === 'tenants' && <Tenants {...context} />} {tab === 'billing' && <Billing {...context} />} {tab === 'operations' && <Operations {...context} />} {tab === 'settings' && <Settings {...context} />} {tab === 'audit' && <Audit {...context} />}</div></main>{form && <FormDialog {...form} onClose={() => setForm(null)} />} {detail && <DetailDialog title={detail.title} description={detail.description} onClose={() => setDetail(null)}>{detail.content}</DetailDialog>}</div>;
}
function Overview(c) {
  const state = useResource(c.api, '/overview', c.revision);
  return <Resource state={state}>{d => <><div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4"><Metric title="Laboratorios operando" value={d.contracts.filter(x => ['active', 'trial', 'exempt', 'unmanaged'].includes(x.state)).reduce((a, x) => a + x.count, 0)} detail="Incluye gratuitos y exentos" /><Metric title="En adaptación gratuita" value={d.contracts.find(x => x.state === 'trial')?.count || 0} /><Metric title="Cobrado neto acumulado" value={money(d.finances.collected_cents)} /><Metric title="Saldo pendiente" value={money(d.finances.debt_cents)} detail="La suspensión requiere tu decisión" /></div><div className="grid xl:grid-cols-2 gap-6"><section className="lab-panel p-5"><h2>Atención comercial</h2>{!d.alerts.length && <Empty>No hay alertas pendientes.</Empty>}{d.alerts.map(a => <article className="platform-row" key={a.id}><div><strong>{a.slug}</strong><p>{a.message}</p><small>{date(a.created_at)}</small></div><Button variant="outline" disabled={c.busy} onClick={() => c.action(`/alerts/${a.id}`, {}, 'PATCH')}>Revisado</Button></article>)}</section><section className="lab-panel p-5"><h2>Próximos seguimientos</h2><Tasks tasks={d.tasks} {...c} /></section></div></>}</Resource>;
}
function Tasks({
  tasks,
  ...c
}) {
  return tasks.length ? tasks.map(t => <article className="platform-row" key={t.id}><div><strong>{t.title}</strong><p>{t.name}</p><small className={new Date(t.due_at) < new Date() ? 'text-amber-700' : ''}>{date(t.due_at)}</small></div><Button variant="outline" disabled={c.busy} onClick={() => c.action(`/tasks/${t.id}`, {}, 'PATCH')}>Completar</Button></article>) : <Empty>Programa el siguiente paso de cada prospecto.</Empty>;
}
function Tenants(c) {
  const s = useResource(c.api, '/tenants', c.revision),
    cities = useResource(c.api, '/cities', c.revision),
    [q, setQ] = useState('');
  return <><Field label="Buscar laboratorio"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Nombre del laboratorio" /></Field><Resource state={s}>{rows => <div className="grid lg:grid-cols-2 gap-5">{rows.filter(t => t.slug.toLowerCase().includes(q.toLowerCase())).map(t => <section className="lab-panel p-5 space-y-4" key={t.id}><div className="flex justify-between gap-3"><h2>{t.slug}</h2><Badge value={t.state} /></div><div className="grid grid-cols-2 gap-4 text-sm"><div><span className="text-muted-foreground">Mensualidad</span><strong className="block">{t.state === 'exempt' ? 'Sin costo' : money(t.price_cents)}</strong>{t.next_price_cents !== null && <small>Próximo período: {money(t.next_price_cents)}</small>}</div><div><span className="text-muted-foreground">Saldo pendiente</span><strong className="block">{money(t.debt_cents)}</strong></div><div className="col-span-2">Fin de adaptación: {date(t.trial_ends_at)}</div></div>{t.provider_sync === 'pause_pending' && <Notice error>La pausa del cobro en Mercado Pago sigue pendiente.</Notice>}<div className="platform-actions">{!t.activated_at && <Button variant="outline" onClick={() => c.openForm('Ciudad del laboratorio', [{
              name: 'city_id',
              label: 'Ciudad',
              options: Object.fromEntries((cities.data || []).map(x => [x.id, `${x.name}, ${x.state}`])),
              value: t.city_id,
              required: true
            }], v => c.act(`/tenants/${t.id}/city`, v, 'PATCH'), 'La zona horaria comercial queda fijada al iniciar la adaptación.')}>Ciudad</Button>}<Button variant="outline" onClick={() => c.setDetail({
              title: `Uso y adaptación · ${t.slug}`,
              content: <TenantUsage tenant={t} {...c} />
            })}><Activity className="h-4 w-4 mr-2" />Uso y adaptación</Button>{['unmanaged', 'preparation'].includes(t.state) && <Button onClick={() => c.openForm(`Activar ${t.slug}`, [{
              name: 'confirm',
              label: 'Confirmo el inicio de los tres meses gratuitos',
              type: 'checkbox',
              required: true
            }], () => c.act(`/tenants/${t.id}/activate`), `La mensualidad será ${money(t.price_cents)} desde el cuarto mes. La activación inicia hoy.`, 'Activar comercialmente')}>Iniciar adaptación</Button>}{['trial', 'active'].includes(t.state) && <Button variant="outline" onClick={() => c.openForm('Suspender operación', [{
              name: 'reason',
              label: 'Motivo de suspensión',
              type: 'textarea',
              required: true
            }], v => c.act(`/tenants/${t.id}/suspend`, v), 'Se conservará la consulta de resultados y el acceso a pagos. Se solicitará pausar nuevos cobros.')}>Suspender</Button>}{t.state === 'suspended' && <Button disabled={Number(t.debt_cents) > 0 || t.provider_sync === 'pause_pending'} onClick={() => c.openForm('Reactivar laboratorio', [{
              name: 'confirm',
              label: 'Reactivar la operación y el cobro mensual',
              type: 'checkbox',
              required: true
            }], () => c.act(`/tenants/${t.id}/reactivate`), 'No se concede un nuevo período gratuito.')}>Reactivar</Button>}{t.state !== 'exempt' && <Button variant="outline" onClick={() => c.openForm('Cambiar mensualidad', [{
              name: 'price',
              label: 'Importe final mensual (MXN)',
              type: 'number',
              min: 0,
              step: 0.01,
              value: t.next_price_cents !== null ? t.next_price_cents / 100 : t.price_cents / 100,
              required: true
            }], v => c.act(`/tenants/${t.id}/price`, {
              price_cents: Math.round(v.price * 100)
            }, 'PATCH'), 'El cambio se aplica al siguiente período aún no emitido.')}>Tarifa</Button>}<Button variant="outline" onClick={() => c.openForm('Invitación del administrador', [{
              name: 'email',
              label: 'Correo del administrador inicial',
              type: 'email',
              required: true
            }], async v => {
              const d = await c.act(`/tenants/${t.id}/invitation`, v);
              c.setDetail({
                title: 'Invitación de acceso',
                content: <ShareLink url={d.url} text="Enlace personal válido por siete días. Compártelo con el administrador registrado." />
              });
            }, 'Se generará un enlace personal. No se envía correo automáticamente.')}>Invitar</Button><Button variant="ghost" asChild><a href={`/login?tenant=${encodeURIComponent(t.slug)}`} target="_blank" rel="noreferrer">Acceso al laboratorio<ArrowUpRight className="h-4 w-4 ml-1" /></a></Button></div></section>)}{!rows.length && <Empty>Prepara tu primer laboratorio desde Prospectos.</Empty>}</div>}</Resource></>;
}
function TenantUsage({
  tenant: t,
  ...c
}) {
  const m = t.metrics;
  return <div className="space-y-5">{t.usage_error && <Notice error>No se pudo actualizar el uso. Los últimos datos conservan su fecha de medición.</Notice>}<p className="text-sm text-muted-foreground">Medición: {date(t.measured_at)}</p>{t.limits_sync === 'pending' && <Notice>Los nuevos límites están pendientes de aplicación. Consulta el trabajo en procesos.</Notice>}{m ? <div className="grid grid-cols-2 gap-3">{[['users', 'Usuarios activos'], ['branches', 'Sucursales activas'], ['monthly_orders', 'Órdenes del mes'], ['storage_bytes', 'Archivos (bytes)'], ['database_bytes', 'Base de datos (bytes)'], ['real_orders', 'Órdenes desde activación'], ['finalized_reports', 'Reportes finalizados'], ['active_days', 'Días con actividad en 30 días']].map(([key, text]) => <Metric key={key} title={text} value={Number(m[key] || 0).toLocaleString('es-MX')} detail={['users', 'branches', 'monthly_orders', 'storage_bytes'].includes(key) ? `Límite: ${t.limits[key] ?? 'Sin límite'}` : null} />)}</div> : <Empty>La primera medición todavía no está disponible.</Empty>}<p>Invitación aceptada: {date(t.adoption.invitation_accepted_at)}</p><div className="platform-actions"><Button variant="outline" onClick={() => c.openForm('Límites del laboratorio', [['users', 'Usuarios activos', 1], ['branches', 'Sucursales activas', 1], ['monthly_orders', 'Órdenes por mes', 0], ['storage_bytes', 'Archivos en bytes', 0]].map(([name, label, min]) => ({
        name,
        label,
        type: 'number',
        min,
        value: t.limits[name],
        placeholder: 'Sin límite'
      })), v => c.act(`/tenants/${t.id}/limits`, v, 'PATCH'), 'Un campo vacío significa sin límite. El proceso de la plataforma aplica el cambio; reducir un límite no elimina datos.')}>Configurar límites</Button><Button variant="outline" onClick={() => c.openForm('Revisión de adaptación', [['settings_reviewed', 'Configuración del laboratorio revisada'], ['prices_reviewed', 'Tarifas revisadas'], ['report_reviewed', 'Formato de resultados revisado'], ['migration_reviewed', 'Migración de datos revisada']].map(([name, label]) => ({
        name,
        label,
        type: 'checkbox',
        value: t.adoption[name]
      })), v => c.act(`/tenants/${t.id}/adoption`, v, 'PATCH'))}>Registrar revisión</Button><Button variant="outline" disabled={!t.city_id} onClick={async () => {
        try {
          const report = await c.act(`/tenants/${t.id}/directory-preview`);
          c.setDetail({
            title: 'Actualización de referentes locales',
            content: <div className="space-y-4"><p>{report.available} referentes verificados: {report.inserted} nuevos, {report.updated} actualizaciones y {report.conflicts.length} conflictos.</p>{report.conflicts.map(x => <p key={x.directory_id}>{x.name}: {x.reason}</p>)}<Button onClick={() => c.action(`/tenants/${t.id}/directory-import`)}>Importar registros sin conflictos</Button></div>
          });
        } catch {}
      }}>Revisar referentes disponibles</Button></div><p className="text-xs text-muted-foreground">Los catálogos precargados no cuentan como adopción. Este panel muestra totales, sin datos de pacientes.</p></div>;
}
function ShareLink({
  url,
  text,
  message
}) {
  const [copied, setCopied] = useState(false);
  return <div className="space-y-4"><p>{text}</p><Field label="Enlace para compartir"><input value={url} readOnly onFocus={e => e.target.select()} /></Field>{message && <p className="lab-panel p-4">{message}</p>}<Button onClick={async () => {
      try {
        await navigator.clipboard.writeText([message, url].filter(Boolean).join('\n'));
        setCopied(true);
      } catch {
        setCopied(false);
      }
    }}>{copied ? 'Copiado' : 'Copiar enlace y mensaje'}</Button></div>;
}
function Prospects(c) {
  const [q, setQ] = useState(''),
    [stage, setStage] = useState(''),
    [page, setPage] = useState(0),
    [selected, setSelected] = useState([]);
  const s = useResource(c.api, `/prospects?${new URLSearchParams({
      q,
      stage,
      offset: String(page * 100)
    })}`, c.revision),
    cities = useResource(c.api, '/cities', c.revision);
  const cityOptions = Object.fromEntries((cities.data || []).map(x => [x.id, `${x.name}, ${x.state}`]));
  const edit = p => c.openForm(p.name, [{
    name: 'email',
    label: 'Correo de contacto',
    type: 'email',
    value: p.email
  }, {
    name: 'phone',
    label: 'Teléfono de contacto',
    value: p.phone
  }, {
    name: 'stage',
    label: 'Etapa',
    options: STAGES,
    value: p.stage
  }, {
    name: 'contact_name',
    label: 'Persona de contacto',
    value: p.contact_name
  }, {
    name: 'current_software',
    label: 'Sistema actual',
    value: p.current_software
  }, {
    name: 'reason',
    label: 'Motivo de cierre o de retomar después',
    value: p.reason
  }, {
    name: 'parent_id',
    label: 'Laboratorio matriz (si es sucursal)',
    options: {
      '': 'Independiente',
      ...Object.fromEntries((s.data || []).filter(x => x.id !== p.id).map(x => [x.id, x.name]))
    },
    value: p.parent_id || ''
  }, {
    name: 'notes',
    label: 'Notas comerciales',
    type: 'textarea',
    value: p.notes
  }], v => c.act(`/prospects/${p.id}`, {
    ...v,
    parent_id: v.parent_id || null
  }, 'PATCH'));
  return <><div className="lab-panel p-4 flex flex-wrap gap-4 items-end"><Field label="Buscar prospecto"><input value={q} onChange={e => {
          setQ(e.target.value);
          setPage(0);
          setSelected([]);
        }} placeholder="Laboratorio o ciudad" /></Field><Field label="Etapa"><select value={stage} onChange={e => {
          setStage(e.target.value);
          setPage(0);
          setSelected([]);
        }}><option value="">Todas</option>{Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field><Button variant="outline" disabled={!selected.length} onClick={() => c.openForm('Preparar laboratorios seleccionados', selected.flatMap(id => {
        const p = s.data.find(x => x.id === id);
        return [{
          name: `slug_${id}`,
          label: `Identificador de ${p.name}`,
          required: true,
          pattern: '[a-z][a-z0-9_]{2,40}'
        }, {
          name: `email_${id}`,
          label: `Administrador de ${p.name}`,
          type: 'email',
          value: p.email,
          required: true
        }];
      }), async v => {
        await c.act('/provisions/batch', {
          entries: selected.map(id => ({
            prospect_id: id,
            slug: v[`slug_${id}`],
            admin_email: v[`email_${id}`]
          }))
        });
        setSelected([]);
      }, 'Cada laboratorio recibirá estudios, paquetes y referentes verificados de su ciudad. No inicia el período gratuito.')}>Preparar selección ({selected.length}/20)</Button><Button disabled={!cities.data?.length} onClick={() => c.openForm('Nuevo prospecto', [{
        name: 'city_id',
        label: 'Ciudad',
        options: cityOptions,
        required: true
      }, {
        name: 'name',
        label: 'Nombre comercial',
        required: true
      }, {
        name: 'email',
        label: 'Correo público',
        type: 'email'
      }, {
        name: 'phone',
        label: 'Teléfono público'
      }, {
        name: 'address',
        label: 'Dirección'
      }, {
        name: 'website',
        label: 'Sitio web',
        type: 'url'
      }, {
        name: 'source_url',
        label: 'Fuente de los datos',
        type: 'url',
        required: true
      }], v => c.act('/prospects', v))}><Plus className="h-4 w-4 mr-2" />Nuevo prospecto</Button></div><Resource state={s}>{rows => <div className="grid lg:grid-cols-2 gap-5">{rows.filter(p => (!stage || p.stage === stage) && `${p.name} ${p.city_name}`.toLowerCase().includes(q.toLowerCase())).map(p => <article className="lab-panel p-5 space-y-4" key={p.id}>{!p.tenant_id && !p.parent_id && !['located', 'lost', 'later'].includes(p.stage) && <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={selected.includes(p.id)} disabled={!selected.includes(p.id) && selected.length >= 20} onChange={e => setSelected(ids => e.target.checked ? [...ids, p.id] : ids.filter(id => id !== p.id))} />Seleccionar para preparación</label>}<div className="flex justify-between gap-2"><div><h2>{p.name}</h2><p className="text-sm text-muted-foreground">{p.city_name}{p.parent_id ? ' · Sucursal' : ''}</p></div><Badge value={p.stage} /></div><p className="text-sm">{[p.email, p.phone].filter(Boolean).join(' · ') || 'Contacto pendiente de completar'}</p><p className="text-sm">Próximo seguimiento: {date(p.next_followup)}</p><p className="text-xs text-muted-foreground">Aperturas de presentación: {p.presentation_opens} · No indican reproducción completa.</p><div className="platform-actions"><Button variant="outline" onClick={() => edit(p)}>Gestionar</Button><Button variant="outline" onClick={() => c.openForm('Programar seguimiento', [{
              name: 'title',
              label: 'Siguiente acción',
              required: true
            }, {
              name: 'due_at',
              label: 'Fecha y hora',
              type: 'datetime-local',
              required: true
            }], v => c.act(`/prospects/${p.id}/tasks`, {
              ...v,
              due_at: new Date(v.due_at).toISOString()
            }))}>Seguimiento</Button><Button variant="outline" onClick={() => c.openForm('Registrar actividad', [{
              name: 'kind',
              label: 'Tipo',
              options: {
                call: 'Llamada',
                meeting: 'Reunión',
                email: 'Correo',
                whatsapp: 'WhatsApp',
                demo: 'Demostración',
                note: 'Nota'
              }
            }, {
              name: 'note',
              label: 'Resultado y siguiente paso',
              type: 'textarea',
              required: true
            }], v => c.act(`/prospects/${p.id}/activities`, v), 'Documenta una actividad realizada; esta acción no envía mensajes.')}>Actividad</Button><Button variant="outline" onClick={async () => {
              try {
                const d = await c.act(`/prospects/${p.id}/presentation`);
                c.setDetail({
                  title: 'Presentación personalizada',
                  content: <ShareLink {...d} text="Comparte el enlace cuando decidas contactar al laboratorio. Caduca en 30 días." />
                });
              } catch {}
            }}>Presentación</Button>{!p.tenant_id && <Button disabled={p.stage === 'located' || !!p.parent_id || ['lost', 'later'].includes(p.stage)} onClick={() => c.openForm('Preparar laboratorio', [{
              name: 'slug',
              label: 'Identificador único',
              required: true,
              pattern: '[a-z][a-z0-9_]{2,40}',
              placeholder: 'laboratorio_merida'
            }, {
              name: 'admin_email',
              label: 'Correo del administrador inicial',
              type: 'email',
              value: p.email,
              required: true
            }], v => c.act('/provisions', {
              ...v,
              prospect_id: p.id
            }), 'Se copiarán estudios, paquetes y referentes verificados de la ciudad. Los tres meses gratuitos aún no comenzarán.')}>Preparar tenant</Button>}<Button variant="ghost" onClick={() => c.setDetail({
              title: `Historial · ${p.name}`,
              content: <ActivityLog id={p.id} {...c} />
            })}>Historial</Button><Button variant="ghost" asChild><a href={p.source_url} target="_blank" rel="noreferrer">Ver fuente<ArrowUpRight className="h-4 w-4 ml-1" /></a></Button></div></article>)}{!rows.length && <Empty>Verifica laboratorios en el directorio de Mérida o registra un prospecto con su fuente.</Empty>}<div className="lg:col-span-2"><Pages page={page} count={rows.length} size={100} onChange={p => {
            setPage(p);
            setSelected([]);
          }} /></div></div>}</Resource></>;
}
function ActivityLog({
  id,
  ...c
}) {
  const s = useResource(c.api, `/prospects/${id}/activities`, c.revision);
  return <Resource state={s}>{rows => rows.length ? rows.map(a => <article className="platform-row" key={a.id}><div><strong>{a.kind}</strong><p>{a.note}</p><small>{date(a.created_at)}</small></div></article>) : <Empty>Sin actividades registradas.</Empty>}</Resource>;
}
function Pages({
  page,
  count,
  size,
  onChange
}) {
  return <div className="flex flex-wrap justify-between items-center gap-3 p-4 text-sm text-muted-foreground"><span>Página {page + 1} · {count} registros</span><div className="flex gap-2"><Button variant="outline" disabled={page === 0} onClick={() => onChange(page - 1)}>Anterior</Button><Button variant="outline" disabled={count < size} onClick={() => onChange(page + 1)}>Siguiente</Button></div></div>;
}
function directoryFields(e = {}) {
  return [{
    name: 'kind',
    label: 'Tipo',
    options: {
      physician: 'Médico',
      institution: 'Institución',
      laboratory: 'Laboratorio'
    },
    value: e.kind || 'physician'
  }, ...Object.entries({
    name: 'Nombre',
    specialty: 'Especialidad',
    address: 'Dirección',
    phone: 'Teléfono público',
    email: 'Correo público',
    website: 'Sitio web',
    source: 'Fuente',
    source_id: 'Identificador en la fuente',
    source_url: 'Enlace de la fuente',
    notes: 'Notas de revisión'
  }).map(([name, label]) => ({
    name,
    label,
    value: e[name] || '',
    required: ['name', 'source', 'source_id', 'source_url'].includes(name),
    type: name === 'email' ? 'email' : ['website', 'source_url'].includes(name) ? 'url' : name === 'notes' ? 'textarea' : 'text'
  }))];
}
function Directory(c) {
  const cities = useResource(c.api, '/cities', c.revision),
    [city, setCity] = useState(''),
    [draft, setDraft] = useState(''),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('pending'),
    [page, setPage] = useState(0);
  useEffect(() => {
    if (!city && cities.data?.length) setCity(cities.data[0].id);
  }, [cities.data, city]);
  const resource = useResource(c.api, city ? `/directory?${new URLSearchParams({city_id: city, status: filter, q: query, offset: String(page * 250)})}` : '/cities', c.revision);
  const clearSearch = () => { setDraft(''); setQuery(''); setPage(0); };
  return <><form className="lab-panel p-4 space-y-3" onSubmit={e => {
    e.preventDefault(); setQuery(draft.trim()); setPage(0);
  }}><div className="flex flex-wrap gap-3 items-end"><div className="w-full min-w-0 sm:flex-1 sm:w-auto"><Field label="Buscar en todos los campos"><input type="search" maxLength={200} value={draft}
    placeholder="Nombre, especialidad, teléfono, correo, domicilio, fuente…"
    aria-describedby="directory-search-help" onChange={e => setDraft(e.target.value)} /></Field></div>
    <Button type="submit" disabled={!city}>Buscar</Button><Button type="button" variant="outline" disabled={!draft && !query} onClick={clearSearch}>Limpiar búsqueda</Button></div>
    <p id="directory-search-help" className="text-sm text-muted-foreground">Busca en todos los registros de la ciudad y revisión seleccionadas, incluyendo web, redes, notas e identificadores. Puedes combinar palabras; no se distinguen mayúsculas ni acentos.</p>
    {query && <p role="status" className="text-sm">Búsqueda aplicada: <strong>{query}</strong></p>}
  </form><div className="lab-panel p-4 flex flex-wrap gap-4 items-end"><Field label="Ciudad"><select value={city} onChange={e => {
          setCity(e.target.value);
          setPage(0);
        }}>{cities.data?.map(x => <option key={x.id} value={x.id}>{x.name}, {x.state} · {x.verified}/{x.entries} verificados</option>)}</select></Field><Field label="Revisión"><select value={filter} onChange={e => {
          setFilter(e.target.value);
          setPage(0);
        }}><option value="pending">Por verificar</option><option value="verified">Verificados</option><option value="rejected">Descartados</option><option value="">Todos</option></select></Field><Button disabled={!city || c.busy} onClick={() => c.action(`/cities/${city}/denue`)}>Consultar DENUE</Button><Button variant="outline" disabled={!city} onClick={() => c.openForm('Nuevo registro del directorio', directoryFields(), v => c.act('/directory/import', {
        city_id: city,
        entries: [v]
      }), 'Registra datos publicados y su fuente. Se incorporarán pendientes de verificación.')}>Nuevo registro</Button><Button variant="outline" disabled={!city} onClick={() => c.openForm('Importar directorio publicado', [{
        name: 'entries',
        label: 'Registros JSON',
        type: 'textarea',
        rows: 10,
        required: true,
        maxLength: 500000,
        placeholder: ''
      }], v => c.act('/directory/import', {
        city_id: city,
        entries: JSON.parse(v.entries)
      }).then(report => c.setNotice(`Importados: ${report.imported}; sin cambios: ${report.unchanged}; rechazados: ${report.rejected.length}. ${report.rejected.map(r => `Fila ${r.row}: ${r.message}`).join(' ')}`)), 'Campos: kind (physician/institution/laboratory), name, specialty, address, phone, email, website, source, source_id y source_url. Los registros ingresan pendientes de verificación.')}>Importar archivo JSON</Button><Button variant="outline" onClick={() => c.openForm('Agregar ciudad', [{
        name: 'name',
        label: 'Ciudad',
        required: true
      }, {
        name: 'state',
        label: 'Estado',
        required: true
      }, {
        name: 'state_code',
        label: 'Clave INEGI del estado (2 dígitos)',
        required: true,
        pattern: '[0-9]{2}'
      }, {
        name: 'municipality_code',
        label: 'Clave del municipio (3 dígitos)',
        required: true,
        pattern: '[0-9]{3}'
      }, {
        name: 'locality_code',
        label: 'Clave de localidad (4 dígitos)',
        value: '0001',
        required: true,
        pattern: '[0-9]{4}'
      }, {
        name: 'timezone',
        label: 'Zona horaria',
        value: 'America/Merida',
        required: true
      }], v => c.act('/cities', v))}>Nueva ciudad</Button></div><Notice>DENUE identifica establecimientos. Los médicos individuales se incorporan desde directorios profesionales publicados. La cobertura y la fecha de verificación quedan visibles; la precarga no otorga acceso a resultados.</Notice>{city && <Resource state={resource}>{rows => <section className="lab-panel"><div className="platform-table"><table><thead><tr><th>Referente o laboratorio</th><th>Contacto y fuente</th><th>Verificación</th><th>Acciones</th></tr></thead><tbody>{rows.map(e => <tr key={e.id}><td><strong>{e.name}</strong><p>{{
                      physician: 'Médico',
                      institution: 'Institución',
                      laboratory: 'Laboratorio'
                    }[e.kind]}{e.specialty ? ` · ${e.specialty}` : ''}</p><small>{e.address}</small>{Number(e.possible_duplicates) > 0 && <p className="text-amber-700">Posible homónimo o duplicado: revisar identidad.</p>}</td><td>{e.phone && <p>{e.phone}</p>}{e.email && <p>{e.email}</p>}{!e.phone && !e.email && 'Sin contacto publicado'}<p><a className="underline" href={e.source_url} target="_blank" rel="noreferrer">{e.source}</a></p></td><td><Badge value={e.review_status} /><p>{date(e.checked_at)}</p></td><td><div className="platform-actions"><Button size="sm" variant="outline" onClick={() => c.openForm('Editar registro', directoryFields(e), v => c.act(`/directory/${e.id}`, v, 'PUT'), 'Los cambios requieren una nueva verificación antes de importarlos a laboratorios.')}>Editar</Button><Button size="sm" variant="outline" disabled={c.busy || e.review_status === 'verified'} onClick={() => c.openForm('Verificar registro', [{
                      name: 'checked',
                      label: 'Revisé la fuente, identidad y posibles duplicados',
                      type: 'checkbox',
                      required: true
                    }], () => c.act(`/directory/${e.id}`, {
                      status: 'verified'
                    }, 'PATCH'), e.name, 'Marcar verificado')}>Verificar</Button><Button size="sm" variant="ghost" disabled={c.busy} onClick={() => c.action(`/directory/${e.id}`, {
                      status: 'rejected'
                    }, 'PATCH')}>Descartar</Button></div></td></tr>)}</tbody></table></div>{!rows.length && <Empty>{query ? 'No hay coincidencias. Prueba otras palabras, limpia la búsqueda o cambia el filtro de revisión.' : 'No hay registros con este filtro. Consulta DENUE o importa un directorio con sus fuentes.'}</Empty>}<Pages page={page} count={rows.length} size={250} onChange={setPage} /></section>}</Resource>}</>;
}
function Billing(c) {
  const s = useResource(c.api, '/invoices', c.revision),
    p = useResource(c.api, '/payments', c.revision);
  return <><Notice>Las mensualidades se emiten por adelantado después de tres meses naturales gratuitos. Los pagos se confirman mediante conciliación con Mercado Pago; regresar desde una página de pago no acredita el cobro.</Notice><Resource state={s}>{rows => <section className="lab-panel"><div className="platform-table"><table><thead><tr><th>Laboratorio</th><th>Período</th><th>Importe final</th><th>Pagado neto</th><th>Estado</th></tr></thead><tbody>{rows.map(i => <tr key={i.id}><td>{i.slug}</td><td>{date(i.period_start)}<small className="block">hasta {date(i.period_end)}</small></td><td>{money(i.amount_cents)}</td><td>{money(i.paid_cents)}</td><td><Badge value={i.status} /></td></tr>)}</tbody></table></div>{!rows.length && <Empty>Aún no se han emitido mensualidades. Crear un tenant no genera cobros.</Empty>}</section>}</Resource><section className="lab-panel p-5"><h2>Movimientos conciliados</h2><Resource state={p}>{rows => rows.length ? rows.map(x => <div className="platform-row" key={x.provider_id}><div><strong>{x.slug} · {x.status}</strong><p>Operación {x.provider_id} · {date(x.provider_updated_at)}</p></div><strong>{money(x.net_cents)}</strong></div>) : <Empty>No hay movimientos confirmados.</Empty>}</Resource></section></>;
}
function Operations(c) {
  const jobs = useResource(c.api, '/jobs', c.revision),
    imports = useResource(c.api, '/imports', c.revision),
    provisions = useResource(c.api, '/provisions', c.revision),
    overview = useResource(c.api, '/overview', c.revision);
  return <><section className="lab-panel p-5"><h2>Preparación de laboratorios</h2><Resource state={provisions}>{rows => rows.length ? rows.map(p => <article className="platform-row" key={p.id}><div><strong>{p.slug}</strong><p>{p.admin_email}</p>{p.error_code && <small>{p.error_code}</small>}</div><Badge value={p.state} /></article>) : <Empty>Los trabajos aparecerán al preparar un tenant desde Prospectos.</Empty>}</Resource></section><section className="lab-panel p-5"><h2>Consultas de directorios</h2><Resource state={imports}>{rows => rows.length ? rows.map(i => <article className="platform-row" key={i.id}><div><strong>{i.city_name} · {i.source}</strong><p>{i.imported} incorporados · {i.rejected} rechazados</p><small>{i.coverage}</small></div><Badge value={i.status} /></article>) : <Empty>No hay importaciones.</Empty>}</Resource></section><section className="lab-panel p-5"><h2>Procesos de la plataforma</h2><Resource state={jobs}>{rows => rows.length ? rows.map(j => <article className="platform-row" key={j.id}><div><strong>{{
                limits: 'Aplicar límites',
                provision: 'Preparar tenant',
                denue: 'Importar DENUE',
                provider_create: 'Autorizar suscripción',
                provider_update: 'Actualizar cobro',
                checkout: 'Preparar pago',
                webhook: 'Conciliar notificación'
              }[j.kind] || j.kind}</strong><p>{j.attempts} intentos · {date(j.updated_at)}</p>{j.error_code && <small>{j.error_code}</small>}</div><div className="flex gap-2 items-center"><Badge value={j.state} />{['failed', 'review'].includes(j.state) && <Button variant="outline" disabled={c.busy} onClick={() => c.action(`/jobs/${j.id}/retry`)}>Reintentar</Button>}</div></article>) : <Empty>Sin trabajos pendientes.</Empty>}</Resource></section><section className="lab-panel p-5"><h2>Seguimientos comerciales</h2><Resource state={overview}>{d => <Tasks tasks={d.tasks} {...c} />}</Resource></section></>;
}
function Settings(c) {
  const state = useResource(c.api, '/settings', c.revision);
  return <Resource state={state}>{s => <div className="grid lg:grid-cols-2 gap-6"><section className="lab-panel p-6 space-y-4"><h2>Condiciones comerciales</h2><strong className="text-3xl block">{money(s.default_price_cents)}<span className="text-sm font-normal"> / mes</span></strong><p>Tres meses naturales gratuitos desde la activación comercial. El importe es final en MXN y puede personalizarse por laboratorio.</p><Button onClick={() => c.openForm('Configuración comercial', [{
          name: 'price',
          label: 'Mensualidad base final (MXN)',
          value: s.default_price_cents / 100,
          type: 'number',
          min: 0,
          step: 0.01,
          required: true
        }, {
          name: 'video_url',
          label: 'Video promocional (URL HTTPS de MP4)',
          type: 'url',
          value: s.video_url
        }], v => c.act('/settings', {
          default_price_cents: Math.round(v.price * 100),
          video_url: v.video_url || null
        }, 'PATCH'), 'La nueva tarifa base aplica a nuevos acuerdos. Los acuerdos existentes conservan sus condiciones.')}>Editar configuración</Button></section><section className="lab-panel p-6 space-y-4"><h2>Integraciones</h2><p>Mercado Pago: <strong>{s.mercadopago.enabled ? 'Cobros habilitados' : 'Cobros deshabilitados'}</strong></p><p>Entorno: {s.mercadopago.environment === 'production' ? 'Producción' : 'Pruebas'}</p>{[['Credenciales', s.mercadopago.credentials], ['Firma de notificaciones', s.mercadopago.signature], ['Cuenta receptora', s.mercadopago.collector], ['Consulta DENUE', s.denue_configured]].map(([name, ok]) => <p key={name}>{name}: <strong>{ok ? 'Configurado' : 'Pendiente'}</strong></p>)}<p className="text-sm text-muted-foreground">Las claves se configuran en el servidor y no se muestran en este portal. El worker utiliza su propio rol para crear las bases de datos.</p></section><section className="lab-panel p-6 space-y-4 lg:col-span-2"><h2>Presentación comercial</h2><p>Cada prospecto dispone de un enlace personalizado. Si configuras un MP4, se mostrará en la presentación; también incluye un recorrido de un minuto por las funciones de LabG40.</p><p className="text-sm text-muted-foreground">Las aperturas se registran por separado de la etapa comercial. Generar un enlace no significa que se haya enviado.</p></section></div>}</Resource>;
}
function Audit(c) {
  const s = useResource(c.api, '/audit', c.revision);
  return <Resource state={s}>{rows => <section className="lab-panel"><div className="platform-table"><table><thead><tr><th>Fecha</th><th>Responsable</th><th>Acción</th><th>Registro</th></tr></thead><tbody>{rows.map(a => <tr key={a.id}><td>{date(a.created_at)}</td><td>{a.owner_email || 'Proceso del sistema'}</td><td>{a.action}</td><td className="font-mono text-xs break-all">{a.entity_id || 'Configuración general'}</td></tr>)}</tbody></table></div>{!rows.length && <Empty>Sin cambios registrados.</Empty>}</section>}</Resource>;
}
