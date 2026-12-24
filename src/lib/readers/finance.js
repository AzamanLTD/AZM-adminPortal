// src/lib/readers/finance.js
// =============================================================================
// What the money pages read from the server, in one place: Revenue,
// Withdrawals, Pool Monitor, Fee Lab, Fee Engine, Fee Profiles, Money Settings
// and Smart Escrow.
//
// Each reader names the route and the shape the backend sends (checked against
// backend main). A shape a reader does not recognise is answered with `null`:
// a failure to read, never a list of zeros. A 0 a page shows is a 0 the server
// sent.
//
// Money keeps its currency: a native-GHS payout is GH₵, a USDC amount is $,
// and the two are never added together.
// =============================================================================

import { readRevenueBreakdown } from '../revenueBreakdown';
import { mayOffer, rightsOf } from '../rights';
import { hidesCurrency, NOT_IN_CEDIS, usdcOn } from '../cryptoScope';

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/** A finite number from a number or a numeric string, else null. @param {unknown} v */
export const finite = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/** @param {unknown} v */
const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** @param {unknown} v */
const when = (v) => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? v : null);

/** A JSON column the server may send as an object or as its text. @param {unknown} v */
const jsonOf = (v) => {
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch { return undefined; }
  }
  return v;
};

// ── money ────────────────────────────────────────────────────────────────────

/**
 * @typedef {'USDC' | 'GHS'} Currency
 * @typedef {{ value: number, currency: Currency }} Money
 */

/**
 * GH₵ 1,250.00 for cedis, $12.50 for USDC (a fee under $1 keeps four places).
 * While USDC is out of the portal (lib/cryptoScope) a crypto amount reads
 * "Not in cedis"; where an admin decides on that money, use formatHeld.
 * @param {unknown} value @param {Currency | string | null | undefined} currency
 */
export function formatMoney(value, currency) {
  if (finite(value) != null && hidesCurrency(currency)) return NOT_IN_CEDIS;
  return formatHeld(value, currency);
}

/**
 * The amount in the currency it is really held in, for the record and the
 * confirmation that decide on that money. While USDC is out of the portal it
 * is written "12.50 USDC", never "$12.50".
 * @param {unknown} value @param {Currency | string | null | undefined} currency
 */
