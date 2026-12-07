import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QuickActions } from '@/components/dashboard/QuickActions';
const stubs = vi.hoisted(() => ({ openModal: vi.fn(), loadOrders: vi.fn(), loadPatients: vi.fn(), refreshData: vi.fn(), toast: vi.fn() }));
const orderState = { orders: [], ordersMeta: { search: '', page: 1, totalPages: 1, total: 0 }, patients: [], studies: [], packages: [], referrers: [], initialOrderForm: { id: null }, isLoading: false, loadOrders: stubs.loadOrders };
vi.mock('@/components/modules/orders/hooks/useOrderManagement', () => ({ useOrderManagement: () => orderState }));
vi.mock('@/components/modules/orders/hooks/useOrderModals.jsx', () => ({ useOrderModals: () => ({ modalState: {}, openModal: stubs.openModal, modalComponent: null }) }));
vi.mock('@/components/modules/orders/OrdersTable', () => ({ default: () => <div>Listado de órdenes</div> }));
vi.mock('@/components/modules/orders/OrderHelpDialog', () => ({ default: () => null }));
vi.mock('@/contexts/AppDataContext', () => ({ useAppData: () => ({ patients: [], patientsPage: 0, patientsCount: 0, PAGE_SIZE: 15, loadingPatients: false, loadPatients: stubs.loadPatients, refreshData: stubs.refreshData }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: stubs.toast }) }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
vi.mock('@/components/modules/patients/PatientForm', () => ({ default: () => <form aria-label="Formulario de paciente">Datos del nuevo paciente</form> }));
vi.mock('@/components/modules/patients/PatientsTable', () => ({ default: () => null }));
vi.mock('@/components/modules/patients/PatientHelpDialog', () => ({ default: () => null }));
vi.mock('@/components/modules/patients/DeletePatientDialog', () => ({ default: () => null }));
vi.mock('@/components/modules/patients/SuccessPatientDialog', () => ({ default: () => null }));
vi.mock('@/lib/apiClient', () => ({ apiClient: { get: vi.fn(async path => path === '/patients/access' ? { read: true, create: true, newOrder: true } : { data: [], meta: { total: 0 } }) } }));
import Orders from '@/components/modules/Orders';
import Patients from '@/components/modules/patients/Patients';
function LocationProbe() { const { search } = useLocation(); return <output data-testid="query">{search}</output>; }
function App() {
  return <MemoryRouter><LocationProbe /><Routes>
    <Route path="/" element={<QuickActions permissions={{ ordersCreate: true, patientsCreate: true }} />} />
    <Route path="/orders" element={<Orders />} /><Route path="/patients" element={<Patients />} />
  </Routes></MemoryRouter>;
}
describe('Dashboard quick actions open destination forms', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);
  it('opens a new order once and consumes the action parameter', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('link', { name: 'Nueva Orden' }));
    await waitFor(() => expect(stubs.openModal).toHaveBeenCalledWith('form', orderState.initialOrderForm));
    expect(stubs.openModal).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('query')).toHaveTextContent('');
  });
  it('opens the patient dialog on navigation from the dashboard', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('link', { name: 'Nuevo Paciente' }));
    expect(await screen.findByRole('form', { name: 'Formulario de paciente' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('query')).toHaveTextContent('');
  });
});
