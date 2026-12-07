import useSWR from 'swr';
import apiClient from '@/lib/apiClient';

const EMPTY = {};
const fetcher = ([, url]) => apiClient.get(url);
const options = { revalidateOnFocus: true, refreshInterval: 60000, errorRetryCount: 2 };
const COUNT_SOURCES = [
  ['patients', 'patientsRead', '/patients/count'], ['studies', 'studiesRead', '/analysis/count'],
  ['packages', 'packagesRead', '/packages/count'], ['referrers', 'referrersRead', '/referrers/count']
];

export function useDashboardStats(user, days = 30) {
  // Cache is scoped to identity and tenant; a new login never reuses another user's statistics.
  const scope = user ? `${user.tenant_id || user.tenant?.id || 'default'}:${user.id}` : null;
  const access = useSWR(scope ? [scope, '/work-orders/dashboard-access'] : null, fetcher, options);
  const permissions = access.error ? EMPTY : (access.data?.permissions || EMPTY);
  const key = (url, allowed) => scope && allowed ? [scope, url] : null;
  const stats = useSWR(key(`/work-orders/stats?days=${days}`, permissions.ordersRead), fetcher, options);
  const attention = useSWR(key('/work-orders/attention?limit=10', permissions.ordersRead), fetcher, options);
  const recent = useSWR(key('/work-orders/recent?limit=5', permissions.ordersRead), fetcher, options);
  const finance = useSWR(key(`/work-orders/dashboard-finance?days=${days}`, permissions.financeRead), fetcher, options);
  const countKey = COUNT_SOURCES.filter(([, permission]) => permissions[permission]).map(([id]) => id).join(',');
  const counts = useSWR(scope && countKey ? [scope, 'dashboard-counts', countKey] : null, async () => {
    const entries = await Promise.all(COUNT_SOURCES.filter(([, permission]) => permissions[permission]).map(async ([id, , url]) => {
      try { const result = await apiClient.get(url); return [id, { value: result.total, error: false }]; }
      catch { return [id, { value: null, error: true }]; }
    }));
    return Object.fromEntries(entries);
  }, { ...options, refreshInterval: 300000 });
  const resources = [access, stats, attention, recent, finance, counts];
  return {
    permissions, context: stats.data || finance.data || access.data?.context || EMPTY,
    accessError: access.error, isLoadingAccess: access.isLoading,
    stats: permissions.ordersRead ? stats.data : null, statsError: stats.error, isLoadingStats: stats.isLoading,
    attentionOrders: permissions.ordersRead ? attention.data || [] : [], attentionError: attention.error, isLoadingAttention: attention.isLoading,
    recentOrders: permissions.ordersRead ? recent.data || [] : [], recentError: recent.error, isLoadingRecent: recent.isLoading,
    finance: permissions.financeRead ? finance.data : null, financeError: finance.error, isLoadingFinance: finance.isLoading,
    counts: counts.data || EMPTY, isLoadingCounts: counts.isLoading,
    isRefreshing: resources.some(r => r.isValidating),
    mutate: () => Promise.allSettled(resources.map(r => r.mutate())),
    retry: { stats: stats.mutate, attention: attention.mutate, recent: recent.mutate, finance: finance.mutate, counts: counts.mutate }
  };
}
export default useDashboardStats;
