import React from 'react';
import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CRM from '../CRM';
import AnalyticsAndKPIs from '../AnalyticsAndKPIs';
import MarketingCalendar from '../MarketingCalendar';
import { apiClient } from '@/lib/apiClient';
vi.mock('@/lib/apiClient',()=>({apiClient:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
const lead={id:'lead-1',name:'Clínica del centro',audience:'institucion',stage:'nuevo',source:'visita',revision:1,contact_permission:'pendiente',estimated_value:1000};
let canEdit;
const detail=()=>({lead,activities:[],tasks:[]});
beforeEach(()=>{vi.clearAllMocks();canEdit=true;apiClient.get.mockImplementation(async url=>{
 if(url==='/marketing/access')return {manage_campaigns:canEdit};
 if(url==='/marketing/crm/options')return {owners:[],campaigns:[]};
 if(url==='/marketing/crm/tasks')return [{id:'t1',lead_id:lead.id,lead_name:lead.name,title:'Presentar propuesta',due_at:'2026-12-08T15:00:00Z'}];
 if(url.startsWith('/marketing/crm/leads?'))return {data:[lead],meta:{page:1,total:1,totalPages:1}};
 if(url===`/marketing/crm/leads/${lead.id}`)return detail();
 throw new Error(`Unexpected URL ${url}`);
});});
afterEach(cleanup);
const mount=element=>render(<MemoryRouter>{element}</MemoryRouter>);
test('CRM lists actual opportunities and filters by audience',async()=>{
 mount(<CRM/>);expect(await screen.findByText('Clínica del centro')).toBeInTheDocument();fireEvent.change(screen.getByLabelText('Público'),{target:{value:'particular'}});
 await waitFor(()=>expect(apiClient.get).toHaveBeenCalledWith(expect.stringContaining('audience=particular')));
});
test('creating a lead persists the entered commercial information',async()=>{
 apiClient.post.mockResolvedValue(lead);mount(<CRM/>);fireEvent.click(await screen.findByRole('button',{name:'Nueva oportunidad'}));
 fireEvent.change(screen.getByLabelText('Nombre de la oportunidad'),{target:{value:'Clínica del centro'}});fireEvent.change(screen.getByLabelText('Tipo de oportunidad'),{target:{value:'institucion'}});
 fireEvent.click(screen.getByRole('button',{name:'Guardar oportunidad'}));await waitFor(()=>expect(apiClient.post).toHaveBeenCalledWith('/marketing/crm/leads',expect.objectContaining({name:'Clínica del centro',audience:'institucion'})));
 expect(await screen.findByRole('heading',{name:'Clínica del centro'})).toBeInTheDocument();
});
test('failed save retains entered data and shows the actionable error',async()=>{
 apiClient.post.mockRejectedValue(new Error('Este contacto ya tiene una oportunidad.'));mount(<CRM/>);fireEvent.click(await screen.findByRole('button',{name:'Nueva oportunidad'}));fireEvent.change(screen.getByLabelText('Nombre de la oportunidad'),{target:{value:'Nombre que se conserva'}});fireEvent.click(screen.getByRole('button',{name:'Guardar oportunidad'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Este contacto ya tiene');expect(screen.getByLabelText('Nombre de la oportunidad')).toHaveValue('Nombre que se conserva');
});
test('closing dirty data asks before discarding',async()=>{
 mount(<CRM/>);fireEvent.click(await screen.findByRole('button',{name:'Nueva oportunidad'}));fireEvent.change(screen.getByLabelText('Nombre de la oportunidad'),{target:{value:'Borrador'}});fireEvent.click(screen.getByRole('button',{name:'Cerrar',exact:true}));expect(await screen.findByRole('heading',{name:'¿Descartar cambios?'})).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Seguir editando'}));expect(screen.getByLabelText('Nombre de la oportunidad')).toHaveValue('Borrador');
});
test('read-only commercial users have no creation or editing actions',async()=>{
 canEdit=false;mount(<CRM/>);fireEvent.click(await screen.findByRole('button',{name:'Abrir Clínica del centro'}));expect(await screen.findByRole('heading',{name:'Clínica del centro'})).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Nueva oportunidad'})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Editar oportunidad'})).not.toBeInTheDocument();
});
test('follow-ups open the corresponding opportunity',async()=>{
 mount(<CRM/>);fireEvent.click(screen.getByRole('button',{name:'Seguimientos'}));expect(await screen.findByText('Presentar propuesta')).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Ver oportunidad'}));expect(await screen.findByRole('heading',{name:'Clínica del centro'})).toBeInTheDocument();
});
test('analytics reports unavailable rates honestly, without generated statistics',async()=>{
 apiClient.get.mockResolvedValue({cohort:{leads:0,won:0,conversion_rate:null},tasks:{overdue:0},pipeline:[],channels:[],campaigns:[],content:{social_published:0,articles_published:0,keywords:0},external_note:'Gasto aún no conectado.'});mount(<AnalyticsAndKPIs/>);
 expect(await screen.findByText('Sin base de cálculo')).toBeInTheDocument();expect(screen.getByText(/Gasto aún no conectado/)).toBeInTheDocument();expect(screen.getByText(/Aún no hay oportunidades/)).toBeInTheDocument();
});
test('calendar labels dates as planning and links tasks to the CRM',async()=>{
 const when=new Date().toISOString();apiClient.get.mockResolvedValue([{id:'task',lead_id:lead.id,channel:'seguimiento',title:'Visitar clínica',scheduled_at:when,status:'Pendiente'}]);mount(<MarketingCalendar/>);
 expect(await screen.findByText('Visitar clínica')).toBeInTheDocument();expect(screen.getByRole('link',{name:'Abrir'})).toHaveAttribute('href','/marketing/crm?lead=lead-1');expect(screen.getByText(/son de planificación/)).toBeInTheDocument();
});
