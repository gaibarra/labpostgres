import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
vi.mock('@/lib/apiClient', () => ({ default: { get: vi.fn() }, apiClient: { auth: {} } }));
vi.mock('@/hooks/useLazyRecharts', () => ({ useLazyRecharts: () => ({ recharts: null, isLoading: false }) }));
import apiClient from '@/lib/apiClient';
import { DashboardTestApp, setupDashboardMock } from './dashboardFixtures';

describe('Dashboard metrics', () => {
  beforeEach(() => { vi.clearAllMocks(); setupDashboardMock(apiClient); });
  afterEach(cleanup);
  it('shows operational totals, complete daily counts and secondary catalog totals', async () => {
    render(<DashboardTestApp />);
    expect(await screen.findByText('Catálogo y registros')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('stat-patients')).toHaveTextContent('42'));
    expect(screen.getByTestId('stat-studies')).toHaveTextContent('439');
    expect(screen.getByTestId('stat-packages')).toHaveTextContent('26');
    expect(screen.getByTestId('stat-referrers')).toHaveTextContent('7');
    expect(screen.getByTestId('stat-orders-today')).toHaveTextContent('8');
    expect(screen.getByText('2026-12-06: 8')).toBeInTheDocument();
    expect(screen.queryByText('Tiempo Promedio')).not.toBeInTheDocument();
    expect(screen.queryByText('Tasa Conversión')).not.toBeInTheDocument();
  });
  it('does not turn failed counts into zero or hide healthy sections', async () => {
    setupDashboardMock(apiClient, { fail: ['/patients/count', '/work-orders/dashboard-finance?days=30'] });
    render(<DashboardTestApp />);
    await waitFor(() => expect(screen.getByTestId('stat-patients')).toHaveTextContent('No disponible'));
    expect(screen.getByTestId('stat-orders-today')).toHaveTextContent('8');
    expect(await screen.findByRole('button', { name: 'Reintentar finanzas' })).toBeInTheDocument();
    expect(screen.queryByText('Cobros de hoy')).not.toBeInTheDocument();
  });
  it('refreshes every dataset including counts and finance', async () => {
    render(<DashboardTestApp />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' })).toBeEnabled());
    const paths = ['/work-orders/dashboard-access', '/work-orders/stats?days=30', '/work-orders/dashboard-finance?days=30', '/work-orders/attention?limit=10', '/work-orders/recent?limit=5', '/patients/count', '/analysis/count', '/packages/count', '/referrers/count'];
    apiClient.get.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => { for (const path of paths) expect(apiClient.get).toHaveBeenCalledWith(path); });
  });
  it('changes the reporting period for operational and financial metrics', async () => {
    render(<DashboardTestApp />);
    await screen.findByText('Resumen financiero');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Periodo' }), '7');
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/work-orders/stats?days=7'));
    expect(apiClient.get).toHaveBeenCalledWith('/work-orders/dashboard-finance?days=7');
  });
});
