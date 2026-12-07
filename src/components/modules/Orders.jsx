import React, { useState, useEffect, useCallback, useRef } from 'react';
    import { useLocation, useNavigate } from 'react-router-dom';
    import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
  import { Button } from '@/components/ui/button';
    import { FileText } from 'lucide-react';
    import { AnimatePresence } from 'framer-motion';
    import OrdersHeader from '@/components/modules/orders/OrdersHeader';
    import OrdersTable from '@/components/modules/orders/OrdersTable';
    import { useOrderManagement } from '@/components/modules/orders/hooks/useOrderManagement';
      import { useOrderModals } from '@/components/modules/orders/hooks/useOrderModals.jsx';
    import OrderHelpDialog from '@/components/modules/orders/OrderHelpDialog';
  import { useDebounce } from 'use-debounce';
  import { useToast } from '@/components/ui/use-toast';

  const Orders = () => {
      const location = useLocation();
      const [searchTerm, setSearchTerm] = useState(() => new URLSearchParams(location.search).get('search') || '');
      const [debouncedSearchTerm] = useDebounce(searchTerm, 400);
      const [isHelpDialogOpen, setIsHelpDialogOpen] = useState(false);
      const navigate = useNavigate();
      const { toast } = useToast();
      const referrerRef = useRef(null);
      
      const {
        orders,
        ordersMeta,
        patients,
        referrers,
        studies,
        packages,
        initialOrderForm,
        isLoading,
        ordersError,
        directoryError,
        handleSubmitOrder,
        handleDeleteOrder,
        handleSaveResults,
        getStudiesAndParametersForOrder,
        loadData,
        loadOrders,
        ensurePatient,
      } = useOrderManagement({ locationSearch: location.search });

      const { modalState, openModal, modalComponent } = useOrderModals({
        studiesDetails: studies,
        packagesDetails: packages,
        patients,
        referrers,
        onSubmit: handleSubmitOrder,
        handleSaveResults,
        getStudiesAndParametersForOrder,
        loadData,
        referrerRef,
      });

      useEffect(() => {
        if ((ordersMeta?.search || '') === (debouncedSearchTerm || '')) return;
        loadOrders({ page: 1, search: debouncedSearchTerm });
      }, [debouncedSearchTerm, loadOrders, ordersMeta?.search]);

      const urlSearch = new URLSearchParams(location.search).get('search') || '';
      useEffect(() => { setSearchTerm(urlSearch); }, [urlSearch]);
      const actionHandledRef = useRef(null);
      useEffect(() => {
        const params = new URLSearchParams(location.search);
        if (params.get('action') !== 'new' || isLoading || directoryError || actionHandledRef.current === location.key) return;
        actionHandledRef.current = location.key;
        openModal('form', initialOrderForm);
        params.delete('action');
        navigate({ pathname: location.pathname, search: params.toString() }, { replace: true, state: location.state });
      }, [location, isLoading, directoryError, openModal, initialOrderForm, navigate]);

      const newPatientId = location.state?.newPatientId;
      const [preparedPatientId, setPreparedPatientId] = useState(null);
      const preparingPatientRef = useRef(null);
      useEffect(() => {
        if (!newPatientId || isLoading || preparingPatientRef.current === newPatientId || preparedPatientId === newPatientId) return;
        preparingPatientRef.current = newPatientId;
        ensurePatient(newPatientId).then(() => { setPreparedPatientId(newPatientId); }).catch(error => {
          toast({title:'No se pudo preparar la orden',description:error.message,variant:'destructive'});
          navigate(location.pathname,{replace:true,state:{}});
        }).finally(()=>{preparingPatientRef.current=null;});
      }, [newPatientId,isLoading,preparedPatientId,ensurePatient,toast,navigate,location.pathname]);
      useEffect(() => {
        if (!newPatientId || preparedPatientId !== newPatientId || !patients.some(p=>p.id===newPatientId)) return;
        openModal('form',{...initialOrderForm,order_date:new Date(),patient_id:newPatientId});
        setPreparedPatientId(null);
        navigate(location.pathname,{replace:true,state:{}});
      }, [newPatientId,preparedPatientId,patients,initialOrderForm,openModal,navigate,location.pathname]);

      const handleEdit = useCallback((order) => {
        openModal('form', order);
      }, [openModal]);

      const handleNewOrder = useCallback(() => {
        openModal('form', initialOrderForm);
      }, [openModal, initialOrderForm]);

      const safeOrders = orders || [];
      // Obtener highlight de query param
      const params = new URLSearchParams(location.search);
      const highlightId = params.get('highlight');
      let filterTimeZone = params.get('timeZone') || 'America/Hermosillo';
      try { new Intl.DateTimeFormat('es-MX', { timeZone: filterTimeZone }); }
      catch { filterTimeZone = 'America/Hermosillo'; }
      const filterDate = key => {
        const date = new Date(params.get(key));
        return Number.isFinite(date.getTime()) ? date.toLocaleString('es-MX', { timeZone: filterTimeZone }) : 'Fecha inválida';
      };

      const currentPage = ordersMeta?.page || 1;
      const totalPages = ordersMeta?.totalPages || 1;
      const pageSize = ordersMeta?.pageSize || (safeOrders.length || 1);
      const totalOrders = ordersMeta?.total ?? safeOrders.length;
      const startIndex = totalOrders && safeOrders.length ? (currentPage - 1) * pageSize + 1 : 0;
      const endIndex = totalOrders && safeOrders.length ? startIndex + safeOrders.length - 1 : 0;
      const rangeDescription = !totalOrders
        ? 'Sin órdenes registradas'
        : safeOrders.length
          ? `Mostrando ${startIndex}-${endIndex} de ${totalOrders} órdenes`
          : 'Sin coincidencias para los filtros aplicados.';

      const handlePageChange = useCallback((nextPage) => {
        if (nextPage < 1 || nextPage > totalPages || nextPage === currentPage) return;
        loadOrders({ page: nextPage, search: debouncedSearchTerm });
      }, [currentPage, totalPages, loadOrders, debouncedSearchTerm]);

      return (
        <div className="lab-experience lab-page lab-orders lab-tone-teal space-y-6">
          <OrderHelpDialog open={isHelpDialogOpen} onOpenChange={setIsHelpDialogOpen} />
          <OrdersHeader searchTerm={searchTerm} setSearchTerm={setSearchTerm} onNewOrderClick={handleNewOrder} onHelpClick={() => setIsHelpDialogOpen(true)} isLoading={isLoading || !!directoryError} />
          {directoryError && <div role="alert" className="lab-panel border p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-destructive">No se pudieron cargar los catálogos necesarios para registrar órdenes.</p>
            <Button variant="outline" onClick={loadData} disabled={isLoading}>Reintentar catálogos</Button>
          </div>}
          <Card className="lab-panel min-w-0">
            <CardHeader className="lab-panel-heading flex flex-row items-center gap-3 p-5">
              <span className="lab-icon"><FileText className="h-5 w-5" /></span>
              <div><CardTitle className="text-lg">Seguimiento de órdenes</CardTitle><p className="text-sm text-muted-foreground mt-1">Consulta el estado y abre las herramientas de cada solicitud.</p></div>
            </CardHeader>
            <CardContent className="px-4 sm:px-6">
              {['status', 'from', 'until', 'attention'].some(key => params.has(key)) && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3 text-sm">
                <span>Filtros del dashboard: {params.get('status') || (params.get('attention') === '1' ? 'Pendientes de todas las fechas' : 'Periodo seleccionado')}{params.has('from') ? ` · Desde ${filterDate('from')}` : ''}{params.has('until') ? ` · Antes de ${filterDate('until')} (${filterTimeZone})` : ''}</span>
                <Button size="sm" variant="outline" onClick={() => navigate('/orders')}>Quitar filtros</Button>
              </div>}
              {ordersError ? <div role="alert" className="py-10 text-center space-y-3">
                <p className="font-medium">No se pudo cargar el listado de órdenes.</p>
                <p className="text-sm text-muted-foreground">Reintenta para consultar las órdenes y sus estados actuales.</p>
                <Button variant="outline" disabled={isLoading} onClick={() => loadOrders({page: currentPage, search: debouncedSearchTerm})}>Reintentar órdenes</Button>
              </div> : <div className="min-w-0">
                <OrdersTable 
                  orders={safeOrders}
                  isLoading={isLoading}
                  onEdit={handleEdit}
                  onDelete={handleDeleteOrder}
                  onOpenModal={openModal}
                  highlightId={highlightId}
                />
              </div>}
              {!ordersError && <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <p className="text-sm text-muted-foreground">{rangeDescription}</p>
                <div className="flex flex-wrap items-center gap-2" aria-label="Paginación de órdenes">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePageChange(currentPage - 1)}
                    disabled={currentPage <= 1 || isLoading}
                  >
                    Anterior
                  </Button>
                  <span className="text-sm font-medium">
                    Página {currentPage} de {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePageChange(currentPage + 1)}
                    disabled={currentPage >= totalPages || isLoading}
                  >
                    Siguiente
                  </Button>
                </div>
              </div>}
            </CardContent>
          </Card>

          <AnimatePresence>
            {modalState.isOpen && modalComponent}
          </AnimatePresence>
        </div>
      );
    };

    export default Orders;
