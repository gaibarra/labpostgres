import React from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function StatusBreakdown({ data = [], total = 0, period = '30 días', isLoading = false, statusLink = () => '/orders' }) {
  return <Card className="lab-panel lab-tone-violet"><CardHeader className="lab-panel-heading"><CardTitle className="text-lg">Estados de órdenes</CardTitle>
    <p className="text-sm text-muted-foreground">{total} órdenes · {period}</p>
  </CardHeader><CardContent>
    {isLoading ? <p role="status">Cargando estados…</p> : total === 0 ? <p className="text-muted-foreground">Sin órdenes en este periodo</p> :
      <ul className="space-y-3">{data.map(({ name, value, color }) => <li key={name}>
        <Link to={statusLink(name)} className="block rounded-lg p-2 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary">
          <span className="mb-1 flex justify-between text-sm"><span>{name}</span><span>{value} · {Math.round(value * 100 / total)}%</span></span>
          <span className="block h-2 rounded bg-muted" aria-hidden="true"><span className="block h-2 rounded" style={{ width: `${value * 100 / total}%`, backgroundColor: color }} /></span>
        </Link>
      </li>)}</ul>}
  </CardContent></Card>;
}
export default StatusBreakdown;
