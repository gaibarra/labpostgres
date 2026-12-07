import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PlusCircle, Search, HelpCircle, ClipboardList } from 'lucide-react';
import { SectionHero } from '@/components/ui/section-hero';

const OrdersHeader = ({ searchTerm, setSearchTerm, onNewOrderClick, onHelpClick, isLoading }) => (
  <>
    <SectionHero icon={ClipboardList} eyebrow="Operación del laboratorio" title="Gestión de Órdenes" actions={
      <>
        <Button onClick={onNewOrderClick} disabled={isLoading} className="lab-hero-button"><PlusCircle className="mr-2 h-4 w-4" /> Nueva Orden</Button>
        <Button variant="outline" size="icon" className="lab-hero-button" onClick={onHelpClick} aria-label="Ayuda de órdenes"><HelpCircle className="h-5 w-5" /></Button>
      </>
    }>
      <p className="lab-hero-description">Registra solicitudes, prepara el trabajo del laboratorio y da seguimiento a los resultados de cada paciente.</p>
    </SectionHero>
    <div className="lab-search-bar">
      <label htmlFor="order-search" className="sr-only">Buscar por folio o paciente</label>
      <div className="relative">
        <Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-primary" />
        <Input id="order-search" type="search" placeholder="Buscar por folio o paciente..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="pl-10 bg-background" />
      </div>
    </div>
  </>
);
export default OrdersHeader;
