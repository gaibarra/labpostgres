import React from 'react';

export function SectionHero({ icon: Icon, eyebrow, title, children, actions }) {
  return <header className="lab-hero flex flex-wrap items-center justify-between gap-6">
    <div className="min-w-0 flex-1 basis-72">
      <p className="lab-hero-eyebrow">{Icon && <Icon aria-hidden="true" className="h-4 w-4" />}{eyebrow}</p>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      <div className="mt-2 space-y-1">{children}</div>
    </div>
    {actions && <div className="lab-hero-actions">{actions}</div>}
  </header>;
}
