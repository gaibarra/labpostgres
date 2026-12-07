import React, { useEffect, useState } from 'react';
import { Building2, ClipboardList, FlaskConical, FileCheck2, Users, BarChart3, Play, Pause, ArrowRight, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Notice, money, date, Badge } from '@/components/platform/PlatformUI';
import { SectionHero } from '@/components/ui/section-hero';
import '@/styles/platform.css';
async function api(path, body) {
  const r = await fetch(`/api/platform-public/${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  let d;
  try {
    d = await r.json();
  } catch {
    throw new Error('El portal todavía no está habilitado.');
  }
  if (!r.ok) throw new Error(d.error || 'No fue posible completar la solicitud.');
  return d;
}
const scenes = [{
  title: 'Tu laboratorio, conectado',
  text: 'Organiza la operación diaria desde un solo lugar, con información clara para tu equipo.',
  icon: Building2,
  items: ['Pacientes', 'Órdenes', 'Resultados']
}, {
  title: 'Cada muestra empieza con una buena orden',
  text: 'Registra estudios, paquetes y referentes. Da seguimiento al avance de cada solicitud.',
  icon: ClipboardList,
  items: ['Registrar orden', 'Identificar muestras', 'Consultar avance']
}, {
  title: 'Resultados que acompañan tu trabajo',
  text: 'Captura y revisa resultados con parámetros y formatos del laboratorio.',
  icon: FlaskConical,
  items: ['Captura organizada', 'Revisión del reporte', 'Publicación controlada']
}, {
  title: 'Más cerca de pacientes y referentes',
  text: 'Comparte resultados mediante portales autenticados, con acceso a los reportes autorizados.',
  icon: FileCheck2,
  items: ['Acceso personal', 'Resultados disponibles', 'Historial autorizado']
}, {
  title: 'Haz crecer tus relaciones',
  text: 'Da seguimiento a oportunidades, cotizaciones y convenios desde el CRM de tu laboratorio.',
  icon: Users,
  items: ['Prospectos', 'Seguimientos', 'Convenios']
}, {
  title: 'Tres meses para adaptarte',
  text: 'Comienza con estudios, paquetes y referentes locales verificados. Tu período gratuito inicia con la activación comercial.',
  icon: BarChart3,
  items: ['Preparar', 'Adaptar', 'Operar']
}];
export function ProductTour() {
  const [seconds, setSeconds] = useState(0),
    [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setSeconds(s => {
      if (s >= 59) {
        setPlaying(false);
        return 60;
      }
      return s + 1;
    }), 1000);
    return () => clearInterval(timer);
  }, [playing]);
  const scene = scenes[Math.min(5, Math.floor(seconds / 10))],
    Icon = scene.icon;
  return <section className="platform-tour" aria-label="Presentación de un minuto"><div className="platform-tour-brand">LABG40 <span>Gestión para laboratorios</span></div><div className="platform-tour-scene"><Icon className="h-14 w-14 mb-7" /><h2>{scene.title}</h2><p>{scene.text}</p><div className="platform-tour-chips">{scene.items.map(x => <span key={x}>{x}</span>)}</div></div><div className="platform-tour-controls"><Button variant="outline" onClick={() => {
        if (seconds === 60) setSeconds(0);
        setPlaying(v => !v);
      }}>{playing ? <Pause className="h-4 w-4 mr-2" /> : <Play className="h-4 w-4 mr-2" />}{playing ? 'Pausar' : 'Ver presentación'}</Button><span>{String(seconds).padStart(2, '0')} / 60 s</span><input aria-label="Avance de la presentación" type="range" min="0" max="60" value={seconds} onChange={e => setSeconds(Number(e.target.value))} /></div></section>;
}
export default function PlatformPublicPage() {
  const activation = window.location.pathname.startsWith('/activar-laboratorio'),
    [token] = useState(() => window.location.hash.slice(1)),
    [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [login, setLogin] = useState('');
  useEffect(() => {
    if (activation) return;
    api('presentation', {
      token
    }).then(d => {
      setData(d);
      if (!sessionStorage.getItem(`labg40-presentation:${token}`)) {
        sessionStorage.setItem(`labg40-presentation:${token}`, '1');
        api('presentation/open', {
          token
        }).catch(() => {});
      }
    }).catch(e => setError(e.message));
  }, [activation, token]);
  if (activation) return <main className="lab-experience platform-auth"><section className="lab-panel platform-login"><ShieldCheck className="h-9 w-9 text-primary" /><h1 className="text-2xl font-bold my-4">Activa tu acceso a LabG40</h1><p className="text-muted-foreground mb-5">Crea tu contraseña personal. Aceptar la invitación no inicia el período de cobro.</p>{login ? <Notice><a className="underline font-semibold" href={login}>Acceso creado. Entrar a mi laboratorio</a></Notice> : <form className="space-y-4" onSubmit={async e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        if (f.get('password') !== f.get('confirmation')) {
          setError('Las contraseñas no coinciden.');
          return;
        }
        setBusy(true);
        setError('');
        try {
          const d = await api('activate', {
            token,
            password: f.get('password')
          });
          setLogin(d.login_url);
          history.replaceState(null, '', window.location.pathname);
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }}><Field label="Contraseña (al menos 12 caracteres)"><input name="password" type="password" autoComplete="new-password" minLength="12" required /></Field><Field label="Repite tu contraseña"><input name="confirmation" type="password" autoComplete="new-password" minLength="12" required /></Field><Button className="w-full" disabled={busy || !token}>{busy ? 'Activando…' : 'Crear acceso'}</Button></form>}{error && <Notice error>{error}</Notice>}</section></main>;
  return <main className="lab-experience platform-presentation"><header className="flex items-center gap-3 text-xl font-bold text-primary"><Building2 />LabG40</header>{error ? <Notice error>{error}</Notice> : !data ? <p role="status">Cargando presentación…</p> : <><p className="lab-hero-eyebrow mt-12">UNA INVITACIÓN PARA {data.name}</p><h1>Más claridad para tu laboratorio.<br />Más tiempo para tus pacientes.</h1><p className="platform-presentation-intro">Conoce una plataforma que reúne operación, resultados, finanzas y seguimiento comercial.</p>{data.video_url ? <video className="platform-video" controls preload="metadata" src={data.video_url} aria-label="Video de presentación de LabG40" /> : <ProductTour />}<div className="grid md:grid-cols-3 gap-5 mt-8">{[['Tu catálogo listo', 'Estudios y paquetes para empezar a configurar tu operación.'], ['Tu ciudad presente', 'Referentes locales verificados, con fuente y revisión.'], ['Adaptación acompañada', 'Tres meses gratuitos desde la activación comercial.']].map(([title, text]) => <article key={title} className="lab-panel p-6"><h2 className="font-semibold mb-2">{title}</h2><p>{text}</p></article>)}</div><footer className="platform-presentation-footer"><strong>Un siguiente paso sencillo: agenda tu demostración con quien te compartió este enlace.</strong><p>Tarifa base de referencia: {money(data.default_price_cents)} MXN al mes desde el cuarto mes. Las condiciones de tu laboratorio se confirman antes de la activación.</p></footer></>}</main>;
}
export function SubscriptionPage() {
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [email, setEmail] = useState('');
  const load = async () => {
    const r = await fetch('/api/subscription/', {
      credentials: 'same-origin'
    });
    let d;
    try {
      d = await r.json();
    } catch {
      throw new Error('La administración de suscripciones aún no está habilitada.');
    }
    if (!r.ok) throw new Error(d.error || 'Inicia sesión como administrador de tu laboratorio.');
    setData(d);
  };
  useEffect(() => {
    load().catch(e => setError(e.message));
  }, []);
  const action = async (path, body) => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch(`/api/subscription/${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Subscription-Action': '1'
        },
        body: JSON.stringify(body)
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      if (d.url) window.location.assign(d.url);else {
        await load();
        setError('Solicitud registrada. Actualiza en unos momentos para abrir el enlace de pago.');
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return <main className="lab-experience platform-presentation"><SectionHero icon={CreditIcon} eyebrow="LABG40 · TU LABORATORIO" title="Mi suscripción"><p>Consulta tus condiciones y regulariza los períodos pendientes.</p></SectionHero><div className="my-5 flex gap-3"><Button variant="outline" asChild><a href="/">Volver al laboratorio</a></Button><Button variant="outline" onClick={() => load().catch(e => setError(e.message))}>Actualizar</Button></div>{error && <Notice error>{error}</Notice>}{data?.contract && <><section className="lab-panel p-6 space-y-4"><div className="flex justify-between"><h2 className="font-semibold">{data.contract.slug}</h2><Badge value={data.contract.state} /></div><p>Mensualidad final: {money(data.contract.price_cents)}</p><p>Fin del período gratuito: {date(data.contract.trial_ends_at)}</p>{data.contract.checkout_url ? <Button asChild><a href={data.contract.checkout_url}>Autorizar pago automático<ArrowRight className="h-4 w-4 ml-2" /></a></Button> : ['trial', 'active'].includes(data.contract.state) && <form className="flex flex-wrap items-end gap-3" onSubmit={e => {
          e.preventDefault();
          action('authorize', {
            email
          });
        }}><Field label="Correo de tu cuenta de Mercado Pago"><input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field><Button disabled={busy || !data.mercadopago.enabled}>Autorizar pago automático</Button></form>}<p className="text-sm text-muted-foreground">El estado se actualiza al confirmar la operación con Mercado Pago.</p></section><section className="lab-panel p-6 mt-6"><h2 className="font-semibold">Mensualidades</h2>{!data.invoices.length && <p className="py-6">No tienes mensualidades emitidas.</p>}{data.invoices.map(i => <div className="platform-row" key={i.id}><div><strong>{money(i.amount_cents)}</strong><p>{date(i.period_start)} a {date(i.period_end)}</p><Badge value={i.status} /></div>{i.status !== 'paid' && <Button disabled={busy || i.status === 'processing' || !data.mercadopago.enabled} onClick={() => action(`invoices/${i.id}/checkout`, {})}>Pagar período</Button>}</div>)}</section></>}</main>;
}
function CreditIcon(props) {
  return <Building2 {...props} />;
}
