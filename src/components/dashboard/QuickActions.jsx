import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, FilePlus2, UserPlus, Search, BarChart3 } from 'lucide-react';
import { Button } from '@/components/ui/button';

const actions = [
  { id: 'ordersCreate', label: 'Nueva Orden', icon: FilePlus2, tone: 'teal', to: '/orders?action=new' },
  { id: 'patientsCreate', label: 'Nuevo Paciente', icon: UserPlus, tone: 'blue', to: '/patients?action=new' },
  { id: 'ordersRead', label: 'Buscar Orden', icon: Search, tone: 'violet', to: '/orders' },
  { id: 'financeRead', label: 'Reportes', icon: BarChart3, tone: 'emerald', to: '/finance/income-report' }
];
export function QuickActions({ permissions = {} }) {
  return <nav aria-label="Acciones rápidas" className="lab-stagger grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4">
    {actions.filter(a => permissions[a.id]).map(({ id, label, icon: Icon, tone, to }) =>
      <Button key={id} asChild variant="outline" className={`lab-quick-action lab-lift lab-tone-${tone} ${id === 'ordersCreate' ? 'lab-quick-action-primary' : ''}`} >
        <Link to={to}><span className="lab-icon"><Icon aria-hidden="true" className="h-5 w-5" /></span><span>{label}</span><ArrowUpRight aria-hidden="true" className="ml-auto hidden h-4 w-4 opacity-60 sm:block" /></Link>
      </Button>
    )}
  </nav>;
}
export default QuickActions;
