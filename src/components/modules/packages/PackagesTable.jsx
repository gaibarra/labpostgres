import React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatPrice, numericPrice } from '../../../../shared/referrerPricing.mjs';
import PackageContents from './PackageContents';
import PackageActions from './PackageActions';
export default function PackagesTable({ filteredPackages, getParticularPrice, getItemNameByIdAndType, handleEdit, openDeleteConfirmDialog, isSubmitting }) {
  return <Table className="lab-package-table"><TableHeader><TableRow><TableHead className="w-1/4">Paquete</TableHead><TableHead>Composición</TableHead><TableHead>Tarifa Particular</TableHead><TableHead className="text-right">Acciones</TableHead></TableRow></TableHeader>
    <TableBody>{filteredPackages.map(pkg => <TableRow key={pkg.id}>
      <TableCell className="align-top"><button type="button" className="text-left font-semibold break-words hover:text-primary" disabled={isSubmitting} onClick={() => handleEdit(pkg)}>{pkg.name}</button>{pkg.description && <p className="mt-1 text-sm text-muted-foreground break-words">{pkg.description}</p>}</TableCell>
      <TableCell className="align-top"><PackageContents pkg={pkg} getItemNameByIdAndType={getItemNameByIdAndType} onEdit={handleEdit} disabled={isSubmitting} /></TableCell>
      <TableCell className="align-top font-semibold tabular-nums whitespace-nowrap">{formatPrice(numericPrice(getParticularPrice(pkg.id)))}</TableCell>
      <TableCell className="align-top text-right"><PackageActions pkg={pkg} onEdit={handleEdit} onDelete={openDeleteConfirmDialog} disabled={isSubmitting} /></TableCell>
    </TableRow>)}</TableBody>
  </Table>;
}