export function formatHeld(value, currency) {
  const n = finite(value);
  if (n == null) return '—';
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (currency === 'GHS') {
    return `${sign}GH₵ ${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (currency === 'USDC' && !usdcOn()) {
    return `${sign}${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })} USDC`;
  }
  if (currency === 'USDC' || currency === 'USD') {
    const digits = abs !== 0 && abs < 1 ? 4 : 2;
    return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
  }
  return `${sign}${abs.toLocaleString('en-US', { maximumFractionDigits: 8 })}${currency ? ` ${currency}` : ''}`;
}

/** A fraction (0.025) as a percent ("2.5%"). @param {unknown} fraction */
export function fractionPct(fraction) {
  const n = finite(fraction);
  if (n == null) return '—';
  return `${Number((n * 100).toFixed(4))}%`;
}

// ── admin rights ─────────────────────────────────────────────────────────────

/**
 * Whether to offer the signed-in admin an action guarded by a permission
 * (lib/rights): the server's list when it is known. While it is not known,
 * every money action here fails closed, and only an admin account is ever
 * offered anything.
 * @param {any} user @param {string} permission
 */
export function holdsRight(user, permission) {
  if (!user) return false;
  if (rightsOf(user).state !== 'known') {
    const role = String(user.role || '').toUpperCase();
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') return false;
  }
  return mayOffer(user, permission);
}

/**
 * A failed request as the page tells it: the status, the backend's code and
 * its own sentence.
 * @param {any} err
 * @returns {{ status: number | null, code: string | null, message: string }}
 */
export function refusalOf(err) {
  return {
    status: typeof err?.statusCode === 'number' ? err.statusCode : null,
    code: typeof err?.code === 'string' && err.code ? err.code : null,
    message: typeof err?.message === 'string' && err.message ? err.message : 'The request failed.',
  };
}

/** The server said no before doing anything (as opposed to an outcome it could not confirm). @param {any} err */
export const isRefusal = (err) => [400, 401, 403, 404, 409, 422].includes(err?.statusCode);

// ── Revenue: GET /api/admin/profit-breakdown?period=24h|7d|30d|90d ──────────
// { success, data: { sourceBreakdown: { SOURCE: { totalUsdc, count, grossUsdc,
//   reversedUsdc, reversalCount } }, dailyPnl: [{ date, profit, volume|null,
//   users|null, bySource }], totalProfit, totalTransactions,
//   reversals: { totalUsdc, count }, excluded: { totalUsdc, count, items },
//   period: { key, from, to }, pools } }   (all amounts USDC)
// useProfitBreakdown hands the inner `data`; both are read.

/**
 * @param {unknown} body
 * @param {string} [fallbackPeriod]
 * @returns {import('../revenueBreakdown').RevenueBreakdown | null}
 */
export function readRevenue(body, fallbackPeriod = '30d') {
  const d = isObj(body) && isObj(body.data) ? body.data : body;
  if (!isObj(d) || !isObj(d.sourceBreakdown) || !Array.isArray(d.dailyPnl) || finite(d.totalProfit) == null) return null;
  return readRevenueBreakdown(d, fallbackPeriod);
}

/**
 * The revenue a query holds for `period`, only when the answer is that
 * period's: an answer kept from another period (placeholder data) or one the
 * server labelled with another period is never shown under this label.
 * @param {{ data?: unknown, isError?: boolean, isFetching?: boolean, isPlaceholderData?: boolean }} query
 * @param {string} period
 * @returns {{ revenue: import('../revenueBreakdown').RevenueBreakdown | null, loading: boolean }}
 */
export function revenueForPeriod(query, period) {
  if (query.isError) return { revenue: null, loading: false };
  if (query.isPlaceholderData || query.data === undefined) return { revenue: null, loading: true };
  const r = readRevenue(query.data, period);
  if (!r || r.periodKey !== period) return { revenue: null, loading: Boolean(query.isFetching) };
  return { revenue: r, loading: false };
}

// ── Withdrawals: GET /api/admin/withdrawals/pending ─────────────────────────
// { success, data: { pending: [Withdrawal], frozen: [TransactionHistory],
//   counts: { pending, frozen }, pagination: { nextCursor, hasMore, limit,
//   page?, total? } } }, drained by lib/withdrawalQueue and cached by
// useWithdrawals as an array of the rows carrying { frozen, counts,
// pagination, truncated }.
// A Withdrawal: { id, amount (USDC; 0 for a native-GHS payout), amountGhs,
//   settlementCurrency ('GHS_NATIVE' | null), payoutMethod, network,
//   destination (a BANK account is masked), status, createdAt,
//   user: { id, username, email, kycStatus, banStatus, strikeCount, tradesCompleted } }
// A frozen row (TransactionHistory, status FROZEN_DISPUTE): { id, type,
//   amountUsdc, amountGhs, settlementCurrency, createdAt, user: { id, username, email } }

/** The amount a payout really is, in its own currency. @param {any} w @returns {Money | null} */
export function withdrawalAmount(w) {
  if (!isObj(w)) return null;
  if (w.settlementCurrency === 'GHS_NATIVE') {
    const v = finite(w.amountGhs);
    return v == null ? null : { value: v, currency: 'GHS' };
  }
  const v = finite(w.amount ?? w.amountUsdc);
  return v == null ? null : { value: v, currency: 'USDC' };
}

/**
 * @typedef {{ id: string|number, username: string|null, email: string|null, kycStatus: string|null,
 *   banStatus: string|null, strikeCount: number|null, tradesCompleted: number|null }} WithdrawalUser
 * @typedef {{ id: string|number, amount: Money|null, method: string|null, network: string|null,
 *   destination: string|null, status: string|null, createdAt: string|null, native: boolean,
 *   user: WithdrawalUser|null }} WithdrawalRow
 */

/** @param {any} u @returns {WithdrawalUser|null} */
function readUser(u) {
  if (!isObj(u)) return null;
  return {
    id: u.id ?? null,
    username: text(u.username),
    email: text(u.email),
    kycStatus: text(u.kycStatus),
    banStatus: text(u.banStatus),
    strikeCount: finite(u.strikeCount),
    tradesCompleted: finite(u.tradesCompleted),
  };
}

/** @param {any} w @returns {WithdrawalRow | null} */
export function readWithdrawalRow(w) {
  if (!isObj(w) || w.id == null) return null;
  return {
    id: w.id,
    amount: withdrawalAmount(w),
    method: text(w.payoutMethod),
    network: text(w.network),
    destination: text(w.destination),
    status: text(w.status),
    createdAt: when(w.createdAt),
    native: w.settlementCurrency === 'GHS_NATIVE',
    user: readUser(w.user),
  };
}

/**
 * @param {any} f
 * @returns {{ id: string|number, type: string|null, amount: Money|null, createdAt: string|null, user: WithdrawalUser|null } | null}
 */
export function readFrozenRow(f) {
  if (!isObj(f) || f.id == null) return null;
  const native = f.settlementCurrency === 'GHS_NATIVE';
  const v = finite(native ? f.amountGhs : f.amountUsdc);
  return {
    id: f.id,
    type: text(f.type),
    amount: v == null ? null : { value: v, currency: native ? 'GHS' : 'USDC' },
    createdAt: when(f.createdAt),
    user: readUser(f.user),
  };
}

/**
 * The queue as useWithdrawals caches it.
 * @param {unknown} data
 * @returns {{ rows: WithdrawalRow[], frozen: NonNullable<ReturnType<typeof readFrozenRow>>[], truncated: boolean, total: number | null } | null}
 */
export function readWithdrawalQueue(data) {
  if (!Array.isArray(data)) return null;
  const meta = /** @type {any} */ (data);
  const rows = data.map(readWithdrawalRow).filter((r) => r !== null);
  const frozen = (Array.isArray(meta.frozen) ? meta.frozen : []).map(readFrozenRow).filter((r) => r !== null);
  return {
    rows: /** @type {WithdrawalRow[]} */ (rows),
    frozen: /** @type {any[]} */ (frozen),
    truncated: Boolean(meta.truncated),
    total: finite(meta.pagination?.total),
  };
}

/**
 * What the rows add up to, per currency (never across them).
 * @param {Array<{ amount: Money | null }>} rows
 * @returns {{ USDC: number, GHS: number, unknown: number }}
 */
export function totalsByCurrency(rows) {
  const out = { USDC: 0, GHS: 0, unknown: 0 };
  for (const r of rows || []) {
    if (!r?.amount) out.unknown += 1;
    else out[r.amount.currency] += r.amount.value;
  }
  return out;
}

/**
 * The approvals the server requires before this payout can be approved
 * (controllers/adminRbacController APPROVAL_TIERS, applied by
 * approveWithdrawal), for a USDC payout: from $10,000 two recorded approvals,
 * from $50,000 three with Finance or Compliance among them.
 *
 * A native-GHS payout is sized by the server when it is approved, from its
 * cedi amount at a fresh server rate (adminRbacController.
 * withdrawalApprovalValue); without a fresh rate it takes the strictest tier.
 * The portal cannot know that rate in advance, so a cedi payout's tier is
 * null here: not known, never "one approval".
 * @param {Money | null} amount
 * @returns {{ approvals: number, financeOrCompliance: boolean } | null}
 */
export function approvalTier(amount) {
  if (!amount || amount.currency !== 'USDC') return null;
  if (amount.value >= 50000) return { approvals: 3, financeOrCompliance: true };
  if (amount.value >= 10000) return { approvals: 2, financeOrCompliance: false };
  return { approvals: 1, financeOrCompliance: false };
}

/** What a cedi payout's approvals are, as far as the portal can say. */
export const CEDI_TIER_WORDS = "The server sizes a cedi payout's approvals when it is approved, from the cedi amount at a fresh rate: "
  + 'from about $10,000 it asks for 2 recorded approvals, from about $50,000 for 3 with Finance or Compliance among them, '
  + 'and when it has no fresh rate it asks for the strictest tier. This page cannot know that rate, so it cannot say in advance, '
  + 'and a cedi payout is never put in a batch.';

/** The same, without the dollar sizes while the portal speaks of cedis only. */
export const cediTierWords = () => (usdcOn() ? CEDI_TIER_WORDS
  : "The server sizes a cedi payout's approvals when it is approved: a large payout needs 2 recorded approvals, and a very large one "
    + 'needs 3 with Finance or Compliance among them. When it cannot size the payout it asks for the most. This page cannot know '
    + 'which in advance, so a cedi payout is never put in a batch.');

/**
 * Whether a payout may go in a batch approval: one the portal's checks call
 * clear and that one approval is known to settle. A payout needing recorded
 * approvals would be refused, and a cedi payout's tier is not known in
 * advance (approvalTier), so neither is ever selected.
 * @param {{ review?: { level?: string }, tier?: { approvals: number } | null }} row
 */
export function batchSelectable(row) {
  return row?.review?.level === 'clear' && !!row.tier && row.tier.approvals <= 1;
}

/**
 * The portal's reading of a request from the person's record: facts the
 * server sent (KYC, ban, strikes, completed trades, the amount, the wait),
 * weighed to sort the queue. It is not a server verdict.
 * @param {WithdrawalRow} row
 * @param {number} [now]
 * @returns {{ score: number, level: 'care' | 'some' | 'clear', checks: Array<{ label: string, weight: number, tone: 'stop' | 'hold' | 'cool' }> }}
 */
export function reviewChecks(row, now = Date.now()) {
  /** @type {Array<{ label: string, weight: number, tone: 'stop' | 'hold' | 'cool' }>} */
  const checks = [];
  const u = row.user;
  if (!u) {
    checks.push({ label: 'No account details came with this request', weight: 30, tone: 'stop' });
  } else {
    if (u.kycStatus !== 'VERIFIED') checks.push({ label: `Identity not verified (${u.kycStatus || 'unknown'})`, weight: 30, tone: 'stop' });
    if (u.banStatus && u.banStatus !== 'ACTIVE') checks.push({ label: `Account ${u.banStatus.toLowerCase().replace(/_/g, ' ')}`, weight: 50, tone: 'stop' });
    const strikes = u.strikeCount ?? 0;
    if (strikes >= 3) checks.push({ label: `${strikes} strikes on record`, weight: 25, tone: 'stop' });
    else if (strikes >= 1) checks.push({ label: `${strikes} strike${strikes > 1 ? 's' : ''} on record`, weight: 10, tone: 'hold' });
    if ((u.tradesCompleted ?? 0) < 5) checks.push({ label: 'Fewer than 5 completed trades', weight: 15, tone: 'hold' });
  }
  if (row.amount?.currency === 'USDC') {
    if (row.amount.value >= 5000) checks.push({ label: usdcOn() ? 'Large amount ($5,000 or more)' : 'Large amount', weight: 20, tone: 'stop' });
    else if (row.amount.value >= 1000) checks.push({ label: usdcOn() ? 'Amount of $1,000 or more' : 'Fairly large amount', weight: 10, tone: 'hold' });
  }
  if (!row.amount) checks.push({ label: 'The amount could not be read', weight: 30, tone: 'stop' });
  const waited = row.createdAt ? (now - new Date(row.createdAt).getTime()) / 36e5 : 0;
  if (waited > 24) checks.push({ label: `Waiting ${Math.floor(waited)} hours`, weight: 0, tone: 'cool' });
  const score = Math.max(0, Math.min(100, checks.reduce((s, c) => s + c.weight, 0)));
  return { score, level: score >= 40 ? 'care' : score >= 20 ? 'some' : 'clear', checks };
}

// POST /api/admin/withdrawals/:id/approve → { success, message, data: { withdrawalId, userId, amount, adminNotes } }
// POST /api/admin/withdrawals/:id/reject  → { success, message, data: { withdrawalId, ..., refundedAmount? } }
/** @param {unknown} body @returns {{ id: unknown, message: string } | null} */
export function readWithdrawalDecision(body) {
  if (!isObj(body) || body.success !== true || !isObj(body.data) || body.data.withdrawalId == null) return null;
  return { id: body.data.withdrawalId, message: text(body.message) || 'Done.' };
}

// ── Pool Monitor: GET /api/admin/system-health ──────────────────────────────
// { success, data: { pools: { masterCrypto, hotWallet, fiatPool (number|null),
//   fiatPoolUnit ('GHS'|'USDC'), fiatPoolRegime, profitFees, totalSystemValue,
//   totalSystemValueUnit: 'USDC', fiatPoolExcludedFromUsdcTotal },
//   oracle: { liveRetailRate, liveCorporateRate, rateSource, lastExternalSync, lastAdminSetAt, ... },
//   engine: { status, lastTradeCompleted, lastDeposit, uptime, memoryUsage },
//   timestamp } }

/**
 * @param {unknown} body
 * @returns {null | {
 *   masterCryptoUsdc: number|null, hotWalletUsdc: number|null, profitFeesUsdc: number|null,
 *   fiatPool: { value: number|null, unit: string|null, regime: string|null },
 *   totalUsdc: number|null, fiatExcluded: boolean,
 *   oracle: { retail: number|null, corporate: number|null, source: string|null, lastExternalSync: string|null, lastAdminSetAt: string|null },
 *   engine: { status: string|null, lastTrade: string|null, lastDeposit: string|null, uptime: string|null },
 *   at: string|null,
 * }}
 */
export function readSystemHealth(body) {
  const d = isObj(body) ? body.data : null;
  if (!isObj(d) || !isObj(d.pools)) return null;
  const p = d.pools;
  const o = isObj(d.oracle) ? d.oracle : {};
  const e = isObj(d.engine) ? d.engine : {};
  // A rate of 0 is the server's stand-in for "not set", never a rate.
  const rate = (/** @type {unknown} */ v) => { const n = finite(v); return n != null && n > 0 ? n : null; };
  return {
    masterCryptoUsdc: finite(p.masterCrypto),
    hotWalletUsdc: finite(p.hotWallet),
    profitFeesUsdc: finite(p.profitFees),
    fiatPool: { value: finite(p.fiatPool), unit: text(p.fiatPoolUnit), regime: text(p.fiatPoolRegime) },
    totalUsdc: p.totalSystemValueUnit === 'USDC' ? finite(p.totalSystemValue) : null,
    fiatExcluded: p.fiatPoolExcludedFromUsdcTotal === true,
    oracle: {
      retail: rate(o.liveRetailRate),
      corporate: rate(o.liveCorporateRate),
      source: text(o.rateSource),
      lastExternalSync: when(o.lastExternalSync),
      lastAdminSetAt: when(o.lastAdminSetAt),
    },
    engine: {
      status: text(e.status),
      lastTrade: when(e.lastTradeCompleted),
      lastDeposit: when(e.lastDeposit),
      uptime: text(e.uptime),
    },
    at: when(d.timestamp),
  };
}

/**
 * What the system total holds, said truthfully. The server adds the fiat pool
 * to the USDC total only while it is a USDC pool, and adds nothing for it when
 * its balance is not known (adminController.getSystemHealth).
 * @param {{ fiatExcluded: boolean, fiatPool: { value: number | null } }} h
 */
export function poolsTotalHint(h) {
  if (h.fiatExcluded) return 'USDC pools only: the GHS fiat pool is not added in';
  if (h.fiatPool.value == null) return 'Master crypto, hot wallet and profit only: the fiat pool is not known, so it is not in this total';
  return 'All four pools, USDC';
}

// GET /api/admin/payouts/settings → { success, settings: { autoPayoutEnabled,
//   autoPayoutThresholdUsdc, autoPayoutMaxAmountUsdc, autoPayoutIntervalMs },
//   pool: { balance, currency, alertThreshold, alertThresholdUsdc, alertThresholdCurrency } }
/**
 * @param {unknown} body
 * @returns {null | { autoPayoutEnabled: boolean|null, thresholdUsdc: number|null, maxUsdc: number|null,
 *   intervalMs: number|null, pool: { balance: number|null, currency: string|null, alertThreshold: number|null } }}
 */
export function readPayoutSettings(body) {
  if (!isObj(body) || !isObj(body.settings) || !isObj(body.pool)) return null;
  const s = body.settings;
  const p = body.pool;
  return {
    autoPayoutEnabled: typeof s.autoPayoutEnabled === 'boolean' ? s.autoPayoutEnabled : null,
    thresholdUsdc: finite(s.autoPayoutThresholdUsdc),
    maxUsdc: finite(s.autoPayoutMaxAmountUsdc),
    intervalMs: finite(s.autoPayoutIntervalMs),
    pool: {
      balance: finite(p.balance),
      currency: text(p.currency),
      // The floor is stated in the pool's own unit.
      alertThreshold: text(p.alertThresholdCurrency) === text(p.currency) ? finite(p.alertThreshold) : null,
    },
  };
}

const EXACT_DECIMAL = /^\d+(\.\d{1,8})?$/;

/** @param {string} label @param {unknown} raw @returns {{ ok: true, value: string } | { ok: false, error: string }} */
function positiveDecimal(label, raw) {
  const t = String(raw ?? '').trim();
  if (!EXACT_DECIMAL.test(t)) return { ok: false, error: `${label}: a plain amount with at most 8 decimal places.` };
  if (Number(t) <= 0) return { ok: false, error: `${label} must be more than zero.` };
  return { ok: true, value: t };
}

/**
 * POST /api/war-room/corporate-purchase body: { usdcAmount, fiatSentTotal,
 * discountRate, actualMarketRate, purchaseMethod: 'MANUAL' } (exact decimals,
 * at most 8 places; an Idempotency-Key header is required).
 * @param {{ usdcAmount?: string, fiatSentTotal?: string, discountRate?: string, actualMarketRate?: string }} form
 * @returns {{ ok: true, body: { usdcAmount: string, fiatSentTotal: string, discountRate: string, actualMarketRate: string, purchaseMethod: 'MANUAL' } } | { ok: false, error: string }}
 */
export function corporatePurchaseBody(form) {
  const fields = /** @type {const} */ ([
    ['usdcAmount', 'USDC bought'], ['fiatSentTotal', 'Cedis sent'],
    ['discountRate', 'Rate paid'], ['actualMarketRate', 'Market rate'],
  ]);
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, label] of fields) {
    const v = positiveDecimal(label, /** @type {any} */ (form || {})[key]);
    if (!v.ok) return { ok: false, error: /** @type {{ error: string }} */ (v).error };
    out[key] = /** @type {{ value: string }} */ (v).value;
  }
  return {
    ok: true,
    body: {
      usdcAmount: out.usdcAmount, fiatSentTotal: out.fiatSentTotal,
      discountRate: out.discountRate, actualMarketRate: out.actualMarketRate, purchaseMethod: 'MANUAL',
    },
  };
}

// → 201 { success, message, data: { purchaseLog: { id, ... }, systemMasterCrypto } }
/** @param {unknown} body @returns {{ logId: unknown, masterCryptoUsdc: number | null } | null} */
export function readCorporatePurchase(body) {
  if (!isObj(body) || body.success !== true || !isObj(body.data) || !isObj(body.data.purchaseLog)) return null;
  return { logId: body.data.purchaseLog.id ?? null, masterCryptoUsdc: finite(body.data.systemMasterCrypto) };
}

/**
 * POST /api/war-room/cold-storage body: { amountUsdc, direction: 'TO_COLD' | 'TO_HOT', notes? }.
 * @param {{ amountUsdc?: string, direction?: string, notes?: string }} form
 * @returns {{ ok: true, body: { amountUsdc: string, direction: 'TO_COLD' | 'TO_HOT', notes?: string } } | { ok: false, error: string }}
 */
export function coldStorageBody(form) {
  const v = positiveDecimal('Amount', form?.amountUsdc);
  if (!v.ok) return { ok: false, error: /** @type {{ error: string }} */ (v).error };
  if (form?.direction !== 'TO_COLD' && form?.direction !== 'TO_HOT') return { ok: false, error: 'Choose a direction.' };
  const notes = String(form?.notes ?? '').trim();
  return {
    ok: true,
    body: { amountUsdc: /** @type {{ value: string }} */ (v).value, direction: form.direction, ...(notes ? { notes } : {}) },
  };
}

// → 201 { success, message, data: { log: { id, amountUsdc, direction, ... } } }
/** @param {unknown} body @returns {{ logId: unknown, message: string } | null} */
export function readColdStorage(body) {
  if (!isObj(body) || body.success !== true || !isObj(body.data) || !isObj(body.data.log)) return null;
  return { logId: body.data.log.id ?? null, message: text(body.message) || 'Logged.' };
}

// ── Fee Lab ──────────────────────────────────────────────────────────────────
// GET /api/admin/fee-lab?period=7d|30d|90d → { success, data: { period,
//   periodDays, from, to, flows: [{ id, label }], catalog: [point], actuals:
//   { SOURCE: { revenueUsdc, count } }, volumes: { pointId: { count,
//   volumeUsdc, buckets, segments? } }, volumeErrors: { pointId: text },
//   bucketEdgesUsdc, usdToGhs } }

/** @param {unknown} body @returns {Record<string, any> | null} */
export function readFeeLab(body) {
  const d = isObj(body) ? body.data : null;
  if (!isObj(d) || !Array.isArray(d.catalog) || !Array.isArray(d.flows) || !isObj(d.actuals) || !isObj(d.volumes)) return null;
  const periodDays = finite(d.periodDays);
  if (periodDays == null || periodDays <= 0) return null;
  return { ...d, periodDays, volumeErrors: isObj(d.volumeErrors) ? d.volumeErrors : {} };
}

/** Revenue booked in the period across every source (USDC). @param {Record<string, any>} actuals */
export function bookedUsdc(actuals) {
  return Object.values(actuals || {}).reduce((s, a) => s + (finite(a?.revenueUsdc) ?? 0), 0);
}

// GET /api/admin/fee-lab/history → { success, data: [{ id, at, adminId, adminName, reason, items: [{ key, target, old, new }] }] }
/** @param {unknown} body @returns {Array<{ id: string, at: string|null, who: string, reason: string|null, items: Array<{ key: string, old: unknown, new: unknown }> }> | null} */
export function readFeeLabHistory(body) {
  if (!isObj(body) || !Array.isArray(body.data)) return null;
  return body.data.filter(isObj).map((h, i) => ({
    id: String(h.id ?? i),
    at: when(h.at),
    who: text(h.adminName) || (h.adminId != null ? `Admin ${h.adminId}` : 'Admin'),
    reason: text(h.reason),
    items: (Array.isArray(h.items) ? h.items : []).filter(isObj).map((it) => ({ key: String(it.key ?? '?'), old: it.old, new: it.new })),
  }));
}

// POST /api/admin/fee-lab/publish → { success: true, data: { publishId, published: [{ key, from, to }], catalog } }
/** @param {unknown} body @returns {{ publishId: string, published: Array<{ key: string, from: unknown, to: unknown }> } | null} */
export function readFeeLabPublish(body) {
  if (!isObj(body) || body.success !== true || !isObj(body.data)) return null;
  const d = body.data;
  if (!text(d.publishId) || !Array.isArray(d.published)) return null;
  const published = d.published.filter((p) => isObj(p) && typeof p.key === 'string').map((p) => ({ key: p.key, from: p.from, to: p.to }));
  return { publishId: d.publishId, published };
}

// ── Global settings: GET /api/admin/settings (platform.settings) ────────────
// { success, settings: { p2pFeePct, bankMargin, thirdPartyMargin,
//   vendorShareUnder1k, vendorShareOver1k, tierThreshold, vendorMinCollateral,
//   baseExitFeePct, fiatWithdrawalFeePct, cryptoWithdrawalFeePct,
//   cryptoPlatformFeePct (fractions and USD numbers), withdrawalFeeByRiskTier
//   (JSON { STANDARD, TRUSTED, HIGH_RISK }), feeByPaymentMethod (JSON
//   { METHOD: fraction }), supportedPaymentMethods (JSON [{ key, label,
//   riskLevel, requiredFields: [{ name, label, type, placeholder }] }]),
//   ..., liveUsdToGhs (legacy USD/GHS field), liveRetailRate, susuProfitPct,
//   smartEscrowFeePct, escrowDraftExpiryHours, escrowFundedExpiryDays } }

export const SETTINGS_NUMBERS = /** @type {const} */ ([
  'p2pFeePct', 'bankMargin', 'thirdPartyMargin', 'vendorShareUnder1k', 'vendorShareOver1k',
  'tierThreshold', 'vendorMinCollateral', 'baseExitFeePct', 'fiatWithdrawalFeePct',
  'cryptoWithdrawalFeePct', 'cryptoPlatformFeePct', 'susuProfitPct',
  'smartEscrowFeePct', 'escrowDraftExpiryHours', 'escrowFundedExpiryDays',
]);

/**
 * The fee rates the Fee Lab owns (backend src/lib/feeLabCatalog.js, its
 * publishable GlobalSettings targets). PUT /api/admin/settings refuses a
 * change to them with 409 FEE_MANAGED_IN_FEE_LAB.
 */
export const FEE_LAB_OWNED = Object.freeze({
  scalars: Object.freeze(['smartEscrowFeePct', 'businessInvoiceFeePct', 'cryptoPlatformFeePct', 'p2pFeePct', 'susuProfitPct']),
  withdrawalFeeByRiskTier: Object.freeze(['STANDARD', 'TRUSTED', 'HIGH_RISK']),
  feeByPaymentMethod: Object.freeze(['ZELLE', 'CASHAPP', 'APPLE_PAY', 'GOOGLE_PAY', 'VENMO', 'PAYPAL', 'WISE', 'REVOLUT', 'WESTERN_UNION', 'WIRE_TRANSFER']),
});

/**
 * @typedef {{ name: string, label: string, type: string, placeholder: string }} MethodField
 * @typedef {{ key: string, label: string, riskLevel: string, requiredFields: MethodField[] }} PaymentMethod
 * @typedef {{
 *   p2pFeePct: number|null, bankMargin: number|null, thirdPartyMargin: number|null,
 *   vendorShareUnder1k: number|null, vendorShareOver1k: number|null, tierThreshold: number|null,
 *   vendorMinCollateral: number|null, baseExitFeePct: number|null, fiatWithdrawalFeePct: number|null,
 *   cryptoWithdrawalFeePct: number|null, cryptoPlatformFeePct: number|null, susuProfitPct: number|null,
 *   smartEscrowFeePct: number|null, escrowDraftExpiryHours: number|null, escrowFundedExpiryDays: number|null,
 *   withdrawalFeeByRiskTier: Record<string, number> | null,
 *   feeByPaymentMethod: Record<string, number> | null,
 *   supportedPaymentMethods: PaymentMethod[] | null,
 * }} FinanceSettings
 */

/** @param {unknown} v @returns {Record<string, number> | null} */
function rateMap(v) {
  const m = jsonOf(v);
  if (!isObj(m)) return null;
  /** @type {Record<string, number>} */
  const out = {};
  for (const [k, x] of Object.entries(m)) {
    const n = finite(x);
    if (n != null) out[k] = n;
  }
  return out;
}

/** @param {unknown} v @returns {PaymentMethod[] | null} */
function methodList(v) {
  const list = jsonOf(v);
  if (!Array.isArray(list)) return null;
  return list.map((m) => {
    if (typeof m === 'string') return { key: m, label: m, riskLevel: 'MEDIUM', requiredFields: [] };
    if (!isObj(m) || typeof m.key !== 'string') return null;
    return {
      key: m.key,
      label: text(m.label) || m.key,
      riskLevel: text(m.riskLevel) || 'MEDIUM',
      requiredFields: (Array.isArray(m.requiredFields) ? m.requiredFields : []).filter(isObj).map((f) => ({
        name: String(f.name ?? ''), label: String(f.label ?? ''), type: String(f.type ?? 'text'), placeholder: String(f.placeholder ?? ''),
      })),
    };
  }).filter((m) => m !== null);
}

/** @param {unknown} body @returns {FinanceSettings | null} */
export function readSettings(body) {
  const s = isObj(body) ? body.settings : null;
  if (!isObj(s)) return null;
  /** @type {Record<string, any>} */
  const out = {};
  let known = 0;
  for (const key of SETTINGS_NUMBERS) {
    out[key] = finite(s[key]);
    if (out[key] != null) known += 1;
  }
  if (known === 0) return null;
  out.withdrawalFeeByRiskTier = rateMap(s.withdrawalFeeByRiskTier);
  out.feeByPaymentMethod = rateMap(s.feeByPaymentMethod);
  out.supportedPaymentMethods = methodList(s.supportedPaymentMethods);
  return /** @type {FinanceSettings} */ (out);
}

// PUT /api/admin/settings → { success: true, message, settings: { field: newValue } }
/** @param {unknown} body @returns {{ fields: string[], message: string } | null} */
export function readSettingsSave(body) {
  if (!isObj(body) || body.success !== true || !isObj(body.settings)) return null;
  return { fields: Object.keys(body.settings), message: text(body.message) || 'Saved.' };
}

// ── The settings trail: GET /api/admin/audit-log?page=&action=UPDATE_SETTINGS&limit= (audit.view)
// { success, logs: [AdminSettingsAuditLog { id, adminId, adminName, action,
//   targetType ('GLOBAL_SETTINGS' | 'FEE_LAB' | 'MONEY_SETTING' | ...),
//   targetId, changes, createdAt }], pagination: { page, limit, total, totalPages } }
/** @param {unknown} body @returns {any[] | null} */
export function readAuditLogs(body) {
  if (!isObj(body) || !Array.isArray(body.logs)) return null;
  return body.logs.filter(isObj);
}

const ESCROW_FIELDS = /** @type {Record<string, { label: string, unit: 'fraction' | 'hours' | 'days' }>} */ ({
  smartEscrowFeePct: { label: 'Escrow fee', unit: 'fraction' },
  escrowDraftExpiryHours: { label: 'Draft expiry', unit: 'hours' },
  escrowFundedExpiryDays: { label: 'Funded expiry', unit: 'days' },
});
/** The Fee Lab's key for the escrow fee (published in basis points). */
const ESCROW_FEE_LAB_KEY = 'fee.escrow.pct';

/**
 * Smart Escrow policy changes in a page of the settings trail: those saved on
 * the policy page (GLOBAL_SETTINGS rows) and the escrow fee published from
 * the Fee Lab (FEE_LAB rows, basis points).
 * @param {any[]} logs
 * @returns {Array<{ id: string, at: string|null, who: string, origin: string, items: Array<{ label: string, from: string, to: string }> }>}
 */
export function escrowPolicyChanges(logs) {
  /** @param {unknown} v @param {'fraction' | 'bps' | 'hours' | 'days'} unit */
  const show = (v, unit) => {
    const n = finite(v);
    if (n == null) return '?';
    if (unit === 'fraction') return fractionPct(n);
    if (unit === 'bps') return `${Number((n / 100).toFixed(2))}%`;
    return `${n} ${unit}`;
  };
  const out = [];
  for (const log of logs || []) {
    const changes = isObj(log.changes) ? log.changes : {};
    /** @type {Array<{ label: string, from: string, to: string }>} */
    let items = [];
    if (log.targetType === 'FEE_LAB' || Array.isArray(changes.items)) {
      items = (Array.isArray(changes.items) ? changes.items : [])
        .filter((it) => isObj(it) && it.key === ESCROW_FEE_LAB_KEY)
        .map((it) => ({ label: 'Escrow fee', from: show(it.old, 'bps'), to: show(it.new, 'bps') }));
    } else {
      items = Object.entries(ESCROW_FIELDS)
        .filter(([key]) => isObj(changes[key]))
        .map(([key, f]) => ({ label: f.label, from: show(changes[key].old, f.unit), to: show(changes[key].new, f.unit) }));
    }
    if (!items.length) continue;
    out.push({
      id: String(log.id ?? out.length),
      at: when(log.createdAt),
      who: text(log.adminName) || 'Admin',
      origin: log.targetType === 'FEE_LAB' ? 'Fee Lab' : 'Smart Escrow',
      items,
    });
  }
  return out;
}

// ── Fee Profiles: GET /api/admin/fee-profiles[?includeInactive=true] (fees.manage)
// { success, profiles: [AdminFeeProfile { id (uuid), name, targetScope,
//   targetValue, platformFeePct, adminSplitPct, vendorSplitPct, exitFeePct
//   (fractions), priority, isActive, validFrom, validUntil, createdBy,
//   createdAt, updatedAt }] }, highest priority first.

export const FEE_PROFILE_SCOPES = Object.freeze(['ALL', 'HOLIDAY', 'CUSTOM', 'VENDOR_TIER', 'USER_TIER', 'INFLUENCER_REFERRAL']);

/**
 * @typedef {{ id: string, name: string, targetScope: string, targetValue: string|null,
 *   platformFeePct: number|null, adminSplitPct: number|null, vendorSplitPct: number|null, exitFeePct: number|null,
 *   priority: number, isActive: boolean, validFrom: string|null, validUntil: string|null }} FeeProfile
 */

/** @param {any} p @returns {FeeProfile | null} */
function readProfile(p) {
  if (!isObj(p) || p.id == null) return null;
  return {
    id: String(p.id),
    name: text(p.name) || '(no name)',
    targetScope: text(p.targetScope) || '?',
    targetValue: text(p.targetValue),
    platformFeePct: finite(p.platformFeePct),
    adminSplitPct: finite(p.adminSplitPct),
    vendorSplitPct: finite(p.vendorSplitPct),
    exitFeePct: finite(p.exitFeePct),
    priority: finite(p.priority) ?? 0,
    isActive: p.isActive === true,
    validFrom: when(p.validFrom),
    validUntil: when(p.validUntil),
  };
}

/** @param {unknown} body @returns {FeeProfile[] | null} */
export function readFeeProfiles(body) {
  if (!isObj(body) || !Array.isArray(body.profiles)) return null;
  return /** @type {FeeProfile[]} */ (body.profiles.map(readProfile).filter((p) => p !== null));
}

// POST → 201 { success, message, profile }; PUT /:id → { success, message, profile }
/** @param {unknown} body @returns {FeeProfile | null} */
export function readFeeProfileSaved(body) {
  if (!isObj(body) || body.success !== true) return null;
  return readProfile(body.profile);
}

// DELETE /:id (deactivates) → { success, message }
/** @param {unknown} body @returns {string | null} */
export function readFeeProfileDeactivated(body) {
  return isObj(body) && body.success === true ? (text(body.message) || 'Deactivated.') : null;
}

// GET /api/admin/fee-profiles/resolve?vendorId=&buyerId=&amountCrypto= →
// { success, resolvedProfile: { matchedProfile, platformFeePct, adminSplitPct, vendorSplitPct, exitFeePct, profileId, profileName } }
/** @param {unknown} body */
export function readResolvedProfile(body) {
  const r = isObj(body) ? body.resolvedProfile : null;
  if (!isObj(r) || typeof r.matchedProfile !== 'boolean') return null;
  return {
    matched: r.matchedProfile,
    id: text(r.profileId),
    name: text(r.profileName),
    platformFeePct: finite(r.platformFeePct),
    adminSplitPct: finite(r.adminSplitPct),
    vendorSplitPct: finite(r.vendorSplitPct),
    exitFeePct: finite(r.exitFeePct),
  };
}

/** "2.5" (percent) → 0.025, exactly to 4 places as the columns hold. @param {unknown} raw */
const percentToFraction = (raw) => {
  const t = String(raw ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 100 ? null : Number((n / 100).toFixed(4));
};

/**
 * The create/update body for a profile, checked as the server checks it
 * (fractions 0..1, admin + vendor = 1, a scope it knows).
 * @param {{ name?: string, targetScope?: string, targetValue?: string, platformFeePct?: string, adminSplitPct?: string,
 *   exitFeePct?: string, priority?: string, validFrom?: string, validUntil?: string }} form  percents as typed
 * @returns {{ ok: true, body: Record<string, unknown> } | { ok: false, error: string }}
 */
export function feeProfileBody(form) {
  const name = String(form?.name ?? '').trim();
  if (!name) return { ok: false, error: 'Give the profile a name.' };
  const scope = String(form?.targetScope ?? '');
  if (!FEE_PROFILE_SCOPES.includes(scope)) return { ok: false, error: 'Choose who the profile is for.' };
  const targetValue = String(form?.targetValue ?? '').trim();
  if (['CUSTOM', 'VENDOR_TIER', 'USER_TIER', 'INFLUENCER_REFERRAL'].includes(scope) && !targetValue) {
    return { ok: false, error: 'This scope needs a target: without one it matches nobody.' };
  }
  if (scope === 'CUSTOM' && !/^\d+(\s*,\s*\d+)*$/.test(targetValue)) return { ok: false, error: 'List user IDs as numbers separated by commas.' };
  if (scope === 'USER_TIER' && !/^\d+$/.test(targetValue)) return { ok: false, error: 'A user tier is a number of completed trades.' };
  const platformFeePct = percentToFraction(form?.platformFeePct);
  if (platformFeePct == null) return { ok: false, error: 'Platform fee: a percent from 0 to 100, at most 2 decimals.' };
  const exitFeePct = percentToFraction(form?.exitFeePct);
  if (exitFeePct == null) return { ok: false, error: 'Exit fee: a percent from 0 to 100, at most 2 decimals.' };
  const adminSplitPct = percentToFraction(form?.adminSplitPct);
  if (adminSplitPct == null) return { ok: false, error: "Azaman's share: a percent from 0 to 100, at most 2 decimals." };
  const vendorSplitPct = Number((1 - adminSplitPct).toFixed(4));
  const priorityText = String(form?.priority ?? '0').trim() || '0';
  if (!/^-?\d+$/.test(priorityText)) return { ok: false, error: 'Priority is a whole number.' };
  const validFrom = String(form?.validFrom ?? '').trim();
  const validUntil = String(form?.validUntil ?? '').trim();
  if (validFrom && validUntil && validUntil < validFrom) return { ok: false, error: 'The end date is before the start date.' };
  return {
    ok: true,
    body: {
      name, targetScope: scope, targetValue: targetValue || null,
      platformFeePct, adminSplitPct, vendorSplitPct, exitFeePct,
      priority: Number(priorityText),
      validFrom: validFrom || null, validUntil: validUntil || null,
    },
  };
}

// ── Money Settings: PUT /api/admin/money-settings/:key (money.settings.write)
// { success: true, data: { revision: { key, value, effectiveFrom, ... },
//   current: { key, value, source, effectiveFrom }, scheduled }, key, value, scheduled }
/** @param {unknown} body @returns {{ key: string, value: unknown, effectiveFrom: string|null, scheduled: boolean } | null} */
export function readMoneySettingSave(body) {
  if (!isObj(body) || body.success !== true || !isObj(body.data) || !isObj(body.data.revision)) return null;
  const r = body.data.revision;
  if (typeof r.key !== 'string') return null;
  return { key: r.key, value: r.value, effectiveFrom: when(r.effectiveFrom ?? r.effectiveAt), scheduled: body.data.scheduled === true };
}
