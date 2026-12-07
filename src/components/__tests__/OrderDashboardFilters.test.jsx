import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
const stubs = vi.hoisted(() => ({ toast: vi.fn(), user: { id: 'u1' } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: stubs.user }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: stubs.toast }) }));
vi.mock('@/lib/apiClient', () => { const client = { get: vi.fn() }; return { default: client, apiClient: client }; });
import apiClient from '@/lib/apiClient';
import { useOrderManagement } from '@/components/modules/orders/hooks/useOrderManagement';
function Probe() {
  const location = useLocation();
  const { ordersMeta, isLoading, loadOrders } = useOrderManagement({ locationSearch: location.search });
  return <><output>{isLoading ? 'Cargando' : 'Listo'}</output><button onClick={() => loadOrders({ page: 2 })}>Siguiente</button><span>{ordersMeta.total}</span></>;
}
describe('Order list preserves dashboard filters', () => {
  afterEach(cleanup);
  it('applies status and date filters to initial load and subsequent pages', async () => {
    apiClient.get.mockImplementation(async path => path.startsWith('/work-orders?') ? { data: [], meta: { page: 1, total: 50, totalPages: 2 } } : []);
    render(<MemoryRouter initialEntries={['/orders?status=Pendiente&from=2026-12-06T07%3A00%3A00Z&until=2026-12-07T07%3A00%3A00Z&search=F-123']}><Probe /></MemoryRouter>);
    await screen.findByText('Listo');
    const calls = () => apiClient.get.mock.calls.filter(([path]) => path.startsWith('/work-orders?')).map(([path]) => new URLSearchParams(path.split('?')[1]));
    expect(calls()[0].get('status')).toBe('Pendiente');
    expect(calls()[0].get('search')).toBe('F-123');
    expect(calls()[0].get('until')).toBe('2026-12-07T07:00:00Z');
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await waitFor(() => expect(calls().at(-1).get('page')).toBe('2'));
    expect(calls().at(-1).get('status')).toBe('Pendiente');
    expect(calls().at(-1).get('from')).toBe('2026-12-06T07:00:00Z');
  });
});
