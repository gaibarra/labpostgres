import { FinancePage, useFinanceAccess, FinanceDialog } from './shared/FinanceUI';
import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { motion } from 'framer-motion';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Loader2, PlusCircle, Download, Pencil, Trash2, X } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { apiClient } from '@/lib/apiClient';
import { triggerDownload } from '@/utils/safeDownload';
const initialSupplier = {
  name: '',
  contact_name: '',
  email: '',
  phone: '',
  payment_terms_days: '',
  notes: ''
};
const initialReagent = {
  name: '',
  catalog_code: '',
  presentation: '',
  unit: 'unidad',
  min_stock: '',
  max_stock: '',
  storage_conditions: ''
};
const initialPurchaseItem = {
  reagent_id: '',
  lot_number: '',
  expiry_date: '',
  quantity: '',
  unit_cost: ''
};
const initialSupplierPayment = {
  purchase_id: '',
  amount: '',
  payment_date: new Date().toISOString().slice(0, 10),
  method: '',
  notes: ''
};
const initialInventoryMovement = {
  lot_id: '',
  movement_type: 'out',
  quantity: '',
  movement_date: new Date().toISOString().slice(0, 10),
  notes: ''
};
const initialPurchaseEdit = {
  id: '',
  supplier_id: '',
  purchase_date: new Date().toISOString().slice(0, 10),
  due_date: '',
  invoice_number: '',
  status: 'pending',
  notes: ''
};
const initialMovementEdit = {
  id: '',
  lot_id: '',
  movement_type: 'out',
  quantity: '',
  movement_date: new Date().toISOString().slice(0, 10),
  notes: ''
};
const ReagentsManagement = () => {
  const access = useFinanceAccess();
  const paymentRequest = useRef(crypto.randomUUID());
  const mutationLock = useRef(false);
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const runMutation = async callback => {
    if (mutationLock.current) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await callback();
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  };
  const {
    toast
  } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [suppliers, setSuppliers] = useState([]);
  const [reagents, setReagents] = useState([]);
  const [inventorySummary, setInventorySummary] = useState([]);
  const [expirations, setExpirations] = useState([]);
  const [lots, setLots] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [movementHistory, setMovementHistory] = useState([]);
  const [supplierForm, setSupplierForm] = useState(initialSupplier);
  const [reagentForm, setReagentForm] = useState(initialReagent);
  const [purchaseSupplierId, setPurchaseSupplierId] = useState('');
  const [purchaseInvoice, setPurchaseInvoice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [purchaseDueDate, setPurchaseDueDate] = useState('');
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [purchaseItem, setPurchaseItem] = useState(initialPurchaseItem);
  const [supplierPaymentForm, setSupplierPaymentForm] = useState(initialSupplierPayment);
  const [inventoryMovementForm, setInventoryMovementForm] = useState(initialInventoryMovement);
  const [activeTab, setActiveTab] = useState('catalog');
  const [movementFilters, setMovementFilters] = useState({
    reagent_id: 'all',
    lot_id: 'all',
    movement_type: 'all',
    from: '',
    to: ''
  });
  const [editingSupplierId, setEditingSupplierId] = useState('');
  const [editingReagentId, setEditingReagentId] = useState('');
  const [purchaseEditForm, setPurchaseEditForm] = useState(initialPurchaseEdit);
  const [movementEditForm, setMovementEditForm] = useState(initialMovementEdit);
  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [supplierData, reagentsData, inventoryData, expirationsData, lotsData, purchasesData, movementData] = await Promise.all([apiClient.get('/finance/suppliers?is_active=true'), apiClient.get('/finance/reagents?is_active=true'), apiClient.get('/finance/reagents/inventory-summary'), apiClient.get('/finance/reagents/expirations?days=45'), apiClient.get('/finance/reagents/lots?only_available=true'), apiClient.get('/finance/purchases'), apiClient.get('/finance/inventory/movements?limit=200')]);
      setSuppliers(Array.isArray(supplierData) ? supplierData : []);
      setReagents(Array.isArray(reagentsData) ? reagentsData : []);
      setInventorySummary(Array.isArray(inventoryData) ? inventoryData : []);
      setExpirations(Array.isArray(expirationsData) ? expirationsData : []);
      setLots(Array.isArray(lotsData) ? lotsData : []);
      setPurchases(Array.isArray(purchasesData) ? purchasesData : []);
      setMovementHistory(Array.isArray(movementData) ? movementData : []);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message || 'No se pudo cargar Reactivos.',
        variant: 'destructive'
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);
  const loadMovementHistory = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (movementFilters.reagent_id && movementFilters.reagent_id !== 'all') params.set('reagent_id', movementFilters.reagent_id);
      if (movementFilters.lot_id && movementFilters.lot_id !== 'all') params.set('lot_id', movementFilters.lot_id);
      if (movementFilters.movement_type && movementFilters.movement_type !== 'all') params.set('movement_type', movementFilters.movement_type);
      if (movementFilters.from) params.set('from', movementFilters.from);
      if (movementFilters.to) params.set('to', movementFilters.to);
      params.set('limit', '200');
      const data = await apiClient.get(`/finance/inventory/movements?${params.toString()}`);
      setMovementHistory(Array.isArray(data) ? data : []);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message || 'No se pudo cargar historial de movimientos.',
        variant: 'destructive'
      });
    }
  }, [movementFilters, toast]);
  useEffect(() => {
    loadAll();
  }, [loadAll]);
  const handleCreateSupplier = async e => {
    e.preventDefault();
    if (!supplierForm.name.trim()) {
      toast({
        title: 'Nombre requerido',
        description: 'Ingresa el nombre del proveedor.',
        variant: 'destructive'
      });
      return;
    }
    try {
      const payload = {
        ...supplierForm,
        payment_terms_days: supplierForm.payment_terms_days ? Number(supplierForm.payment_terms_days) : null
      };
      if (editingSupplierId) {
        await apiClient.put(`/finance/suppliers/${editingSupplierId}`, payload);
      } else {
        await apiClient.post('/finance/suppliers', payload);
      }
      setSupplierForm(initialSupplier);
      setEditingSupplierId('');
      toast({
        title: editingSupplierId ? 'Proveedor actualizado' : 'Proveedor creado',
        description: editingSupplierId ? 'Se guardaron los cambios del proveedor.' : 'El proveedor fue registrado.'
      });
      await loadAll();
    } catch (error) {
      toast({
        title: editingSupplierId ? 'Error al actualizar proveedor' : 'Error al crear proveedor',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleCreateReagent = async e => {
    e.preventDefault();
    if (!reagentForm.name.trim()) {
      toast({
        title: 'Nombre requerido',
        description: 'Ingresa el nombre del reactivo.',
        variant: 'destructive'
      });
      return;
    }
    try {
      const payload = {
        ...reagentForm,
        min_stock: reagentForm.min_stock ? Number(reagentForm.min_stock) : 0,
        max_stock: reagentForm.max_stock ? Number(reagentForm.max_stock) : reagentForm.min_stock ? Number(reagentForm.min_stock) : 0
      };
      if (editingReagentId) {
        await apiClient.put(`/finance/reagents/${editingReagentId}`, payload);
      } else {
        await apiClient.post('/finance/reagents', payload);
      }
      setReagentForm(initialReagent);
      setEditingReagentId('');
      toast({
        title: editingReagentId ? 'Reactivo actualizado' : 'Reactivo creado',
        description: editingReagentId ? 'Se guardaron los cambios del reactivo.' : 'El reactivo fue registrado.'
      });
      await loadAll();
    } catch (error) {
      toast({
        title: editingReagentId ? 'Error al actualizar reactivo' : 'Error al crear reactivo',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleCreatePurchase = async e => {
    e.preventDefault();
    const quantity = Number(purchaseItem.quantity);
    const unitCost = Number(purchaseItem.unit_cost);
    if (!purchaseSupplierId) {
      toast({
        title: 'Proveedor requerido',
        description: 'Selecciona proveedor.',
        variant: 'destructive'
      });
      return;
    }
    if (!purchaseItem.reagent_id || !purchaseItem.lot_number || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) {
      toast({
        title: 'Compra incompleta',
        description: 'Completa reactivo, lote, cantidad y costo.',
        variant: 'destructive'
      });
      return;
    }
    try {
      await apiClient.post('/finance/purchases', {
        supplier_id: purchaseSupplierId,
        purchase_date: purchaseDate,
        due_date: purchaseDueDate || null,
        invoice_number: purchaseInvoice || null,
        notes: purchaseNotes || null,
        items: [{
          ...purchaseItem,
          quantity,
          unit_cost: unitCost,
          expiry_date: purchaseItem.expiry_date || null
        }]
      });
      setPurchaseSupplierId('');
      setPurchaseInvoice('');
      setPurchaseDate(new Date().toISOString().slice(0, 10));
      setPurchaseDueDate('');
      setPurchaseNotes('');
      setPurchaseItem(initialPurchaseItem);
      toast({
        title: 'Compra registrada',
        description: 'Se creó la compra y la entrada de inventario.'
      });
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al registrar compra',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleCreateSupplierPayment = async e => {
    e.preventDefault();
    const amountValue = Number(supplierPaymentForm.amount);
    if (!supplierPaymentForm.purchase_id) {
      toast({
        title: 'Compra requerida',
        description: 'Selecciona una compra para registrar el pago.',
        variant: 'destructive'
      });
      return;
    }
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      toast({
        title: 'Monto inválido',
        description: 'Ingresa un monto mayor a cero.',
        variant: 'destructive'
      });
      return;
    }
    try {
      await apiClient.post('/finance/supplier-payments', {
        request_id: paymentRequest.current,
        purchase_id: supplierPaymentForm.purchase_id,
        amount: amountValue,
        payment_date: supplierPaymentForm.payment_date || new Date().toISOString(),
        method: supplierPaymentForm.method || null,
        notes: supplierPaymentForm.notes || null
      });
      paymentRequest.current = crypto.randomUUID();
      setSupplierPaymentForm(initialSupplierPayment);
      toast({
        title: 'Pago registrado',
        description: 'El pago a proveedor se guardó correctamente.'
      });
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al registrar pago',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleCreateInventoryMovement = async e => {
    e.preventDefault();
    const quantityValue = Number(inventoryMovementForm.quantity);
    if (!inventoryMovementForm.lot_id) {
      toast({
        title: 'Lote requerido',
        description: 'Selecciona un lote para registrar el movimiento.',
        variant: 'destructive'
      });
      return;
    }
    if (!Number.isFinite(quantityValue) || quantityValue <= 0) {
      toast({
        title: 'Cantidad inválida',
        description: 'Ingresa una cantidad mayor a cero.',
        variant: 'destructive'
      });
      return;
    }
    try {
      await apiClient.post('/finance/inventory/movements', {
        lot_id: inventoryMovementForm.lot_id,
        movement_type: inventoryMovementForm.movement_type,
        quantity: quantityValue,
        movement_date: inventoryMovementForm.movement_date || new Date().toISOString(),
        notes: inventoryMovementForm.notes || null
      });
      setInventoryMovementForm(initialInventoryMovement);
      toast({
        title: 'Movimiento registrado',
        description: 'El movimiento de inventario se guardó correctamente.'
      });
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al registrar movimiento',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleEditSupplier = supplier => {
    setSupplierForm({
      name: supplier.name || '',
      contact_name: supplier.contact_name || '',
      email: supplier.email || '',
      phone: supplier.phone || '',
      payment_terms_days: supplier.payment_terms_days || '',
      notes: supplier.notes || ''
    });
    setEditingSupplierId(supplier.id);
    setActiveTab('catalog');
  };
  const handleDeleteSupplier = async supplierId => {
    try {
      const response = await apiClient.delete(`/finance/suppliers/${supplierId}`);
      if (response && response.deactivated) {
        toast({
          title: 'Proveedor desactivado',
          description: 'El proveedor tiene historial y se marcó como inactivo.'
        });
      } else {
        toast({
          title: 'Proveedor eliminado',
          description: 'El proveedor fue eliminado.'
        });
      }
      if (editingSupplierId === supplierId) {
        setEditingSupplierId('');
        setSupplierForm(initialSupplier);
      }
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al eliminar proveedor',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleEditReagent = reagent => {
    setReagentForm({
      name: reagent.name || '',
      catalog_code: reagent.catalog_code || '',
      presentation: reagent.presentation || '',
      unit: reagent.unit || 'unidad',
      min_stock: reagent.min_stock ?? '',
      max_stock: reagent.max_stock ?? '',
      storage_conditions: reagent.storage_conditions || ''
    });
    setEditingReagentId(reagent.id);
    setActiveTab('catalog');
  };
  const handleDeleteReagent = async reagentId => {
    try {
      const response = await apiClient.delete(`/finance/reagents/${reagentId}`);
      if (response && response.deactivated) {
        toast({
          title: 'Reactivo desactivado',
          description: 'El reactivo tiene historial y se marcó como inactivo.'
        });
      } else {
        toast({
          title: 'Reactivo eliminado',
          description: 'El reactivo fue eliminado.'
        });
      }
      if (editingReagentId === reagentId) {
        setEditingReagentId('');
        setReagentForm(initialReagent);
      }
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al eliminar reactivo',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleStartEditPurchase = purchase => {
    setPurchaseEditForm({
      id: purchase.id,
      supplier_id: purchase.supplier_id || '',
      purchase_date: purchase.purchase_date ? String(purchase.purchase_date).slice(0, 10) : new Date().toISOString().slice(0, 10),
      due_date: purchase.due_date ? String(purchase.due_date).slice(0, 10) : '',
      invoice_number: purchase.invoice_number || '',
      status: purchase.status || 'pending',
      notes: purchase.notes || ''
    });
    setActiveTab('purchases');
  };
  const handleUpdatePurchase = async e => {
    e.preventDefault();
    if (!purchaseEditForm.id) return;
    try {
      await apiClient.put(`/finance/purchases/${purchaseEditForm.id}`, {
        purchase_date: purchaseEditForm.purchase_date,
        due_date: purchaseEditForm.due_date || null,
        invoice_number: purchaseEditForm.invoice_number || null,
        notes: purchaseEditForm.notes || null
      });
      toast({
        title: 'Compra actualizada',
        description: 'Se guardaron los cambios de la compra.'
      });
      setPurchaseEditForm(initialPurchaseEdit);
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al actualizar compra',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleDeletePurchase = async purchaseId => {
    try {
      await apiClient.delete(`/finance/purchases/${purchaseId}`);
      toast({
        title: 'Compra eliminada',
        description: 'Se eliminó la compra y su entrada de inventario.'
      });
      if (purchaseEditForm.id === purchaseId) {
        setPurchaseEditForm(initialPurchaseEdit);
      }
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al eliminar compra',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleStartEditMovement = movement => {
    setMovementEditForm({
      id: movement.id,
      lot_id: movement.lot_id || '',
      movement_type: movement.movement_type || 'out',
      quantity: movement.quantity ?? '',
      movement_date: movement.movement_date ? String(movement.movement_date).slice(0, 10) : new Date().toISOString().slice(0, 10),
      notes: movement.notes || ''
    });
    setActiveTab('inventory');
  };
  const handleUpdateMovement = async e => {
    e.preventDefault();
    const quantityValue = Number(movementEditForm.quantity);
    if (!movementEditForm.id || !movementEditForm.lot_id || !Number.isFinite(quantityValue) || quantityValue <= 0) {
      toast({
        title: 'Datos inválidos',
        description: 'Completa lote y cantidad válida.',
        variant: 'destructive'
      });
      return;
    }
    try {
      await apiClient.put(`/finance/inventory/movements/${movementEditForm.id}`, {
        lot_id: movementEditForm.lot_id,
        movement_type: movementEditForm.movement_type,
        quantity: quantityValue,
        movement_date: movementEditForm.movement_date,
        notes: movementEditForm.notes || null
      });
      toast({
        title: 'Movimiento actualizado',
        description: 'Se actualizó la salida/ajuste manual.'
      });
      setMovementEditForm(initialMovementEdit);
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al actualizar movimiento',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const handleDeleteMovement = async movementId => {
    try {
      await apiClient.delete(`/finance/inventory/movements/${movementId}`);
      toast({
        title: 'Movimiento eliminado',
        description: 'Se eliminó la salida/ajuste manual.'
      });
      if (movementEditForm.id === movementId) {
        setMovementEditForm(initialMovementEdit);
      }
      await loadAll();
    } catch (error) {
      toast({
        title: 'Error al eliminar movimiento',
        description: error.message,
        variant: 'destructive'
      });
    }
  };
  const totalAccountsPayable = useMemo(() => {
    return purchases.reduce((sum, purchase) => sum + Number(purchase.balance_amount || 0), 0);
  }, [purchases]);
  const purchaseBalanceOptions = useMemo(() => {
    return purchases.filter(purchase => Number(purchase.balance_amount || 0) > 0).map(purchase => ({
      value: purchase.id,
      label: `${purchase.supplier_name || 'Proveedor'} · ${purchase.invoice_number || 'Sin factura'} · Saldo ${Number(purchase.balance_amount || 0).toFixed(2)}`
    }));
  }, [purchases]);
  const selectedPaymentPurchase = useMemo(() => {
    return purchases.find(purchase => purchase.id === supplierPaymentForm.purchase_id) || null;
  }, [purchases, supplierPaymentForm.purchase_id]);
  const lotOptions = useMemo(() => {
    return lots.map(lot => ({
      value: lot.id,
      label: `${lot.reagent_name} · Lote ${lot.lot_number} · Disp. ${Number(lot.quantity_available || 0).toFixed(3)}`
    }));
  }, [lots]);
  const selectedMovementLot = useMemo(() => {
    return lots.find(lot => lot.id === inventoryMovementForm.lot_id) || null;
  }, [lots, inventoryMovementForm.lot_id]);
  const movementSummary = useMemo(() => {
    return movementHistory.reduce((acc, movement) => {
      const type = movement.movement_type || 'other';
      const qty = Number(movement.quantity || 0);
      acc[type] = (acc[type] || 0) + qty;
      acc.total += qty;
      return acc;
    }, {
      total: 0,
      in: 0,
      out: 0,
      waste: 0,
      adjustment: 0,
      return: 0,
      other: 0
    });
  }, [movementHistory]);
  const movementLotOptions = useMemo(() => {
    return [{
      value: 'all',
      label: 'Todos los lotes'
    }, ...lots.map(lot => ({
      value: lot.id,
      label: `${lot.reagent_name} · ${lot.lot_number}`
    }))];
  }, [lots]);
  const formatCurrency = value => new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN'
  }).format(Number(value || 0));
  const formatLongSpanishDate = value => {
    if (!value) return '-';
    let date;
    if (typeof value === 'string') {
      const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        const [, year, month, day] = match;
        date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
      }
    }
    if (!date) {
      date = new Date(value);
    }
    if (Number.isNaN(date.getTime())) {
      return '-';
    }
    return new Intl.DateTimeFormat('es-MX', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(date);
  };
  const movementTypeLabel = value => {
    switch (value) {
      case 'out':
        return 'Consumo';
      case 'waste':
        return 'Merma';
      case 'adjustment':
        return 'Ajuste';
      case 'return':
        return 'Devolución';
      case 'in':
        return 'Entrada';
      default:
        return value || '-';
    }
  };
  const movementCardClass = type => {
    switch (type) {
      case 'in':
        return 'bg-emerald-50 dark:bg-emerald-900/40';
      case 'out':
        return 'bg-red-50 dark:bg-red-900/40';
      case 'waste':
        return 'bg-rose-50 dark:bg-rose-900/40';
      case 'adjustment':
        return 'bg-amber-50 dark:bg-amber-900/40';
      case 'return':
        return 'bg-cyan-50 dark:bg-cyan-900/40';
      default:
        return 'bg-blue-50 dark:bg-blue-900/40';
    }
  };
  const movementBadgeClass = type => {
    switch (type) {
      case 'in':
        return 'text-emerald-700 dark:text-emerald-300';
      case 'out':
        return 'text-red-700 dark:text-red-300';
      case 'waste':
        return 'text-rose-700 dark:text-rose-300';
      case 'adjustment':
        return 'text-amber-700 dark:text-amber-300';
      case 'return':
        return 'text-cyan-700 dark:text-cyan-300';
      default:
        return 'text-blue-700 dark:text-blue-300';
    }
  };
  const movementRowClass = type => {
    switch (type) {
      case 'out':
      case 'waste':
        return 'bg-red-50/40 dark:bg-red-900/10';
      case 'in':
      case 'return':
        return 'bg-emerald-50/40 dark:bg-emerald-900/10';
      case 'adjustment':
        return 'bg-amber-50/40 dark:bg-amber-900/10';
      default:
        return '';
    }
  };
  const purchaseStatusClass = status => {
    switch (status) {
      case 'paid':
        return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';
      case 'partial':
        return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
      case 'cancelled':
        return 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300';
      default:
        return 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300';
    }
  };
  const expirationStatusClass = status => {
    switch (status) {
      case 'expired':
        return 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300';
      case 'expiring_soon':
        return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
      case 'ok':
        return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';
      default:
        return 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300';
    }
  };
  const handlePrepareReorder = item => {
    const suggestedQty = Number(item.suggested_reorder_qty || 0);
    setPurchaseItem(prev => ({
      ...prev,
      reagent_id: item.id,
      quantity: suggestedQty > 0 ? suggestedQty.toFixed(3) : prev.quantity || '',
      lot_number: '',
      expiry_date: ''
    }));
    setActiveTab('purchases');
    toast({
      title: 'Compra prellenada',
      description: `Se prellenó el reactivo ${item.name} con sugerencia de ${suggestedQty.toFixed(3)}.`
    });
  };
  const handleDownloadMovementsCsv = () => {
    if (!movementHistory.length) {
      toast({
        title: 'Sin datos',
        description: 'No hay movimientos para exportar.',
        variant: 'destructive'
      });
      return;
    }
    const headers = ['Fecha', 'Reactivo', 'Lote', 'Tipo', 'Cantidad', 'Costo Unitario', 'Notas'];
    const rows = movementHistory.map(movement => [movement.movement_date ? new Date(movement.movement_date).toISOString().slice(0, 10) : '', `"${(movement.reagent_name || '').replace(/"/g, '""')}"`, `"${(movement.lot_number || '').replace(/"/g, '""')}"`, `"${movementTypeLabel(movement.movement_type)}"`, Number(movement.quantity || 0).toFixed(3), Number(movement.unit_cost || 0).toFixed(4), `"${(movement.notes || '').replace(/"/g, '""')}"`].join(','));
    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += headers.join(',') + '\r\n';
    csvContent += rows.join('\r\n');
    const encodedUri = encodeURI(csvContent);
    triggerDownload(encodedUri, 'movimientos_inventario_reactivos.csv');
    toast({
      title: 'Descarga iniciada',
      description: 'Se está descargando el historial de movimientos.'
    });
  };
  return <FinancePage title="Reactivos y compras" description="Proveedores → catálogo → recepción por lote → pago de compras → control de inventario."><div className="lab-finance-legacy">{<motion.div initial={{
        opacity: 0,
        y: 20
      }} animate={{
        opacity: 1,
        y: 0
      }} transition={{
        duration: 0.4
      }} className="space-y-6">
      <Card className="shadow-xl glass-card overflow-hidden border-0">
        
        <CardContent className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="lab-panel">
              <CardHeader>
                <CardTitle className="text-sm">Reactivos activos</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-semibold">{reagents.length}</CardContent>
            </Card>
            <Card className="lab-panel">
              <CardHeader>
                <CardTitle className="text-sm">Lotes por caducar (45 días)</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-semibold">{expirations.filter(e => e.expiration_status === 'expiring_soon' || e.expiration_status === 'expired').length}</CardContent>
            </Card>
            <Card className="lab-panel">
              <CardHeader>
                <CardTitle className="text-sm">Cuentas por pagar</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-semibold">{new Intl.NumberFormat('es-MX', {
                    style: 'currency',
                    currency: 'MXN'
                  }).format(totalAccountsPayable)}</CardContent>
            </Card>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="w-full md:w-auto bg-slate-100 dark:bg-slate-800/70">
              <TabsTrigger value="catalog">Catálogos</TabsTrigger>
              <TabsTrigger value="purchases">Compras</TabsTrigger>
              <TabsTrigger value="inventory">Inventario</TabsTrigger>
            </TabsList>

            <TabsContent value="catalog" className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="lab-panel">
                  <CardHeader><CardTitle className="text-lg">{editingSupplierId ? 'Editar proveedor' : 'Nuevo proveedor'}</CardTitle></CardHeader>
                  <CardContent>
                    <form onSubmit={e => {
                        e.preventDefault();
                        runMutation(() => handleCreateSupplier(e));
                      }} className="space-y-3"><fieldset disabled={saving || !access?.manage_suppliers} className="contents">
                      <Input placeholder="Nombre" value={supplierForm.name} onChange={e => setSupplierForm(prev => ({
                            ...prev,
                            name: e.target.value
                          }))} />
                      <Input placeholder="Contacto" value={supplierForm.contact_name} onChange={e => setSupplierForm(prev => ({
                            ...prev,
                            contact_name: e.target.value
                          }))} />
                      <Input placeholder="Email" value={supplierForm.email} onChange={e => setSupplierForm(prev => ({
                            ...prev,
                            email: e.target.value
                          }))} />
                      <Input placeholder="Teléfono" value={supplierForm.phone} onChange={e => setSupplierForm(prev => ({
                            ...prev,
                            phone: e.target.value
                          }))} />
                      <Input type="number" placeholder="Días de crédito" value={supplierForm.payment_terms_days} onChange={e => setSupplierForm(prev => ({
                            ...prev,
                            payment_terms_days: e.target.value
                          }))} />
                      <Textarea placeholder="Notas" value={supplierForm.notes} onChange={e => setSupplierForm(prev => ({
                            ...prev,
                            notes: e.target.value
                          }))} className="min-h-[70px]" />
                      <div className="flex gap-2">
                        <Button type="submit" className="w-full"><PlusCircle className="h-4 w-4 mr-2" />{editingSupplierId ? 'Actualizar proveedor' : 'Guardar proveedor'}</Button>
                        {editingSupplierId ? <Button type="button" variant="outline" onClick={() => {
                              setEditingSupplierId('');
                              setSupplierForm(initialSupplier);
                            }}>
                            <X className="h-4 w-4 mr-2" />Cancelar
                          </Button> : null}
                      </div>
                    </fieldset></form>
                  </CardContent>
                </Card>

                <Card className="lab-panel">
                  <CardHeader><CardTitle className="text-lg">{editingReagentId ? 'Editar reactivo' : 'Nuevo reactivo'}</CardTitle></CardHeader>
                  <CardContent>
                    <form onSubmit={e => {
                        e.preventDefault();
                        runMutation(() => handleCreateReagent(e));
                      }} className="space-y-3"><fieldset disabled={saving || !access?.manage_reagents} className="contents">
                      <Input placeholder="Nombre" value={reagentForm.name} onChange={e => setReagentForm(prev => ({
                            ...prev,
                            name: e.target.value
                          }))} />
                      <Input placeholder="Código catálogo" value={reagentForm.catalog_code} onChange={e => setReagentForm(prev => ({
                            ...prev,
                            catalog_code: e.target.value
                          }))} />
                      <Input placeholder="Presentación" value={reagentForm.presentation} onChange={e => setReagentForm(prev => ({
                            ...prev,
                            presentation: e.target.value
                          }))} />
                      <Input placeholder="Unidad (ej. mL, kit, pza)" value={reagentForm.unit} onChange={e => setReagentForm(prev => ({
                            ...prev,
                            unit: e.target.value
                          }))} />
                      <Input type="number" step="0.001" placeholder="Stock mínimo" value={reagentForm.min_stock} onChange={e => setReagentForm(prev => ({
                            ...prev,
                            min_stock: e.target.value
                          }))} />
                      <Input type="number" step="0.001" placeholder="Stock máximo" value={reagentForm.max_stock} onChange={e => setReagentForm(prev => ({
                            ...prev,
                            max_stock: e.target.value
                          }))} />
                      <Input placeholder="Condiciones almacenamiento" value={reagentForm.storage_conditions} onChange={e => setReagentForm(prev => ({
                            ...prev,
                            storage_conditions: e.target.value
                          }))} />
                      <div className="flex gap-2">
                        <Button type="submit" className="w-full"><PlusCircle className="h-4 w-4 mr-2" />{editingReagentId ? 'Actualizar reactivo' : 'Guardar reactivo'}</Button>
                        {editingReagentId ? <Button type="button" variant="outline" onClick={() => {
                              setEditingReagentId('');
                              setReagentForm(initialReagent);
                            }}>
                            <X className="h-4 w-4 mr-2" />Cancelar
                          </Button> : null}
                      </div>
                    </fieldset></form>
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="lab-panel">
                  <CardHeader><CardTitle className="text-lg">Proveedores</CardTitle></CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Nombre</TableHead>
                            <TableHead>Contacto</TableHead>
                            <TableHead>Email</TableHead>
                            <TableHead className="text-center">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {suppliers.map(supplier => <TableRow key={supplier.id}>
                              <TableCell>{supplier.name}</TableCell>
                              <TableCell>{supplier.contact_name || '-'}</TableCell>
                              <TableCell>{supplier.email || '-'}</TableCell>
                              <TableCell className="text-center">
                                <div className="flex justify-center gap-2">
                                  <Button type="button" variant="outline" size="sm" onClick={() => handleEditSupplier(supplier)} disabled={saving || !access?.manage_suppliers}>
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button type="button" variant="outline" size="sm" onClick={() => setConfirmation(() => () => handleDeleteSupplier(supplier.id))} disabled={saving || !access?.manage_suppliers}>
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>)}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>

                <Card className="lab-panel">
                  <CardHeader><CardTitle className="text-lg">Reactivos</CardTitle></CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Nombre</TableHead>
                            <TableHead>Unidad</TableHead>
                            <TableHead className="text-right">Mín</TableHead>
                            <TableHead className="text-right">Máx</TableHead>
                            <TableHead className="text-center">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {reagents.map(reagent => <TableRow key={reagent.id}>
                              <TableCell>{reagent.name}</TableCell>
                              <TableCell>{reagent.unit}</TableCell>
                              <TableCell className="text-right">{Number(reagent.min_stock || 0).toFixed(3)}</TableCell>
                              <TableCell className="text-right">{Number(reagent.max_stock || 0).toFixed(3)}</TableCell>
                              <TableCell className="text-center">
                                <div className="flex justify-center gap-2">
                                  <Button type="button" variant="outline" size="sm" onClick={() => handleEditReagent(reagent)} disabled={saving || !access?.manage_reagents}>
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button type="button" variant="outline" size="sm" onClick={() => setConfirmation(() => () => handleDeleteReagent(reagent.id))} disabled={saving || !access?.manage_reagents}>
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>)}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            <TabsContent value="purchases" className="space-y-6">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <Card className="lab-panel">
                  <CardHeader><CardTitle className="text-lg">Registro de compra directa</CardTitle></CardHeader>
                  <CardContent>
                    <form onSubmit={e => {
                        e.preventDefault();
                        runMutation(() => handleCreatePurchase(e));
                      }} className="grid grid-cols-1 gap-3"><fieldset disabled={saving || !access?.manage_purchases} className="contents">
                      <SearchableSelect options={suppliers.map(s => ({
                            value: s.id,
                            label: s.name
                          }))} value={purchaseSupplierId} onValueChange={setPurchaseSupplierId} placeholder="Proveedor" searchPlaceholder="Buscar proveedor..." notFoundMessage="Sin proveedores" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                      <Input placeholder="Factura (opcional)" value={purchaseInvoice} onChange={e => setPurchaseInvoice(e.target.value)} />
                      <Input type="date" value={purchaseDate} onChange={e => setPurchaseDate(e.target.value)} />
                      <Input type="date" value={purchaseDueDate} onChange={e => setPurchaseDueDate(e.target.value)} />
                      <SearchableSelect options={reagents.map(r => ({
                            value: r.id,
                            label: r.name
                          }))} value={purchaseItem.reagent_id} onValueChange={value => setPurchaseItem(prev => ({
                            ...prev,
                            reagent_id: value
                          }))} placeholder="Reactivo" searchPlaceholder="Buscar reactivo..." notFoundMessage="Sin reactivos" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                      <Input placeholder="Lote" value={purchaseItem.lot_number} onChange={e => setPurchaseItem(prev => ({
                            ...prev,
                            lot_number: e.target.value
                          }))} />
                      <Input type="date" value={purchaseItem.expiry_date} onChange={e => setPurchaseItem(prev => ({
                            ...prev,
                            expiry_date: e.target.value
                          }))} />
                      <Input type="number" step="0.001" placeholder="Cantidad" value={purchaseItem.quantity} onChange={e => setPurchaseItem(prev => ({
                            ...prev,
                            quantity: e.target.value
                          }))} />
                      <Input type="number" step="0.0001" placeholder="Costo unitario" value={purchaseItem.unit_cost} onChange={e => setPurchaseItem(prev => ({
                            ...prev,
                            unit_cost: e.target.value
                          }))} />
                      <Textarea className="min-h-[70px]" placeholder="Notas" value={purchaseNotes} onChange={e => setPurchaseNotes(e.target.value)} />
                      <Button type="submit" disabled={isLoading}>
                        {isLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <PlusCircle className="h-4 w-4 mr-2" />}Registrar compra
                      </Button>
                    </fieldset></form>
                  </CardContent>
                </Card>

                <Card className="lab-panel">
                  <CardHeader><CardTitle className="text-lg">Registrar pago a proveedor</CardTitle></CardHeader>
                  <CardContent>
                    <form onSubmit={e => {
                        e.preventDefault();
                        runMutation(() => handleCreateSupplierPayment(e));
                      }} className="grid grid-cols-1 gap-3"><fieldset disabled={saving || !access?.manage_suppliers} className="contents">
                      <SearchableSelect options={purchaseBalanceOptions} value={supplierPaymentForm.purchase_id} onValueChange={value => setSupplierPaymentForm(prev => ({
                            ...prev,
                            purchase_id: value
                          }))} placeholder="Compra pendiente" searchPlaceholder="Buscar compra..." notFoundMessage="Sin compras con saldo" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                      <Input type="number" step="0.01" placeholder="Monto a pagar" value={supplierPaymentForm.amount} onChange={e => setSupplierPaymentForm(prev => ({
                            ...prev,
                            amount: e.target.value
                          }))} />
                      <Input type="date" value={supplierPaymentForm.payment_date} onChange={e => setSupplierPaymentForm(prev => ({
                            ...prev,
                            payment_date: e.target.value
                          }))} />
                      <Input placeholder="Método (transferencia, efectivo, etc.)" value={supplierPaymentForm.method} onChange={e => setSupplierPaymentForm(prev => ({
                            ...prev,
                            method: e.target.value
                          }))} />
                      <Textarea className="min-h-[70px]" placeholder="Notas" value={supplierPaymentForm.notes} onChange={e => setSupplierPaymentForm(prev => ({
                            ...prev,
                            notes: e.target.value
                          }))} />
                      {selectedPaymentPurchase ? <p className="text-sm text-slate-600 dark:text-slate-400">
                          Saldo actual de la compra: <strong>{formatCurrency(selectedPaymentPurchase.balance_amount)}</strong>
                        </p> : null}
                      <Button type="submit" disabled={isLoading || purchaseBalanceOptions.length === 0}>
                        {isLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <PlusCircle className="h-4 w-4 mr-2" />}Guardar pago
                      </Button>
                    </fieldset></form>
                  </CardContent>
                </Card>

              </div>

              {purchaseEditForm.id ? <Card className="lab-panel">
                  <CardHeader><CardTitle className="text-lg">Editar compra</CardTitle></CardHeader>
                  <CardContent>
                    <form onSubmit={e => {
                      e.preventDefault();
                      runMutation(() => handleUpdatePurchase(e));
                    }} className="grid grid-cols-1 md:grid-cols-2 gap-3"><fieldset disabled={saving || !access?.manage_purchases} className="contents">
                      <SearchableSelect options={suppliers.map(s => ({
                          value: s.id,
                          label: s.name
                        }))} disabled value={purchaseEditForm.supplier_id} onValueChange={value => setPurchaseEditForm(prev => ({
                          ...prev,
                          supplier_id: value
                        }))} placeholder="Proveedor" searchPlaceholder="Buscar proveedor..." notFoundMessage="Sin proveedores" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                      <SearchableSelect options={[{
                          value: 'pending',
                          label: 'Pendiente'
                        }, {
                          value: 'partial',
                          label: 'Parcial'
                        }, {
                          value: 'paid',
                          label: 'Pagada'
                        }, {
                          value: 'cancelled',
                          label: 'Cancelada'
                        }]} disabled value={purchaseEditForm.status} onValueChange={value => setPurchaseEditForm(prev => ({
                          ...prev,
                          status: value
                        }))} placeholder="Estatus" searchPlaceholder="Buscar estatus..." notFoundMessage="Sin estatus" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                      <Input type="date" value={purchaseEditForm.purchase_date} onChange={e => setPurchaseEditForm(prev => ({
                          ...prev,
                          purchase_date: e.target.value
                        }))} />
                      <Input type="date" value={purchaseEditForm.due_date} onChange={e => setPurchaseEditForm(prev => ({
                          ...prev,
                          due_date: e.target.value
                        }))} />
                      <Input placeholder="Factura" value={purchaseEditForm.invoice_number} onChange={e => setPurchaseEditForm(prev => ({
                          ...prev,
                          invoice_number: e.target.value
                        }))} />
                      <Textarea className="md:col-span-2 min-h-[70px]" placeholder="Notas" value={purchaseEditForm.notes} onChange={e => setPurchaseEditForm(prev => ({
                          ...prev,
                          notes: e.target.value
                        }))} />
                      <div className="md:col-span-2 flex gap-2">
                        <Button type="submit"><PlusCircle className="h-4 w-4 mr-2" />Guardar cambios</Button>
                        <Button type="button" variant="outline" onClick={() => setPurchaseEditForm(initialPurchaseEdit)}>
                          <X className="h-4 w-4 mr-2" />Cancelar
                        </Button>
                      </div>
                    </fieldset></form>
                  </CardContent>
                </Card> : null}

              <Card className="lab-panel">
                <CardHeader><CardTitle className="text-lg">Compras registradas</CardTitle></CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead>Proveedor</TableHead>
                          <TableHead>Factura</TableHead>
                          <TableHead>Estatus</TableHead>
                          <TableHead className="text-right">Total</TableHead>
                          <TableHead className="text-right">Saldo</TableHead>
                          <TableHead className="text-center">Acciones</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {purchases.map(purchase => <TableRow key={purchase.id} className="hover:bg-slate-100/70 dark:hover:bg-slate-700/30 transition-colors">
                            <TableCell>{purchase.purchase_date}</TableCell>
                            <TableCell>{purchase.supplier_name}</TableCell>
                            <TableCell>{purchase.invoice_number || '-'}</TableCell>
                            <TableCell className="capitalize">
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${purchaseStatusClass(purchase.status)}`}>
                                {purchase.status}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">{formatCurrency(purchase.total_amount)}</TableCell>
                            <TableCell className="text-right">{formatCurrency(purchase.balance_amount)}</TableCell>
                            <TableCell className="text-center">
                              <div className="flex justify-center gap-2">
                                <Button type="button" variant="outline" size="sm" onClick={() => handleStartEditPurchase(purchase)} disabled={saving || !access?.manage_purchases}>
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button type="button" variant="outline" size="sm" onClick={() => setConfirmation(() => () => handleDeletePurchase(purchase.id))} disabled={saving || !access?.manage_purchases}>
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>)}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="inventory" className="space-y-6">
              <Card className="lab-panel">
                <CardHeader><CardTitle className="text-lg">Salida y ajustes manuales</CardTitle></CardHeader>
                <CardContent>
                  <form onSubmit={e => {
                      e.preventDefault();
                      runMutation(() => handleCreateInventoryMovement(e));
                    }} className="grid grid-cols-1 lg:grid-cols-2 gap-3"><fieldset disabled={saving || !access?.manage_inventory} className="contents">
                    <SearchableSelect options={lotOptions} value={inventoryMovementForm.lot_id} onValueChange={value => setInventoryMovementForm(prev => ({
                          ...prev,
                          lot_id: value
                        }))} placeholder="Lote" searchPlaceholder="Buscar lote..." notFoundMessage="Sin lotes disponibles" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                    <SearchableSelect options={[{
                          value: 'out',
                          label: 'Consumo (salida)'
                        }, {
                          value: 'waste',
                          label: 'Merma'
                        }, {
                          value: 'adjustment',
                          label: 'Ajuste (+)'
                        }, {
                          value: 'return',
                          label: 'Devolución (+)'
                        }]} value={inventoryMovementForm.movement_type} onValueChange={value => setInventoryMovementForm(prev => ({
                          ...prev,
                          movement_type: value
                        }))} placeholder="Tipo de movimiento" searchPlaceholder="Buscar tipo..." notFoundMessage="Sin tipos" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                    <Input type="number" step="0.001" placeholder="Cantidad" value={inventoryMovementForm.quantity} onChange={e => setInventoryMovementForm(prev => ({
                          ...prev,
                          quantity: e.target.value
                        }))} />
                    <Input type="date" value={inventoryMovementForm.movement_date} onChange={e => setInventoryMovementForm(prev => ({
                          ...prev,
                          movement_date: e.target.value
                        }))} />
                    <Textarea className="lg:col-span-2 min-h-[70px]" placeholder="Notas" value={inventoryMovementForm.notes} onChange={e => setInventoryMovementForm(prev => ({
                          ...prev,
                          notes: e.target.value
                        }))} />
                    {selectedMovementLot ? <p className="lg:col-span-2 text-sm text-slate-600 dark:text-slate-400">
                        Disponible en lote: <strong>{Number(selectedMovementLot.quantity_available || 0).toFixed(3)}</strong>
                      </p> : null}
                    <Button type="submit" className="lg:col-span-2" disabled={isLoading || lotOptions.length === 0}>
                      {isLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <PlusCircle className="h-4 w-4 mr-2" />}Registrar movimiento
                    </Button>
                  </fieldset></form>
                </CardContent>
              </Card>

              <Card className="lab-panel">
                <CardHeader><CardTitle className="text-lg">Historial de movimientos</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {movementEditForm.id ? <form onSubmit={e => {
                      e.preventDefault();
                      runMutation(() => handleUpdateMovement(e));
                    }} className="grid grid-cols-1 lg:grid-cols-2 gap-3 p-3 border rounded-md border-slate-200 dark:border-slate-700"><fieldset disabled={saving || !access?.manage_inventory} className="contents">
                      <SearchableSelect options={lotOptions} value={movementEditForm.lot_id} onValueChange={value => setMovementEditForm(prev => ({
                          ...prev,
                          lot_id: value
                        }))} placeholder="Lote" searchPlaceholder="Buscar lote..." notFoundMessage="Sin lotes" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                      <SearchableSelect options={[{
                          value: 'out',
                          label: 'Consumo (salida)'
                        }, {
                          value: 'waste',
                          label: 'Merma'
                        }, {
                          value: 'adjustment',
                          label: 'Ajuste (+)'
                        }, {
                          value: 'return',
                          label: 'Devolución (+)'
                        }]} value={movementEditForm.movement_type} onValueChange={value => setMovementEditForm(prev => ({
                          ...prev,
                          movement_type: value
                        }))} placeholder="Tipo" searchPlaceholder="Buscar tipo..." notFoundMessage="Sin tipos" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                      <Input type="number" step="0.001" placeholder="Cantidad" value={movementEditForm.quantity} onChange={e => setMovementEditForm(prev => ({
                          ...prev,
                          quantity: e.target.value
                        }))} />
                      <Input type="date" value={movementEditForm.movement_date} onChange={e => setMovementEditForm(prev => ({
                          ...prev,
                          movement_date: e.target.value
                        }))} />
                      <Textarea className="lg:col-span-2 min-h-[70px]" placeholder="Notas" value={movementEditForm.notes} onChange={e => setMovementEditForm(prev => ({
                          ...prev,
                          notes: e.target.value
                        }))} />
                      <div className="lg:col-span-2 flex gap-2">
                        <Button type="submit"><PlusCircle className="h-4 w-4 mr-2" />Guardar cambios</Button>
                        <Button type="button" variant="outline" onClick={() => setMovementEditForm(initialMovementEdit)}>
                          <X className="h-4 w-4 mr-2" />Cancelar
                        </Button>
                      </div>
                    </fieldset></form> : null}

                  <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
                    <SearchableSelect options={[{
                        value: 'all',
                        label: 'Todos los reactivos'
                      }, ...reagents.map(reagent => ({
                        value: reagent.id,
                        label: reagent.name
                      }))]} value={movementFilters.reagent_id} onValueChange={value => setMovementFilters(prev => ({
                        ...prev,
                        reagent_id: value
                      }))} placeholder="Reactivo" searchPlaceholder="Buscar reactivo..." notFoundMessage="Sin reactivos" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                    <SearchableSelect options={movementLotOptions} value={movementFilters.lot_id} onValueChange={value => setMovementFilters(prev => ({
                        ...prev,
                        lot_id: value
                      }))} placeholder="Lote" searchPlaceholder="Buscar lote..." notFoundMessage="Sin lotes" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                    <SearchableSelect options={[{
                        value: 'all',
                        label: 'Todos los tipos'
                      }, {
                        value: 'in',
                        label: 'Entrada'
                      }, {
                        value: 'out',
                        label: 'Consumo'
                      }, {
                        value: 'waste',
                        label: 'Merma'
                      }, {
                        value: 'adjustment',
                        label: 'Ajuste'
                      }, {
                        value: 'return',
                        label: 'Devolución'
                      }]} value={movementFilters.movement_type} onValueChange={value => setMovementFilters(prev => ({
                        ...prev,
                        movement_type: value
                      }))} placeholder="Tipo" searchPlaceholder="Buscar tipo..." notFoundMessage="Sin tipos" popoverClassName="lab-experience lab-tone-teal lab-finance" />
                    <Input type="date" value={movementFilters.from} onChange={e => setMovementFilters(prev => ({
                        ...prev,
                        from: e.target.value
                      }))} />
                    <Input type="date" value={movementFilters.to} onChange={e => setMovementFilters(prev => ({
                        ...prev,
                        to: e.target.value
                      }))} />
                  </div>

                  <div className="flex gap-2">
                    <Button type="button" onClick={loadMovementHistory} disabled={isLoading}>Filtrar</Button>
                    <Button type="button" variant="outline" onClick={() => {
                        setMovementFilters({
                          reagent_id: 'all',
                          lot_id: 'all',
                          movement_type: 'all',
                          from: '',
                          to: ''
                        });
                        apiClient.get('/finance/inventory/movements?limit=200').then(data => setMovementHistory(Array.isArray(data) ? data : [])).catch(() => {});
                      }}>
                      Limpiar
                    </Button>
                    <Button type="button" variant="outline" onClick={handleDownloadMovementsCsv} disabled={movementHistory.length === 0}>
                      <Download className="h-4 w-4 mr-2" />Exportar CSV
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                    <Card className={movementCardClass('in')}>
                      <CardHeader className="pb-2"><CardTitle className="text-xs">Entradas</CardTitle></CardHeader>
                      <CardContent className="text-lg font-semibold">{movementSummary.in.toFixed(3)}</CardContent>
                    </Card>
                    <Card className={movementCardClass('out')}>
                      <CardHeader className="pb-2"><CardTitle className="text-xs">Consumo</CardTitle></CardHeader>
                      <CardContent className="text-lg font-semibold">{movementSummary.out.toFixed(3)}</CardContent>
                    </Card>
                    <Card className={movementCardClass('waste')}>
                      <CardHeader className="pb-2"><CardTitle className="text-xs">Merma</CardTitle></CardHeader>
                      <CardContent className="text-lg font-semibold">{movementSummary.waste.toFixed(3)}</CardContent>
                    </Card>
                    <Card className={movementCardClass('adjustment')}>
                      <CardHeader className="pb-2"><CardTitle className="text-xs">Ajuste</CardTitle></CardHeader>
                      <CardContent className="text-lg font-semibold">{movementSummary.adjustment.toFixed(3)}</CardContent>
                    </Card>
                    <Card className={movementCardClass('return')}>
                      <CardHeader className="pb-2"><CardTitle className="text-xs">Devolución</CardTitle></CardHeader>
                      <CardContent className="text-lg font-semibold">{movementSummary.return.toFixed(3)}</CardContent>
                    </Card>
                    <Card className={movementCardClass('total')}>
                      <CardHeader className="pb-2"><CardTitle className="text-xs">Total</CardTitle></CardHeader>
                      <CardContent className="text-lg font-semibold">{movementSummary.total.toFixed(3)}</CardContent>
                    </Card>
                  </div>

                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead>Reactivo</TableHead>
                          <TableHead>Lote</TableHead>
                          <TableHead>Tipo</TableHead>
                          <TableHead className="text-right">Cantidad</TableHead>
                          <TableHead>Notas</TableHead>
                          <TableHead className="text-center">Acciones</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {movementHistory.map(movement => <TableRow key={movement.id} className={movementRowClass(movement.movement_type)}>
                            <TableCell>{movement.movement_date ? new Date(movement.movement_date).toLocaleDateString('es-MX') : '-'}</TableCell>
                            <TableCell>{movement.reagent_name}</TableCell>
                            <TableCell>{movement.lot_number || '-'}</TableCell>
                            <TableCell>
                              <span className={`font-medium ${movementBadgeClass(movement.movement_type)}`}>
                                {movementTypeLabel(movement.movement_type)}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">{Number(movement.quantity || 0).toFixed(3)}</TableCell>
                            <TableCell>{movement.notes || '-'}</TableCell>
                            <TableCell className="text-center">
                              {movement.reference_type === 'manual' || !movement.reference_type ? <div className="flex justify-center gap-2">
                                  <Button type="button" variant="outline" size="sm" onClick={() => handleStartEditMovement(movement)} disabled={saving || !access?.manage_inventory}>
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button type="button" variant="outline" size="sm" onClick={() => setConfirmation(() => () => handleDeleteMovement(movement.id))} disabled={saving || !access?.manage_inventory}>
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div> : <span className="text-xs text-slate-500">Automático</span>}
                            </TableCell>
                          </TableRow>)}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>

              <Card className="lab-panel">
                <CardHeader><CardTitle className="text-lg">Inventario actual</CardTitle></CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Reactivo</TableHead>
                          <TableHead>Unidad</TableHead>
                          <TableHead className="text-right">Stock</TableHead>
                          <TableHead className="text-right">Mínimo</TableHead>
                          <TableHead className="text-right">Máximo</TableHead>
                          <TableHead className="text-right">Reorden Sugerido</TableHead>
                          <TableHead>Alerta</TableHead>
                          <TableHead className="text-center">Acción</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {inventorySummary.map(item => <TableRow key={item.id} className={item.is_below_min_stock ? 'bg-amber-50/60 dark:bg-amber-900/20' : 'hover:bg-slate-100/70 dark:hover:bg-slate-700/30'}>
                            <TableCell>{item.name}</TableCell>
                            <TableCell>{item.unit}</TableCell>
                            <TableCell className="text-right">{Number(item.stock_available || 0).toFixed(3)}</TableCell>
                            <TableCell className="text-right">{Number(item.min_stock || 0).toFixed(3)}</TableCell>
                            <TableCell className="text-right">{Number(item.max_stock || 0).toFixed(3)}</TableCell>
                            <TableCell className="text-right">{Number(item.suggested_reorder_qty || 0).toFixed(3)}</TableCell>
                            <TableCell>
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${item.is_below_min_stock ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>
                                {item.is_below_min_stock ? 'Stock bajo' : 'OK'}
                              </span>
                            </TableCell>
                            <TableCell className="text-center">
                              <Button type="button" variant="outline" size="sm" onClick={() => handlePrepareReorder(item)} disabled={Number(item.suggested_reorder_qty || 0) <= 0}>
                                Preparar compra
                              </Button>
                            </TableCell>
                          </TableRow>)}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>

              <Card className="lab-panel">
                <CardHeader><CardTitle className="text-lg">Caducidades</CardTitle></CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Reactivo</TableHead>
                          <TableHead>Lote</TableHead>
                          <TableHead>Caduca</TableHead>
                          <TableHead className="text-right">Disponible</TableHead>
                          <TableHead>Estatus</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {expirations.map(lot => <TableRow key={lot.id} className={lot.expiration_status === 'expired' ? 'bg-rose-50/70 dark:bg-rose-900/20' : lot.expiration_status === 'expiring_soon' ? 'bg-amber-50/70 dark:bg-amber-900/20' : 'hover:bg-slate-100/70 dark:hover:bg-slate-700/30'}>
                            <TableCell>{lot.reagent_name}</TableCell>
                            <TableCell>{lot.lot_number}</TableCell>
                            <TableCell>{formatLongSpanishDate(lot.expiry_date)}</TableCell>
                            <TableCell className="text-right">{Number(lot.quantity_available || 0).toFixed(3)}</TableCell>
                            <TableCell>
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${expirationStatusClass(lot.expiration_status)}`}>
                                {lot.expiration_status}
                              </span>
                            </TableCell>
                          </TableRow>)}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </motion.div>}</div>{confirmation && <FinanceDialog title="Confirmar cambio" description="La operación modificará el registro y, cuando corresponda, sus existencias." onClose={() => setConfirmation(null)} busy={saving}><Button disabled={saving} onClick={() => runMutation(async () => {
        await confirmation();
        setConfirmation(null);
      })}>Confirmar</Button></FinanceDialog>}</FinancePage>;
};
export default ReagentsManagement;
