import React, {useEffect,useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import ReferrerForm from './ReferrerForm';
import DiscardChangesDialog from './DiscardChangesDialog';
const fields=['name','entity_type','specialty','phone_number','email','address','contact_name','contact_phone'];
function initial(referrer) {return {id:referrer?.id,...Object.fromEntries(fields.map(f=>[f,referrer?.[f]||(f==='entity_type'?'Médico':'')])),social_media:{facebook:'',instagram:'',whatsapp:'',...(referrer?.social_media||{})}};}
export default function ReferrerFormDialog({isOpen,onOpenChange,referrer,onSave,isSubmitting}) {
 const [draft,setDraft]=useState(()=>initial(referrer)); const [baseline,setBaseline]=useState(''); const [errors,setErrors]=useState({}); const [discard,setDiscard]=useState(false);
 useEffect(()=>{if(isOpen){const value=initial(referrer);setDraft(value);setBaseline(JSON.stringify(value));setErrors({});}},[isOpen,referrer]);
 const dirty=JSON.stringify(draft)!==baseline;
 useEffect(()=>{if(!isOpen||!dirty)return;const guard=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[isOpen,dirty]);
 const close=()=>{if(isSubmitting)return;if(dirty)setDiscard(true);else onOpenChange(false);};
 const change=(name,value)=>{setDraft(prev=>name.startsWith('social_media.')?{...prev,social_media:{...prev.social_media,[name.split('.')[1]]:value}}:{...prev,[name]:value});setErrors(prev=>({...prev,[name]:undefined,form:undefined}));};
 const submit=async e=>{e.preventDefault();const next={...draft};fields.forEach(f=>{next[f]=String(next[f]||'').trim();});const invalid={};if(next.name.length<2)invalid.name='Escribe un nombre de al menos dos caracteres.';if(!['Médico','Institución'].includes(next.entity_type))invalid.entity_type='Selecciona un tipo.';if(next.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email))invalid.email='Revisa el formato del correo.';for(const f of ['phone_number','contact_phone'])if(next[f]&&!/^[+\d\s-]{7,20}$/.test(next[f]))invalid[f]='Usa entre 7 y 20 caracteres: números, espacios, + o -.';setErrors(invalid);if(Object.keys(invalid).length)return;try{await onSave(next);}catch(error){setErrors(error.status===409?{name:'Ya existe un referente con ese nombre.'}:{form:error.message});}};
 return <><Dialog open={isOpen} onOpenChange={open=>{if(!open)close();}}><DialogContent className="lab-experience lab-referrer-dialog sm:max-w-2xl"><DialogHeader><DialogTitle>{draft.id?'Editar referente':'Nuevo referente'}</DialogTitle><DialogDescription>Registra su identidad y contacto. El correo es opcional; sus tarifas se administran por separado.</DialogDescription></DialogHeader><ReferrerForm currentReferrer={draft} errors={errors} handleInputChange={e=>change(e.target.name,e.target.value)} handleSelectChange={change} handleSubmit={submit} closeForm={close} isSubmitting={isSubmitting}/></DialogContent></Dialog><DiscardChangesDialog open={discard} onOpenChange={setDiscard} onDiscard={()=>{setDiscard(false);onOpenChange(false);}}/></>;
}
