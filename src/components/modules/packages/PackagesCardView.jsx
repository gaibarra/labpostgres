import React from 'react';
import { Package } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { formatPrice, numericPrice } from '../../../../shared/referrerPricing.mjs';
import PackageContents from './PackageContents';
import PackageActions from './PackageActions';
export default function PackagesCardView({ packages, getParticularPrice, getItemNameByIdAndType, handleEdit, openDeleteConfirm, isSubmitting }) {
  return <div className="lab-stagger grid grid-cols-1 gap-4 p-4">{packages.map(pkg => <Card key={pkg.id} className="lab-panel lab-package-card lab-lift lab-tone-blue">
    <CardHeader className="p-4"><div className="flex items-start gap-3"><span className="lab-icon"><Package aria-hidden="true" className="h-5 w-5" /></span><div className="min-w-0 flex-1"><CardTitle className="text-base leading-snug break-words"><button type="button" className="text-left hover:text-primary" disabled={isSubmitting} onClick={() => handleEdit(pkg)}>{pkg.name}</button></CardTitle></div><PackageActions pkg={pkg} onEdit={handleEdit} onDelete={openDeleteConfirm} disabled={isSubmitting} /></div></CardHeader>
    <CardContent className="space-y-4 px-4 pb-4 pt-0">{pkg.description && <p className="text-sm text-muted-foreground break-words">{pkg.description}</p>}<div><p className="text-xs text-muted-foreground">Tarifa Particular · MXN</p><p className="font-semibold tabular-nums">{formatPrice(numericPrice(getParticularPrice(pkg.id)))}</p></div><PackageContents pkg={pkg} getItemNameByIdAndType={getItemNameByIdAndType} onEdit={handleEdit} disabled={isSubmitting} /></CardContent>
  </Card>)}</div>;
}
