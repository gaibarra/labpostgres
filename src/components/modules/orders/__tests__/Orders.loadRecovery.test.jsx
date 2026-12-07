import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const stubs = vi.hoisted(() => ({ toast: vi.fn(), user: { id: 'u1' } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: stubs.user }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: stubs.toast }) }));
vi.mock('@/lib/apiClient', () => { const client = { get: vi.fn() }; return { default: client, apiClient: client }; });
import apiClient from '@/lib/apiClient';
import { useOrderManagement } from '../hooks/useOrderManagement';
function Probe() {
  const { orders, ordersMeta, ordersError, directoryError, isLoading, loadOrders, loadData } = useOrderManagement();
  return <><output>{isLoading ? 'Cargando' : 'Listo'}</output>
    {ordersError && <p role="alert">Listado no disponible</p>}
    {directoryError && <p role="alert">Catálogos no disponibles</p>}
    <span data-testid="query">{ordersMeta.search}</span><span data-testid="count">{orders.length}</span>
    <button onClick={() => loadOrders({search:'F-123'})}>Buscar</button>
    <button onClick={() => loadOrders()}>Reintentar</button>
    <button onClick={loadData}>Recargar catálogos</button></>;
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe('Orders load recovery', () => {
  it('retains a failed search and clears the error when retried successfully', async () => {
    let fail = false;
    apiClient.get.mockImplementation(async path => {
      if (!path.startsWith('/work-orders?')) return [];
      if (fail) throw new Error('Unavailable');
      return {data:[{id:'o1',folio:'F-123'}],meta:{total:1}};
    });
    render(<Probe />); await screen.findByText('Listo');
    fail=true; await userEvent.click(screen.getByText('Buscar'));
    await screen.findByRole('alert');
    expect(screen.getByTestId('query')).toHaveTextContent('F-123');
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    fail=false; await userEvent.click(screen.getByText('Reintentar'));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    const last=apiClient.get.mock.calls.filter(([p])=>p.startsWith('/work-orders?')).at(-1)[0];
    expect(new URLSearchParams(last.split('?')[1]).get('search')).toBe('F-123');
  });
  it('reports catalog failure separately from an empty order list and supports retry', async () => {
    let fail=true;
    apiClient.get.mockImplementation(async path => {
      if (path.startsWith('/analysis/') && fail) throw new Error('Catalog unavailable');
      return [];
    });
    render(<Probe />);await screen.findByText('Listo');
    expect(screen.getByRole('alert')).toHaveTextContent('Catálogos no disponibles');
    expect(screen.queryByText('Listado no disponible')).not.toBeInTheDocument();
    fail=false; await userEvent.click(screen.getByText('Recargar catálogos'));
    await waitFor(()=>expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
