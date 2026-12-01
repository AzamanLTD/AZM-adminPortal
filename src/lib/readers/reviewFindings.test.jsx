// Findings of the review of the desk branch, each held to its fix.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient } from '@tanstack/react-query';
import {
  CEDI_TIER_WORDS, approvalTier, batchSelectable, poolsTotalHint, readSystemHealth,
} from './finance';
import { dineInTotal, readDineIn, readHealth } from './ops';
import { useRead } from './ops.hooks';
import { BADGE_QUERY_KEYS, refreshQueueBadges } from './queueCounts';

describe('cedi payouts and their approvals', () => {
  it('a cedi payout\'s tier is not known in advance, and the words say the server sizes it', () => {
    expect(approvalTier({ value: 0, currency: 'GHS' })).toBeNull();
    expect(approvalTier({ value: 150_000, currency: 'GHS' })).toBeNull();
    expect(CEDI_TIER_WORDS).toMatch(/fresh rate/);
    expect(CEDI_TIER_WORDS).toMatch(/strictest tier/);
    expect(CEDI_TIER_WORDS).not.toMatch(/no extra approval/);
  });
  it('"Select the clear ones" never picks a payout the server will refuse', () => {
    const clear = { level: 'clear' };
    expect(batchSelectable({ review: clear, tier: approvalTier({ value: 250, currency: 'USDC' }) })).toBe(true);
    expect(batchSelectable({ review: clear, tier: approvalTier({ value: 1500, currency: 'GHS' }) })).toBe(false);
    expect(batchSelectable({ review: clear, tier: approvalTier({ value: 12_000, currency: 'USDC' }) })).toBe(false);
    expect(batchSelectable({ review: { level: 'some' }, tier: approvalTier({ value: 10, currency: 'USDC' }) })).toBe(false);
  });
});

describe('the Pool Monitor\'s total', () => {
  const body = (fiatPool, excluded) => ({ data: { pools: { masterCrypto: 1, hotWallet: 2, profitFees: 3, fiatPool, fiatPoolUnit: 'USDC', totalSystemValue: 6, totalSystemValueUnit: 'USDC', fiatPoolExcludedFromUsdcTotal: excluded } } });
  it('never claims all four pools when the fiat pool is not known', () => {
    expect(poolsTotalHint(/** @type {any} */ (readSystemHealth(body(null, false))))).toMatch(/fiat pool is not known/);
    expect(poolsTotalHint(/** @type {any} */ (readSystemHealth(body(10, false))))).toBe('All four pools, USDC');
    expect(poolsTotalHint(/** @type {any} */ (readSystemHealth(body(10, true))))).toMatch(/not added in/);
  });
});

describe('the Command Center', () => {
  it('reads the retail rate, not the old admin fallback, and 0 as not set', () => {
    const h = readHealth({ data: { pools: {}, engine: {}, oracle: { liveUsdToGhs: 12, liveRetailRate: 15.6 } } });
    expect(h?.rate.retailGhsPerUsdc).toBe(15.6);
    expect(readHealth({ data: { pools: {}, engine: {}, oracle: { liveUsdToGhs: 12, liveRetailRate: 0 } } })?.rate.retailGhsPerUsdc).toBeNull();
  });
  it('a cedi dine-in tab is never $0.00', () => {
    expect(dineInTotal({ currency: 'GHS', grandTotalGhs: 85, grandTotalUsdc: 0 })).toEqual({ amount: 85, currency: 'GHS', note: null });
    // The route at main sends no currency: a 0 USDC total may be a cedi tab.
    expect(dineInTotal({ grandTotalUsdc: 0 })).toEqual({ amount: null, currency: null, note: 'Not known: may be a cedi tab' });
    expect(dineInTotal({ grandTotalUsdc: 11.5 })).toEqual({ amount: 11.5, currency: 'USDC', note: null });
    expect(dineInTotal({ currency: null, grandTotalUsdc: 0 })).toEqual({ amount: 0, currency: 'USDC', note: null });
    const d = readDineIn({ overview: { tabsByStatus: {}, recentTabs: [{ id: 't', grandTotalUsdc: 0 }] } });
    expect(d?.recent[0].total.amount).toBeNull();
  });
});

describe('offline, a page is loading, never "Nothing is waiting"', () => {
  /** @param {{ query: any }} props */
  function Probe({ query }) {
    const r = useRead(query);
    return <span>{`${r.loading}|${r.failed}|${r.value === undefined}`}</span>;
  }
  it('a query paused with no answer reads as loading', () => {
    // react-query v5 while offline: pending, paused, not "loading".
    const paused = { data: undefined, isPending: true, isLoading: false, isError: false, isFetching: false, error: null, refetch: () => {} };
    expect(renderToStaticMarkup(<Probe query={paused} />)).toContain('true|false|true');
    const failed = { data: undefined, isPending: false, isLoading: false, isError: true, isFetching: false, error: new Error('x'), refetch: () => {} };
    expect(renderToStaticMarkup(<Probe query={failed} />)).toContain('false|true|true');
  });
});

describe('the menu badges after a decision', () => {
  it('a KYC or KYB decision refreshes the badge\'s own count', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['ops', 'kyc', 'count'], 3);
    qc.setQueryData(['ops', 'kyb', 'waiting'], { count: 2, more: false });
    qc.setQueryData(['admin', 'withdrawals', 'ops-count'], 5);
    const spy = vi.spyOn(qc, 'invalidateQueries');
    await refreshQueueBadges(qc, 'kyc', 'biz_kyb');
    expect(spy).toHaveBeenCalledWith({ queryKey: BADGE_QUERY_KEYS.kyc });
    expect(qc.getQueryState(['ops', 'kyc', 'count'])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(['ops', 'kyb', 'waiting'])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(['admin', 'withdrawals', 'ops-count'])?.isInvalidated).toBe(false);
  });
});
