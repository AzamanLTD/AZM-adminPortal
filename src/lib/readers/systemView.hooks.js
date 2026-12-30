// src/lib/readers/systemView.hooks.js
// The System page's two requests. Each asks the new route first; a server
// without it (404) is read through the routes it does have, so the page works
// before and after the server is updated.
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { z } from 'zod';
import { admin, opsReads, paymentHealth, reconciliation } from '@/lib/api';
import { usePaneActive } from '@/lib/paneActive';
import { ShapeError } from './ops.hooks';
import * as R from './ops';
import { fromOlderServer, readAttention, readSystemOverview } from './systemView';

export const OVERVIEW_POLL_MS = 15_000;
export const ATTENTION_POLL_MS = 30_000;

/** @param {Promise<any>} work */
const orNull = (work) => work.then((value) => value, () => null);

/** Asks only what the older health answer says the server has. */
export async function fetchOverview(api = { admin, paymentHealth }) {
  try {
    const value = readSystemOverview(await api.admin.systemOverview());
    if (!value) throw new ShapeError('the system overview');
    return value;
  } catch (/** @type {any} */ error) {
    if (error?.statusCode !== 404) throw error;
  }
  const health = await api.admin.systemHealth();
  const [live, payouts] = await Promise.all([
    R.readHealth(health)?.operationsAvailable ? orNull(api.admin.serviceOperations()) : null,
    orNull(api.paymentHealth.get()),
  ]);
  const value = fromOlderServer({ health, operations: live ? R.readServiceOperations(live) : null, payouts });
  if (!value) throw new ShapeError('the system health');
  return value;
}

/** Each queue the older routes can count: its list, asked for one row, with the exact total. */
const OLDER_QUEUES = [
  { key: 'withdrawals', label: 'Withdrawals waiting for approval', needs: 'withdrawals.review', ask: (r) => r.pendingWithdrawals({ page: 1, limit: 1 }), read: R.readTotal },
  { key: 'payoutReview', label: 'Payouts stopped for a check by hand', needs: 'withdrawals.review', ask: (r) => r.needsReview({ page: 1, limit: 1 }), read: R.readTotal },
  {
    key: 'reconciliation', label: 'Money records that do not match', needs: 'reconciliation.view', ask: (_r, money) => money.summary(),
    read: (body) => (typeof body?.summary?.openExceptions === 'number'
      ? { count: body.summary.openExceptions, stuckDeposits: body.summary.stuckPendingDeposits ?? null, oldestAt: body.summary.oldestOpenCaseAt ?? null } : null),
  },
  { key: 'tradeDisputes', label: 'Trades in dispute', needs: 'disputes.view', ask: (r) => r.disputes({ page: 1, limit: 1 }), read: R.readTotal },
  {
    key: 'escrowDisputes', label: 'Order and booking disputes', needs: 'disputes.view',
    ask: (r) => Promise.all(['PENDING', 'ASSIGNED', 'UNDER_REVIEW'].map((status) => r.escrowDisputes({ status, page: 1, limit: 1 }))),
    read: (bodies) => { const n = bodies.map(R.readTotal); return n.includes(null) ? null : n.reduce((a, b) => a + b, 0); },
  },
  { key: 'identity', label: 'Identity checks', needs: 'users.view', ask: (r) => r.pendingKyc({ page: 1, limit: 1 }), read: R.readTotal },
  { key: 'businesses', label: 'Businesses waiting to be verified', needs: 'users.view', ask: (r) => r.businessKyb({ status: 'PENDING', limit: 50 }), read: R.readKybWaiting },
];

/** @typedef {NonNullable<ReturnType<typeof readAttention>>} Attention */
/** @returns {Promise<Attention>} */
export async function fetchAttention(api = { admin, opsReads, reconciliation }) {
  try {
    const items = readAttention(await api.admin.systemAttention());
    if (!items) throw new ShapeError('the queues');
    return items;
  } catch (/** @type {any} */ error) {
    if (error?.statusCode !== 404) throw error;
  }
  return Promise.all(OLDER_QUEUES.map(async ({ key, label, needs, ask, read }) => {
    const line = { key, label, needs, allowed: true, available: true, count: null, more: false, oldestAt: null, stuck: null, stuckDeposits: null, reason: null };
    try {
      const got = read(await ask(api.opsReads, api.reconciliation));
      if (got === null) return { ...line, reason: 'The server answered without this figure.' };
      return { ...line, ...(typeof got === 'number' ? { count: got } : got) };
    } catch (/** @type {any} */ error) {
      return error?.statusCode === 403
        ? { ...line, allowed: false, reason: 'Your admin role does not include this.' }
        : { ...line, reason: 'This queue could not be counted.' };
    }
  }));
}

