import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useLocation } from 'react-router-dom';
import { apiClient } from '@/lib/apiClient';
import { Button } from '@/components/ui/button';
import HistoryView from '@/components/patient-history/HistoryView';
import PortalAccessDialog from './PortalAccessDialog';
export default function ClinicalHistory() {
  const { patientId }=useParams();
  const location=useLocation();
  const returnTo=location.state?.returnTo?.startsWith('/patients?')?location.state.returnTo:'/patients';
  const [data,setData]=useState(null),[permissions,setPermissions]=useState({}),[error,setError]=useState(''),[loading,setLoading]=useState(true),[share,setShare]=useState(false);
  const requestId=useRef(0);
  const load=useCallback(async()=>{const id=++requestId.current;setLoading(true);setData(null);setShare(false);setError('');try{const result=await apiClient.get(`/patients/${patientId}/history`);if(id===requestId.current)setData(result);}catch(e){if(id===requestId.current)setError(e.message);}finally{if(id===requestId.current)setLoading(false);}},[patientId]);
  useEffect(()=>{load();apiClient.get('/patients/access').then(setPermissions).catch(()=>setPermissions({}));return()=>{requestId.current++;};},[load]);
  return <div className="lab-experience lab-page space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><Button asChild variant="outline"><Link to={returnTo}>Volver a pacientes</Link></Button><div className="flex flex-wrap gap-2">{data&&!data.patient.archived_at&&permissions.newOrder&&<Button asChild><Link to="/orders" state={{newPatientId:patientId}}>Nueva orden</Link></Button>}{data&&!data.patient.archived_at&&permissions.shareHistory&&<Button variant="outline" onClick={()=>setShare(true)}>Dar acceso al paciente</Button>}</div></div>
    {loading ? <p role="status">Cargando expediente…</p> : error ? <div role="alert"><p>{error}</p><Button onClick={load} variant="outline" className="mt-3">Reintentar</Button></div> : data&&<HistoryView data={data} />}
    {share&&data&&<PortalAccessDialog patient={data.patient} onClose={()=>setShare(false)} />}
  </div>;
}
