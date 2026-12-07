import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
export default function FinanceHelpDialog({
  open,
  onOpenChange
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="lab-experience lab-tone-teal lab-finance lab-finance-dialog max-w-2xl max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Cómo operar Finanzas</DialogTitle><DialogDescription>Los reportes distinguen servicios vendidos, cobros recibidos y pagos realizados.</DialogDescription></DialogHeader><ol className="list-decimal pl-5 space-y-4 text-sm"><li><strong>Cobranza.</strong> Revisa el saldo de la orden y registra el importe efectivamente recibido. Los anticipos ya forman parte de lo pagado.</li><li><strong>Gastos.</strong> Registra egresos pagados. Para corregir un registro incorrecto, utiliza la anulación con motivo.</li><li><strong>Reactivos.</strong> Registra proveedor y reactivo, recibe la compra por lote y después captura el pago al proveedor. No dupliques ese pago como gasto operativo.</li><li><strong>Conciliación.</strong> Compara el flujo de caja con tus comprobantes. El movimiento neto del periodo no es el saldo bancario.</li><li><strong>Documentos.</strong> El reporte institucional usa el total de cada orden, incluidos sus descuentos. Los recibos internos no son CFDI; no hay timbrado activo.</li></ol></DialogContent></Dialog>;
}
