import React from 'react';
import PriceListTrigger from './PriceListTrigger';
import { MoreHorizontal, Edit, Trash2, FileText, PlusCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { isParticular } from '../../../../shared/referrerPricing.mjs';
export default function ReferrerActions({referrer,permissions,onEdit,onDelete,onPrices,onPDF,onQuote}) {
 const base=isParticular(referrer);
 return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Acciones de ${referrer.name}`}><MoreHorizontal className="h-5 w-5"/></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="lab-experience lab-referrer-popover">
 {permissions.update&&!base&&<DropdownMenuItem onSelect={()=>onEdit(referrer)}><Edit className="mr-2 h-4 w-4"/>Editar datos</DropdownMenuItem>}
 <PriceListTrigger onSelect={()=>onPrices(referrer)} canUpdate={permissions.update}/>
 <DropdownMenuItem onSelect={()=>onPDF(referrer)}><FileText className="mr-2 h-4 w-4"/>Lista de precios PDF</DropdownMenuItem>
 {permissions.newQuote&&<DropdownMenuItem onSelect={()=>onQuote(referrer)}><PlusCircle className="mr-2 h-4 w-4"/>Crear cotización</DropdownMenuItem>}
 {permissions.delete&&!base&&<DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={()=>onDelete(referrer)}><Trash2 className="mr-2 h-4 w-4"/>Eliminar referente</DropdownMenuItem>}
 </DropdownMenuContent></DropdownMenu>;
}
