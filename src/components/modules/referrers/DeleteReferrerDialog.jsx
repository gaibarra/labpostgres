import React from 'react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Loader2 } from 'lucide-react';

const DeleteReferrerDialog = ({ isOpen, onOpenChange, referrerToDelete, onConfirmDelete, isSubmitting }) => {
  return (
    <AlertDialog open={isOpen} onOpenChange={onOpenChange}>
      <AlertDialogContent className="lab-experience lab-referrer-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-destructive">¿Estás seguro?</AlertDialogTitle>
          <AlertDialogDescription className="text-muted-foreground">
            Esta acción eliminará permanentemente al referente <span className="font-semibold">{referrerToDelete?.name}</span>. Solo se permite si no tiene órdenes ni cotizaciones asociadas.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => onOpenChange(false)} disabled={isSubmitting}>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={e => { e.preventDefault(); onConfirmDelete(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : 'Eliminar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteReferrerDialog;