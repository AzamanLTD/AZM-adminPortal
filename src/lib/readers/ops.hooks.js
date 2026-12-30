// src/lib/readers/ops.hooks.js
// =============================================================================
// The requests the operations pages make, each read by src/lib/readers/ops.js.
// A reader that does not recognise the answer makes the query FAIL (a
// ShapeError), so a page shows a failure, never zeros or an empty list.
//
// Query keys sit under the prefixes the realtime layer already invalidates
// (hooks/useAdminRealtime.js: ['admin','disputes'], ['escrow-disputes'],
// ['admin','withdrawals'], ['admin','audit-log'], ...), so socket events
// refresh these pages too. Keys under ['ops', ...] are this area's own.
// =============================================================================
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { admin, opsReads } from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import { usePaneActive } from '@/lib/paneActive';
import * as R from './ops';
import { readManualReviewQueue } from './manualReview';

export class ShapeError extends Error {
  /** @param {string} what */
  constructor(what) {
    super(`The server answered ${what} in a shape this page does not recognise.`);
    this.shape = true;
  }
}

/**
 * @template T
 * @param {() => Promise<any>} fetcher
 * @param {(body: any) => T | null} reader
 * @param {string} what
 * @returns {Promise<T>}
 */
async function read(fetcher, reader, what) {
  const value = reader(await fetcher());
  if (value === null || value === undefined) throw new ShapeError(what);
  return value;
}
export { read as readAs };

/**
 * Keep the rows already shown while the next page of the SAME list loads
 * (the page number is read from the rows, so it stays true). A list asked
 * with other terms (another status, another log, other filters) shows that
 * it is loading instead: its old rows never stand under the new heading.
 * @param {readonly unknown[]} key      the query key now asked for
 * @param {number} pageAt               where the page number sits in the key
 * @returns {(prev: any, prevQuery: any) => any}
 */
export function keepWhilePaging(key, pageAt) {
  const terms = (/** @type {readonly unknown[]} */ k) => JSON.stringify(k.filter((_, i) => i !== pageAt));
  return (prev, prevQuery) => {
    const before = prevQuery && Array.isArray(prevQuery.queryKey) ? prevQuery.queryKey : null;
    return before && terms(before) === terms(key) ? prev : undefined;
  };
}

/**
 * A query as the page uses it: the read value, and whether it is loading or
 * failed. For a shared hook whose data is not yet read, pass the reader.
 * `loading` is true for as long as there is no answer, offline included.
 * @param {import('@tanstack/react-query').UseQueryResult<any, any>} query
 * @param {(data: any) => any} [reader]
 */
export function useRead(query, reader) {
  const raw = query.data;
  const value = useMemo(() => (raw === undefined ? undefined : reader ? reader(raw) : raw), [raw, reader]);
  const shapeFailed = raw !== undefined && value === null;
  return {
    value: shapeFailed ? undefined : value,
    // Pending, not "loading": a query waiting for the network (offline,
    // paused) has no answer yet either, and must not read as an empty list.
    loading: query.isPending && !query.isError,
    fetching: query.isFetching,
    failed: query.isError || shapeFailed,
    error: query.error || (shapeFailed ? new ShapeError('') : null),
    refetch: query.refetch,
  };
}

// ── Service performance ──────────────────────────────────────────────────────

/**
 * GET /api/admin/system-health/traces. Never asked by itself (no load on
 * mount, focus, poll or socket event): only load() asks, once per press.
 */
export const serviceTracesQuery = {
  queryKey: ['ops', 'service-traces'],
  queryFn: () => read(admin.serviceTraces, R.readServiceTraces, 'the service performance sample'),
  enabled: false,
  retry: false,
};

export function useServiceTraces() {
  const query = useQuery(serviceTracesQuery);
  return {
    value: query.data,
    fetching: query.isFetching,
    failed: query.isError,
    /** @type {any} */
    error: query.error,
    fetchedAt: query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toISOString() : null,
    load: query.refetch,
  };
}

/** How often the operations figures are asked for while the page is in view. */
export const OPERATIONS_POLL_MS = 20_000;

/**
 * GET /api/admin/system-health/operations, every 20 seconds. The query client
 * holds the interval while the browser tab is hidden and asks again when it
 * is shown. No retry of its own: the next turn is the retry. A refusal stops
 * the polling, because asking again cannot change it.
 *
 * `seenAt` is when this browser first got this measurement (its generatedAt),
 * so an old answer sent again does not look new, and the age does not depend
 * on the server's clock matching this one.
 */
