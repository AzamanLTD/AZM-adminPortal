// src/lib/readers/ops.js
// =============================================================================
// What the operations pages (Command Center, War Room, Escrow Disputes,
// Notifications, Audit Log) read from the server, read in one place.
//
// Every reader takes the server's answer as it arrives (the parsed JSON body)
// and returns plain values for the page. A shape a reader does not recognise
// is answered with null: a failure to read, which the page shows as one. A
// reader never turns a missing figure into 0, a missing list into [] or a
// missing name into "Unknown".
//
// Pure functions only (unit-tested in ops.test.js, node environment).
// Money: every Prisma Decimal reaches the portal as a JSON number
// (src/config/baseServices.js), except where a controller stringifies it.
// =============================================================================

import { mayOffer } from '../rights';
import { hidesCurrency, NOT_IN_CEDIS, usdcOn } from '../cryptoScope';

// ── Small values ─────────────────────────────────────────────────────────────

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A finite number from a number or a numeric string; null for anything else. */
export function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return null;
}

const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
/** A number above 0, or null (the server's 0 for a rate means "not set"). */
const positive = (v) => { const n = toNumber(v); return n !== null && n > 0 ? n : null; };
const when = (v) => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? v : null);

const TWO_DP = new Set(['GHS', 'USD', 'USDC', 'USDT']);

/**
 * Money as the operator should read it, in the currency the server named.
 * GHS → "GH₵ 1,250.00", USDC → "$12.50", USD (fiat) → "US$ 12.50",
 * anything else → "0.00012 BTC". Never adds currencies; never guesses one.
 * While USDC is out of the portal (lib/cryptoScope), a crypto amount reads
 * "Not in cedis"; where an admin decides on that money, use moneyHeld.
 * @param {unknown} amount
 * @param {unknown} currency
 */
export function money(amount, currency) {
  if (toNumber(amount) !== null && hidesCurrency(currency)) return NOT_IN_CEDIS;
  return moneyHeld(amount, currency);
}

/**
 * The amount in the currency it is really held in, whatever the portal shows
 * elsewhere: for the card and the confirmation that decide on that money.
 * While USDC is out of the portal it is written "12.50 USDC", never "$12.50".
 * @param {unknown} amount
 * @param {unknown} currency
 */
export function moneyHeld(amount, currency) {
  const n = toNumber(amount);
  if (n === null) return '—';
  const c = String(currency || '').toUpperCase();
  const dp = TWO_DP.has(c) ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { minimumFractionDigits: 2, maximumFractionDigits: 8 };
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n).toLocaleString('en-US', dp);
  if (c === 'GHS') return `${sign}GH₵ ${a}`;
  if (c === 'USDC' && usdcOn()) return `${sign}$${a}`;
  if (c === 'USD') return `${sign}US$ ${a}`;
  return `${sign}${a} ${c || '(no currency)'}`;
}

