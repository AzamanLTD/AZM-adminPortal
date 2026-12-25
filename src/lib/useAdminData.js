/**
 * The admin data hooks still shared between pages. Each area's own reads
 * live in src/lib/readers/<area>.
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api, { paidDirect } from './api';
import { readAs } from './readers/ops.hooks';
import { periodDays, readPaidTotals } from './readers/paidDirect';
import { fetchPendingWithdrawalQueue } from './withdrawalQueue';

/** What businesses confirmed today as received straight from their customers. */
export function usePaidToday() {
  return useQuery({
    queryKey: ['admin', 'paid-direct', 'today'],
    queryFn: () => readAs(() => paidDirect.totals(periodDays(1)), readPaidTotals, 'the confirmed payments'),
    refetchInterval: 60000,
  });
}

export function useStats() {
  return useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: async () => {
      const data = await api.admin.stats();
      return data.stats || data;
    },
    refetchInterval: 30000,
  });
}

export function useDineInOverview() {
  return useQuery({
    queryKey: ['admin', 'dine-in', 'overview'],
    queryFn: async () => {
      const data = await api.admin.dineInOverview();
      return data.overview || data;
    },
    refetchInterval: 30000,
  });
}

export function useSystemHealth() {
  return useQuery({
    queryKey: ['admin', 'health'],
    queryFn: async () => {
      const data = await api.admin.systemHealth();
      return data.data || data;
    },
    refetchInterval: 15000,
  });
}

export function useProfitBreakdown(period = '30d') {
  return useQuery({
    queryKey: ['admin', 'profit', period],
    queryFn: async () => {
      const data = await api.admin.profitBreakdown(period);
      return data.data || data;
    },
    staleTime: 15_000,
  });
}

export function useWithdrawals() {
  return useQuery({
    queryKey: ['admin', 'withdrawals'],
    queryFn: async () => {
      // The backend cursor-paginates this endpoint (default limit 100). Drain
      // the queue so the operator sees the whole review backlog, not the first
      // page wearing a "complete" costume.
      const { rows, frozen, counts, pagination, truncated } = await fetchPendingWithdrawalQueue();
      return Object.assign(
        rows.map((withdrawal) => ({
          ...withdrawal,
          requestedAt: withdrawal.createdAt,
          method: withdrawal.payoutMethod,
          wallet: withdrawal.destination,
        })),
        { frozen, counts, pagination, truncated },
      );
    },
    refetchInterval: 30000,
  });
}

export function useResolveSusu() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: /** @param {{ id: string | number, action: string, notes?: string, alertId?: string | number }} data */ ({ id, action, notes, alertId }) => api.susuAdmin.resolve(id, action, notes, alertId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'susu'] });
      qc.invalidateQueries({ queryKey: ['admin', 'susu-incidents'] });
    },
  });
}

export function useAcknowledgeIncident() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: /** @param {string | number} id */ (id) => api.susuIncidents.acknowledge(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'susu-incidents'] }),
  });
}