export const serviceOperationsQuery = {
  queryKey: ['ops', 'service-operations'],
  queryFn: async (/** @type {any} */ { client, queryKey }) => {
    const value = await read(admin.serviceOperations, R.readServiceOperations, 'the live operations figures');
    const before = client.getQueryData(queryKey);
    return { ...value, seenAt: before?.generatedAt === value.generatedAt ? before.seenAt : Date.now() };
  },
  staleTime: 0,
  retry: false,
  refetchInterval: (/** @type {any} */ query) => (query.state.error?.statusCode === 403 ? false : OPERATIONS_POLL_MS),
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
};

/** @param {{ paused?: boolean }} [options] paused by the admin; a folded page pauses too */
export function useServiceOperations({ paused = false } = {}) {
  const active = usePaneActive();
  const query = useQuery({ ...serviceOperationsQuery, enabled: active && !paused });
  return {
    value: query.data,
    // A query that failed with nothing to show goes back to "pending" on every
    // new try; it stays failed here until an answer arrives.
    failed: query.isError || (query.data === undefined && query.errorUpdateCount > 0),
    /** @type {any} */
    error: query.error,
    fetching: query.isFetching,
    offline: query.fetchStatus === 'paused',
    refetch: query.refetch,
  };
}

// ── Trades ───────────────────────────────────────────────────────────────────

/** GET /api/admin/disputes?page=1&limit=100 — the newest 100, with the total. */
export function useDisputeQueue() {
  return useRead(useQuery({
    queryKey: ['admin', 'disputes', 'queue'],
    queryFn: () => read(() => opsReads.disputes({ page: 1, limit: 100 }), R.readDisputeQueue, 'the dispute queue'),
    refetchInterval: 20_000,
  }));
}

/** GET /api/admin/trades/live?page=1&limit=100 — every trade not completed or cancelled. */
export function useLiveTrades() {
  return useRead(useQuery({
    queryKey: ['admin', 'live-trades', 'queue'],
    queryFn: () => read(() => opsReads.liveTrades({ page: 1, limit: 100 }), R.readLiveTrades, 'the live trades'),
    refetchInterval: 15_000,
  }));
}

// ── Escrow disputes ──────────────────────────────────────────────────────────

/** GET /api/admin/escrow-disputes?status=&page=&limit= */
export function useEscrowDisputeList(status, page = 1, limit = 50) {
  const queryKey = ['escrow-disputes', 'list', status || 'all', page, limit];
  return useRead(useQuery({
    queryKey,
    queryFn: () => read(() => opsReads.escrowDisputes({ status, page, limit }), R.readEscrowDisputes, 'the escrow dispute queue'),
    refetchInterval: 30_000,
    placeholderData: keepWhilePaging(queryKey, 3),
  }));
}

/** One exact total per dispute status (four `limit=1` pages). All or nothing. */
export function useEscrowStatusCounts() {
  return useRead(useQuery({
    queryKey: ['escrow-disputes', 'counts'],
    queryFn: async () => {
      const totals = await Promise.all(R.ESCROW_DISPUTE_STATUSES.map((status) => read(
        () => opsReads.escrowDisputes({ status, page: 1, limit: 1 }), R.readTotal, `the ${status} escrow disputes count`,
      )));
      return Object.fromEntries(R.ESCROW_DISPUTE_STATUSES.map((s, i) => [s, totals[i]]));
    },
    refetchInterval: 30_000,
  }));
}

// ── Queue counts for the Command Center ──────────────────────────────────────

/** GET /api/admin/disputes?page=1&limit=1 (disputes.view): the exact number of trades in dispute. */
export function useOpenDisputeCount() {
  return useRead(useQuery({
    queryKey: ['admin', 'disputes', 'count'],
    queryFn: () => read(() => opsReads.disputes({ page: 1, limit: 1 }), R.readTotal, 'the dispute count'),
    refetchInterval: 30_000,
  }));
}

export function usePendingWithdrawalCount() {
  return useRead(useQuery({
    queryKey: ['admin', 'withdrawals', 'ops-count'],
    queryFn: () => read(() => opsReads.pendingWithdrawals({ page: 1, limit: 1 }), R.readTotal, 'the withdrawal count'),
    refetchInterval: 30_000,
  }));
}

export function useNeedsReviewCount() {
  return useRead(useQuery({
    queryKey: ['admin', 'payouts', 'needs-review', 'ops-count'],
    queryFn: () => read(() => opsReads.needsReview({ page: 1, limit: 1 }), R.readTotal, 'the manual-review count'),
    refetchInterval: 30_000,
  }));
}

export function usePendingKycCount() {
  return useRead(useQuery({
    queryKey: ['ops', 'kyc', 'count'],
    queryFn: () => read(() => opsReads.pendingKyc({ page: 1, limit: 1 }), R.readTotal, 'the identity-check count'),
    refetchInterval: 60_000,
  }));
}