/** A whole count, grouped. */
export function count(n) {
  const v = toNumber(n);
  return v === null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

/**
 * Totals per currency: [{ currency, total }], never one sum across currencies.
 * @template T
 * @param {T[]} rows
 * @param {(row: T) => { amount: unknown, currency: unknown } | null} pick
 */
export function sumByCurrency(rows, pick) {
  /** @type {Map<string, number>} */
  const totals = new Map();
  for (const row of rows || []) {
    const m = pick(row);
    const n = m ? toNumber(m.amount) : null;
    if (n === null || !m) continue;
    const c = String(m.currency || '').toUpperCase() || '(no currency)';
    totals.set(c, (totals.get(c) || 0) + n);
  }
  return [...totals.entries()].map(([currency, total]) => ({ currency, total }));
}

/** "$1,200.00 · 92.10 USDT", or "—" when there is nothing. */
export function moneyList(totals) {
  if (!totals || totals.length === 0) return '—';
  return totals.map((t) => money(t.total, t.currency)).join(' · ');
}

/** "5m", "3h", "2d" since an instant; null when the instant is unknown. */
export function age(iso, now = Date.now()) {
  if (!when(iso)) return null;
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

/** Hours since an instant (null when unknown). */
export function hoursSince(iso, now = Date.now()) {
  if (!when(iso)) return null;
  return (now - new Date(iso).getTime()) / 36e5;
}

// ── Rights ───────────────────────────────────────────────────────────────────

/**
 * Whether the signed-in admin may do something the server guards with
 * requireEffectivePermission(permission): lib/rights decides. A known list
 * decides ('*' is SUPER_ADMIN or a legacy full ADMIN, as the server sends
 * them); while the rights are not known, an action that moves money or
 * cannot be undone (a ruling, a forced release) is not offered, and any
 * other is, with the server's refusal shown if it comes.
 * @param {any} user
 * @param {string} permission
 */
export function adminMay(user, permission) {
  return mayOffer(user, permission);
}

/**
 * A request error said plainly. A 403 from requireEffectivePermission carries
 * `Admin permission required: x` — the page says the admin lacks the right.
 * @param {any} error
 * @param {string} what   what could not be loaded, e.g. "the dispute queue"
 * @returns {{ refused: boolean, title: string, body: string | undefined }}
 */
export function failureOf(error, what) {
  const status = error?.statusCode;
  if (status === 429) {
    return { refused: false, title: 'Updates are paused for a moment.', body: 'Too many requests arrived at once. Please try again shortly.' };
  }
  if (status === 403) {
    return { refused: true, title: `You do not have access to ${what}.`, body: error?.message || undefined };
  }
  if (error?.shape) {
    return { refused: false, title: `${cap(what)} could not be read.`, body: 'The server answered in a shape this page does not recognise.' };
  }
  return { refused: false, title: `${cap(what)} could not be loaded just now.`, body: error?.message || undefined };
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ── Command Center: GET /api/admin/stats ─────────────────────────────────────
// routes/adminStatsRoutes.js (mounted BEFORE routes/adminRoutes.js, so it is
// the one that answers) → controllers/adminStatsController.getPlatformStats:
// { success, stats: { totalUsers, activeDisputes, totalFiatVolume,
//   fiatVolume24h, cryptoVolume24h, totalAdminProfit: "<GHS string, 1.5% of
//   all-time GHS volume>", currencies: { fiat: 'GHS', crypto: 'USDC' } } }.
// useStats() hands over `stats` already unwrapped; both are accepted.
// It does NOT send activeVendors, pendingKyc, pendingWithdrawals,
// disputedEscrows or pendingBusinessKyb (the shadowed legacy controller did).

export function readStats(body) {
  const s = isObj(body?.stats) ? body.stats : body;
  if (!isObj(s)) return null;
  if (!('totalUsers' in s) && !('activeDisputes' in s)) return null;
  const cur = isObj(s.currencies) ? s.currencies : {};
  return {
    totalUsers: toNumber(s.totalUsers),
    activeDisputes: toNumber(s.activeDisputes),
    totalFiatVolume: toNumber(s.totalFiatVolume),
    fiatVolume24h: toNumber(s.fiatVolume24h),
    cryptoVolume24h: toNumber(s.cryptoVolume24h),
    fiatCurrency: str(cur.fiat) || 'GHS',
    cryptoCurrency: str(cur.crypto) || 'USDC',
  };
}

// ── GET /api/admin/system-health (reports.view) ──────────────────────────────
// adminController.getSystemHealth → { success, data: { pools: { masterCrypto,
// hotWallet, fiatPool, fiatPoolUnit, fiatPoolRegime, profitFees,
// totalSystemValue, totalSystemValueUnit: 'USDC', fiatPoolExcludedFromUsdcTotal },
// oracle: { liveUsdToGhs, rateSource, lastRateSync, ... }, engine: { status:
// 'ONLINE' (always, when it answers), lastTradeCompleted, lastDeposit, uptime,
// memoryUsage, nodeVersion }, recentActivity, timestamp } }.
// useSystemHealth() hands over `data` unwrapped; both are accepted.

export function readHealth(body) {
  const d = isObj(body?.data) ? body.data : body;
  if (!isObj(d) || !isObj(d.engine) || !isObj(d.pools)) return null;
  const p = d.pools;
  const o = isObj(d.oracle) ? d.oracle : {};
  return {
    answeredAt: when(d.timestamp),
    // Sent (as true) only by a server that keeps a trace summary.
    traceSummaryAvailable: d.traceSummaryAvailable === true,
    // Sent (as true) only by a server that measures its own operations.
    operationsAvailable: d.operationsAvailable === true,
    uptime: str(d.engine.uptime),
    lastTradeCompleted: when(d.engine.lastTradeCompleted),
    lastDeposit: when(d.engine.lastDeposit),
    pools: {
      profitFees: toNumber(p.profitFees),
      hotWallet: toNumber(p.hotWallet),
      masterCrypto: toNumber(p.masterCrypto),
      fiatPool: toNumber(p.fiatPool),
      fiatPoolUnit: str(p.fiatPoolUnit),
      totalSystemValue: toNumber(p.totalSystemValue),
      totalSystemValueUnit: str(p.totalSystemValueUnit) || 'USDC',
      fiatPoolExcluded: p.fiatPoolExcludedFromUsdcTotal === true,
    },
    // The rate the app quotes a customer selling USDC: liveRetailRate (GH₵
    // per USDC), as the Pool Monitor reads it. liveUsdToGhs is the old admin
    // fallback, never used for a quote. The server sends 0 for "not set".
    rate: {
      retailGhsPerUsdc: positive(o.liveRetailRate),
      source: str(o.rateSource),
      lastSync: when(o.lastExternalSync) || when(o.lastRateSync),
    },
  };
}

// ── GET /api/admin/system-health/traces (reports.view) ───────────────────────
// { success, data: { sampled: true, lookbackMinutes, traceLimit, areas: {
// shop: { Samples, ClientErrors, ServerErrors, P95Millis } } } }. Only the
// areas and figures named here are read; anything else in the answer is left out.

const SERVICE_AREAS = [
  ['eat', 'Eat'], ['shop', 'Shop'], ['stay', 'Stay'], ['ride', 'Ride'], ['fuel', 'Fuel'],
  ['chat', 'Chat'], ['groups', 'Groups'], ['stories', 'Stories'], ['marketplace', 'Marketplace'],
  ['storefront', 'Storefront'], ['orders', 'Orders'], ['work', 'Work'], ['till', 'Till'],
  ['locations', 'Locations'], ['catalogue', 'Catalogue'],
];
const measured = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const tally = (v) => (Number.isSafeInteger(v) ? measured(v) : null);

export function readServiceTraces(body) {
  const d = body?.success === true ? body.data : null;
  // Without these the figures cannot be labelled as the sample they are.
  if (!isObj(d) || d.sampled !== true || !isObj(d.areas)) return null;
  const lookbackMinutes = tally(d.lookbackMinutes);
  const traceLimit = tally(d.traceLimit);
  if (!lookbackMinutes || !traceLimit) return null;
  const rows = SERVICE_AREAS.filter(([key]) => isObj(d.areas[key])).map(([key, label]) => {
    const a = d.areas[key];
    return {
      key, label,
      samples: tally(a.Samples),
      clientErrors: tally(a.ClientErrors),
      serverErrors: tally(a.ServerErrors),
      p95Millis: measured(a.P95Millis),
    };
  });
  // Areas came, but none this page knows: not the same as an empty sample.
  if (rows.length === 0 && Object.keys(d.areas).length > 0) return null;
  return { lookbackMinutes, traceLimit, rows };
}

// ── GET /api/admin/system-health/operations (reports.view) ───────────────────
// { success, data: { generatedAt, windowSeconds, areas: { eat: { requests,
// clientErrors, serverErrors, p95Millis } }, runtime: { uptimeSeconds,
// rssBytes, heapUsedBytes, cpuPercent, eventLoopP95Millis } (each may be null),
// history: [{ at, requests, serverErrors }] by minute, oldest first,
// alerts: [{ area, reason: 'errors' | 'latency' }] } }.

const OPERATION_AREAS = [...SERVICE_AREAS, ['payments', 'Payments'], ['assistant', 'Assistant'], ['other', 'Other']];
const ALERT_REASONS = ['errors', 'latency'];
const MINUTE = 60_000;
/** The most minutes drawn, whatever the server sends. */
const HISTORY_MINUTES = 60;

/** One entry for each minute from the first to the last; a minute not sent has unknown figures. */
function readMinutes(list) {
  const sent = new Map();
  for (const p of list) {
    if (!isObj(p) || !when(p.at)) continue;
    sent.set(Math.floor(Date.parse(p.at) / MINUTE), { requests: tally(p.requests), serverErrors: tally(p.serverErrors) });
  }
  if (sent.size === 0) return [];
  const last = Math.max(...sent.keys());
  const first = Math.max(Math.min(...sent.keys()), last - HISTORY_MINUTES + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => ({
    at: new Date((first + i) * MINUTE).toISOString(),
    ...(sent.get(first + i) || { requests: null, serverErrors: null }),
  }));
}

function readClientCounts(c) {
  if (!isObj(c) || !tally(c.reports)) return null;
  const frames = tally(c.frames);
  const slow = tally(c.slowFrames);
  return {
    reports: c.reports,
    frames,
    slowFrames: frames !== null && slow !== null && slow <= frames ? slow : null,
    opened: tally(c.assistantOpened),
    suggested: tally(c.assistantSuggested),
    accepted: tally(c.assistantAccepted),
    failed: tally(c.assistantFailed),
  };
}

export function readServiceOperations(body) {
  const d = body?.success === true ? body.data : null;
  // A missing alert list is not "no alerts", so it fails the whole answer.
  if (!isObj(d) || !when(d.generatedAt) || !isObj(d.areas) || !Array.isArray(d.alerts) || !Array.isArray(d.history)) return null;
  const windowSeconds = tally(d.windowSeconds);
  if (!windowSeconds) return null;
  const rows = OPERATION_AREAS.filter(([key]) => isObj(d.areas[key])).map(([key, label]) => {
    const a = d.areas[key];
    return {
      key, label,
      requests: tally(a.requests),
      clientErrors: tally(a.clientErrors),
      aborted: tally(a.aborted),
      serverErrors: tally(a.serverErrors),
      p95Millis: measured(a.p95Millis),
    };
  });
  if (rows.length === 0 && Object.keys(d.areas).length > 0) return null;
  const labels = new Map(OPERATION_AREAS.map(([key, label]) => [key, label]));
  const known = d.alerts.filter((a) => isObj(a) && labels.has(a.area) && ALERT_REASONS.includes(a.reason));
  const alerts = known
    .filter((a, i) => known.findIndex((b) => b.area === a.area && b.reason === a.reason) === i)
    .map((a) => ({ area: a.area, label: labels.get(a.area), reason: a.reason, row: rows.find((r) => r.key === a.area) || null }))
    .sort((a, b) => ALERT_REASONS.indexOf(a.reason) - ALERT_REASONS.indexOf(b.reason));
  const r = isObj(d.runtime) ? d.runtime : {};
  return {
    generatedAt: d.generatedAt,
    windowSeconds, rows, alerts,
    client: readClientCounts(d.client),
    // Alerts this page cannot name are counted, never dropped in silence.
    unreadAlerts: d.alerts.length - known.length,
    history: readMinutes(d.history),
    runtime: {
      uptimeSeconds: measured(r.uptimeSeconds),
      rssBytes: measured(r.rssBytes),
      heapUsedBytes: measured(r.heapUsedBytes),
      cpuPercent: measured(r.cpuPercent),
      eventLoopP95Millis: measured(r.eventLoopP95Millis),
    },
  };
}

/** "131.5 ms"; "—" when unknown, and a tiny time is never rounded to 0. */
export function millis(v) {
  const n = measured(v);
  if (n === null) return '—';
  if (n > 0 && n < 0.1) return '<0.1 ms';
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} ms`;
}

// ── GET /api/admin/profit-breakdown?period= (fees.manage) ────────────────────
// adminProfitBreakdownController → { success, data: { pools, sourceBreakdown,
// dailyPnl: [{ date: 'YYYY-MM-DD', profit, volume: number|null, users:
// number|null, bySource }], totalProfit (USDC), totalTransactions, reversals,
// excluded, period: { key, from, to } } }. `volume` is null on a day with no
// daily snapshot: unknown, not zero. useProfitBreakdown() unwraps `data`.

export function readProfit(body) {
  const d = isObj(body?.data) ? body.data : body;
  if (!isObj(d) || !Array.isArray(d.dailyPnl)) return null;
  const totalProfit = toNumber(d.totalProfit);
  if (totalProfit === null) return null;
  const days = d.dailyPnl.filter(isObj).map((row) => ({
    date: str(row.date) || '',
    profit: toNumber(row.profit),
    volume: toNumber(row.volume),
  }));
  const known = days.filter((x) => x.volume !== null);
  return {
    totalProfit,
    totalTransactions: toNumber(d.totalTransactions),
    days,
    volumeDaysKnown: known.length,
    volumeKnownTotal: known.length ? known.reduce((s, x) => s + /** @type {number} */ (x.volume), 0) : null,
    period: isObj(d.period) ? str(d.period.key) : null,
    profitFeesPool: isObj(d.pools) ? toNumber(d.pools.profitFees) : null,
  };
}

// ── GET /api/admin/dine-in/overview (admin) ──────────────────────────────────
// adminDineInController.getDineInOverview → { success, overview: { tabsByStatus,
// openTabs, finalizedTabs, closedToday, volume24h: { totalUsdc, tipsUsdc },
// recentTabs: [{ id, status, openedAt, closedAt, subtotalUsdc, tipUsdc,
// grandTotalUsdc, paymentMethod, invoice: {id,status}|null,
// businessProfile: {id, businessName} }], currencies: { crypto: 'USDC' } } }.
// The sums and rows carry only the USDC columns: a tab kept in cedis
// (DineInTab.currency 'GHS', *Ghs columns) is not in them. A row's total is
// read in its own currency when the row says which (currency, grandTotalGhs);
// the route at main sends neither, so a row whose USDC total is 0 may be a
// cedi tab (whose USDC columns are always 0): its total is not known, never
// "$0.00".

export function readDineIn(body) {
  const o = isObj(body?.overview) ? body.overview : body;
  if (!isObj(o) || !isObj(o.tabsByStatus) || !Array.isArray(o.recentTabs)) return null;
  const v = isObj(o.volume24h) ? o.volume24h : {};
  return {
    openTabs: toNumber(o.openTabs),
    finalizedTabs: toNumber(o.finalizedTabs),
    closedToday: toNumber(o.closedToday),
    volumeUsdc: toNumber(v.totalUsdc),
    tipsUsdc: toNumber(v.tipsUsdc),
    recent: o.recentTabs.filter(isObj).map((t) => ({
      id: String(t.id ?? ''),
      status: str(t.status),
      business: str(t.businessProfile?.businessName),
      invoiceStatus: isObj(t.invoice) ? str(t.invoice.status) : null,
      total: dineInTotal(t),
      openedAt: when(t.openedAt),
    })),
  };
}

/**
 * One tab's total in its own currency, or why it is not known.
 * @returns {{ amount: number | null, currency: 'USDC' | 'GHS' | null, note: string | null }}
 */
export function dineInTotal(t) {
  if (!isObj(t)) return { amount: null, currency: null, note: 'Not sent' };
  const currency = typeof t.currency === 'string' ? t.currency.toUpperCase() : t.currency;
  if (currency === 'GHS') {
    const ghs = toNumber(t.grandTotalGhs);
    return ghs === null ? { amount: null, currency: 'GHS', note: 'Cedi tab: total not sent' } : { amount: ghs, currency: 'GHS', note: null };
  }
  const usdc = toNumber(t.grandTotalUsdc);
  if (usdc === null) return { amount: null, currency: null, note: 'Not sent' };
  // Said to be a USDC tab (currency sent, and null), or a USDC total above 0.
  if (('currency' in t && currency == null) || usdc > 0) return { amount: usdc, currency: 'USDC', note: null };
  return { amount: null, currency: null, note: 'Not known: may be a cedi tab' };
}

/**
 * The revenue figures, only when they are the chosen period's: while another
 * period's answer is all there is, they are loading (never shown under the
 * new label); an answer for a period not asked for is a failure.
 * @param {{ value?: any, failed?: boolean, fetching?: boolean }} read   from useRead(useProfitBreakdown(period), readProfit)
 * @param {string} period
 * @returns {{ value: any, loading: boolean, failed: boolean }}
 */
export function profitForPeriod(read, period) {
  if (read.failed) return { value: null, loading: false, failed: true };
  if (read.value === undefined || read.value === null) return { value: null, loading: true, failed: false };
  if (read.value.period !== period) return { value: null, loading: Boolean(read.fetching), failed: !read.fetching };
  return { value: read.value, loading: false, failed: false };
}

// ── Counts for the queues ────────────────────────────────────────────────────
// Offset page 1 of the Phase-I list endpoints carries pagination.total
// (utils/pagination.buildPageEnvelope; escrow-disputes and the vendor list
// build their own { total }):
//   GET /api/admin/kyc/pending?page=1&limit=1          { applications, pagination: { total } }
//   GET /api/admin/payouts/needs-review?page=1&limit=1 { withdrawals, count, pagination: { total } }
//   GET /api/admin/escrow-disputes?status=X&page=1&limit=1  { disputes, pagination: { total } }
//   GET /api/vendor/applications?status=PENDING&limit=1     { applications, pagination: { total } }
//   GET /api/admin/withdrawals/pending?page=1&limit=1  { data: { pending, pagination: { total } } }

/** The exact total on page 1 of an offset list; null when it is not there. */
export function readTotal(body) {
  const p = isObj(body?.pagination) ? body.pagination : isObj(body?.data?.pagination) ? body.data.pagination : null;
  if (!p) return null;
  const total = toNumber(p.total);
  return total !== null && total >= 0 ? total : null;
}

// GET /api/admin/business-kyb?status=PENDING&limit=50 (users.view) →
// businessKybController.getKybQueue: { success, businesses, hasMore, nextCursor }
// (no total; at most 50 a page).
/** @returns {{ count: number, more: boolean } | null} */
export function readKybWaiting(body) {
  if (!isObj(body) || !Array.isArray(body.businesses)) return null;
  return { count: body.businesses.length, more: body.hasMore === true };
}

// ── Trades: GET /api/admin/disputes and /api/admin/trades/live ───────────────
// adminController.getAllDisputes / getLiveTrades → { success, disputes|trades:
// [Trade + user{id,username,email} + vendor{id,username,email} + messages[]],
// pagination: { nextCursor, hasMore, limit, page, total? } } (total on offset
// page 1 only). Trade has NO `amount`: it has amountFiat in `currency` (GHS,
// or USD on older trades) and amountCrypto in `crypto` (USDT by default).
// Trade.user is the buyer (BuyerRelation). Trade has no "disputed at": the
// only clock is createdAt, when the trade began.
// Message has no `sender`/`text`: senderId, messageType, content.
// A dispute row also carries frozenAmountUsdc (be-stage1 a8e5a94e): the
// amount a ruling settles, an exact string rounded down to 8 places, or null
// when the trade has no freeze.

/** One chat message of a trade, said by role. */
export function readTradeMessage(m, trade) {
  if (!isObj(m)) return null;
  const senderId = m.senderId ?? null;
  let who = 'other';
  if (m.messageType === 'ADMIN_INTERVENTION') who = 'admin';
  else if (senderId == null || m.messageType === 'SYSTEM_URGENCY') who = 'system';
  else if (trade && senderId === trade.userId) who = 'buyer';
  else if (trade && senderId === trade.vendorId) who = 'vendor';
  let text = str(m.content);
  if (m.deletedAt) text = 'This message was deleted.';
  else if (!text && m.e2eeEnvelope) text = 'Encrypted message (the server cannot read it).';
  else if (!text && str(m.mediaUrl)) text = `${str(m.mediaType) || 'File'} attached.`;
  return {
    id: String(m.id ?? ''),
    who,
    kind: str(m.messageType) || 'TEXT',
    text: text || '',
    at: when(m.createdAt),
    mediaUrl: str(m.mediaUrl),
  };
}

/** One trade as the operator reads it. */
export function readTrade(t) {
  if (!isObj(t) || t.id == null) return null;
  const party = (p) => (isObj(p) ? { id: p.id ?? null, username: str(p.username) } : null);
  const messages = Array.isArray(t.messages) ? t.messages.map((m) => readTradeMessage(m, t)).filter(Boolean) : [];
  return {
    id: t.id,
    status: str(t.status),
    type: str(t.type),
    crypto: str(t.crypto),
    amountCrypto: toNumber(t.amountCrypto),
    currency: str(t.currency),
    amountFiat: toNumber(t.amountFiat),
    paymentMethod: str(t.paymentMethod),
    proofUrl: str(t.proofUrl),
    createdAt: when(t.createdAt),
    paidAt: when(t.paidAt),
    buyer: party(t.user),
    vendor: party(t.vendor),
    messages,
    // GET /api/admin/disputes only: the exact USDC a ruling settles, as the
    // server sent it (a string, null, or absent from an older server). Read
    // in lib/moneyConfirm (readFrozenUsdc); never turned into a number here.
    frozenAmountUsdc: t.frozenAmountUsdc,
  };
}

function readTradeList(body, key) {
  if (!isObj(body) || !Array.isArray(body[key])) return null;
  const p = isObj(body.pagination) ? body.pagination : {};
  const items = body[key].map(readTrade).filter(Boolean);
  return {
    items,
    total: toNumber(p.total),
    hasMore: p.hasMore === true,
    nextCursor: p.nextCursor ?? null,
  };
}

export const readDisputeQueue = (body) => readTradeList(body, 'disputes');
export const readLiveTrades = (body) => readTradeList(body, 'trades');

/**
 * What else the loaded queue says about one dispute: the same buyer or vendor
 * in other disputes, and a large amount. Only from rows actually loaded.
 */
export function disputePatterns(items, item) {
  const out = [];
  if (!item) return out;
  const others = (items || []).filter((d) => d && d.id !== item.id);
  const buyerId = item.buyer?.id;
  const vendorId = item.vendor?.id;
  const sameBuyer = buyerId == null ? 0 : others.filter((d) => d.buyer?.id === buyerId).length;
  const sameVendor = vendorId == null ? 0 : others.filter((d) => d.vendor?.id === vendorId).length;
  if (sameBuyer > 0) {
    out.push({ level: sameBuyer >= 2 ? 'stop' : 'hold', label: `${item.buyer?.username || `Buyer #${buyerId}`} is in ${sameBuyer} other open dispute${sameBuyer === 1 ? '' : 's'}.` });
  }
  if (sameVendor > 0) {
    out.push({ level: sameVendor >= 2 ? 'stop' : 'hold', label: `${item.vendor?.username || `Vendor #${vendorId}`} is in ${sameVendor} other open dispute${sameVendor === 1 ? '' : 's'}.` });
  }
  const stable = ['USDC', 'USDT'].includes(String(item.crypto || '').toUpperCase());
  if (stable && item.amountCrypto !== null && item.amountCrypto >= 5000) {
    out.push({ level: 'hold', label: `Large trade: ${moneyHeld(item.amountCrypto, item.crypto)}.` });
  }
  return out;
}

/** The ruling a dispute is given, as the backend checks it (routes/adminRoutes.js + disputeResolutionService). */
export function checkTradeRuling({ ruling, reason, buyerPercent }) {
  if (!['BUYER_WINS', 'VENDOR_WINS', 'SPLIT'].includes(ruling)) return 'Choose a ruling.';
  if (!reason || reason.trim().length < 10) return 'The reason must be at least 10 characters.';
  if (ruling === 'SPLIT') {
    const p = Number(buyerPercent);
    if (!Number.isInteger(p) || p < 0 || p > 100) return 'The buyer share must be a whole percent from 0 to 100.';
  }
  return null;
}
/** A SPLIT outside 5–95% needs `override: true` (else 422 EXTREME_RULING_REQUIRES_OVERRIDE). */
export const isExtremeSplit = (pct) => Number(pct) < 5 || Number(pct) > 95;

// ── Escrow: GET /api/admin/escrow-disputes?status=&page=&limit= (disputes.view)
// adminController.getEscrowDisputes → { success, disputes: [EscrowDispute +
// escrow (SmartEscrow + ticket{id,name,status} + payer{id,username} +
// payee{id,username}) + raisedBy{id,username} + assignedTo{id,username}|null],
// pagination: { page, limit, total, totalPages } }. Status is one of
// PENDING | ASSIGNED | UNDER_REVIEW | RESOLVED. SmartEscrow money is in
// cedis when its `currency` is 'GHS' (amountGhs, feeGhs; amountUsdc is null),
// and in USDC otherwise (amountUsdc, feeUsdc). payerPct/payeePct are Decimals
// (numbers) or null.

export const ESCROW_DISPUTE_STATUSES = ['PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'RESOLVED'];

/**
 * What an escrow holds and its fee, in the currency it is held in. A cedi
 * escrow whose amount was not sent is a cedi escrow of an unknown amount,
 * never its USDC column.
 * @param {any} e   a SmartEscrow row
 * @returns {{ amount: number | null, fee: number | null, currency: 'GHS' | 'USDC' }}
 */
export function escrowHeld(e) {
  if (String(e?.currency ?? '').toUpperCase() === 'GHS') {
    return { amount: toNumber(e.amountGhs), fee: toNumber(e.feeGhs), currency: 'GHS' };
  }
  return { amount: toNumber(e?.amountUsdc), fee: toNumber(e?.feeUsdc), currency: 'USDC' };
}

export function readEscrowDispute(d) {
  if (!isObj(d) || d.id == null) return null;
  const e = isObj(d.escrow) ? d.escrow : null;
  const party = (p) => (isObj(p) ? { id: p.id ?? null, username: str(p.username) } : null);
  return {
    id: String(d.id),
    escrowId: str(String(d.escrowId ?? '')),
    status: str(d.status),
    reason: str(d.reason),
    // Pictures the person sent with the dispute. Kept as sent: the page opens only web addresses.
    pictures: Array.isArray(d.evidenceUrls) ? d.evidenceUrls.filter((u) => typeof u === 'string' && u.trim()) : [],
    // What the money was for, by the number both sides know. Null on a server that does not send it.
    about: isObj(d.about) ? { kind: str(d.about.kind), reference: str(d.about.reference), businessName: str(d.about.businessName) } : null,
    ruling: str(d.ruling),
    rulingNotes: str(d.rulingNotes),
    payerPct: toNumber(d.payerPct),
    payeePct: toNumber(d.payeePct),
    createdAt: when(d.createdAt),
    resolvedAt: when(d.resolvedAt),
    raisedBy: party(d.raisedBy),
    assignedTo: party(d.assignedTo),
    escrow: e ? {
      status: str(e.status),
      amountUsdc: toNumber(e.amountUsdc),
      feeUsdc: toNumber(e.feeUsdc),
      held: escrowHeld(e),
      fundedAt: when(e.fundedAt),
      payer: party(e.payer),
      payee: party(e.payee),
      ticketName: isObj(e.ticket) ? str(e.ticket.name) : null,
      ticketStatus: isObj(e.ticket) ? str(e.ticket.status) : null,
    } : null,
  };
}

export function readEscrowDisputes(body) {
  if (!isObj(body) || !Array.isArray(body.disputes) || !isObj(body.pagination)) return null;
  const p = body.pagination;
  return {
    items: body.disputes.map(readEscrowDispute).filter(Boolean),
    page: toNumber(p.page) ?? 1,
    totalPages: toNumber(p.totalPages) ?? 1,
    total: toNumber(p.total),
  };
}

/**
 * The body POST /api/admin/escrow-disputes/:id/resolve takes, or why not.
 * @returns {{ error: string | null, body: { ruling: string, rulingNotes: string, payerPct: number, payeePct: number } | null }}
 */
export function escrowRulingBody({ ruling, notes, payerPct }) {
  const no = (error) => ({ error, body: null });
  if (!['FULL_RELEASE', 'FULL_REFUND', 'SPLIT'].includes(ruling)) return no('Choose a ruling.');
  if (!notes || !notes.trim()) return no('Write the ruling notes; they are kept with the ruling.');
  if (ruling === 'SPLIT') {
    const p = Number(payerPct);
    if (!Number.isFinite(p) || p < 0 || p > 100) return no('The payer share must be from 0 to 100.');
    return { error: null, body: { ruling, rulingNotes: notes.trim(), payerPct: p, payeePct: 100 - p } };
  }
  return {
    error: null,
    body: {
      ruling,
      rulingNotes: notes.trim(),
      payerPct: ruling === 'FULL_REFUND' ? 100 : 0,
      payeePct: ruling === 'FULL_RELEASE' ? 100 : 0,
    },
  };
}

// ── Notifications: the queues, read into one feed ────────────────────────────
// There is no admin notification table: the feed is gathered from each queue.

// GET /api/admin/withdrawals/pending?page=1&limit=100 (withdrawals.review) →
// { success, data: { pending: [Withdrawal + user{...}], frozen, counts,
// pagination: { total, hasMore, ... } } }.
// GET /api/admin/payouts/needs-review?page=1&limit=100 (withdrawals.review) →
// { success, withdrawals: [Withdrawal + user + manualReview], count, pagination }.
// A Withdrawal is USDC (`amount`) unless settlementCurrency is 'GHS_NATIVE':
// then `amount` is 0 and the money is `amountGhs` (cedis).

export function withdrawalMoney(w) {
  if (!isObj(w)) return { amount: null, currency: null };
  if (String(w.settlementCurrency || '').toUpperCase() === 'GHS_NATIVE' || (toNumber(w.amountGhs) !== null && toNumber(w.amount) === 0)) {
    return { amount: toNumber(w.amountGhs), currency: 'GHS' };
  }
  return { amount: toNumber(w.amount), currency: 'USDC' };
}

function listWithTotal(rows, pagination) {
  const p = isObj(pagination) ? pagination : {};
  return { items: rows.filter(isObj), total: toNumber(p.total) };
}

export function readPendingWithdrawals(body) {
  const d = body?.data;
  if (!isObj(d) || !Array.isArray(d.pending)) return null;
  return listWithTotal(d.pending, d.pagination);
}

export function readNeedsReview(body) {
  if (!isObj(body) || !Array.isArray(body.withdrawals)) return null;
  return listWithTotal(body.withdrawals, body.pagination);
}

// GET /api/admin/kyc/pending?page=1&limit=100 (users.view) → { success,
// applications: [{ id, username, email, legalName, idType, idNumber,
// idImageFront, idImageBack, kycStatus, createdAt (the ACCOUNT's) }], pagination }.
export function readPendingKyc(body) {
  if (!isObj(body) || !Array.isArray(body.applications)) return null;
  return listWithTotal(body.applications, body.pagination);
}

// GET /api/vendor/applications?status=PENDING&page=1&limit=50 (admin) →
// vendorApplicationController.listApplications: { success, applications:
// [VendorApplication + user{id,username,email,...}], pagination: { total, page, limit, pages } }.
export function readVendorApplications(body) {
  if (!isObj(body) || !Array.isArray(body.applications)) return null;
  return listWithTotal(body.applications, body.pagination);
}

// GET /api/admin/proof-of-residency/queue (admin) → { success, data: { queue:
// [{ id, username, email, proofOfResidencyUrl, proofOfResidencyStatus,
// proofOfResidencySubmittedAt }] } } (50 at most, oldest first).
export function readResidencyQueue(body) {
  if (!isObj(body?.data) || !Array.isArray(body.data.queue)) return null;
  return { items: body.data.queue.filter(isObj), total: null };
}

// GET /api/admin/war-room/alerts?acknowledged=true|false&take=50 (admin) →
// { success, data: { alerts: [AdminWarRoomAlert] } }: alertType, susuGroupId,
// payload (JSON, `summary` when the service wrote one), acknowledgedAt,
// resolution, resolvedAt.
export function readWarRoomAlerts(body) {
  if (!isObj(body?.data) || !Array.isArray(body.data.alerts)) return null;
  return { items: body.data.alerts.filter(isObj), total: null };
}

// GET /api/admin/disputes/resolutions?limit=20 (disputes.view) → { success,
// data: [DisputeResolution + trade{ id, userId, vendorId, amountCrypto, type }] }
// — `data` is the array itself (the old hook looked for data.resolutions and
// always found nothing). buyerAmount/vendorAmount/totalEscrow are USDC.
export function readResolutions(body) {
  if (!isObj(body) || !Array.isArray(body.data)) return null;
  return { items: body.data.filter(isObj), total: null };
}

// Open escrow disputes come from readEscrowDisputes (status != RESOLVED).

const SUSU_LABEL = {
  ADMIN_DEFAULT: 'An admin default',
  MASS_DEFAULT_THRESHOLD: 'Mass default',
  ESCROW_DIVERSION: 'Escrow diversion',
  VOUCH_SLASH_TX_FAILURE: 'Vouch slash failed on chain',
};

const SEVERITY_RANK = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

/**
 * One feed from the queues. `sources` maps a source key to the reader's
 * answer ({ items }) or null when that queue failed or is not loaded. A
 * failed queue gives no items; the page says it failed, never "all clear".
 * @param {Record<string, { items: any[] } | null | undefined>} sources
 */
export function buildFeed(sources) {
  /** @type {any[]} */
  const out = [];
  const each = (key, fn) => { const s = sources[key]; if (s && Array.isArray(s.items)) s.items.forEach((x) => { const n = fn(x); if (n) out.push(n); }); };

  each('withdrawals', (w) => {
    const m = withdrawalMoney(w);
    return {
      id: `withdrawal:${w.id}`, source: 'WITHDRAWAL', status: 'open',
      severity: m.currency === 'USDC' && (m.amount ?? 0) >= 500 ? 'HIGH' : 'MEDIUM',
      title: `Withdrawal waiting: ${money(m.amount, m.currency)}`,
      description: [w.user?.username ? `@${w.user.username}` : `User #${w.userId ?? '?'}`, str(w.payoutMethod), str(w.network)].filter(Boolean).join(' · '),
      createdAt: when(w.createdAt), route: '/withdrawals',
      details: [['Destination', str(w.destination)], ['Customer KYC', str(w.user?.kycStatus)], ['Withdrawal', `#${w.id}`]],
    };
  });
  each('needsReview', (w) => {
    const m = withdrawalMoney(w);
    const reasons = Array.isArray(w.manualReview?.reasons) ? w.manualReview.reasons.map((r) => (typeof r === 'string' ? r : str(r?.reason) || str(r?.code))).filter(Boolean) : [];
    return {
      id: `payout-review:${w.id}`, source: 'WITHDRAWAL', status: 'open', severity: 'HIGH',
      title: `Payout needs a manual review: ${money(m.amount, m.currency)}`,
      description: [w.user?.username ? `@${w.user.username}` : `User #${w.userId ?? '?'}`, str(w.payoutMethod)].filter(Boolean).join(' · '),
      createdAt: when(w.updatedAt) || when(w.createdAt), route: '/withdrawals',
      details: [['Why it is parked', reasons.join('; ') || null], ['Destination', str(w.destination)], ['Withdrawal', `#${w.id}`]],
    };
  });
  each('disputes', (t) => ({
    id: `dispute:${t.id}`, source: 'DISPUTE', status: 'open', severity: 'HIGH',
    title: `Trade #${t.id} in dispute: ${money(t.amountFiat, t.currency)}`,
    description: `${t.buyer?.username ? `@${t.buyer.username}` : 'Buyer'} with ${t.vendor?.username ? `@${t.vendor.username}` : 'vendor'}${hidesCurrency(t.crypto) ? '' : ` · ${money(t.amountCrypto, t.crypto)}`}`,
    createdAt: t.createdAt, route: '/war-room',
    details: [['Payment method', t.paymentMethod], ['Trade began', t.createdAt]],
  }));
  each('escrow', (d) => (d.status === 'RESOLVED' ? null : {
    id: `escrow-dispute:${d.id}`, source: 'ESCROW', status: 'open', severity: d.status === 'PENDING' ? 'HIGH' : 'MEDIUM',
    title: `Escrow dispute ${d.status === 'PENDING' ? 'waiting' : d.status === 'ASSIGNED' ? 'assigned' : 'under review'}: ${money(d.escrow?.held?.amount, d.escrow?.held?.currency)}`,
    description: `${d.escrow?.payer?.username ? `@${d.escrow.payer.username}` : 'Payer'} → ${d.escrow?.payee?.username ? `@${d.escrow.payee.username}` : 'payee'}${d.reason ? ` · ${d.reason}` : ''}`,
    createdAt: d.createdAt, route: '/escrow-disputes',
    details: [['Raised by', d.raisedBy?.username ? `@${d.raisedBy.username}` : null], ['Assigned to', d.assignedTo?.username ? `@${d.assignedTo.username}` : 'Nobody yet']],
  }));
  each('resolutions', (r) => ({
    id: `dispute-resolution:${r.id ?? r.tradeId}`, source: 'DISPUTE', status: 'resolved', severity: 'LOW',
    title: `Trade #${r.tradeId ?? '?'} ruled: ${String(r.ruling || '').replace(/_/g, ' ').toLowerCase() || 'ruling'}`,
    // The settled amounts are sent in USDC only.
    description: usdcOn()
      ? `Buyer ${money(r.buyerAmount, 'USDC')} · vendor ${money(r.vendorAmount, 'USDC')}${r.status ? ` · ${String(r.status).toLowerCase()}` : ''}`
      : [r.status ? String(r.status).toLowerCase() : null, NOT_IN_CEDIS.toLowerCase()].filter(Boolean).join(' · '),
    createdAt: when(r.executedAt) || when(r.createdAt), route: '/war-room',
    details: [['Reason', str(r.reason)], ...(usdcOn() ? [['Escrow at ruling', money(r.totalEscrow, 'USDC')]] : [])],
  }));
  each('susu', (a) => {
    const resolved = !!a.resolution;
    return {
      id: `warroom:${a.id}`, source: 'SUSU', status: resolved ? 'resolved' : 'open', severity: resolved ? 'LOW' : 'CRITICAL',
      title: `Susu incident: ${SUSU_LABEL[a.alertType] || String(a.alertType || 'alert').replace(/_/g, ' ').toLowerCase()}`,
      description: [str(a.payload?.summary), a.susuGroupId ? `group ${String(a.susuGroupId).slice(0, 8)}` : null, a.acknowledgedAt && !resolved ? 'acknowledged' : null].filter(Boolean).join(' · '),
      createdAt: when(a.createdAt), route: '/susu-incidents',
      details: [['Resolution', str(a.resolution)], ['Acknowledged', when(a.acknowledgedAt)]],
    };
  });
  each('kyc', (k) => ({
    id: `kyc:${k.id}`, source: 'KYC', status: 'open', severity: 'MEDIUM',
    title: `Identity check: ${str(k.legalName) || (k.username ? `@${k.username}` : `user #${k.id}`)}`,
    description: [k.username ? `@${k.username}` : null, str(k.email), str(k.idType)].filter(Boolean).join(' · '),
    // createdAt here is when the ACCOUNT was made; the queue sends no submission time.
    createdAt: null, accountCreatedAt: when(k.createdAt), route: '/users',
    details: [['Account created', when(k.createdAt)]],
  }));
  each('vendors', (a) => ({
    id: `vendor:${a.id}`, source: 'VENDOR', status: 'open', severity: 'MEDIUM',
    title: `Vendor application: ${str(a.legalName) || (a.user?.username ? `@${a.user.username}` : 'applicant')}`,
    description: [a.user?.username ? `@${a.user.username}` : null, str(a.user?.email), str(a.country)].filter(Boolean).join(' · '),
    createdAt: when(a.createdAt), route: '/users',
    details: [['Monthly volume', str(a.monthlyVolumeEstimate)], ...(usdcOn() ? [['Collateral', money(a.collateralAmount, 'USDC')]] : [])],
  }));
  each('residency', (s) => ({
    id: `por:${s.id}`, source: 'RESIDENCY', status: 'open', severity: 'MEDIUM',
    title: `Proof of residency: ${s.username ? `@${s.username}` : `user #${s.id}`}`,
    description: str(s.email) || '',
    createdAt: when(s.proofOfResidencySubmittedAt), route: '/residency-queue',
    details: [],
  }));

  const byId = new Map();
  for (const n of out) if (!byId.has(n.id)) byId.set(n.id, n);
  const at = (n) => (n.createdAt ? new Date(n.createdAt).getTime() : 0);
  return [...byId.values()].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    const sev = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
    return sev !== 0 ? sev : at(b) - at(a);
  });
}

