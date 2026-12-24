// Reads GET /api/admin/profit-breakdown into what the Revenue page and the
// Fee Engine show. The backend's `data`:
//   sourceBreakdown { SOURCE: { totalUsdc, count, grossUsdc, reversedUsdc, reversalCount } }
//     revenue sources only; totalUsdc is net of refunds, count is charges
//   dailyPnl [{ date, profit, volume|null, users|null, bySource }]
//     every UTC day of the period; the profits add up to totalProfit
//   totalProfit, totalTransactions
//   reversals { totalUsdc, count }
//   excluded { totalUsdc, count, items: [{ key, source, label, reason, totalUsdc, count }] }
//     rows that are not Azaman's money (cash-out principal, profit moved to
//     the fiat pool, the referrer's half of exit fees)
//   period { key, from, to }

import { usdcOn } from './cryptoScope';

export const PERIODS = /** @type {const} */ (['24h', '7d', '30d', '90d']);

/** @type {Record<string, number>} */
export const PERIOD_DAYS = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 };

/** @type {Record<string, string>} */
export const PERIOD_LABELS = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days' };

/** What each AdminProfitLog source is, in the owner's words. */
/** @type {Record<string, string>} */
export const SOURCE_LABELS = {
  EXIT_FEE: 'Cash-out to MoMo fee',
  P2P_MARGIN: 'P2P trade fee',
  GAS_FEE_REVENUE: 'Crypto withdrawal network charge',
  WITHDRAWAL_FEE: 'Withdrawal fee',
  SAVINGS_FEE: 'Savings and vault penalties',
  SWAP_FEE: 'Swap fee',
  SUSU_FEE: 'Susu fee',
  SMART_ESCROW_FEE: 'Escrow and booking fee',
  BUSINESS_INVOICE_FEE: 'Business invoice fee',
  EWA_FEE: 'Earned-wage access fee',
  ARBITRAGE_SPREAD: 'Arbitrage spread',
};

/** @param {string} source */
export function sourceLabel(source) {
  if (source === 'GAS_FEE_REVENUE' && !usdcOn()) return 'Withdrawal network charge';
  return SOURCE_LABELS[source] || source.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

/** @param {unknown} v */
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
/** @param {unknown} v */
const numOrNull = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * @typedef {{ source: string, label: string, totalUsdc: number, count: number, grossUsdc: number, reversedUsdc: number, reversalCount: number }} RevenueSource
 * @typedef {{ date: string, profitUsdc: number, volumeUsdc: number | null, users: number | null }} RevenueDay
 * @typedef {{ key: string, source: string, label: string, reason: string, totalUsdc: number, count: number }} ExcludedItem
 * @typedef {{
 *   periodKey: string, periodDays: number, from: string | null, to: string | null,
 *   totalUsdc: number, transactions: number, avgDailyUsdc: number,
 *   sources: RevenueSource[], daily: RevenueDay[],
 *   reversals: { totalUsdc: number, count: number },
 *   excluded: { totalUsdc: number, count: number, items: ExcludedItem[] },
 * }} RevenueBreakdown
 */

/**
 * @param {any} data the response's `data` (or the whole response)
 * @param {string} [fallbackPeriod]
 * @returns {RevenueBreakdown}
 */
export function readRevenueBreakdown(data, fallbackPeriod = '30d') {
  const d = data && typeof data === 'object' && data.data && typeof data.data === 'object' ? data.data : (data || {});
  const periodKey = typeof d.period?.key === 'string' && PERIOD_DAYS[d.period.key] ? d.period.key : fallbackPeriod;
  const periodDays = PERIOD_DAYS[periodKey] || 30;
  const totalUsdc = num(d.totalProfit);

  const sources = Object.entries(d.sourceBreakdown || {})
    .map(([source, s]) => {
      const total = num(/** @type {any} */ (s)?.totalUsdc);
      return {
        source,
        label: sourceLabel(source),
        totalUsdc: total,
        count: num(/** @type {any} */ (s)?.count),
        grossUsdc: /** @type {any} */ (s)?.grossUsdc == null ? total : num(/** @type {any} */ (s).grossUsdc),
        reversedUsdc: num(/** @type {any} */ (s)?.reversedUsdc),
        reversalCount: num(/** @type {any} */ (s)?.reversalCount),
      };
    })
    .sort((a, b) => b.totalUsdc - a.totalUsdc || a.source.localeCompare(b.source));

  const daily = (Array.isArray(d.dailyPnl) ? d.dailyPnl : []).map((/** @type {any} */ day) => ({
    date: String(day?.date ?? '').slice(0, 10),
    profitUsdc: num(day?.profit),
    volumeUsdc: numOrNull(day?.volume),
    users: numOrNull(day?.users),
  }));

  const items = (Array.isArray(d.excluded?.items) ? d.excluded.items : []).map((/** @type {any} */ it) => ({
    key: String(it?.key ?? ''),
    source: String(it?.source ?? ''),
    label: String(it?.label ?? it?.key ?? ''),
    reason: String(it?.reason ?? ''),
    totalUsdc: num(it?.totalUsdc),
    count: num(it?.count),
  }));

  return {
    periodKey,
    periodDays,
    from: typeof d.period?.from === 'string' ? d.period.from : null,
    to: typeof d.period?.to === 'string' ? d.period.to : null,
    totalUsdc,
    transactions: num(d.totalTransactions),
    avgDailyUsdc: totalUsdc / periodDays,
    sources,
    daily,
    reversals: { totalUsdc: num(d.reversals?.totalUsdc), count: num(d.reversals?.count) },
    excluded: { totalUsdc: num(d.excluded?.totalUsdc), count: num(d.excluded?.count), items },
  };
}
