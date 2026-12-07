import React from 'react';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import PatientPortalPage from '@/pages/PatientPortalPage';
afterEach(()=>{cleanup();vi.unstubAllGlobals();window.history.replaceState(null,'','/');});
it('requires the invitation code, removes the fragment and uses only scoped patient endpoints',async()=>{
  const invitation='a'.repeat(43);window.history.replaceState(null,'',`/mi-historial/tenant1#access=${invitation}`);
  const fetchMock=vi.fn(async(url,options)=>({ok:true,status:options.method==='DELETE'?204:200,json:async()=>url.endsWith('/history')?{patient:{full_name:'Paciente de prueba',record_number:1},results:[],orders:[],lab:{name:'Laboratorio de prueba'}}:{}}));vi.stubGlobal('fetch',fetchMock);
  render(<PatientPortalPage />);
  expect(window.location.hash).toBe('');expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Código de acceso'),{target:{value:'12345678'}});
  fireEvent.click(screen.getByRole('button',{name:'Ver mis resultados'}));
  expect(await screen.findByText('Paciente de prueba')).toBeInTheDocument();
  expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({token:invitation,code:'12345678'}));
  expect(fetchMock.mock.calls.every(([url,options])=>url.startsWith('/api/patient-portal/tenant1/')&&options.cache==='no-store')).toBe(true);
  fireEvent.click(screen.getByRole('button',{name:'Cerrar sesión'}));
  await waitFor(()=>expect(screen.queryByText('Paciente de prueba')).not.toBeInTheDocument());
  expect(screen.getByText(/Sesión cerrada/)).toBeInTheDocument();
});
it('shows an expired-access error without showing patient data',async()=>{
  window.history.replaceState(null,'',`/mi-historial/tenant1#access=${'a'.repeat(43)}`);
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:false,status:401,json:async()=>({error:'Acceso vencido'})})));
  render(<PatientPortalPage />);fireEvent.change(screen.getByLabelText('Código de acceso'),{target:{value:'12345678'}});fireEvent.click(screen.getByRole('button',{name:'Ver mis resultados'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('Acceso vencido');expect(screen.queryByRole('button',{name:'Cerrar sesión'})).not.toBeInTheDocument();
});
