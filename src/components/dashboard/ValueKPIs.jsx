import React from 'react';
import { Wallet, Banknote, CreditCard, Receipt } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';

export function ValueKPIs({ finance, isLoading = false, days = 30 }) {
  const money = value => value == null ? '—' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: finance?.currency || 'MXN' }).format(value);
  const values = [
    ['Importe de órdenes', finance?.orderAmount, `Últimos ${days} días · sin canceladas`, '/finance/income-report'],
    ['Cobros de hoy', finance?.collectionsToday, 'Anticipos y pagos registrados', '/finance/cash-flow'],
    ['Cobros del periodo', finance?.collectionsPeriod, `Últimos ${days} días`, '/finance/cash-flow'],
    ['Saldo pendiente total', finance?.outstandingBalance, 'Todas las fechas · sin canceladas', '/finance/accounts-receivable']
  ];
  const visuals = [['blue', Receipt], ['emerald', Banknote], ['teal', Wallet], ['amber', CreditCard]];
  return <Card className="lab-panel lab-tone-emerald"><CardHeader className="lab-panel-heading"><CardTitle className="text-lg">Resumen financiero</CardTitle></CardHeader>
    <CardContent>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {values.map(([label, value, description, to], index) => { const [tone, Icon] = visuals[index]; return <Link key={label} to={to} className={`lab-kpi lab-lift lab-tone-${tone}`}>
          <span className="lab-icon mb-3"><Icon aria-hidden="true" className="h-5 w-5" /></span>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="lab-kpi-value my-1 break-words text-2xl font-semibold">{isLoading ? 'Cargando…' : money(value)}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </Link>; })}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Moneda: {finance?.currency || '—'}. Los anticipos se atribuyen a la fecha de la orden; los pagos adicionales, a su fecha de pago. No incluye órdenes canceladas.</p>
    </CardContent>
  </Card>;
}
export default ValueKPIs;