// ── Audit Log ────────────────────────────────────────────────────────────────
// GET /api/admin/audit-log/general?page=&limit=&action=&targetType=&actorId=
// (audit.view) → adminController.getAuditLog: { success, auditLog: [{ id,
// actorId, actorName, action, targetType, targetId, metadata, ipAddress,
// createdAt }], pagination: { page, limit, total, totalPages, hasNext } }.
// GET /api/admin/audit-log?page=&limit=&action=&targetType=&adminId=
// (audit.view) → adminSettingsController.getAuditLog: { success, logs: [{ id,
// adminId, adminName, action, targetType, targetId, changes, createdAt }],
// pagination: { page, limit, total, totalPages } }. `changes` is mostly
// { field: { old, new } }; the Fee Lab writes { reason, items: [{ key, old,
// new }] }; money settings write { key, new, reason, ... }.
// Neither takes a free-text search: filters are exact.

const brief = (v) => {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return '[object]'; } }
  return String(v);
};

/** { field: { old, new } } and friends → [{ field, from?, to?, value? }]. */
export function readChanges(changes) {
  if (!isObj(changes)) return [];
  /** @type {Array<{ field: string, from?: string, to?: string, value?: string }>} */
  const rows = [];
  for (const [field, v] of Object.entries(changes)) {
    if (field === 'items' && Array.isArray(v)) {
      v.filter(isObj).forEach((it) => rows.push({ field: String(it.key ?? it.target ?? 'item'), from: brief(it.old), to: brief(it.new) }));
    } else if (isObj(v) && ('old' in v || 'new' in v)) {
      rows.push({ field, from: brief(v.old), to: brief(v.new) });
    } else {
      rows.push({ field, value: brief(v) });
    }
  }
  return rows;
}

