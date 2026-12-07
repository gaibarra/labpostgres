import React from 'react';
import {it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import ReferrerPortalPage from '@/pages/ReferrerPortalPage';
import ReferrerPortalManagement from '../ReferrerPortalManagement';
import {apiClient} from '@/lib/apiClient';
vi.mock('@/lib/apiClient',()=>({apiClient:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.clearAllMocks();window.history.replaceState(null,'','/');});
const response=(data,status=200)=>({ok:status<400,status,json:async()=>data,headers:{get:()=>null}});
it('consumes the activation fragment once without storing it or requesting staff endpoints',async()=>{
 const token='a'.repeat(43);window.history.replaceState(null,'',`/portal-referentes/local#activar=${token}`);
 const fetch=vi.fn(async()=>response({},204));vi.stubGlobal('fetch',fetch);
 render(<ReferrerPortalPage/>);expect(window.location.hash).toBe('');expect(fetch).not.toHaveBeenCalled();
 fireEvent.change(screen.getByLabelText('Contraseña (mínimo 12 caracteres)'),{target:{value:'Contraseña de prueba 123'}});fireEvent.change(screen.getByLabelText('Confirma tu contraseña'),{target:{value:'Contraseña de prueba 123'}});
 fireEvent.click(screen.getByRole('button',{name:'Guardar contraseña'}));expect(await screen.findByRole('button',{name:'Entrar'})).toBeInTheDocument();
 expect(fetch.mock.calls[0][0]).toBe('/api/referrer-portal/local/activate');expect(JSON.parse(fetch.mock.calls[0][1].body).token).toBe(token);
 expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
});
it('shows only returned orders, retrieves scoped detail and clears patient data on session loss',async()=>{
 window.history.replaceState(null,'','/portal-referentes/local');let expired=false;
 const fetch=vi.fn(async(url,opts={})=>{
  if(expired)return response({error:'Tu sesión venció'},401);
  if(url.endsWith('/session'))return response({account:{id:'a',name:'Médico de prueba'}});
  if(url.includes('/orders?'))return response({data:[{id:'o',patient_name:'Paciente permitido',folio:'F-123',order_date:'2026-12-01',revision:1}],total:1});
  return response({id:'o',folio:'F-123',patient:{full_name:'Paciente permitido',sex:'F'},lab:{name:'Laboratorio'},studies:[{id:'s',name:'Química',results:[{name:'Glucosa',value:'95',unit:'mg/dL',reference:'70–100'}]}],notes:{},antibiogram:[]});
 });vi.stubGlobal('fetch',fetch);render(<ReferrerPortalPage/>);
 fireEvent.click(await screen.findByRole('button',{name:'Ver resultados'}));expect((await screen.findAllByText('Glucosa')).length).toBeGreaterThan(0);
 expired=true;fireEvent.click(screen.getByRole('button',{name:'Descargar PDF'}));expect(await screen.findByRole('button',{name:'Entrar'})).toBeInTheDocument();expect(screen.queryByText('Paciente permitido')).not.toBeInTheDocument();
 expect(fetch.mock.calls.every(([url,opts])=>url.startsWith('/api/referrer-portal/local/')&&opts.cache==='no-store')).toBe(true);
});
it('a late detail response cannot restore patient data after logout',async()=>{
 window.history.replaceState(null,'','/portal-referentes/local');let resolveDetail;
 vi.stubGlobal('fetch',vi.fn(async(url,opts)=>{
  if(opts.method==='DELETE')return response({},204);
  if(url.endsWith('/session'))return response({account:{id:'a',name:'Médico'}});
  if(url.includes('/orders?'))return response({data:[{id:'o',patient_name:'Paciente visible'}],total:1});
  return new Promise(resolve=>{resolveDetail=resolve;});
 }));render(<ReferrerPortalPage/>);fireEvent.click(await screen.findByRole('button',{name:'Ver resultados'}));fireEvent.click(screen.getByRole('button',{name:'Cerrar sesión'}));await screen.findByRole('button',{name:'Entrar'});
 resolveDetail(response({patient:{full_name:'Paciente visible'},lab:{},studies:[],notes:{},antibiogram:[]}));await waitFor(()=>expect(screen.queryByText('Paciente visible')).not.toBeInTheDocument());
});
it('staff creates individual accounts with explicit grants and receives a one-use link',async()=>{
 apiClient.get.mockImplementation(async url=>url.includes('/accounts?')?{data:[],total:0}:url.endsWith('/settings')?{enabled:false}:url.includes('/referrers?')?[{id:'r1',name:'Institución de prueba',entity_type:'Institución'}]:[]);
 apiClient.post.mockResolvedValue({id:'a'});render(<ReferrerPortalManagement/>);await screen.findByText('No hay cuentas que coincidan. Crea una cuenta para otorgar acceso.');
 fireEvent.click(screen.getByRole('button',{name:'Nueva cuenta'}));fireEvent.change(screen.getByLabelText('Nombre de la persona'),{target:{value:'Responsable de convenio'}});fireEvent.change(screen.getByLabelText('Correo de acceso'),{target:{value:'responsable@example.test'}});
 expect(screen.getByRole('button',{name:'Guardar cuenta'})).toBeDisabled();fireEvent.click(await screen.findByRole('checkbox',{name:'Institución de prueba · Institución'}));fireEvent.click(screen.getByRole('button',{name:'Guardar cuenta'}));
 await waitFor(()=>expect(apiClient.post).toHaveBeenCalledWith('/referrer-portal-admin/accounts',{name:'Responsable de convenio',email:'responsable@example.test',active:true,referrerIds:['r1']}));
});
