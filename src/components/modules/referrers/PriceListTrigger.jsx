import React from 'react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { DollarSign } from 'lucide-react';
export default function PriceListTrigger({ onSelect, disabled, canUpdate = true }) {
  return <DropdownMenuItem onSelect={onSelect} disabled={disabled}><DollarSign className="mr-2 h-4 w-4"/>{canUpdate ? 'Gestionar tarifas' : 'Consultar tarifas'}</DropdownMenuItem>;
}
