import React from 'react';
import { MoreHorizontal, Edit, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
export default function PackageActions({ pkg, onEdit, onDelete, disabled }) {
  return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="shrink-0" disabled={disabled} aria-label={`Acciones de ${pkg.name}`}><MoreHorizontal aria-hidden="true" className="h-5 w-5" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="lab-experience lab-package-popover">
      <DropdownMenuItem onSelect={() => onEdit(pkg)}><Edit aria-hidden="true" className="mr-2 h-4 w-4" />Editar paquete</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onDelete(pkg)} className="text-destructive focus:text-destructive"><Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />Eliminar paquete</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
