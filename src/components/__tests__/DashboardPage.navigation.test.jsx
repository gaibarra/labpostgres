import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import DashboardPage from '@/pages/DashboardPage';
vi.mock('@/lib/apiClient', () => ({ default: { get: vi.fn() }, apiClient: { auth: {} } }));
vi.mock('@/hooks/useLazyRecharts', () => ({ useLazyRecharts: () => ({ recharts: null, isLoading: false }) }));
import apiClient from '@/lib/apiClient';
import { DashboardTestApp, setupDashboardMock, context } from './dashboardFixtures';
function LocationProbe() { const location = useLocation(); return <output data-testid="location">{location.pathname}{location.search}</output>; }

describe('Dashboard navigation and permissions', () => {
  beforeEach(() => { vi.clearAllMocks(); setupDashboardMock(apiClient); });
  afterEach(cleanup);
  it('links operational cards to exact filtered lists and preserves catalog navigation', async () => {
    render(<DashboardTestApp />);
    const today = await screen.findByRole('link', { name: /Órdenes de Hoy. Ir/ });
    const query = new URL(today.href).searchParams;
    expect(query.get('from')).toBe(context.today);
    expect(query.get('until')).toBe(context.until);
    expect(new URL(screen.getByRole('link', { name: /Pendientes. Ir/ }).href).searchParams.get('status')).toBe('Pendiente');
    expect(screen.getByRole('link', { name: /Pacientes Registrados. Ir/ })).toHaveAttribute('href', '/patients');
    expect(screen.getByRole('link', { name: 'Reportes' })).toHaveAttribute('href', '/finance/income-report');
    expect(screen.getByRole('link', { name: 'Nueva Orden' })).toHaveAttribute('href', '/orders?action=new');
    expect(screen.getByRole('link', { name: 'Nuevo Paciente' })).toHaveAttribute('href', '/patients?action=new');
  });
  it('uses effective permissions even for custom roles and never fetches finance without permission', async () => {
    setupDashboardMock(apiClient, { permissions: { financeRead: false, ordersCreate: false, patientsCreate: false } });
    render(<DashboardTestApp user={{ id: 'tech', email: 'tech@example.com', profile: { role: 'Personalizado' } }} />);
    await screen.findByText('Por atender');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' })).toBeEnabled());
    expect(screen.queryByText('Resumen financiero')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Reportes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nueva Orden' })).not.toBeInTheDocument();
    expect(apiClient.get.mock.calls.some(([path]) => path.includes('dashboard-finance'))).toBe(false);
  });
  it('searches orders using the text entered on the dashboard', async () => {
    render(<DashboardTestApp><DashboardPage /><LocationProbe /></DashboardTestApp>);
    await userEvent.type(await screen.findByRole('textbox', { name: 'Buscar por folio o paciente' }), 'F-123');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/orders?search=F-123');
  });
});
