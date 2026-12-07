import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
vi.mock('@/lib/apiClient', () => ({ default: { get: vi.fn() }, apiClient: { auth: {} } }));
vi.mock('@/hooks/useLazyRecharts', () => ({ useLazyRecharts: () => ({ recharts: null, isLoading: false }) }));
import apiClient from '@/lib/apiClient';
import { DashboardTestApp, setupDashboardMock } from './dashboardFixtures';

describe('Dashboard order lists', () => {
  afterEach(cleanup);
  it('shows the oldest pending order, patient and age and locates the exact order', async () => {
    const id = 'ac140d25-bd3a-4193-9575-a08539d79a8c';
    setupDashboardMock(apiClient, { attention: [{ id, folio: 'F-ANTIGUA', patient_name: 'Paciente de prueba', status: 'Reportada', order_date: '2026-10-01T12:00:00Z' }] });
    render(<DashboardTestApp />);
    expect(await screen.findByText('Paciente de prueba')).toBeInTheDocument();
    const params = new URL(screen.getByRole('link', { name: 'F-ANTIGUA' }).href).searchParams;
    expect(params.get('search')).toBe(id);
    expect(params.get('highlight')).toBe(id);
    expect(screen.getByText('66 d 6 h')).toBeInTheDocument();
    expect(screen.getByText('Sin órdenes recientes')).toBeInTheDocument();
  });
  it('keeps healthy sections when the attention list fails', async () => {
    setupDashboardMock(apiClient, { fail: ['/work-orders/attention?limit=10'], recent: [{ id: 'r1', folio: 'F-RECIENTE', status: 'Pendiente' }] });
    render(<DashboardTestApp />);
    expect(await screen.findByRole('button', { name: 'Reintentar pendientes' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'F-RECIENTE' })).toBeInTheDocument();
  });
});
