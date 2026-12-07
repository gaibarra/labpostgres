import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, cleanup } from '@testing-library/react';
import ClinicalHistory from '@/components/modules/patients/ClinicalHistory';
import { apiClient } from '@/lib/apiClient';
vi.mock('@/lib/apiClient', () => ({ apiClient: { get: vi.fn() } }));
afterEach(cleanup);
function show(reference) {
  apiClient.get.mockImplementation(async path => path === '/patients/access' ? {} : ({
    patient: { id:'p1', full_name:'Paciente de prueba', record_number:1 },
    results:[{orderId:'o1',date:'2025-01-01T12:00:00Z',folio:'F-1',studyId:'s1',studyName:'Vitamina D',parameterId:'v1',parameterName:'1,25-(OH)₂ Vitamina D',result:'50',unit:'pg/mL',refRange:reference}], orders:[{id:'o1'}]
  }));
  render(<MemoryRouter initialEntries={['/patients/p1/history']}><Routes><Route path='/patients/:patientId/history' element={<ClinicalHistory />} /></Routes></MemoryRouter>);
}
describe('Historical reference ranges',()=>{
  it('shows the range recorded with the result',async()=>{
    show('19–79 pg/mL');
    expect(await screen.findByText('Referencia registrada: 19–79 pg/mL')).toBeInTheDocument();
    expect(apiClient.get.mock.calls.every(([path])=>path.startsWith('/patients/'))).toBe(true);
  });
  it('does not invent a current reference when historical metadata is missing',async()=>{
    show(null);
    expect(await screen.findByText('Referencia registrada: No conservada en este resultado')).toBeInTheDocument();
    expect(screen.queryByText(/19.*79/)).not.toBeInTheDocument();
  });
});