/** A refusal cannot change by asking again; anything else is tried on the next turn. @param {number} ms */
const every = (ms) => (/** @type {any} */ query) => (refused(query) ? false : ms);

/** @param {any} query */
function refused(query) {
  return [401, 403].includes(query.state.error?.statusCode);
}

const sampleKey = ['ops', 'recent-requests'];

/** Refresh only visible samples. Never start an address disclosure.
 * @param {import('@tanstack/react-query').QueryClient} client */
export function refreshRecentRequests(client) {
  return client.refetchQueries({
    queryKey: sampleKey, type: 'active', predicate: query => !refused(query),
  }, { cancelRefetch: false });
}
const live = /** @type {const} */ ({ retry: false, staleTime: 0, refetchIntervalInBackground: false, refetchOnWindowFocus: true });

// Keep only the list fields. Even if a server adds an address to an event,
// that value must never reach the shared query cache.
const count = z.number().int().nonnegative();
const requestSummary = z.object({
  since: z.iso.datetime(), until: z.iso.datetime(),
  counts: z.object({
    ok: count, slow: count, denied: count, server_error: count, interrupted: count,
    rate_limited: count, invalid_json: count, rejected: count,
  }),
}).refine(value => Date.parse(value.since) <= Date.parse(value.until));

const recent = z.object({
  success: z.literal(true),
  data: z.object({
    windowSeconds: z.number().int().positive(),
    summary: requestSummary.optional().catch(undefined),
    events: z.array(z.object({
      id: z.string().min(1), at: z.iso.datetime(), area: z.string().min(1), method: z.string().min(1),
      status: z.number().int().nullable(), durationMs: z.number().nonnegative().nullable(),
      signal: z.enum(['ok', 'slow', 'server_error', 'invalid_json', 'rejected', 'denied', 'rate_limited', 'interrupted']),
    })).max(80),
  }),
});

/** Each opening starts a fresh read. No previous sheet's late answer can populate it. */
export function useRecentRequests() {
  const opening = useId();
  return useQuery({
    queryKey: [...sampleKey, opening],
    queryFn: async ({ signal, client, queryKey }) => {
      try {
        const result = recent.safeParse(await admin.recentRequests());
        signal.throwIfAborted();
        if (!result.success) throw new ShapeError('recent requests');
        return result.data.data;
      } catch (error) {
        // A failed refresh normally keeps the previous rows in memory. Clear
        // this private sample as soon as access or connectivity is lost.
        if (!signal.aborted) client.setQueryData(queryKey, null);
        throw error;
      }
    },
    ...live, gcTime: 0, refetchInterval: every(OVERVIEW_POLL_MS),
  });
}

/** What is waiting in each queue: the System page, the To do list and the menu's badges read the same answer. */
export function useAttention() {
  const active = usePaneActive();
  return useQuery({ queryKey: ['ops', 'system-attention'], queryFn: () => fetchAttention(), ...live, enabled: active, refetchInterval: every(ATTENTION_POLL_MS) });
}

export function useSystemView() {
  const active = usePaneActive();
  const overview = useQuery({ queryKey: ['ops', 'system-overview'], queryFn: () => fetchOverview(), ...live, enabled: active, refetchInterval: every(OVERVIEW_POLL_MS) });
  const attention = useAttention();
  // A rate limit or sign-in refusal already proves that a server replied.
  // Do not make an extra readiness request or imply a database outage.
  const broken = overview.isError && ![401, 403, 429].includes(/** @type {any} */ (overview.error)?.statusCode);
  const reach = useQuery({ queryKey: ['ops', 'readiness'], queryFn: () => admin.readiness(), ...live, enabled: active && broken, refetchInterval: OVERVIEW_POLL_MS });
  return { overview, attention, reach: broken ? reach.data ?? null : null };
}