export function useKybWaiting() {
  return useRead(useQuery({
    queryKey: ['ops', 'kyb', 'waiting'],
    queryFn: () => read(() => opsReads.businessKyb({ status: 'PENDING', limit: 50 }), R.readKybWaiting, 'the business verification queue'),
    refetchInterval: 60_000,
  }));
}

// ── Notification sources ─────────────────────────────────────────────────────

export function useWithdrawalFeed() {
  return useRead(useQuery({
    queryKey: ['admin', 'withdrawals', 'ops-feed'],
    queryFn: () => read(() => opsReads.pendingWithdrawals({ page: 1, limit: 100 }), R.readPendingWithdrawals, 'the withdrawal queue'),
    refetchInterval: 30_000,
  }));
}

export function useNeedsReviewFeed() {
  return useRead(useQuery({
    queryKey: ['admin', 'payouts', 'needs-review', 'ops-feed'],
    queryFn: () => read(() => opsReads.needsReview({ page: 1, limit: 100 }), R.readNeedsReview, 'the manual-review queue'),
    refetchInterval: 30_000,
  }));
}

/**
 * The payouts parked in NEEDS_MANUAL_REVIEW, read with their parking evidence
 * (readers/manualReview). Under ['admin', 'payouts', 'needs-review'], so a
 * resolve refreshes the feed and the count with it.
 */
export function useManualReviewQueue() {
  return useRead(useQuery({
    queryKey: ['admin', 'payouts', 'needs-review', 'queue'],
    queryFn: () => read(() => opsReads.needsReview({ page: 1, limit: 100 }), readManualReviewQueue, 'the manual-review queue'),
    refetchInterval: 30_000,
  }));
}

export function useResolutionFeed() {
  return useRead(useQuery({
    queryKey: ['admin', 'dispute-resolutions', 'ops-feed'],
    queryFn: () => read(() => opsReads.disputeResolutions({ limit: 20 }), R.readResolutions, 'the recent rulings'),
    refetchInterval: 60_000,
  }));
}

export function useSusuAlertFeed() {
  return useRead(useQuery({
    queryKey: ['ops', 'susu-alerts'],
    queryFn: async () => {
      const [open, seen] = await Promise.all([
        read(() => opsReads.warRoomAlerts({ acknowledged: 'false', take: 50 }), R.readWarRoomAlerts, 'the Susu incidents'),
        read(() => opsReads.warRoomAlerts({ acknowledged: 'true', take: 50 }), R.readWarRoomAlerts, 'the Susu incidents'),
      ]);
      return { items: [...open.items, ...seen.items], total: null };
    },
    refetchInterval: 20_000,
  }));
}

export function useKycFeed() {
  return useRead(useQuery({
    queryKey: ['ops', 'kyc', 'feed'],
    queryFn: () => read(() => opsReads.pendingKyc({ page: 1, limit: 100 }), R.readPendingKyc, 'the identity checks'),
    refetchInterval: 60_000,
  }));
}

export function useVendorFeed() {
  return useRead(useQuery({
    queryKey: ['ops', 'vendor-applications'],
    enabled: usdcOn(),
    queryFn: () => read(() => opsReads.vendorApplications({ status: 'PENDING', page: 1, limit: 50 }), R.readVendorApplications, 'the vendor applications'),
    refetchInterval: 60_000,
  }));
}

export function useResidencyFeed() {
  return useRead(useQuery({
    queryKey: ['ops', 'residency'],
    queryFn: () => read(() => opsReads.residencyQueue(), R.readResidencyQueue, 'the residency queue'),
    refetchInterval: 60_000,
  }));
}

// ── Audit log ────────────────────────────────────────────────────────────────

/**
 * @param {'search'|'general'|'settings'} kind   both logs as one, or one of them
 * @param {number} page
 * @param {Record<string, string>} filters   for a search the server's own names: q, from, to, by, about
 */
export function useAuditPage(kind, page, filters) {
  const queryKey = ['admin', 'audit-log', 'ops', kind, page, filters];
  return useRead(useQuery({
    queryKey,
    queryFn: () => (kind === 'search' ? read(() => opsReads.auditSearch({ page: page - 1, ...filters }), R.readAuditSearch, 'the audit log') : kind === 'general'
      ? read(() => opsReads.generalAuditLog({ page, limit: 50, action: filters.action, targetType: filters.targetType, actorId: filters.actor }), R.readGeneralAudit, 'the audit log')
      : read(() => opsReads.settingsAuditLog({ page, limit: 50, action: filters.action, targetType: filters.targetType, adminId: filters.actor }), R.readSettingsAudit, 'the settings log')),
    placeholderData: keepWhilePaging(queryKey, 4),
  }));
}
