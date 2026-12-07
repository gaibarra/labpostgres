import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SectionHero } from '@/components/ui/section-hero';
import { Beaker, PlusCircle, Sparkles, Search, HelpCircle, ChevronLeft, ChevronRight } from 'lucide-react';

const StudiesHeader = ({ searchTerm, setSearchTerm, onNewStudyClick, onAIAssist, onHelpClick, onSearch,
  currentPage = 0, totalCount = 0, pageSize = 50, totalStudiesPages = 0, onPageChange, onPageSizeChange,
}) => {
  const pages = totalStudiesPages || Math.max(1, Math.ceil(totalCount / pageSize));
  const from = totalCount ? currentPage * pageSize + 1 : 0;
  const to = Math.min((currentPage + 1) * pageSize, totalCount);
  return <>
    <SectionHero icon={Beaker} eyebrow="Catálogo clínico" title="Catálogo de Estudios" actions={<>
      <Button className="lab-hero-button" onClick={onNewStudyClick}><PlusCircle aria-hidden="true" className="mr-2 h-4 w-4" />Nuevo Estudio</Button>
      <Button variant="outline" className="lab-hero-button" onClick={onAIAssist}><Sparkles aria-hidden="true" className="mr-2 h-4 w-4" />Asistencia IA</Button>
      <Button variant="outline" className="lab-hero-button" size="icon" onClick={onHelpClick} aria-label="Ayuda del catálogo"><HelpCircle aria-hidden="true" className="h-4 w-4" /></Button>
    </>}>
      <p className="lab-hero-description">Administra estudios, parámetros, valores de referencia y precios en un solo lugar.</p>
    </SectionHero>
    <section aria-label="Buscar y navegar estudios" className="lab-search-bar space-y-4">
      <div className="relative">
        <Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input type="search" aria-label="Buscar estudio" placeholder="Buscar estudio por nombre o clave…" value={searchTerm}
          onChange={e => { setSearchTerm(e.target.value); onPageChange?.(0); onSearch?.(e.target.value); }} className="pl-9" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground" aria-live="polite">{totalCount ? <>Mostrando <strong className="font-medium text-foreground">{from}–{to}</strong> de <strong className="font-medium text-foreground">{totalCount}</strong> estudios</> : 'No hay estudios'}</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-muted-foreground">Por página
            <select className="h-9 rounded-lg border bg-background px-2 text-foreground" value={pageSize}
              onChange={e => { onPageSizeChange?.(Number(e.target.value) || 50); onPageChange?.(0); }}>
              {[50, 100, 200, 500].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <nav aria-label="Paginación de estudios" className="flex items-center gap-2">
            <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Página anterior" disabled={currentPage <= 0} onClick={() => onPageChange?.(currentPage - 1)}><ChevronLeft aria-hidden="true" className="h-4 w-4" /></Button>
            <span className="text-xs tabular-nums">Página {currentPage + 1} de {pages}</span>
            <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Página siguiente" disabled={currentPage >= pages - 1} onClick={() => onPageChange?.(currentPage + 1)}><ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
          </nav>
        </div>
      </div>
    </section>
  </>;
};
export default StudiesHeader;
