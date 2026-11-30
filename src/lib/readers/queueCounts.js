// src/lib/readers/queueCounts.js
// =============================================================================
// What is waiting, for the menu's badges and the spines of folded pages.
//
// The stats answer on main (adminStatsController.getPlatformStats, mounted
// before the legacy one) carries only the open trade disputes. Every other
// queue is counted by asking its own list for one row and reading the exact
// total, the same requests the operations pages make (shared by query key),
// so a badge costs nothing a page does not already ask.
//
// A count is ready, loading, failed, or refused (403: not this admin's to
// see). Only a ready count is ever shown as a number, so a failed request is
// never drawn as "nothing waiting".
// =============================================================================
import { useMemo } from 'react';
import { useStats } from '@/lib/useAdminData';
import {
  useEscrowStatusCounts, usePendingKycCount, usePendingWithdrawalCount, useKybWaiting,
} from './ops.hooks';

/** @typedef {{ state: 'ready'|'loading'|'failed'|'refused', figure?: number, more?: boolean }} QueueCount */

/** Escrow disputes still waiting for a ruling. */
const OPEN_ESCROW = ['PENDING', 'ASSIGNED', 'UNDER_REVIEW'];

/**
 * @param {{ failed?: boolean, error?: any }} q
 * @param {() => {figure: number, more?: boolean} | null} ready
 * @returns {QueueCount}
 */
export function countOf(q, ready) {
  if (q.failed) {
    const status = q.error?.statusCode ?? q.error?.status;
    return { state: status === 403 ? 'refused' : 'failed' };
  }
  const value = ready();
  if (value) return { state: 'ready', ...value };
  return { state: 'loading' };
}

/**
 * @returns {Record<'disputes'|'escrow_disputes'|'kyc'|'withdrawals'|'biz_kyb', QueueCount>}
 */
export function useQueueCounts() {
  const statsQuery = useStats();
  const escrow = useEscrowStatusCounts();
  const kyc = usePendingKycCount();
  const withdrawals = usePendingWithdrawalCount();
  const kyb = useKybWaiting();

  const disputes = statsQuery.data?.activeDisputes;
  const disputesKnown = typeof disputes === 'number' && Number.isFinite(disputes);
  // An answer without the figure is a failure, not a wait.
  const stats = {
    failed: statsQuery.isError || (statsQuery.data !== undefined && !disputesKnown),
    error: statsQuery.error,
  };

  return useMemo(() => ({
    disputes: countOf(stats, () => (disputesKnown ? { figure: disputes } : null)),
    escrow_disputes: countOf(escrow, () => (escrow.value
      ? { figure: OPEN_ESCROW.reduce((sum, s) => sum + (escrow.value[s] ?? 0), 0) }
      : null)),
    kyc: countOf(kyc, () => (typeof kyc.value === 'number' ? { figure: kyc.value } : null)),
    withdrawals: countOf(withdrawals, () => (typeof withdrawals.value === 'number' ? { figure: withdrawals.value } : null)),
    biz_kyb: countOf(kyb, () => (kyb.value ? { figure: kyb.value.count, more: kyb.value.more } : null)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [disputes, disputesKnown, stats.failed, statsQuery.error, escrow.value, escrow.failed, kyc.value, kyc.failed,
    withdrawals.value, withdrawals.failed, kyb.value, kyb.failed]);
}

/**
 * The menu's badge for a count: a number, "50+" when the server says there
 * are more than it sent, or nothing when the count is not known.
 * @param {QueueCount | undefined} c
 * @returns {number | string | undefined}
 */
export function badgeFor(c) {
  if (!c || c.state !== 'ready' || !c.figure) return undefined;
  return c.more ? `${c.figure}+` : c.figure;
}
