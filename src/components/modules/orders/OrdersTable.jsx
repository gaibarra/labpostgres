import React, { useEffect, useState } from 'react';
    import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
    import { Button } from '@/components/ui/button';
    import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
    import {
      Edit3, Trash2, FileText, QrCode, FileEdit as FileEditIcon,
      CheckSquare, Search, MoreVertical, FileSpreadsheet, Loader2, Sparkles
    } from 'lucide-react';
    import {
      DropdownMenu,
      DropdownMenuContent,
      DropdownMenuItem,
      DropdownMenuLabel,
      DropdownMenuSeparator,
      DropdownMenuTrigger,
    } from "@/components/ui/dropdown-menu";
    import { formatInTimeZone } from '@/lib/dateUtils';


    const OrdersTable = ({ 
      orders, 
      isLoading,
      onEdit, 
      onDelete, 
      onOpenModal,
      highlightId = null
    }) => {

      const [deleteTarget, setDeleteTarget] = useState(null);
      const safeOrders = Array.isArray(orders) ? orders : [];
      useEffect(() => {
        if (!highlightId || safeOrders.length === 0) return;
        const highlightIndex = safeOrders.findIndex(order => order.id === highlightId);
        if (highlightIndex === -1) return;
        document.getElementById(`order-${highlightId}`)?.scrollIntoView?.({ block: 'nearest' });
      }, [highlightId, orders]);

      if (isLoading) {
        return (
          <div role="status" className="flex flex-col items-center justify-center text-center py-12 text-muted-foreground">
            <Loader2 className="mx-auto h-12 w-12 animate-spin mb-4" />
            <p className="font-semibold text-lg">Cargando órdenes...</p>
            <p className="text-sm">Por favor, espera un momento.</p>
          </div>
        );
      }

      if (safeOrders.length === 0) {
        return (
          <div role="status" className="text-center py-12 text-muted-foreground">
            <Search className="mx-auto h-12 w-12 mb-4 text-primary" />
            <p className="font-semibold text-lg">No se encontraron órdenes.</p>
            <p className="text-sm">Intenta ajustar tu búsqueda o registra una nueva orden.</p>
          </div>
        );
      }

      // Server pagination limits this list to 25 rows; natural scrolling also supports mobile cards.
      const renderedRows = safeOrders.map((order, index) => ({ order, key: order.id ?? `order-${index}` }));

      return (
        <div className="lab-orders-list">
        <Table className="lab-orders-table">
          <TableHeader>
            <TableRow>
              <TableHead className="text-slate-800 dark:text-slate-200">Folio</TableHead>
              <TableHead className="text-slate-800 dark:text-slate-200">Fecha</TableHead>
              <TableHead className="text-slate-800 dark:text-slate-200">Paciente</TableHead>
              <TableHead className="text-slate-800 dark:text-slate-200">Edad</TableHead>
              <TableHead className="text-slate-800 dark:text-slate-200">Total</TableHead>
              <TableHead className="text-slate-800 dark:text-slate-200">Estado</TableHead>
              <TableHead className="text-right text-slate-800 dark:text-slate-200">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {renderedRows.map(({ order, key }) => {
              if (!order) return null;
              const isHighlighted = highlightId && order.id === highlightId;
              return (
              <TableRow 
                key={key}
                id={`order-${order.id}`}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={`hover:bg-slate-100/50 dark:hover:bg-slate-800/50 transition-colors ${isHighlighted ? 'ring-2 ring-primary bg-accent' : ''}`}
              >
                <TableCell data-label="Folio" className="font-mono text-sm font-semibold text-primary">{order.folio}</TableCell>
                <TableCell data-label="Fecha" className="text-muted-foreground whitespace-nowrap">{formatInTimeZone(order.order_date, "dd/MM/yyyy")}</TableCell>
                <TableCell data-label="Paciente" className="font-medium"><span className="block break-words">{order.patient_name}</span><span className="block text-xs font-normal text-muted-foreground mt-1">{order.selected_items?.length || 0} conceptos solicitados</span></TableCell>
                <TableCell data-label="Edad" className="text-muted-foreground text-sm">
                  {order.patient?.age?.ageYears != null ? `${order.patient.age.ageYears} años` : 'Sin dato'}
                </TableCell>
                <TableCell data-label="Total" className="text-muted-foreground whitespace-nowrap tabular-nums">{(() => {
                  const n = typeof order.total_price === 'number' ? order.total_price : Number(order.total_price);
                  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
                })()} MXN</TableCell>
                <TableCell data-label="Estado">
                  <span className={`lab-status ${
                    order.status === 'Pendiente' ? 'lab-tone-amber' :
                    order.status === 'Procesando' ? 'lab-tone-blue' :
                    order.status === 'Concluida' ? 'lab-tone-violet' :
                    order.status === 'Reportada' ? 'lab-tone-emerald' :
                    order.status === 'Cancelada' ? 'lab-order-cancelled' : ''
                  }`}>
                    {order.status}
                  </span>
                </TableCell>
                <TableCell data-label="Acciones" className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="outline" size="sm" onClick={() => onOpenModal('results', order)} aria-label={`Registrar resultados de ${order.folio}`}><FileEditIcon className="h-4 w-4 mr-1.5" /> Resultados</Button>
                   <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" className="h-9 w-9 p-0" aria-label={`Acciones de ${order.folio}`}>
                        <span className="sr-only">Abrir menú</span>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="lab-experience lab-order-popover">
                      <DropdownMenuLabel>Orden {order.folio}</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => onEdit(order)}>
                        <Edit3 className="mr-2 h-4 w-4" /> Editar Orden
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onOpenModal('results', order)}>
                        <FileEditIcon className="mr-2 h-4 w-4" /> Registrar Resultados
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                       <DropdownMenuItem onClick={() => onOpenModal('preview', order)}>
                        <FileText className="mr-2 h-4 w-4" /> Ver Comprobante
                      </DropdownMenuItem>
                       <DropdownMenuItem onClick={() => onOpenModal('worksheet', order)}>
                        <FileSpreadsheet className="mr-2 h-4 w-4" /> Hoja de Trabajo
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onOpenModal('labels-preview', order)}>
                        <QrCode className="mr-2 h-4 w-4" /> Imprimir Etiquetas
                      </DropdownMenuItem>
                      {(order.status === 'Reportada' || order.status === 'Concluida') &&
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => onOpenModal('report', order)}>
                            <CheckSquare className="mr-2 h-4 w-4" /> Ver Reporte Final
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => onOpenModal('ai-recommendations', order)} className="text-purple-600 dark:text-purple-400 focus:text-purple-700 dark:focus:text-purple-300">
                            <Sparkles className="mr-2 h-4 w-4" /> Asistente IA
                          </DropdownMenuItem>
                        </>
                      }
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDeleteTarget(order)} disabled={order.status === 'Reportada' || order.status === 'Concluida'}>
                        <Trash2 className="mr-2 h-4 w-4" /> Eliminar Orden
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
            );})}
          </TableBody>
        </Table>
        <AlertDialog open={!!deleteTarget} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
          <AlertDialogContent className="lab-experience lab-order-dialog">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-destructive">¿Eliminar esta orden?</AlertDialogTitle>
              <AlertDialogDescription>Esta acción no se puede deshacer. Se eliminará permanentemente la orden <strong>{deleteTarget?.folio}</strong> de {deleteTarget?.patient_name}.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={() => onDelete(deleteTarget)} className="bg-destructive hover:bg-destructive/90 text-destructive-foreground">Eliminar</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        </div>
      );
    };

    export default OrdersTable;