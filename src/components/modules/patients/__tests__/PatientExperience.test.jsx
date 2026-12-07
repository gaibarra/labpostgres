import React from 'react';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PatientForm from '../PatientForm';
import HistoryView from '@/components/patient-history/HistoryView';
import { snapshotResult } from '@/lib/resultSnapshot';
import { apiClient } from '@/lib/apiClient';
vi.mock('@/lib/apiClient',()=>({apiClient:{get:vi.fn().mockResolvedValue([])}}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const patient={id:'p1',full_name:'María del Río',date_of_birth:'1990-01-10',sex:'F',email:'demo@example.test',phone_number:'+526621234567',address:'Domicilio'};
it('preserves name spelling and explicitly clears optional contact fields',()=>{
  const save=vi.fn();render(<PatientForm patient={patient} onSave={save} onCancel={()=>{}} canCheckDuplicates={false} />);
  for(const label of [/Email/,/Teléfono móvil/,/Dirección/])fireEvent.change(screen.getByLabelText(label),{target:{value:''}});
  fireEvent.click(screen.getByRole('button',{name:'Guardar',exact:true}));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({full_name:'María del Río',email:null,phone_number:null,address:null}),false);
});
it('rejects a future birth date and invalid phone before saving',()=>{
  const save=vi.fn();render(<PatientForm patient={patient} onSave={save} onCancel={()=>{}} canCheckDuplicates={false} />);
  fireEvent.change(screen.getByLabelText(/Fecha de Nacimiento/),{target:{value:'2999-01-01'}});
  fireEvent.change(screen.getByLabelText(/Teléfono móvil/),{target:{value:'abc'}});
  fireEvent.click(screen.getByRole('button',{name:'Guardar',exact:true}));
  expect(save).not.toHaveBeenCalled();expect(screen.getByLabelText(/Fecha de Nacimiento/)).toHaveAttribute('aria-invalid','true');expect(screen.getByLabelText(/Teléfono móvil/)).toHaveAttribute('aria-invalid','true');
});
it('requires acknowledgement of matching identity before saving',async()=>{
  apiClient.get.mockResolvedValueOnce([{...patient,record_number:7}]);const save=vi.fn();render(<PatientForm patient={patient} onSave={save} onCancel={()=>{}} />);
  await screen.findByText('Hay pacientes con el mismo nombre y nacimiento:');
  expect(screen.getByRole('button',{name:'Guardar',exact:true})).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Guardar',exact:true}));
  expect(save).toHaveBeenCalledTimes(1);
});
it('keeps incompatible units separate and excludes unrecorded units from trends',()=>{
  render(<HistoryView data={{patient,lab:{timezone:'invalid/timezone'},results:[
    {orderId:'a',date:null,folio:'1',studyName:'Química',parameterName:'Glucosa',parameterId:'g',result:'90',numericValue:90,unit:'mg/dL',seriesKey:'mg'},
    {orderId:'b',date:'2026-01-01T12:00:00Z',folio:'2',studyName:'Química',parameterName:'Glucosa',parameterId:'g',result:'5',numericValue:5,unit:'mmol/L',seriesKey:'mmol'},
    {orderId:'c',date:'bad-date',folio:'3',studyName:'Química',parameterName:'Glucosa',parameterId:'g',result:'<5',numericValue:null,unit:null,seriesKey:null}
  ]}} />);
  expect(screen.getAllByRole('option')).toHaveLength(3);
  expect(screen.getByText('<5')).toBeInTheDocument();expect(screen.getByText('Fecha no registrada')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Selecciona un parámetro'),{target:{value:'mg'}});
  expect(screen.getByText(/Necesitamos al menos dos/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Desde'),{target:{value:'2026-01-01'}});
  expect(screen.queryByText('<5')).not.toBeInTheDocument();
});
it('preserves an unchanged legacy result and records metadata only for new values',()=>{
  const existing={parametroId:'p',valor:'5'};
  const args={parameterId:'p',value:'5',existing,parameter:{name:'Glucosa',unit:'mg/dL'},study:{name:'Química'},referenceText:'70–100'};
  expect(snapshotResult(args)).toEqual(existing);
  expect(snapshotResult({...args,value:'6'})).toMatchObject({valor:'6',unit:'mg/dL',reference_range_text:'70–100',snapshot_version:1});
});
