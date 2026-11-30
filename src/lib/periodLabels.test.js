import { describe, expect, it } from 'vitest';
import { queryClientInstance } from './query-client';
import { revenueForPeriod } from './readers/finance';
import { profitForPeriod } from './readers/ops';
import { keepWhilePaging } from './readers/ops.hooks';

const breakdown = (key, total) => ({
  sourceBreakdown: { EXIT_FEE: { totalUsdc: total, count: 2 } },
  dailyPnl: [{ date: '2026-11-30', profit: total }],
  totalProfit: total, totalTransactions: 2, period: { key },
});

describe('a figure is never shown under a period it does not belong to', () => {
  it('no query keeps the last answer by default while new terms load', () => {
    expect(queryClientInstance.getDefaultOptions().queries?.placeholderData).toBeUndefined();
  });

  it('Revenue: another period\'s answer kept on screen reads as loading', () => {
    // Switched from 30 days to 7: the 30-day answer is still on the query.
    expect(revenueForPeriod({ data: breakdown('30d', 900), isPlaceholderData: true, isFetching: true }, '7d'))
      .toEqual({ revenue: null, loading: true });
    expect(revenueForPeriod({ data: breakdown('30d', 900), isFetching: true }, '7d')).toEqual({ revenue: null, loading: true });
    expect(revenueForPeriod({ data: undefined, isFetching: false }, '7d')).toEqual({ revenue: null, loading: true });
    const ok = revenueForPeriod({ data: breakdown('7d', 70) }, '7d');
    expect(ok.loading).toBe(false);
    expect(ok.revenue?.totalUsdc).toBe(70);
    expect(revenueForPeriod({ data: breakdown('7d', 70), isError: true }, '7d')).toEqual({ revenue: null, loading: false });
  });

  it('Command Center: the revenue tile waits for its own period', () => {
    expect(profitForPeriod({ value: { period: '30d', totalProfit: 900 }, fetching: true }, '24h')).toEqual({ value: null, loading: true, failed: false });
    expect(profitForPeriod({ value: { period: '30d', totalProfit: 900 }, fetching: false }, '24h')).toEqual({ value: null, loading: false, failed: true });
    expect(profitForPeriod({ value: undefined }, '24h')).toEqual({ value: null, loading: true, failed: false });
    expect(profitForPeriod({ value: { period: '24h', totalProfit: 5 } }, '24h').value).toEqual({ period: '24h', totalProfit: 5 });
  });

  it('a list keeps its rows only while paging with the same terms', () => {
    const keep = keepWhilePaging(['escrow-disputes', 'list', 'PENDING', 2, 25], 3);
    expect(keep(['rows'], { queryKey: ['escrow-disputes', 'list', 'PENDING', 1, 25] })).toEqual(['rows']);
    expect(keep(['rows'], { queryKey: ['escrow-disputes', 'list', 'RESOLVED', 1, 25] })).toBeUndefined();
    expect(keep(['rows'], undefined)).toBeUndefined();
  });
});
