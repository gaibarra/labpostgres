import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, ShoppingCart, Banknote, FileText, FlaskConical, Percent, ArrowRight, LineChart, HelpCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/apiClient';
import { FinancePage, KPI, ErrorPanel, today, useFinanceAccess } from './finance/shared/FinanceUI';
import FinanceHelpDialog from './finance/FinanceHelpDialog';
const features = [['accounts-receivable', 'Cuentas por cobrar', 'Consulta saldos y registra los abonos recibidos.', CreditCard], ['expense-tracking', 'Control de gastos', 'Registra egresos pagados y corrige conservando el historial.', ShoppingCart], ['reagents', 'Reactivos y compras', 'Proveedores, recepción por lote, inventario y pagos de compras.', FlaskConical], ['cash-flow', 'Flujo de caja', 'Entradas y salidas por fecha real de movimiento.', Banknote], ['income-report', 'Ingresos cobrados', 'Anticipos y abonos recibidos durante el periodo.', LineChart], ['billing-report', 'Reporte institucional', 'Desglose de servicios y descuentos para preparar la cobranza institucional.', FileText], ['invoicing-receipts', 'Recibos de pago', 'Consulta órdenes y genera comprobantes internos de pago.', FileText], ['tax-configuration', 'Configuración fiscal', 'Consulta las preferencias fiscales guardadas para los documentos.', Percent]];
export default function Finance() {
  const access = useFinanceAccess();
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0),
    [help, setHelp] = useState(false);
  useEffect(() => {
    if (!access?.read) return;
    let live = true;
    apiClient.get(`/finance/overview?from=${today().slice(0, 8)}01&to=${today()}`).then(r => {
      if (live) {
        setData(r);
        setError('');
      }
    }).catch(e => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [access, refresh]);
  return <FinancePage home title="Panel de Finanzas" description="Da seguimiento a la cobranza, registra egresos y revisa el resultado de los movimientos del laboratorio." actions={<Button variant="outline" className="lab-hero-button" onClick={() => setHelp(true)}><HelpCircle className="mr-2 h-4 w-4" />Guía de operación</Button>}>{error && <ErrorPanel error={error} retry={() => setRefresh(n => n + 1)} />} {data && <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4"><KPI label="Cobrado este mes" value={data.cash.income} /><KPI label="Egresos de este mes" value={data.cash.expenses} /><KPI label="Movimiento neto del mes" value={data.cash.net} /><KPI label="Pendiente de cobro · todas las fechas" value={data.receivables.pending} /></div>}<section className="lab-panel p-5"><h2 className="font-semibold">Secuencia de operación</h2><p className="text-sm text-muted-foreground mt-2">1. Revisa saldos → 2. Registra cobros y gastos → 3. Recibe y paga las compras → 4. Conciliación y reportes.</p></section>{access === null ? <p role="status">Consultando acceso…</p> : <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">{features.filter(([path]) => path === 'tax-configuration' ? access.settings : access.read).map(([path, title, description, Icon]) => <section key={path} className="lab-panel lab-lift p-5 flex flex-col gap-4"><div className="lab-icon"><Icon className="h-5 w-5" /></div><h2 className="text-lg font-semibold">{title}</h2><p className="text-sm text-muted-foreground flex-1">{description}</p><Button asChild variant="outline"><Link to={`/finance/${path}`}>Acceder<ArrowRight className="ml-2 h-4 w-4" /></Link></Button></section>)}</div>} {access && !access.read && !access.settings && <p>No tienes permisos financieros asignados.</p>}<FinanceHelpDialog open={help} onOpenChange={setHelp} /></FinancePage>;
}
