import React from 'react';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogAction, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { Loader2 } from 'lucide-react';

const DeleteStudyDialog = ({ isOpen, onOpenChange, studyToDelete, onConfirmDelete, isSubmitting }) => {
  if (!isOpen || !studyToDelete) return null;

  return (
    <AlertDialog open={isOpen} onOpenChange={onOpenChange}>
      <AlertDialogContent className="lab-experience lab-study-dialog lab-panel bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-destructive">¿Estás seguro?</AlertDialogTitle>
          <AlertDialogDescription className="text-muted-foreground">
            Esta acción no se puede deshacer. Esto eliminará permanentemente el estudio <span className="font-semibold">{studyToDelete.name}</span> y todos sus parámetros asociados.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            type="button"
            data-testid="delete-study-cancel"
            tabIndex={0}
            onClick={(e)=>{ e.stopPropagation(); try { onOpenChange(false); } catch(err){ /* noop */ } console.debug('[DeleteStudyDialog] cancel click'); }}
          >Cancelar</AlertDialogCancel>
          <AlertDialogAction
            type="button"
            data-testid="delete-study-confirm"
            tabIndex={0}
            onClick={async (e)=>{ e.stopPropagation(); if (isSubmitting) { console.debug('[DeleteStudyDialog] blocked isSubmitting'); return; } console.debug('[DeleteStudyDialog] delete click', { id: studyToDelete?.id }); try { await onConfirmDelete?.(); } catch(err){ console.error('[DeleteStudyDialog] onConfirmDelete error', err); } }}
            disabled={isSubmitting}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Eliminar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteStudyDialog;
