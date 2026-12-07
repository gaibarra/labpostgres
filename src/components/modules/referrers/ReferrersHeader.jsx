import React from 'react';
import { Users, Plus, Search, HelpCircle } from 'lucide-react';
import { SectionHero } from '@/components/ui/section-hero';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
export default function ReferrersHeader({search,onSearch,type,onType,permissions,onNew,onHelp,showFilters=true}) {
  return <><SectionHero icon={Users} eyebrow="Relaciones del laboratorio" title="Referentes" actions={<>{permissions?.create&&<Button className="lab-hero-button" onClick={onNew}><Plus className="mr-2 h-4 w-4"/>Nuevo referente</Button>}<Button className="lab-hero-button" variant="outline" onClick={onHelp}><HelpCircle className="mr-2 h-4 w-4"/>Ayuda</Button></>}><p className="lab-hero-description">Gestiona médicos e instituciones con claridad en cada tarifa.</p></SectionHero>{showFilters&&<div className="lab-search-bar flex flex-col sm:flex-row gap-3 p-4"><div className="relative flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground"/><Input type="search" aria-label="Buscar referentes" className="pl-9" placeholder="Nombre, especialidad, correo o teléfono…" value={search} onChange={e=>onSearch(e.target.value)}/></div><select aria-label="Tipo de referente" className="rounded-md border bg-background px-3 py-2 text-sm" value={type} onChange={e=>onType(e.target.value)}><option value="">Todos los tipos</option>{['Médico','Institución','Particular'].map(t=><option key={t}>{t}</option>)}</select></div>}</>;
}
