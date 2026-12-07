import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiClient } from '@/lib/apiClient';

const empty={full_name:'',date_of_birth:'',sex:'',email:'',phone_number:'',address:'',contact_name:'',contact_phone:'',clinical_history:'',preferred_contact:'',contact_relationship:''};
const initial = patient => Object.fromEntries(Object.keys(empty).map(key=>[key,key==='date_of_birth'?String(patient?.[key]||'').slice(0,10):key==='sex'?({M:'Masculino',F:'Femenino'}[patient?.sex]||patient?.sex||''):patient?.[key]||'']));
export default function PatientForm({ patient, onSave, onCancel, isLoading, onDirtyChange, canCreateOrder = true, canCheckDuplicates = true }) {
  const baseline=useMemo(()=>initial(patient),[patient]);
  const [form,setForm]=useState(baseline),[errors,setErrors]=useState({}),[duplicates,setDuplicates]=useState([]),[reviewed,setReviewed]=useState(false);
  const [duplicateError,setDuplicateError]=useState(false);
  useEffect(()=>{setForm(baseline);setErrors({});},[baseline]);
  useEffect(()=>{onDirtyChange?.(JSON.stringify(form)!==JSON.stringify(baseline));},[form,baseline,onDirtyChange]);
  useEffect(()=>{
    let active=true;setReviewed(false);setDuplicates([]);setDuplicateError(false);
    if(!canCheckDuplicates||form.full_name.trim().length<3||!form.date_of_birth)return;
    const timeout=setTimeout(()=>{
      const query=new URLSearchParams({name:form.full_name.trim(),dob:form.date_of_birth,...(patient?.id?{exclude:patient.id}:{})});
      apiClient.get(`/patients/duplicates?${query}`).then(rows=>{if(active)setDuplicates(rows);}).catch(()=>{if(active)setDuplicateError(true);});
    },400);
    return ()=>{active=false;clearTimeout(timeout);};
  },[form.full_name,form.date_of_birth,patient?.id,canCheckDuplicates]);
  const change=e=>setForm(prev=>({...prev,[e.target.name]:e.target.value}));
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Hermosillo'}).format(new Date());
  const submit=e=>{
    e.preventDefault();if(isLoading)return;
    const issues={};
    if(form.full_name.trim().length<2)issues.full_name='Captura el nombre completo.';
    if(!form.date_of_birth||form.date_of_birth>today)issues.date_of_birth='Captura una fecha de nacimiento válida, hasta hoy.';
    if(!['Masculino','Femenino'].includes(form.sex))issues.sex='Selecciona el sexo registrado para el paciente.';
    if(form.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))issues.email='Revisa el correo electrónico.';
    for(const key of ['phone_number','contact_phone'])if(form[key]&&!/^\+?[\d\s().-]{7,25}$/.test(form[key].trim()))issues[key]='Captura entre 7 y 15 dígitos, con código de país si corresponde.';
    for(const key of ['phone_number','contact_phone'])if(form[key]&&(form[key].replace(/\D/g,'').length<7||form[key].replace(/\D/g,'').length>15))issues[key]='El teléfono debe tener entre 7 y 15 dígitos.';
    if(form.preferred_contact==='email'&&!form.email.trim())issues.email='Captura un correo para este medio de contacto.';
    if(['phone','whatsapp'].includes(form.preferred_contact)&&!form.phone_number.trim())issues.phone_number='Captura un teléfono para este medio de contacto.';
    setErrors(issues);if(Object.keys(issues).length||duplicates.length&&!reviewed)return;
    const data=Object.fromEntries(Object.entries(form).map(([key,value])=>[key,value.trim()||null]));
    data.full_name=form.full_name.trim().replace(/\s+/g,' ');data.sex=form.sex==='Masculino'?'M':'F';
    if(patient?.id)data.id=patient.id;
    onSave(data,e.nativeEvent?.submitter?.value==='new-order');
  };
  const field=(name,label,type='text',required=false)=><div key={name}><Label htmlFor={name}>{label}{required?' *':''}</Label><Input id={name} name={name} type={type} value={form[name]} onChange={change} disabled={isLoading} required={required} max={name==='date_of_birth'?today:undefined} aria-invalid={!!errors[name]} aria-describedby={errors[name]?`${name}-error`:undefined} className="mt-1" />{errors[name]&&<p id={`${name}-error`} className="mt-1 text-sm text-red-600">{errors[name]}</p>}</div>;
  return <form onSubmit={submit} noValidate>
    <div className="max-h-[60vh] overflow-y-auto px-1 py-2 space-y-5">
      <fieldset disabled={isLoading}><legend className="mb-3 font-semibold">Identificación</legend><div className="grid gap-4 md:grid-cols-2">{field('full_name','Nombre Completo','text',true)}{field('date_of_birth','Fecha de Nacimiento','date',true)}<div><Label htmlFor="sex">Sexo *</Label><select id="sex" name="sex" value={form.sex} onChange={change} className="mt-1 w-full rounded-md border bg-background p-2" aria-invalid={!!errors.sex}><option value="">Seleccione…</option><option>Masculino</option><option>Femenino</option></select>{errors.sex&&<p className="text-sm text-red-600">{errors.sex}</p>}</div></div></fieldset>
      {!!duplicates.length&&<div role="alert" className="rounded-lg border border-amber-300 p-3 text-sm"><p className="font-medium">Hay pacientes con el mismo nombre y nacimiento:</p><ul>{duplicates.map(p=><li key={p.id}>{p.full_name} · P{String(p.record_number||'').padStart(6,'0')}{p.archived_at?' · Archivado':''}</li>)}</ul><label className="mt-2 flex gap-2"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} />Revisé las coincidencias y deseo guardar este registro.</label></div>}
      {duplicateError&&<p role="status" className="text-sm text-amber-700">No se pudieron comprobar duplicados. Revisa la búsqueda antes de crear otro expediente.</p>}
      <fieldset disabled={isLoading}><legend className="mb-3 font-semibold">Contacto</legend><div className="grid gap-4 md:grid-cols-2">{field('email','Email (opcional)','email')}{field('phone_number','Teléfono móvil','tel')}<div><Label htmlFor="preferred_contact">Medio preferido</Label><select id="preferred_contact" name="preferred_contact" value={form.preferred_contact} onChange={change} className="mt-1 w-full rounded-md border bg-background p-2"><option value="">Sin preferencia registrada</option><option value="email">Correo</option><option value="phone">Llamada</option><option value="whatsapp">WhatsApp</option><option value="in_person">Recoger en laboratorio</option></select></div>{field('address','Dirección')}</div></fieldset>
      <fieldset disabled={isLoading}><legend className="mb-3 font-semibold">Contacto alterno (opcional)</legend><div className="grid gap-4 md:grid-cols-2">{field('contact_name','Nombre del contacto')}{field('contact_relationship','Parentesco o relación')}{field('contact_phone','Teléfono del contacto','tel')}</div><p className="mt-2 text-xs text-muted-foreground">Registrar un contacto no le otorga acceso automático al historial.</p></fieldset>
      <div><Label htmlFor="clinical_history">Antecedentes y notas del expediente</Label><Textarea id="clinical_history" name="clinical_history" value={form.clinical_history} onChange={change} disabled={isLoading} rows={3} /></div>
    </div>
    <div className="mt-4 flex flex-wrap justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" onClick={onCancel} disabled={isLoading}>Cancelar</Button><Button type="submit" value="save" disabled={isLoading||!!duplicates.length&&!reviewed}>{isLoading?'Guardando…':'Guardar'}</Button>{canCreateOrder&&<Button type="submit" value="new-order" disabled={isLoading||!!duplicates.length&&!reviewed}>Guardar y Registrar Orden</Button>}</div>
  </form>;
}
