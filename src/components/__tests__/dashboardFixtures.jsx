import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { AuthProvider } from '@/contexts/AuthContext';
import DashboardPage from '@/pages/DashboardPage';

export const context = {
  labName: 'Laboratorio de prueba', localDate: '2026-12-06', timeZone: 'America/Hermosillo', currency: 'MXN',
  today: '2026-12-06T07:00:00.000Z', since: '2026-11-07T07:00:00.000Z', until: '2026-12-07T07:00:00.000Z',
  generatedAt: '2026-12-06T18:00:00.000Z'
};
export const permissions = { ordersRead: true, ordersCreate: true, patientsRead: true, patientsCreate: true, studiesRead: true, packagesRead: true, referrersRead: true, financeRead: true };
export function setupDashboardMock(api, overrides = {}) {
  api.get.mockImplementation(async path => {
    if (overrides.fail?.includes(path)) throw new Error('Error de conexión');
    if (path === '/work-orders/dashboard-access') return { context, permissions: { ...permissions, ...overrides.permissions } };
    if (path.startsWith('/work-orders/stats?')) return {
      ...context, ordersToday: 8, ordersPeriod: 9, pending: 6, processing: 1, concluded: 0, ready: 1, completionRate: 11.1,
      dailyOrders: [{ date: '2026-12-05', orders: 1 }, { date: '2026-12-06', orders: 8 }],
      topStudies: [{ type: 'study', id: 'a', study_name: 'Biometría hemática', count: 7 }],
      statusSummary: { total: 9, period: '30 días', data: [{ name: 'Pendiente', value: 6, color: '#D97706' }] },
      ...overrides.stats
    };
    if (path.startsWith('/work-orders/dashboard-finance?')) return { ...context, collectionsToday: 170, collectionsPeriod: 170, orderAmount: 800, outstandingBalance: 730 };
    if (path === '/work-orders/attention?limit=10') return overrides.attention || [];
    if (path === '/work-orders/recent?limit=5') return overrides.recent || [];
    const counts = { '/patients/count': 42, '/analysis/count': 439, '/packages/count': 26, '/referrers/count': 7 };
    if (Object.hasOwn(counts, path)) return { total: counts[path] };
    throw new Error(`Unexpected request: ${path}`);
  });
}
export function DashboardTestApp({ children, user = { id: 'u1', email: 'test@example.com', profile: { role: 'Administrador', first_name: 'Test', last_name: 'User' } } }) {
  return <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
    <MemoryRouter><AuthProvider initialUser={user}>{children || <DashboardPage />}</AuthProvider></MemoryRouter>
  </SWRConfig>;
}
