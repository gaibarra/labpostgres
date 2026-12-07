import React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Edit3, Trash2, DollarSign, Search as SearchIcon, Tag } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import EmptyState from '@/components/ui/EmptyState';

const StudiesTable = ({ studies, onEdit, onDeleteConfirm, onAssignPrices, getParticularPrice }) => {
  if (!studies || studies.length === 0) {
    return (
      <div className="p-4">
        <EmptyState 
          className="lab-study-empty"
          icon={SearchIcon}
          title="No se encontraron estudios"
          description="Intenta ajustar tu búsqueda o crea un nuevo estudio para empezar."
        />
      </div>
    );
  }

  return (
    <AlertDialog>
      <Table className="lab-study-table min-w-full">
        <TableHeader>
          <TableRow>
            <TableHead className="text-foreground whitespace-nowrap">Clave</TableHead>
            <TableHead className="text-foreground min-w-[200px] whitespace-nowrap">Nombre</TableHead>
            <TableHead className="text-foreground whitespace-nowrap">Categoría</TableHead>
            <TableHead className="text-foreground whitespace-nowrap"><DollarSign className="h-4 w-4 mr-1 text-primary inline-block"/>Precio Particular</TableHead>
            <TableHead className="text-foreground whitespace-nowrap">Parámetros</TableHead>
            <TableHead className="sticky right-0 z-10 bg-card text-right text-foreground whitespace-nowrap">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {studies.map((study) => (
            <TableRow key={study.id}>
              <TableCell className="font-mono text-xs text-primary whitespace-nowrap">{study.clave}</TableCell>
              <TableCell className="font-medium text-foreground"><button type="button" onClick={() => onEdit(study)} className="text-left hover:text-primary hover:underline">{study.name}</button></TableCell>
              <TableCell className="whitespace-nowrap">
                <Badge variant="secondary" className="lab-study-category">{study.category || 'Sin categoría'}</Badge>
              </TableCell>
              <TableCell className="text-muted-foreground font-semibold whitespace-nowrap">
                {(() => {
                  const raw = getParticularPrice(study.id);
                  // Si viene ya como string "0.00" o similar, parsear
                  const num = parseFloat(raw);
                  if (isNaN(num)) return raw || '-';
                  // Formato moneda MXN sin decimales forzados si .00, conservando 2 decimales de lo contrario
                  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 }).format(num);
                })()}
              </TableCell>
              <TableCell className="text-muted-foreground text-sm whitespace-nowrap">
                {study.parameters && study.parameters.length > 0 ? 
                  `${study.parameters.length} Parámetro(s)`
                  : 'N/A'
                }
              </TableCell>
              <TableCell className="sticky right-0 z-10 bg-card text-right space-x-1 whitespace-nowrap">
                <Button variant="ghost" size="icon" aria-label={`Asignar precios a ${study.name}`} title="Asignar precios" onClick={() => onAssignPrices(study)} className="text-primary hover:text-primary hover:bg-accent">
                  <Tag className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Editar ${study.name}`} title="Editar estudio" onClick={() => onEdit(study)} className="text-primary hover:text-primary hover:bg-accent">
                  <Edit3 className="h-4 w-4" />
                </Button>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={`Eliminar ${study.name}`} title="Eliminar estudio" onClick={() => onDeleteConfirm(study)} className="text-destructive hover:text-destructive hover:bg-destructive/10">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </AlertDialog>
  );
};

export default StudiesTable;
