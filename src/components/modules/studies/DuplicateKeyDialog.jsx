import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { AlertTriangle } from 'lucide-react';

/**
 * Muestra un modal informando que la clave/código del estudio ya existe.
 * props:
 * - isOpen: bool
 * - onOpenChange: fn(bool)
 * - field: string | undefined (por defecto 'clave')
 * - value: string | undefined (valor duplicado)
 */
const DuplicateKeyDialog = ({ isOpen, onOpenChange, field = 'clave', value }) => {
  const fieldLabel = (field || '').toLowerCase() === 'name' ? 'nombre' : 'clave';
  const title = fieldLabel === 'clave' ? 'Clave ya existente' : 'Valor duplicado';
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="lab-experience lab-study-dialog lab-panel bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" /> {title}
          </DialogTitle>
          <DialogDescription className="text-foreground">
            {fieldLabel === 'clave'
              ? (
                <>
                  La clave ingresada ya está en uso{value ? <>: <span className="font-semibold text-foreground">{String(value)}</span></> : ''}.
                  Por favor ingresa una clave distinta para continuar.
                </>
              ) : (
                <>
                  El valor del campo <span className="font-semibold">{field}</span> ya está en uso{value ? <>: <span className="font-semibold text-foreground">{String(value)}</span></> : ''}.
                  Modifícalo para continuar.
                </>
              )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end pt-2">
          <Button type="button" onClick={()=> onOpenChange?.(false)} autoFocus>
            Entendido
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DuplicateKeyDialog;
