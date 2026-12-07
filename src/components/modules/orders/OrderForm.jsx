import {apiClient} from '@/lib/apiClient';
import {priceQuotedOrder} from '../../../../shared/quoteOrderPricing.mjs';
import { resolveReferrerPrice, isParticular } from '../../../../shared/referrerPricing.mjs';
import TariffChangeDialog from '../referrers/TariffChangeDialog';
import React, { useState, useEffect, useCallback } from 'react';
    import { Label } from '@/components/ui/label';
    import { Input } from '@/components/ui/input';
    import { Button } from '@/components/ui/button';
    import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
    import { format } from 'date-fns';
    import { es } from 'date-fns/locale';
    import { DialogFooter } from "@/components/ui/dialog";
    import SearchableSelect from '@/components/ui/SearchableSelect';
  import { Package as PackageIcon, Trash2, Beaker, FileText, Stethoscope, Hash } from 'lucide-react';
    import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
    import OrderPreviewModal from './OrderPreviewModal';
    import { AnimatePresence, motion } from 'framer-motion';

    const initialOrderFormState = {
      id: null,
      folio: '',
      order_date: new Date(),
      patient_id: '',
      referring_entity_id: '',
      referring_doctor_id: null,
      institution_reference: '',
      selected_items: [],
      subtotal: 0,
      descuento: 0,
      total_price: 0,
      anticipo: 0,
      saldoPendiente: 0,
      status: 'Pendiente',
      notas: '',
    };

    const orderStatusOptions = ["Pendiente", "Procesando", "Concluida", "Reportada", "Cancelada"];

    const OrderForm = ({ initialOrderData, onSubmit, patients, referrers, studies, packages, onClose, isSubmitting, referrerRef }) => {
      const [order, setOrder] = useState(initialOrderFormState);
      const [isPreviewOpen, setIsPreviewOpen] = useState(false);
      const [priceError, setPriceError] = useState('');
      const [tariffChange, setTariffChange] = useState(null);
      const [agreements,setAgreements]=useState([]);
      const [agreementError,setAgreementError]=useState('');
      const [showReferringDoctorField, setShowReferringDoctorField] = useState(false);

      useEffect(() => {
        if (initialOrderData) {
          const selectedReferrer = referrers.find(r => r.id === initialOrderData.referring_entity_id);
          setShowReferringDoctorField(selectedReferrer?.entity_type === 'Institución');
          setOrder({
            ...initialOrderFormState, 
            ...initialOrderData,
            order_date: initialOrderData.order_date ? new Date(initialOrderData.order_date) : new Date(),
            selected_items: initialOrderData.selected_items || [],
            referring_doctor_id: initialOrderData.referring_doctor_id || null,
            institution_reference: initialOrderData.institution_reference || '',
          });
        } else {
          setOrder({...initialOrderFormState, order_date: new Date()});
        }
      }, [initialOrderData, referrers]);

      useEffect(()=>{
        if(!order.referring_entity_id||order.id||typeof apiClient.get!=='function'){setAgreements([]);return;}
        let live=true;
        apiClient.get(`/quotes/available?referrerId=${encodeURIComponent(order.referring_entity_id)}`).then(rows=>{if(live){setAgreements(rows);setAgreementError('');}}).catch(()=>{if(live){setAgreements([]);setAgreementError('No se pudieron consultar los convenios. Vuelve a abrir la orden para reintentar.');}});
        return()=>{live=false;};
      },[order.referring_entity_id,order.id]);
      const linkedQuote=agreements.find(q=>q.id===order.quote_id);
      const lockedQuote=!!(order.id&&order.quote_id);
      const patientOptions = patients.map(p => ({ value: p.id, label: p.full_name, id: p.id }));
      const referrerOptions = referrers.map(r => ({ value: r.id, label: `${r.name} (${r.entity_type})`, id: r.id }));
      const doctorOptions = referrers.filter(r => r.entity_type === 'Médico').map(d => ({ value: d.id, label: d.name, id: d.id }));
      
      const getPriceForItem = useCallback((itemId,itemType,targetReferrerId) => {if(linkedQuote&&targetReferrerId===order.referring_entity_id){const line=linkedQuote.items.find(i=>i.item_id===itemId&&i.item_type===itemType);return line?Number(line.final_price):null;}return resolveReferrerPrice(referrers.find(r=>r.id===targetReferrerId),referrers.find(isParticular),itemType,itemId).price;},[referrers,linkedQuote,order.referring_entity_id]);


      const studyOptions = studies.map(s => ({ 
        value: s.id, 
        label: `${s.name} (${s.clave})`, 
        id: s.id, 
      }));

      const packageOptions = packages.map(p => ({ 
        value: p.id, 
        label: p.name, 
        id: p.id, 
        items: p.items || []
      }));

      const calculateTotals = useCallback((currentOrder) => {
        const contract=agreements.find(q=>q.id===currentOrder.quote_id);
        if(contract){try{const calculated=priceQuotedOrder(contract,currentOrder.selected_items,contract.consumed);return {...currentOrder,...calculated,selected_items:currentOrder.selected_items,saldoPendiente:calculated.total_price-(Number(currentOrder.anticipo)||0)};}catch{return currentOrder;}}
        const subtotal = currentOrder.selected_items.reduce((sum, item) => sum + (parseFloat(item.precio) || 0), 0);
        const descuento = parseFloat(currentOrder.descuento) || 0;
        const total_price = subtotal - descuento;
        const anticipo = parseFloat(currentOrder.anticipo) || 0;
        const saldoPendiente = total_price - anticipo;
        return { ...currentOrder, subtotal, total_price, anticipo, saldoPendiente };
      }, [agreements]);

      const addItemToOrder = useCallback((itemType, itemId) => {
        const source = itemType === 'study' ? studies : packages;
        const itemData = source.find(s => s.id === itemId);
        if (!itemData) return;

        if(lockedQuote)return;
        if(linkedQuote){try{priceQuotedOrder(linkedQuote,[...order.selected_items,{type:itemType,id:itemId}],linkedQuote.consumed);}catch(e){setPriceError(e.message);return;}}
        const precio = getPriceForItem(itemId, itemType, order.referring_entity_id);
        if (precio === null) {setPriceError(`Sin tarifa para ${itemData.name}. Registra un precio propio o en Particular.`);return;}
        setPriceError('');
        const newItem = { type: itemType, id: itemId, nombre: itemData.name, precio: precio };
        
        setOrder(prevOrder => calculateTotals({ ...prevOrder, selected_items: [...prevOrder.selected_items, newItem] }));
      }, [studies, packages, order.referring_entity_id, order.selected_items, linkedQuote, lockedQuote, getPriceForItem, calculateTotals]);

      const removeItemFromOrder = useCallback((index) => {
        const updatedItems = order.selected_items.filter((_, i) => i !== index);
        setOrder(prevOrder => calculateTotals({ ...prevOrder, selected_items: updatedItems }));
      }, [order.selected_items, calculateTotals]);

      const handleInputChange = (e) => {
        const { name, value } = e.target;
        let newOrder = { ...order, [name]: value };
        if (name === 'anticipo' || name === 'descuento') {
          newOrder = calculateTotals(newOrder);
        }
        setOrder(newOrder);
      };

      const applyReferrer = (newOrder) => {
        const isInstitution=referrers.find(r=>r.id===newOrder.referring_entity_id)?.entity_type==='Institución';
        setShowReferringDoctorField(isInstitution);
        if(!isInstitution){newOrder.referring_doctor_id=null;newOrder.institution_reference='';}
        setOrder(calculateTotals(newOrder));setTariffChange(null);setPriceError('');
      };
      const handleSearchableSelectChange = (name,value) => {
        const next={...order,[name]:value};
        if(name==='referring_entity_id'&&value!==order.referring_entity_id){
          next.quote_id=null;
          if(order.selected_items.length){
            const items=order.selected_items.map(item=>({...item,precio:getPriceForItem(item.id,item.type,value)}));
            setTariffChange({name:referrers.find(r=>r.id===value)?.name,order:{...next,selected_items:items},rows:items.map((item,i)=>({name:item.nombre,before:order.selected_items[i].precio,after:item.precio}))});return;
          }
          applyReferrer(next);return;
        }
        setOrder(calculateTotals(next));
      };
      const handleSelectChange=handleSearchableSelectChange;

      const localHandleSubmit = (e) => {
        e.preventDefault();
        if(linkedQuote){try{priceQuotedOrder(linkedQuote,order.selected_items,linkedQuote.consumed);}catch(error){setPriceError(error.message);return;}}
        const finalOrder = calculateTotals(order);
        onSubmit(finalOrder);
      };
      
      useEffect(() => {
        setOrder(prevOrder => calculateTotals(prevOrder));
      }, [order.selected_items, order.descuento, order.anticipo, calculateTotals]);

      return (
        <>
          <TariffChangeDialog change={tariffChange} onCancel={()=>setTariffChange(null)} onConfirm={()=>applyReferrer(tariffChange.order)}/>
          <form onSubmit={localHandleSubmit} className="lab-order-form grid gap-6 py-2 min-w-0">
            {priceError&&<p role="alert" className="text-sm text-destructive">{priceError}</p>}
            <fieldset className="lab-form-section min-w-0">
              <legend className="px-2 text-sm font-semibold text-primary">Paciente y referencia</legend>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <Label htmlFor="order_date" className="text-slate-700 dark:text-slate-300">Fecha de Orden</Label>
                <Input
                  id="order_date"
                  type="text"
                  value={order.order_date ? format(order.order_date, 'PPPP', { locale: es }) : ''}
                  readOnly
                  className="bg-slate-200/80 dark:bg-slate-700/80 cursor-not-allowed"
                />
              </div>
              <div>
                <Label htmlFor="patient_id" className="text-slate-700 dark:text-slate-300">Paciente</Label>
                <SearchableSelect popoverClassName="lab-experience lab-order-popover"
                  id="patient_id" options={patientOptions}
                  value={order.patient_id}
                  onValueChange={(value) => handleSearchableSelectChange('patient_id', value)}
                  placeholder="Seleccione paciente"
                  searchPlaceholder="Buscar paciente..."
                />
              </div>
              <div>
                <Label htmlFor="referring_entity_id" className="text-slate-700 dark:text-slate-300">Referente</Label>
                <SearchableSelect popoverClassName="lab-experience lab-order-popover"
                  ref={referrerRef}
                  id="referring_entity_id" disabled={lockedQuote} options={referrerOptions}
                  value={order.referring_entity_id}
                  onValueChange={(value) => handleSearchableSelectChange('referring_entity_id', value)}
                  placeholder="Seleccione referente"
                  searchPlaceholder="Buscar referente..."
                />
              </div>
            </div>

            <AnimatePresence>
              {showReferringDoctorField && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.3 }}
                  className="overflow-hidden grid md:grid-cols-2 gap-4"
                >
                  <div className="">
                    <Label htmlFor="referring_doctor_id" className="text-slate-700 dark:text-slate-300 flex items-center">
                      <Stethoscope className="h-4 w-4 mr-2" /> Médico que Refiere
                    </Label>
                    <SearchableSelect popoverClassName="lab-experience lab-order-popover"
                      id="referring_doctor_id" options={doctorOptions}
                      value={order.referring_doctor_id}
                      onValueChange={(value) => handleSearchableSelectChange('referring_doctor_id', value)}
                      placeholder="Seleccione médico"
                      searchPlaceholder="Buscar médico..."
                    />
                  </div>
                  <div className="">
                    <Label htmlFor="institution_reference" className="text-slate-700 dark:text-slate-300 flex items-center">
                      <Hash className="h-4 w-4 mr-2" /> Referencia de Institución
                    </Label>
                    <Input
                      id="institution_reference"
                      name="institution_reference"
                      value={order.institution_reference || ''}
                      onChange={handleInputChange}
                      placeholder="Ej. OR-12345"
                      className="bg-white/80 dark:bg-slate-800/80"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            </fieldset>

            <Card className="lab-panel min-w-0">
              <CardHeader className="lab-panel-heading p-4"><CardTitle className="text-base">Estudios y Paquetes</CardTitle></CardHeader>
              <CardContent className="space-y-4 px-4 pb-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="order-study" className="text-slate-700 dark:text-slate-300">Añadir Estudio</Label>
                    <SearchableSelect popoverClassName="lab-experience lab-order-popover"
                      id="order-study" options={studyOptions}
                      value={''}
                      onValueChange={(value) => addItemToOrder('study', value)}
                      placeholder="Seleccione un estudio"
                      searchPlaceholder="Buscar estudio..."
                      disabled={!order.referring_entity_id||lockedQuote}
                    />
                  </div>
                  <div>
                    <Label htmlFor="order-package" className="text-slate-700 dark:text-slate-300">Añadir Paquete</Label>
                    <SearchableSelect popoverClassName="lab-experience lab-order-popover"
                      id="order-package" options={packageOptions}
                      value={''}
                      onValueChange={(value) => addItemToOrder('package', value)}
                      placeholder="Seleccione un paquete"
                      searchPlaceholder="Buscar paquete..."
                      disabled={!order.referring_entity_id||lockedQuote}
                    />
                  </div>
                </div>
                {!order.id&&<div className="rounded-xl border p-4 space-y-2 mb-4">
                  <Label htmlFor="order-quote">Cotización aceptada o convenio (opcional)</Label>
                  <SearchableSelect id="order-quote" options={[{value:'none',label:'Usar tarifa habitual'},...agreements.map(q=>({value:q.id,label:`${q.quote_number} · ${q.recipient?.name||q.subject}`}))]} value={order.quote_id||'none'} disabled={!order.referring_entity_id} placeholder="Seleccionar propuesta" onValueChange={id=>{
                    const contract=agreements.find(q=>q.id===id);
                    const items=order.selected_items.map(item=>({...item,precio:contract?Number(contract.items.find(i=>i.item_id===item.id&&i.item_type===item.type)?.final_price??NaN):resolveReferrerPrice(referrers.find(r=>r.id===order.referring_entity_id),referrers.find(isParticular),item.type,item.id).price}));
                    const next={...order,quote_id:contract?.id||null,selected_items:items,descuento:0};
                    if(items.length)setTariffChange({name:contract?.quote_number||'Tarifa habitual',order:next,rows:items.map((i,n)=>({name:i.nombre,before:order.selected_items[n].precio,after:Number.isFinite(i.precio)?i.precio:null}))});else setOrder(calculateTotals(next));
                  }} popoverClassName="lab-experience lab-order-popover"/>
                  <p className="text-xs text-muted-foreground">Al vincular una propuesta se conservan sus precios y se valida su vigencia y disponibilidad al guardar.</p>
                  {agreementError&&<p className="text-sm text-destructive" role="alert">{agreementError}</p>}
                </div>}
                {lockedQuote&&<p className="text-sm text-muted-foreground mb-3">Vinculada a {order.quote_snapshot?.quote_number||'una cotización'}. Sus conceptos e importes están cerrados.</p>}
                {!order.referring_entity_id && <p className="text-sm text-muted-foreground">Selecciona un referente para aplicar su tarifa al añadir estudios o paquetes.</p>}
                {order.selected_items.length === 0 && <div className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">Aún no hay conceptos en esta orden. Añade los estudios o paquetes solicitados.</div>}
                {order.selected_items.length > 0 && (
                  <div className="overflow-x-auto max-h-60">
                    <Table className="lab-order-items">
                      <TableHeader><TableRow><TableHead>Tipo</TableHead><TableHead>Nombre</TableHead><TableHead>Precio (MXN)</TableHead><TableHead>Acción</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {order.selected_items.map((item, index) => (
                          <TableRow key={`${item.id}-${index}`}>
                            <TableCell>{item.type === 'study' ? <Beaker className="h-4 w-4 inline mr-1"/> : <PackageIcon className="h-4 w-4 inline mr-1"/>}{item.type === 'study' ? 'Estudio' : 'Paquete'}</TableCell>
                            <TableCell>{item.nombre}</TableCell>
                            <TableCell>{Number(item.precio || 0).toFixed(2)}</TableCell>
                            <TableCell><Button type="button" variant="ghost" size="icon" disabled={lockedQuote} onClick={() => removeItemFromOrder(index)} className="text-destructive" aria-label={`Quitar ${item.nombre}`}><Trash2 className="h-4 w-4"/></Button></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
            
            <fieldset className="lab-form-section min-w-0 space-y-4">
              <legend className="px-2 text-sm font-semibold text-primary">Importes y seguimiento</legend>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                <div>
                    <Label htmlFor="subtotal" className="text-slate-700 dark:text-slate-300">Subtotal</Label>
                    <Input id="subtotal" name="subtotal" type="number" value={(() => { const n=parseFloat(order.subtotal); return Number.isFinite(n)? n.toFixed(2):'0.00'; })()} readOnly className="bg-slate-200/80 dark:bg-slate-700/80" />
                </div>
                <div>
                    <Label htmlFor="descuento" className="text-slate-700 dark:text-slate-300">Descuento (MXN)</Label>
                    <Input id="descuento" disabled={!!order.quote_id} name="descuento" type="number" step="0.01" value={order.descuento} onChange={handleInputChange} placeholder="0.00" className="bg-white/80 dark:bg-slate-800/80" />
                </div>
                <div>
                    <Label htmlFor="total_price" className="text-slate-700 dark:text-slate-300">Total</Label>
                    <Input id="total_price" name="total_price" type="number" value={(() => { const n=parseFloat(order.total_price); return Number.isFinite(n)? n.toFixed(2):'0.00'; })()} readOnly className="bg-slate-200/80 dark:bg-slate-700/80 font-bold" />
                </div>
                 <div>
                    <Label htmlFor="status" className="text-slate-700 dark:text-slate-300">Estado de Orden</Label>
                    <SearchableSelect popoverClassName="lab-experience lab-order-popover"
                      id="status" options={orderStatusOptions.map(s=>({value:s,label:s}))}
                      value={order.status}
                      onValueChange={(value) => handleSelectChange('status', value)}
                      placeholder="Selecciona estado..."
                      searchPlaceholder="Buscar estado..."
                      notFoundMessage="Sin estados"
                    />
                  </div>
            </div>
             <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <Label htmlFor="anticipo" className="text-slate-700 dark:text-slate-300">Anticipo (MXN)</Label>
                    <Input id="anticipo" name="anticipo" type="number" step="0.01" value={order.anticipo} onChange={handleInputChange} placeholder="0.00" className="bg-white/80 dark:bg-slate-800/80" />
                </div>
                <div>
                    <Label htmlFor="saldoPendiente" className="text-slate-700 dark:text-slate-300">Saldo Pendiente</Label>
                    <Input id="saldoPendiente" name="saldoPendiente" type="number" value={(() => { const n=parseFloat(order.saldoPendiente); return Number.isFinite(n)? n.toFixed(2):'0.00'; })()} readOnly className="bg-slate-200/80 dark:bg-slate-700/80" />
                </div>
             </div>
             <div>
                <Label htmlFor="notas" className="text-slate-700 dark:text-slate-300">Notas Adicionales</Label>
                <Input id="notas" name="notas" value={order.notas} onChange={handleInputChange} placeholder="Observaciones sobre la orden..." className="bg-white/80 dark:bg-slate-800/80" />
             </div>

            </fieldset>
            <DialogFooter className="lab-form-footer lab-order-footer flex-col sm:flex-row sm:justify-between gap-3 w-full">
                <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => setIsPreviewOpen(true)} disabled={!order.patient_id}>
                        <FileText className="mr-2 h-4 w-4" /> Ver Comprobante
                    </Button>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>Cancelar</Button>
                    <Button type="submit"  disabled={isSubmitting || !order.patient_id}>
                      {isSubmitting ? 'Guardando...' : (order.id ? 'Guardar Cambios' : 'Registrar Orden')}
                    </Button>
                </div>
            </DialogFooter>
          </form>

          {isPreviewOpen && (
            <OrderPreviewModal
              isOpen={isPreviewOpen}
              onOpenChange={setIsPreviewOpen}
              order={order}
              patient={patients.find(p => p.id === order.patient_id)}
              referrer={referrers.find(r => r.id === order.referring_entity_id)}
              studiesDetails={studies}
              packagesData={packages}
            />
          )}
        </>
      );
    };

    export default OrderForm;