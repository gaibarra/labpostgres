import React from 'react';
import { Link } from 'react-router-dom';
import { Users, CalendarDays, Megaphone, Share2, Mail, Search, BarChart3, Heart, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MarketingPage, MarketingError, KPI, STAGES, useMarketingData } from './marketing/shared/MarketingUI';
const features=[
 ['crm','CRM y convenios','Prospectos, responsables, acuerdos y próximas acciones.',Users,'access_marketing_tools'],
 ['calendar','Agenda de crecimiento','Seguimientos y calendario editorial en una sola vista.',CalendarDays,'access_marketing_tools'],
 ['ad-campaigns','Campañas de captación','Objetivos, presupuestos y origen de las oportunidades.',Megaphone,'manage_campaigns'],
 ['social-media','Redes sociales','Prepara contenido y organiza las fechas de publicación.',Share2,'access_marketing_tools'],
 ['email-marketing','Email y audiencias','Plantillas, listas y campañas para mantener el contacto.',Mail,'manage_email_marketing'],
 ['seo-content','SEO y contenido','Búsquedas locales y contenido útil para futuros pacientes.',Search,'manage_seo_content'],
 ['analytics-kpis','Resultados comerciales','Conversión, canales y seguimiento con datos registrados.',BarChart3,'access_marketing_tools'],
 ['loyalty-programs','Fidelización','Programas y beneficios para relaciones duraderas.',Heart,'manage_loyalty_programs']
];
export default function Marketing(){
 const metrics=useMarketingData('/marketing/growth-metrics'),access=useMarketingData('/marketing/access');
 return <MarketingPage home title="Marketing y crecimiento" description="Atrae pacientes, construye alianzas y convierte cada contacto en una relación con seguimiento." actions={<Button asChild className="lab-hero-button"><Link to="/marketing/crm">Abrir CRM<ArrowRight className="ml-2 h-4 w-4"/></Link></Button>}>
 {metrics.error?<MarketingError error={metrics.error} retry={metrics.reload}/>:<div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4"><KPI label="Oportunidades nuevas" value={metrics.data?.cohort.leads} detail="Registradas en los últimos 30 días"/><KPI label="Nuevas oportunidades ganadas" value={metrics.data?.cohort.won} detail="Oportunidades con cierre documentado"/><KPI label="Conversión de oportunidades nuevas" value={metrics.data?.cohort.conversion_rate==null?'Sin base de cálculo':`${metrics.data.cohort.conversion_rate}%`} detail="Ganadas / oportunidades del periodo"/><KPI label="Seguimientos vencidos" value={metrics.data?.tasks.overdue} detail="Acciones pendientes a la fecha actual"/></div>}
 <section className="lab-panel p-5 space-y-4"><div><h2 className="font-semibold text-lg">Un proceso comercial continuo</h2><p className="text-sm text-muted-foreground">Promoción → contacto → calificación → propuesta → acuerdo → fidelización.</p></div><div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">{Object.entries(STAGES).map(([key,label])=><Link key={key} to={`/marketing/crm?stage=${key}`} className="marketing-stage"><span className="text-sm">{label}</span><strong className="block text-xl mt-2">{metrics.data?metrics.data.pipeline.find(s=>s.stage===key)?.total||0:'…'}</strong></Link>)}</div></section>
 {access.error&&<MarketingError error={access.error} retry={access.reload}/>}<div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{features.filter(f=>access.data?.[f[4]]).map(([path,title,description,Icon])=><Link className="lab-panel p-5 hover:border-primary transition-colors space-y-3" key={path} to={`/marketing/${path}`}><Icon className="h-6 w-6 text-primary"/><h2 className="text-lg font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{description}</p><span className="text-sm text-primary flex items-center">Abrir módulo<ArrowRight className="h-4 w-4 ml-2"/></span></Link>)}</div>
 <section className="lab-panel p-5 grid md:grid-cols-2 gap-5"><div><h2 className="font-semibold">Alianzas con referentes e instituciones</h2><p className="text-sm text-muted-foreground mt-2">Investiga la zona, identifica necesidades, asigna un responsable y documenta la propuesta y la vigencia del convenio en el CRM.</p></div><div><h2 className="font-semibold">Pacientes que llegan por cuenta propia</h2><p className="text-sm text-muted-foreground mt-2">Registra el canal de origen, los servicios de interés y la autorización de contacto. Programa una respuesta y mide qué campañas generan oportunidades.</p></div></section>
 </MarketingPage>;
}
