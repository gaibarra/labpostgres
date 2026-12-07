import React from 'react';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel } from '@/components/ui/alert-dialog';
export default function DiscardChangesDialog({open,onOpenChange,onDiscard}) {
 return <AlertDialog open={open} onOpenChange={onOpenChange}><AlertDialogContent className="lab-experience lab-referrer-dialog"><AlertDialogHeader><AlertDialogTitle>¿Descartar los cambios?</AlertDialogTitle><AlertDialogDescription>Hay cambios sin guardar. Puedes volver a editarlos o descartarlos.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Seguir editando</AlertDialogCancel><AlertDialogAction onClick={onDiscard}>Descartar cambios</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
}
