import React from 'react';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import OrderForm from '../../orders/OrderForm';
import {apiClient} from '@/lib/apiClient';
vi.mock('@/lib/apiClient',()=>({apiClient:{get:vi.fn()}}));
vi.mock('@/components/ui/SearchableSelect',()=>({default:({id,options,value,onValueChange,placeholder,disabled})=><select id={id} aria-label={placeholder} value={value||''} disabled={disabled} onChange={e=>onValueChange(e.target.value)}><option value="">Seleccionar</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}));
vi.mock('../../orders/OrderPreviewModal',()=>({default:()=>null}));
afterEach(cleanup);
const refs=[{id:'base',name:'Particular',listaprecios:{studies:[{itemId:'s1',price:100},{itemId:'s2',price:200}]}}];
const studies=[{id:'s1',name:'Glucosa'},{id:'s2',name:'Fuera del convenio'}];
const contract={id:'q1',quote_number:'COT-001',mode:'services',recipient:{name:'Institución'},subtotal:90,descuento:1,consumed:{},items:[{item_type:'study',item_id:'s1',item_name:'Glucosa',final_price:90,quantity:1}]};
describe('patient orders linked to quotations',()=>{
 it('applies agreed price/discount, rejects missing concepts and does not overconsume quantities',async()=>{
  apiClient.get.mockResolvedValue([contract]);const save=vi.fn();render(<OrderForm initialOrderData={{referring_entity_id:'base',patient_id:'p1',selected_items:[]}} onSubmit={save} patients={[{id:'p1',full_name:'Paciente'}]} referrers={refs} studies={studies} packages={[]} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'COT-001 · Institución'});fireEvent.change(screen.getByRole('combobox',{name:'Seleccionar propuesta'}),{target:{value:'q1'}});
  const studySelect=screen.getAllByRole('combobox').find(s=>[...s.options].some(o=>o.value==='s1'));
  fireEvent.change(studySelect,{target:{value:'s1'}});await waitFor(()=>expect(screen.getByLabelText('Total').value).toBe('89.00'));
  fireEvent.change(studySelect,{target:{value:'s2'}});expect(screen.getByRole('alert').textContent).toContain('no forma parte');
  fireEvent.change(studySelect,{target:{value:'s1'}});expect(screen.getByRole('alert').textContent).toContain('agotó');
  fireEvent.submit(document.querySelector('form'));expect(save.mock.calls[0][0]).toMatchObject({quote_id:'q1',subtotal:90,descuento:1,total_price:89});expect(save.mock.calls[0][0].selected_items).toHaveLength(1);
 });
 it('locks quoted concepts and discount on an existing order',()=>{
  render(<OrderForm initialOrderData={{id:'o1',quote_id:'q1',quote_snapshot:{quote_number:'COT-001'},referring_entity_id:'base',patient_id:'p1',selected_items:[{id:'s1',type:'study',nombre:'Glucosa',precio:90}],subtotal:90,descuento:1,total_price:89}} onSubmit={()=>{}} patients={[{id:'p1',full_name:'Paciente'}]} referrers={refs} studies={studies} packages={[]} onClose={()=>{}}/>);
  expect(screen.getByRole('button',{name:'Quitar Glucosa'})).toBeDisabled();expect(screen.getByLabelText('Descuento (MXN)')).toBeDisabled();expect(screen.getByLabelText('Referente')).toBeDisabled();
 });
});
