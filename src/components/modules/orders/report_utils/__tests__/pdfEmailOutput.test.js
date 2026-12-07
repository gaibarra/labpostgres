import { describe, it, expect, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
vi.mock('@/lib/dynamicImports', () => ({loadJsPdf:async () => ({jsPDF,autoTable})}));
import { generatePdfContent } from '../pdfGenerator';

describe('Report PDF email output', () => {
  it('returns complete PDF bytes as base64 without opening or downloading a file', async () => {
    const open=vi.spyOn(window,'open').mockImplementation(()=>null);
    const studies=[{id:'s1',name:'Glucosa',parameters:[{id:'p1',name:'Glucosa',unit:'mg/dL',reference_ranges:[]}]}];
    const order={folio:'TEST-EMAIL-001',order_date:'2026-12-06T12:00:00Z',selected_items:[{type:'study',id:'s1'}],results:{s1:[{parametroId:'p1',valor:'95'}]}};
    const result=await generatePdfContent(order,{full_name:'Paciente de prueba',sex:'Femenino'},null,studies,[],{ageYears:36,unit:'años'},
      {labInfo:{name:'Laboratorio de prueba'},reportSettings:{showLogoInReport:false}},()=> '70 - 100',()=> 'normal',v=>v,()=>studies,true,null,{mode:'base64'});
    const bytes=atob(result);
    expect(bytes.startsWith('%PDF-')).toBe(true);
    expect(bytes).toContain('TEST-EMAIL-001');
    expect(bytes).toContain('Glucosa');
    expect(bytes).toContain('(95)');
    expect(bytes).toContain('%%EOF');
    expect(open).not.toHaveBeenCalled();open.mockRestore();
  });
});