function readPage(p) {
  const pg = isObj(p) ? p : {};
  const page = toNumber(pg.page) ?? 1;
  const totalPages = Math.max(toNumber(pg.totalPages) ?? 1, 1);
  return { page, totalPages, total: toNumber(pg.total), more: page < totalPages };
}

export function readGeneralAudit(body) {
  if (!isObj(body) || !Array.isArray(body.auditLog)) return null;
  return {
    rows: body.auditLog.filter(isObj).map((r) => ({
      id: String(r.id ?? ''),
      at: when(r.createdAt),
      who: str(r.actorName) || (r.actorId == null ? 'System' : `Admin #${r.actorId}`),
      whoId: r.actorId ?? null,
      action: str(r.action) || '—',
      targetType: str(r.targetType),
      targetId: r.targetId == null ? null : String(r.targetId),
      details: isObj(r.metadata) ? Object.entries(r.metadata).map(([k, v]) => ({ field: k, value: brief(v) })) : [],
      ip: str(r.ipAddress),
    })),
    ...readPage(body.pagination),
  };
}

/** Both logs as one (GET /audit-log/search). The server says only whether there is more, never how many. */
export function readAuditSearch(body) {
  if (!isObj(body) || !Array.isArray(body.rows)) return null;
  return {
    rows: body.rows.filter(isObj).map((r) => ({
      id: `${r.log}:${r.id}`,
      at: when(r.createdAt),
      who: str(r.actorName) || (r.actorId == null ? 'System' : `Admin #${r.actorId}`),
      whoId: r.actorId ?? null,
      action: str(r.action) || '—',
      targetType: str(r.targetType),
      targetId: r.targetId == null ? null : String(r.targetId),
      details: readChanges(r.details),
      ip: null,
    })),
    page: null,
    totalPages: null,
    total: null,
    more: body.more === true,
  };
}

export function readSettingsAudit(body) {
  if (!isObj(body) || !Array.isArray(body.logs)) return null;
  return {
    rows: body.logs.filter(isObj).map((r) => ({
      id: String(r.id ?? ''),
      at: when(r.createdAt),
      who: str(r.adminName) || (r.adminId == null ? 'System' : `Admin #${r.adminId}`),
      whoId: r.adminId ?? null,
      action: str(r.action) || '—',
      targetType: str(r.targetType),
      targetId: r.targetId == null ? null : String(r.targetId),
      details: readChanges(r.changes),
      ip: null,
    })),
    ...readPage(body.pagination),
  };
}

/** One CSV row's cells for an audit row (both logs). */
export function auditCsvCells(row) {
  const details = row.details.map((d) => (d.value !== undefined ? `${d.field}: ${d.value}` : `${d.field}: ${d.from} -> ${d.to}`)).join('; ');
  return [row.at || '', row.who, row.whoId ?? '', row.action, row.targetType || '', row.targetId || '', details, row.ip || ''];
}

export function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
