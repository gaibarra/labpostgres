import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SectionHero } from '@/components/ui/section-hero';
import { PlusCircle, Search, HelpCircle, Package } from 'lucide-react';

export default function PackagesHeader({ searchTerm, setSearchTerm, onNewPackageClick, onHelpClick, isSubmitting }) {
  return <>
    <SectionHero icon={Package} eyebrow="Catálogo clínico" title="Paquetes" actions={<>
      <Button className="lab-hero-button" onClick={onNewPackageClick} disabled={isSubmitting}><PlusCircle aria-hidden="true" className="mr-2 h-4 w-4" />Nuevo paquete</Button>
      <Button variant="outline" className="lab-hero-button" onClick={onHelpClick}><HelpCircle aria-hidden="true" className="mr-2 h-4 w-4" />Ayuda</Button>
    </>}><p className="lab-hero-description">Organiza estudios y perfiles, revisa su composición y administra su tarifa Particular.</p></SectionHero>
    <section className="lab-search-bar" aria-label="Buscar paquetes">
      <div className="relative"><Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input type="search" aria-label="Buscar paquete" placeholder="Buscar paquete por nombre…" className="pl-9" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} disabled={isSubmitting} />
      </div>
    </section>
  </>;
}
