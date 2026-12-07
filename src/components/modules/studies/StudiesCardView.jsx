import React from 'react';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Edit3, Trash2, DollarSign, Search as SearchIcon, Tag, MoreVertical, FlaskConical } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import EmptyState from '@/components/ui/EmptyState';

const StudiesCardView = ({ studies, onEdit, onDeleteConfirm, onAssignPrices, getParticularPrice }) => {
  if (!studies || studies.length === 0) {
    return (
      <EmptyState 
        className="lab-study-empty m-4"
        icon={SearchIcon}
        title="No se encontraron estudios"
        description="Intenta ajustar tu búsqueda o crea un nuevo estudio para empezar."
      />
    );
  }

  return (
    <AlertDialog>
      <div className="lab-stagger grid grid-cols-1 gap-4 p-4">
        {studies.map((study) => (
          <Card key={study.id} className="lab-panel lab-study-card lab-lift lab-tone-blue">
            <CardHeader>
              <div className="flex justify-between items-start gap-3">
                <span className="lab-icon"><FlaskConical aria-hidden="true" className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="lab-record-number break-all">{study.clave}</p>
                  <CardTitle className="text-base font-semibold leading-snug break-words"><button type="button" className="text-left hover:text-primary" onClick={() => onEdit(study)}>{study.name}</button></CardTitle>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="shrink-0" aria-label={`Acciones de ${study.name}`}>
                      <MoreVertical className="h-5 w-5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="lab-experience lab-study-popover">
                    <DropdownMenuItem onClick={() => onAssignPrices(study)} className="text-primary">
                      <Tag className="mr-2 h-4 w-4" />
                      <span>Asignar Precios</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onEdit(study)} className="text-primary">
                      <Edit3 className="mr-2 h-4 w-4" />
                      <span>Editar</span>
                    </DropdownMenuItem>
                    <AlertDialogTrigger asChild>
                      <DropdownMenuItem onClick={() => onDeleteConfirm(study)} className="text-destructive">
                        <Trash2 className="mr-2 h-4 w-4" />
                        <span>Eliminar</span>
                      </DropdownMenuItem>
                    </AlertDialogTrigger>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Badge variant="secondary" className="lab-study-category">{study.category || 'Sin categoría'}</Badge>
              </div>
              <div className="flex items-center text-sm">
                <DollarSign className="h-4 w-4 mr-1 text-primary" />
                <span className="font-semibold text-foreground">Precio Particular: {(() => { const raw = getParticularPrice(study.id); const price = parseFloat(raw); return Number.isFinite(price) ? new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 }).format(price) : raw || '—'; })()}</span>
              </div>
              <div className="text-sm text-muted-foreground">
                <span>Parámetros: </span>
                <span className="font-medium">
                  {study.parameters && study.parameters.length > 0 ? `${study.parameters.length}` : 'N/A'}
                </span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </AlertDialog>
  );
};

export default StudiesCardView;
