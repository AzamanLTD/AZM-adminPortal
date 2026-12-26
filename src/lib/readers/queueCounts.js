// src/lib/readers/queueCounts.js
// =============================================================================
// What is waiting, for the menu's badges and the spines of folded pages.
//
// Each queue is counted by asking its own list for one row and reading the
// exact total, with the right that list needs: open trade disputes from the
// disputes list (disputes.view), not the platform stats (which need
// reports.view, a right the admins who work disputes may not hold).
//
// A count is ready, loading, failed, or refused (403: not this admin's to
// see). Only a ready count is ever shown as a number, so a failed request is
// never drawn as "nothing waiting".
// =============================================================================
import { useMemo } from 'react';
import {
  useEscrowStatusCounts, usePendingKycCount, usePendingWithdrawalCount, useKybWaiting, useOpenDisputeCount,
} from './ops.hooks';
import { useAttention } from './systemView.hooks';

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
 * One badge from the server's answer about every queue: these queues together,
 * known only when each of them was counted.
 * @param {{ data?: import('./systemView.hooks').Attention, isError?: boolean, error?: any }} q
 * @param {...string} keys
 * @returns {QueueCount}
 */
export function waitingIn(q, ...keys) {
  if (!q.data) return countOf({ failed: q.isError, error: q.error }, () => null);
  const items = keys.map((k) => q.data?.find((i) => i.key === k));
  if (items.some((i) => i && !i.allowed)) return { state: 'refused' };
  if (items.some((i) => !i || i.count === null)) return { state: 'failed' };
  return { state: 'ready', figure: items.reduce((sum, i) => sum + (i?.count ?? 0), 0) };
}

/**
 * @returns {Record<'disputes'|'escrow_disputes'|'kyc'|'withdrawals'|'biz_kyb'|'reports'|'deletions'|'paid_direct', QueueCount>}
 */
export function useQueueCounts() {
  const disputes = useOpenDisputeCount();
  const escrow = useEscrowStatusCounts();
  const kyc = usePendingKycCount();
  const withdrawals = usePendingWithdrawalCount();
  const kyb = useKybWaiting();
  const attention = useAttention();

  return useMemo(() => ({
    disputes: countOf(disputes, () => (typeof disputes.value === 'number' ? { figure: disputes.value } : null)),
    escrow_disputes: countOf(escrow, () => (escrow.value
      ? { figure: OPEN_ESCROW.reduce((sum, s) => sum + (escrow.value[s] ?? 0), 0) }
      : null)),
    kyc: countOf(kyc, () => (typeof kyc.value === 'number' ? { figure: kyc.value } : null)),
    withdrawals: countOf(withdrawals, () => (typeof withdrawals.value === 'number' ? { figure: withdrawals.value } : null)),
    biz_kyb: countOf(kyb, () => (kyb.value ? { figure: kyb.value.count, more: kyb.value.more } : null)),
    reports: waitingIn(attention, 'reports'),
    deletions: waitingIn(attention, 'deletions'),
    paid_direct: waitingIn(attention, 'shopSaysNotPaid', 'refundsOwed'),
  }), [disputes.value, disputes.failed, escrow.value, escrow.failed, kyc.value, kyc.failed,
    withdrawals.value, withdrawals.failed, kyb.value, kyb.failed, attention.data, attention.isError]);
}

/**
 * The query each menu badge reads (lib/readers/ops.hooks), by the menu's
 * count key. A page that changes a queue refreshes its badge with
 * refreshQueueBadges, so the menu does not keep counting what was decided.
 */
export const BADGE_QUERY_KEYS = Object.freeze({
  disputes: ['admin', 'disputes'],
  escrow_disputes: ['escrow-disputes'],
  kyc: ['ops', 'kyc'],
  withdrawals: ['admin', 'withdrawals'],
  biz_kyb: ['ops', 'kyb'],
});

/**
 * Refresh the counts behind these badges (the menu, the spines, the Command
 * Center and the Notifications feed read the same queries).
 * @param {{ invalidateQueries: (filters: { queryKey: readonly unknown[] }) => unknown }} qc
 * @param {...('disputes'|'escrow_disputes'|'kyc'|'withdrawals'|'biz_kyb')} which
 */
export function refreshQueueBadges(qc, ...which) {
  return Promise.all(which.map((k) => qc.invalidateQueries({ queryKey: BADGE_QUERY_KEYS[k] })));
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
