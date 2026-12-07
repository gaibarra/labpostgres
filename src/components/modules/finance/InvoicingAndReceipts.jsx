import { FinancePage } from './shared/FinanceUI';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { motion } from 'framer-motion';
import { useToast } from "@/components/ui/use-toast";
import { useDebounce } from 'use-debounce';
import { apiClient } from '@/lib/apiClient';
import { logAuditEvent } from '@/lib/auditUtils';
import { parseISO, format } from 'date-fns';
import InvoiceReceiptsTable from './invoicing_and_receipts/InvoiceReceiptsTable';
import ReceiptPreviewDialog from './invoicing_and_receipts/ReceiptPreviewDialog';
import ReceiptConfirmationDialog from './invoicing_and_receipts/ReceiptConfirmationDialog';
import { generateReceiptPDF } from './invoicing_and_receipts/receiptGenerator';
const InvoicingAndReceipts = () => {
  const {
    toast
  } = useToast();
  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [dateRange, setDateRange] = useState({
    from: new Date(new Date().setDate(new Date().getDate() - 30)),
    to: new Date()
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm] = useDebounce(searchTerm, 500);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [selectedOrderForReceipt, setSelectedOrderForReceipt] = useState(null);
  const [isReceiptPreviewOpen, setIsReceiptPreviewOpen] = useState(false);
  const [receiptPdfUrl, setReceiptPdfUrl] = useState('');
  const iframeRef = useRef(null);
  const loadOrders = useCallback(async () => {
    if (!dateRange?.from || !dateRange?.to) return;
    setIsLoading(true);
    try {
      const qp = new URLSearchParams({
        from: format(dateRange.from, 'yyyy-MM-dd'),
        to: format(dateRange.to, 'yyyy-MM-dd')
      });
      const receivables = await apiClient.get(`/finance/receivables?${qp}`);
      const merged = receivables.map(o => ({
        ...o,
        total_paid: o.paid_amount,
        fully_paid: o.balance <= 0,
        fecha: parseISO(o.order_date)
      }));
      setOrders(merged);
    } catch (error) {
      toast({
        title: "Error",
        description: "No se pudieron cargar las órdenes.",
        variant: "destructive"
      });
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }, [toast, dateRange]);
  useEffect(() => {
    loadOrders();
  }, [loadOrders]);
  const handleGenerateInvoice = async order => {
    toast({
      title: "🚧 Facturación (CFDI) Próximamente",
      description: `La generación de facturas electrónicas CFDI para la orden ${order.folio} aún no está implementada.`,
      duration: 5000
    });
  };
  const handleGenerateReceipt = order => {
    setSelectedOrderForReceipt(order);
    setIsReceiptModalOpen(true);
  };
  const generateAndPreviewReceipt = async order => {
    if (!order) return;
    setIsLoading(true);
    setIsReceiptModalOpen(false);
    try {
      const pdfDataUri = await generateReceiptPDF(order);
      setReceiptPdfUrl(pdfDataUri);
      setIsReceiptPreviewOpen(true);
      try {
        // Generar una vista del recibo no modifica el estado clínico de la orden.
        logAuditEvent('Finanzas:ReciboGenerado', {
          orderId: order.id,
          folio: order.folio
        });
        toast({
          title: 'Recibo Generado',
          description: `Se ha generado el recibo para la orden ${order.folio}.`
        });
        await loadOrders();
      } catch (error) {
        toast({
          title: 'Error',
          description: 'No se pudo actualizar el estado del recibo.',
          variant: 'destructive'
        });
      }
    } catch (e) {
      console.error("Failed to generate PDF:", e);
      toast({
        title: "Error Inesperado",
        description: "No se pudo generar el recibo en PDF. Revise la consola para más detalles.",
        variant: "destructive"
      });
    } finally {
      setIsLoading(false);
    }
  };
  return <FinancePage title="Recibos de pago" description="Consulta las cuentas y genera comprobantes internos. El timbrado de CFDI no está activo."><div className="lab-finance-legacy">{<motion.div initial={{
        opacity: 0,
        y: 20
      }} animate={{
        opacity: 1,
        y: 0
      }} transition={{
        duration: 0.5
      }} className="space-y-6">
          <Card className="shadow-xl glass-card overflow-hidden">

            <CardContent className="p-6">
              <Tabs defaultValue="receipts" className="w-full">
                <TabsList className="grid w-full grid-cols-2 md:w-1/2 mb-6">
                  <TabsTrigger value="invoices">Facturas (CFDI)</TabsTrigger>
                  <TabsTrigger value="receipts">Recibos de Pago</TabsTrigger>
                </TabsList>
                <TabsContent value="invoices">
                  <InvoiceReceiptsTable type="invoice" orders={orders} isLoading={isLoading} dateRange={dateRange} setDateRange={setDateRange} searchTerm={searchTerm} setSearchTerm={setSearchTerm} debouncedSearchTerm={debouncedSearchTerm} onAction={handleGenerateInvoice} loadOrders={loadOrders} />
                </TabsContent>
                <TabsContent value="receipts">
                  <InvoiceReceiptsTable type="receipt" orders={orders} isLoading={isLoading} dateRange={dateRange} setDateRange={setDateRange} searchTerm={searchTerm} setSearchTerm={setSearchTerm} debouncedSearchTerm={debouncedSearchTerm} onAction={handleGenerateReceipt} loadOrders={loadOrders} />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <ReceiptConfirmationDialog isOpen={isReceiptModalOpen} onOpenChange={setIsReceiptModalOpen} selectedOrder={selectedOrderForReceipt} onConfirm={generateAndPreviewReceipt} isLoading={isLoading} />

          <ReceiptPreviewDialog isOpen={isReceiptPreviewOpen} onOpenChange={setIsReceiptPreviewOpen} selectedOrder={selectedOrderForReceipt} pdfUrl={receiptPdfUrl} iframeRef={iframeRef} />

        </motion.div>}</div></FinancePage>;
};
export default InvoicingAndReceipts;
