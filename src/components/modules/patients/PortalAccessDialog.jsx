import React, { useState } from 'react';
import { apiClient } from '@/lib/apiClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
export default function PortalAccessDialog({ patient, onClose }) {
  const [access,setAccess]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const issue=async()=>{setBusy(true);setMessage('');try{setAccess(await apiClient.post(`/patients/${patient.id}/portal-access`,{}));}catch(e){setMessage(e.message);}finally{setBusy(false);}};
  const revoke=async()=>{setBusy(true);try{await apiClient.delete(`/patients/${patient.id}/portal-access`);setAccess(null);setMessage('Todos los accesos anteriores quedaron revocados.');}catch(e){setMessage(e.message);}finally{setBusy(false);}};
  const url=access ? `${window.location.origin}${access.path}` : '';
  return <Dialog open={!!patient} onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent className="lab-experience lab-patient-dialog sm:max-w-lg"><DialogHeader><DialogTitle>Acceso al historial</DialogTitle><DialogDescription>{patient?.full_name}. Verifica la identidad antes de entregar el enlace y el código.</DialogDescription></DialogHeader>
    <p className="text-sm">Permite consultar resultados publicados durante 30 días. Generar un acceso nuevo invalida los anteriores.</p>
    {access&&<div className="space-y-3 rounded-lg border p-4"><label className="block text-sm">Enlace privado<textarea readOnly value={url} className="mt-1 w-full rounded border bg-background p-2 text-xs" /></label><p className="text-sm">Código: <strong className="text-xl tracking-widest">{access.code}</strong></p><p className="text-xs">Vence: {new Date(access.expires_at).toLocaleString('es-MX')}</p><Button variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(url);setMessage('Enlace copiado. Entrega el código por separado.');}catch{setMessage('Selecciona y copia el enlace del recuadro.');}}}>Copiar enlace</Button><p className="text-xs text-muted-foreground">El código se muestra una sola vez. Entrega el enlace y el código por canales separados cuando sea posible.</p></div>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={issue}>{busy ? 'Procesando…' : 'Generar acceso privado'}</Button><Button disabled={busy} variant="outline" onClick={revoke}>Revocar accesos</Button></div>
  </DialogContent></Dialog>;
}
