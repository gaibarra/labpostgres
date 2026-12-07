import React from 'react';
import { beforeEach,afterEach,test,expect,vi } from 'vitest';
import { render,screen,fireEvent,waitFor,cleanup } from '@testing-library/react';
import ManageListSubscribersModal from '../email_marketing/ManageListSubscribersModal';
import apiClient from '@/lib/apiClient';
vi.mock('@/lib/apiClient',()=>({default:{get:vi.fn(),post:vi.fn()}}));
vi.mock('@/components/ui/use-toast',()=>({useToast:()=>({toast:vi.fn()})}));
const subscribers=[{id:'s1',email:'uno@example.test',first_name:'Persona Uno'},{id:'s2',email:'dos@example.test',first_name:'Persona Dos'}];
beforeEach(()=>vi.clearAllMocks());afterEach(cleanup);
function mount(){return render(<ManageListSubscribersModal list={{id:'list1',name:'Lista de prueba'}} allSubscribers={subscribers} isOpen onClose={vi.fn()} onListUpdate={vi.fn()}/>);}
test('existing subscribers remain selected and are preserved when saving',async()=>{
 apiClient.get.mockResolvedValue(['s1']);apiClient.post.mockResolvedValue({success:true});mount();
 const save=await screen.findByRole('button',{name:'Guardar Cambios'});await waitFor(()=>expect(save).toBeEnabled());expect(screen.getAllByRole('checkbox')[0]).toBeChecked();fireEvent.click(save);await waitFor(()=>expect(apiClient.post).toHaveBeenCalledWith('/marketing/email/lists/list1/subscribers',{subscriberIds:['s1']}));
});
test('failed membership loading prevents an accidental empty overwrite',async()=>{
 apiClient.get.mockRejectedValue(new Error('No se pudo cargar la lista.'));mount();expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar');expect(screen.getByRole('button',{name:'Guardar Cambios'})).toBeDisabled();expect(apiClient.post).not.toHaveBeenCalled();
});
