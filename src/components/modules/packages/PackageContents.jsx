import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
export default function PackageContents({ pkg, getItemNameByIdAndType, onEdit, disabled }) {
  const [expanded, setExpanded] = useState(false);
  const items = Array.isArray(pkg.items) ? pkg.items : [];
  const visible = expanded ? items : items.slice(0, 8);
  return <div className="space-y-3 min-w-0">
    <div className="flex flex-wrap gap-2">{visible.map((item, index) => <button key={`${item.item_type}:${item.item_id}:${index}`} type="button" disabled={disabled}
      className={`lab-package-chip ${item.item_type === 'package' ? 'lab-tone-teal' : 'lab-tone-blue'}`} onClick={() => onEdit(pkg)} title={`Editar composición de ${pkg.name}`}>
      {item.item_type === 'package' && <span className="font-semibold">Paquete: </span>}{getItemNameByIdAndType(item.item_id, item.item_type)}
    </button>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"><span>{items.length} {items.length === 1 ? 'componente' : 'componentes'}</span>
      {items.length > 8 && <Button type="button" variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? 'Ver menos' : `Ver ${items.length - 8} más`}</Button>}
    </div>
  </div>;
}
