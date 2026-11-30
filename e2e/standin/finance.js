// e2e/standin/finance.js
// The money pages' server, standing in for the backend (main, fa2312d):
// Revenue, Withdrawals, Pool Monitor, Fee Lab, Fee Engine, Fee Profiles,
// Money Settings and Smart Escrow. Test infrastructure only. Each answer has
// the shape, the guard and the refusals of the route it stands for; the
// backend files are named beside each.
//
// `who.permissions`: absent or empty is a legacy full ADMIN (every right, as
// adminRbacController.checkAdminPermission grants it); otherwise the
// effective role's list, '*' for SUPER_ADMIN. (A `who.holds(...)` function,
// as the business harness passes, is used when there is one.) A missing right
// is refused as middleware/requireEffectivePermission refuses it (403).
//
// The second factor (middleware/require2FA), on the Fee Lab publish and on a
// money-setting change: the account has an authenticator; the codes 123456,
// 234567, 345678 and 456789 are accepted, each once (a code used again is
// refused 409 TOTP_REPLAYED, as src/services/totpStepClaimService refuses it);
// any other is refused 401 'Invalid 2FA token.'.
//
//   ?empty      queues and lists empty, no revenue (figures are true zeros)
//   ?fail=<feed>[,<feed>]  that feed answers 500. Feeds: profit, withdrawals,
//               health, payout-settings, fee-lab, fee-lab-history, settings,
//               settings-audit, fee-profiles, money-settings, money-history
//
// Routes shared with e2e/standin/ops.js (system-health, profit-breakdown,
// withdrawals/pending, audit-log) answer the same shapes under the same feed
// names; whichever is wired first answers.
import { ok, created, notFound, invalid, daysAgo, hoursAgo, minutesAgo, inDays, PEOPLE } from './kit.js';

const handle = (name) => name.toLowerCase().replace(/\s+/g, '_');
const USERS = PEOPLE.map((name, i) => ({ id: 200 + i, username: handle(name), email: `${handle(name).replace('_', '.')}@example.com` }));
const sp = (url) => new URL(url, 'http://standin.local').searchParams;
const DAY = 86_400_000;
const round = (n, d = 8) => Number(Number(n).toFixed(d));
const EXACT = /^\d+(\.\d{1,8})?$/;

/** @param {{ isAdmin?: boolean, permissions?: string[], holds?: Function }} who */
function rights(who) {
  return (permission) => {
    if (typeof who?.holds === 'function') return Boolean(who.holds(permission));
    const list = Array.isArray(who?.permissions) ? who.permissions : [];
    return list.length === 0 || list.includes('*') || list.includes(permission);
  };
}

export function financeStandIn(q, who = { isAdmin: true, permissions: [] }) {
  const empty = q?.has?.('empty');
  const holds = rights(who);
  const isAdmin = who?.isAdmin !== false;
  // middleware/require2FA.js for an account with an authenticator.
  const GOOD_CODES = new Set(['123456', '234567', '345678', '456789']);
  const usedCodes = new Set();
  /** @returns {{ status: number, body: object } | null} null when the factor passes */
  const secondFactor = (/** @type {any} */ body) => {
    if (!body?.totpToken) return { status: 401, body: { success: false, code: '2FA_REQUIRED', message: 'Two-factor authentication token required for this operation.' } };
    const code = String(body.totpToken).trim();
    if (!GOOD_CODES.has(code)) return { status: 401, body: { success: false, message: 'Invalid 2FA token.' } };
    if (usedCodes.has(code)) return { status: 409, body: { success: false, code: 'TOTP_REPLAYED', message: 'This authenticator code has already been used. Wait for the next code and try again.' } };
    usedCodes.add(code);
    return null;
  };
  // routes/adminRoutes.js: router.use(protect, adminOnly) before every gate.
  const adminOnly = (fn) => (m, b, url) => (isAdmin ? fn(m, b, url) : { status: 403, body: { success: false, message: 'Admin access required.' } });
  // middleware/requireEffectivePermission.js
  const gate = (permission, fn) => (m, b, url) => (holds(permission) ? fn(m, b, url) : {
    status: 403, body: { success: false, message: `Admin permission required: ${permission}`, requiredPermissions: [permission], yourRole: 'FINANCE_ADMIN' },
  });

  // ── Global settings (controllers/adminSettingsController.getSettings) ─────
  const settings = {
    p2pFeePct: 0.02, bankMargin: 0.03, thirdPartyMargin: 0.02, vendorShareUnder1k: 0.4, vendorShareOver1k: 0.5,
    tierThreshold: 1000, vendorMinCollateral: 500, baseExitFeePct: 0.02, fiatWithdrawalFeePct: 0.02,
    cryptoWithdrawalFeePct: 0.01, cryptoPlatformFeePct: 0.005,
    withdrawalFeeByRiskTier: { STANDARD: 0.02, TRUSTED: 0.005, HIGH_RISK: 0.05 },
    feeByPaymentMethod: { ZELLE: 0.02, CASHAPP: 0.02, APPLE_PAY: 0.025, GOOGLE_PAY: 0.025, VENMO: 0.025, PAYPAL: 0.04, WISE: 0.02, REVOLUT: 0.025, WESTERN_UNION: 0.015, WIRE_TRANSFER: 0.015 },
    supportedPaymentMethods: [
      { key: 'ZELLE', label: 'Zelle', riskLevel: 'LOW', requiredFields: [{ name: 'email', label: 'Zelle Email', type: 'email', placeholder: 'you@email.com' }] },
      { key: 'CASHAPP', label: 'CashApp', riskLevel: 'LOW', requiredFields: [{ name: 'cashtag', label: '$Cashtag', type: 'text', placeholder: '$YourTag' }] },
      { key: 'PAYPAL', label: 'PayPal', riskLevel: 'HIGH', requiredFields: [{ name: 'email', label: 'PayPal Email', type: 'email', placeholder: 'you@email.com' }] },
      { key: 'WISE', label: 'Wise', riskLevel: 'LOW', requiredFields: [{ name: 'email', label: 'Wise Email', type: 'email', placeholder: 'you@email.com' }] },
      { key: 'WIRE_TRANSFER', label: 'Wire Transfer', riskLevel: 'LOW', requiredFields: [{ name: 'bankName', label: 'Bank Name', type: 'text', placeholder: 'GCB Bank' }] },
    ],
    gasFeeTrc20: 1, gasFeeErc20: 5, gasFeeBep20: 0.3,
    autoPayoutEnabled: true, autoPayoutThresholdUsdc: 100, autoPayoutMaxAmountUsdc: 1000, autoPayoutIntervalMs: 300000,
    liveUsdToGhs: 12.5, liveRetailRate: 15.42, liveCorporateRate: 15.3, liveRateSource: 'KOTANI_PAY',
    lastRateSync: hoursAgo(2), lastExternalSync: hoursAgo(2), lastAdminSetAt: null, lastEchoAt: null,
    minAppVersion: '1.4.0', forceUpdateUrl: 'https://play.google.com/store/apps/details?id=com.azaman.app', updateMessage: 'A new version of Azaman is available.',
    susuProfitPct: 0.03, smartEscrowFeePct: 0.005, escrowDraftExpiryHours: 24, escrowFundedExpiryDays: 30,
    businessInvoiceFeePct: 0.015,
  };
  // The Fee Lab's GlobalSettings targets (adminSettingsController FEE_LAB_OWNED).
  const OWNED = ['smartEscrowFeePct', 'businessInvoiceFeePct', 'cryptoPlatformFeePct', 'p2pFeePct', 'susuProfitPct'];
  const OWNED_MAPS = { withdrawalFeeByRiskTier: ['STANDARD', 'TRUSTED', 'HIGH_RISK'], feeByPaymentMethod: Object.keys(settings.feeByPaymentMethod) };

  // ── The settings trail (AdminSettingsAuditLog) ───────────────────────────
  const auditLogs = [
    { id: 9, adminId: 3, adminName: 'kofi_boateng', action: 'UPDATE_SETTINGS', targetType: 'FEE_LAB', targetId: 'b1d4c2e0-1', createdAt: daysAgo(2), changes: { reason: 'Escrow fee back to its launch rate', items: [{ key: 'fee.escrow.pct', target: { kind: 'globalSettings', field: 'smartEscrowFeePct' }, old: 75, new: 50 }] } },
    { id: 8, adminId: 2, adminName: 'ama_owusu', action: 'UPDATE_SETTINGS', targetType: 'GLOBAL_SETTINGS', targetId: '1', createdAt: daysAgo(5), changes: { escrowDraftExpiryHours: { old: 48, new: 24 } } },
    { id: 7, adminId: 2, adminName: 'ama_owusu', action: 'UPDATE_SETTINGS', targetType: 'MONEY_SETTING', targetId: 'quoteTtl.payment_topup', createdAt: daysAgo(8), changes: { key: 'quoteTtl.payment_topup', kind: 'int', new: '45', reason: 'Match the provider window' } },
    { id: 6, adminId: 4, adminName: 'efua_mensah', action: 'UPDATE_SETTINGS', targetType: 'GLOBAL_SETTINGS', targetId: '1', createdAt: daysAgo(12), changes: { vendorShareUnder1k: { old: 0.35, new: 0.4 }, bankMargin: { old: 0.035, new: 0.03 } } },
  ];
  let auditId = 10;
  const logSettings = (targetType, targetId, changes) => auditLogs.unshift({ id: auditId++, adminId: 1, adminName: 'ops', action: 'UPDATE_SETTINGS', targetType, targetId, createdAt: new Date().toISOString(), changes });

  // ── Revenue (controllers/adminProfitBreakdownController) ─────────────────
  const SOURCES = { P2P_MARGIN: 41.2, EXIT_FEE: 18.6, SMART_ESCROW_FEE: 9.4, WITHDRAWAL_FEE: 6.1, BUSINESS_INVOICE_FEE: 3.3, SUSU_FEE: 2.2 };
  const PERIOD_DAYS = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 };
  function breakdown(period) {
    const days = PERIOD_DAYS[period];
    const now = new Date();
    const from = new Date(now.getTime() - days * DAY);
    const dates = [];
    for (let t = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()); ; t += DAY) {
      const key = new Date(t).toISOString().slice(0, 10);
      dates.push(key);
      if (key >= now.toISOString().slice(0, 10)) break;
    }
    const sourceBreakdown = {};
    const daily = dates.map(() => ({ profit: 0, bySource: {} }));
    let total = 0;
    let count = 0;
    if (!empty) {
      Object.entries(SOURCES).forEach(([source, perDay], si) => {
        let sum = 0; let n = 0;
        dates.forEach((_, di) => {
          const v = round(perDay * (0.55 + ((di * 7 + si * 3) % 10) / 10), 6);
          daily[di].profit = round(daily[di].profit + v, 6);
          daily[di].bySource[source] = v;
          sum += v; n += 2 + ((di + si) % 4);
        });
        const reversed = source === 'SMART_ESCROW_FEE' ? round(Math.min(sum, 4.5), 6) : 0;
        if (reversed) { daily[daily.length - 1].profit = round(daily[daily.length - 1].profit - reversed, 6); }
        sourceBreakdown[source] = { totalUsdc: round(sum - reversed, 6), count: n, grossUsdc: round(sum, 6), reversedUsdc: reversed, reversalCount: reversed ? 1 : 0 };
        total += sum - reversed; count += n;
      });
    }
    return {
      pools: { profitFees: 4200.25, fiatPool: 310500, fiatPoolUnit: 'GHS', fiatPoolRegime: 'GHS_AUTHORITY', hotWallet: 8120.4, masterCrypto: 52040.5 },
      sourceBreakdown,
      dailyPnl: dates.map((date, i) => ({ date, profit: daily[i].profit, volume: empty ? null : round(1800 + i * 37.5, 2), users: empty ? null : 40 + (i % 9), bySource: daily[i].bySource })),
      totalProfit: round(total, 6),
      totalTransactions: count,
      reversals: empty ? { totalUsdc: 0, count: 0 } : { totalUsdc: 4.5, count: 1 },
      excluded: empty ? { totalUsdc: 0, count: 0, items: [] } : {
        totalUsdc: 1840.75, count: 23,
        items: [
          { key: 'cashout_principal', source: 'EXIT_FEE', label: 'Cash-out principal', reason: 'The customer’s own money paid out to mobile money; only the fee is Azaman’s.', totalUsdc: 1620.5, count: 18 },
          { key: 'referrer_share', source: 'EXIT_FEE', label: 'Referrer’s half of exit fees', reason: 'Paid on to the person who referred the customer.', totalUsdc: 20.25, count: 4 },
          { key: 'fiat_pool_transfer', source: 'LIQUIDATION', label: 'Profit moved to the fiat pool', reason: 'Azaman’s money moved between its own pools, not earned.', totalUsdc: 200, count: 1 },
        ],
      },
      period: { key: period, from: from.toISOString(), to: now.toISOString() },
    };
  }

  // ── Withdrawals (controllers/adminController getPendingWithdrawals) ──────
  const ACCOUNT = (i, over = {}) => {
    const u = USERS[i % USERS.length];
    return { id: u.id, username: u.username, email: u.email, kycStatus: 'VERIFIED', banStatus: 'ACTIVE', strikeCount: 0, tradesCompleted: 42, ...over };
  };
  const pending = empty ? [] : [
    { id: 5108, amount: 180, payoutMethod: 'BINANCE_ID', network: null, destination: '387221904', user: ACCOUNT(0), hours: 2 },
    { id: 5107, amount: 0, amountGhs: 1250, settlementCurrency: 'GHS_NATIVE', payoutMethod: 'MOMO', network: 'MTN', destination: '0244 123 456', user: ACCOUNT(1), hours: 3 },
    { id: 5106, amount: 6400, payoutMethod: 'CRYPTO', network: 'TRC20', destination: 'TQ7m3Q1hY8a9xZ2b6V5Fh8dP4WkR1sT9nB', user: ACCOUNT(2, { kycStatus: 'PENDING', tradesCompleted: 3 }), hours: 5 },
    { id: 5105, amount: 12500, payoutMethod: 'BANK', network: null, destination: '********4417', user: ACCOUNT(3, { tradesCompleted: 160 }), hours: 9 },
    { id: 5104, amount: 0, amountGhs: 18400, settlementCurrency: 'GHS_NATIVE', payoutMethod: 'BANK', network: 'GCB', destination: '********0932', user: ACCOUNT(4, { strikeCount: 2 }), hours: 26 },
    { id: 5103, amount: 75.5, payoutMethod: 'MTN_MOMO', network: 'TELECEL', destination: '0201 556 778', user: ACCOUNT(5, { banStatus: 'SUSPENDED', strikeCount: 3 }), hours: 30 },
    { id: 5102, amount: 940, payoutMethod: 'BINANCE_ID', network: null, destination: '551902773', user: ACCOUNT(6), hours: 50 },
  ].map((w) => ({
    id: w.id, amount: w.amount, amountGhs: w.amountGhs ?? null, settlementCurrency: w.settlementCurrency ?? null,
    payoutMethod: w.payoutMethod, network: w.network, destination: w.destination, transactionHistoryId: `th-${w.id}`,
    totalGasFee: 0, vendorGasShare: 0, adminGasShare: 0, status: 'PENDING', userId: w.user.id,
    createdAt: hoursAgo(w.hours), updatedAt: hoursAgo(w.hours), user: w.user,
  }));
  const frozen = empty ? [] : [{
    id: 'c9a1e1f2-7d3b-4a55-9c1e-0f2a3b4c5d6e', userId: USERS[7].id, type: 'WITHDRAWAL_FIAT', amountUsdc: 0, feeUsdc: 0,
    amountGhs: 640, settlementCurrency: 'GHS_NATIVE', status: 'FROZEN_DISPUTE', createdAt: daysAgo(3),
    user: { id: USERS[7].id, username: USERS[7].username, email: USERS[7].email },
  }];

  // ── Pools (getSystemHealth, getPayoutSettings) ───────────────────────────
  const pools = { masterCrypto: 52040.5, hotWallet: 8120.4, fiatPool: empty ? 0 : 61250, profitFees: 4200.25 };
  let logId = 1;

  // ── Fee Lab (services/feeLabService, src/lib/feeLabCatalog) ───────────────
  const pct = (key, label, field, live, extra = {}) => ({
    key, label, unit: 'bps', role: 'pct', segment: null, fallsBackTo: null, min: 0, max: 1000,
    publishable: true, notPublishableReason: null, writesTo: `GlobalSettings.${field}`, caveat: null, live, liveSource: null, ...extra,
  });
  const jsonPct = (key, label, field, path, segment, live, fallback) => pct(key, label, field, live, {
    segment, fallsBackTo: `GlobalSettings.${fallback}`, writesTo: `GlobalSettings.${field}.${path}`, liveSource: live == null ? 'fallback' : 'own',
  });
  const catalog = () => [
    {
      id: 'escrow.fee', flow: 'MARKETPLACE', name: 'Escrow and booking fee', status: 'LIVE',
      summary: 'Store orders paid with protection, hotel stays and transit seats paid in the app, and escrow deals.',
      when: 'When the escrow is funded', payer: 'The payer', refunds: ['Refunded when the escrow is cancelled before release.'], caveats: [],
      revenueSources: ['SMART_ESCROW_FEE'], cadence: 'per-transaction', hasVolume: true,
      params: [pct('fee.escrow.pct', 'Fee on the price', 'smartEscrowFeePct', Math.round(settings.smartEscrowFeePct * 10000))],
    },
    {
      id: 'business.invoice', flow: 'BUSINESS', name: 'Business invoice fee', status: 'LIVE',
      summary: 'A bill paid to a business through the app, tip included.', when: 'When the bill is paid', payer: 'The business',
      refunds: [], caveats: [], revenueSources: ['BUSINESS_INVOICE_FEE'], cadence: 'per-transaction', hasVolume: true,
      params: [pct('fee.invoice.pct', 'Fee on the bill and tip', 'businessInvoiceFeePct', Math.round(settings.businessInvoiceFeePct * 10000))],
    },
    {
      id: 'wallet.withdrawMomo', flow: 'WALLET', name: 'Cash-out to MoMo', status: 'LIVE',
      summary: 'Money taken out of the wallet to mobile money.', when: 'When the cash-out is requested', payer: 'The customer',
      refunds: ['Returned if the payout is refused.'], caveats: [], revenueSources: ['EXIT_FEE'], cadence: 'per-transaction', hasVolume: true,
      params: ['STANDARD', 'TRUSTED', 'HIGH_RISK'].map((t) => jsonPct(`fee.withdrawMomo.${t}`, `${t[0]}${t.slice(1).toLowerCase().replace('_', '-')} accounts`, 'withdrawalFeeByRiskTier', t, t,
        settings.withdrawalFeeByRiskTier[t] == null ? null : Math.round(settings.withdrawalFeeByRiskTier[t] * 10000), 'fiatWithdrawalFeePct')),
    },
    {
      id: 'wallet.platform', flow: 'WALLET', name: 'Wallet withdrawal platform fee', status: 'LIVE',
      summary: 'A percentage on every wallet withdrawal, on top of any network charge.', when: 'When the withdrawal is requested', payer: 'The customer',
      refunds: ['Returned if the withdrawal is refused.'], caveats: [], revenueSources: ['WITHDRAWAL_FEE'], cadence: 'per-transaction', hasVolume: true,
      params: [pct('fee.walletPlatform.pct', 'Fee on the amount', 'cryptoPlatformFeePct', Math.round(settings.cryptoPlatformFeePct * 10000))],
    },
    {
      id: 'p2p.trade', flow: 'P2P', name: 'P2P trade fee', status: 'LIVE',
      summary: 'Every completed P2P trade, by payment method.', when: 'When the trade completes', payer: 'Shared by buyer and vendor',
      refunds: ['Not charged on a cancelled trade.'], caveats: ['A Fee Profile that matches a trade replaces this rate.'], revenueSources: ['P2P_MARGIN'], cadence: 'per-transaction', hasVolume: true,
      params: [
        ...['ZELLE', 'PAYPAL', 'WISE'].map((m) => jsonPct(`fee.p2p.${m}`, m[0] + m.slice(1).toLowerCase(), 'feeByPaymentMethod', m, m, Math.round(settings.feeByPaymentMethod[m] * 10000), 'p2pFeePct')),
        pct('fee.p2p.default', 'Other methods', 'p2pFeePct', Math.round(settings.p2pFeePct * 10000), { segment: '*' }),
      ],
    },
    {
      id: 'savings.susu', flow: 'SAVINGS', name: 'Susu fee', status: 'LIVE',
      summary: 'A share of each susu pool when it pays out.', when: 'At each payout', payer: 'The susu group',
      refunds: [], caveats: [], revenueSources: ['SUSU_FEE'], cadence: 'per-transaction', hasVolume: false,
      params: [pct('fee.susu.pct', 'Fee on the pool', 'susuProfitPct', Math.round(settings.susuProfitPct * 10000))],
    },
    {
      id: 'business.plan', flow: 'BUSINESS', name: 'Business plan subscription', status: 'MODELED',
      summary: 'A monthly plan for businesses on the app (not charged today).', when: 'Each month', payer: 'The business',
      refunds: [], caveats: ['Not charged today: modelled only.'], revenueSources: [], cadence: 'monthly', hasVolume: false,
      params: [{ key: 'fee.plan.monthly', label: 'Price a month', unit: 'usdc', role: 'flat', segment: null, fallsBackTo: null, min: '0', max: '100', publishable: false, notPublishableReason: 'The app does not charge a plan yet.', writesTo: null, caveat: null, live: null, liveSource: null }],
    },
  ];
  const FLOWS = [
    { id: 'MARKETPLACE', label: 'Marketplace & bookings' }, { id: 'WALLET', label: 'Wallet: in, out and between people' },
    { id: 'P2P', label: 'P2P trading' }, { id: 'SAVINGS', label: 'Savings & Susu' }, { id: 'BUSINESS', label: 'Business tools' },
    { id: 'EXCHANGE', label: 'Exchange & currencies' },
  ];
  const EDGES = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000];
  const volume = (days, base, avg) => {
    const buckets = [3, 5, 6, 7, 8].map((b, i) => {
      const count = Math.round(base * days * (0.15 + i * 0.05));
      return { bucket: b, upToUsdc: EDGES[b] ?? null, count, volumeUsdc: round(count * avg * (0.6 + i * 0.3), 2) };
    });
    return { count: buckets.reduce((s, b) => s + b.count, 0), volumeUsdc: round(buckets.reduce((s, b) => s + b.volumeUsdc, 0), 2), buckets };
  };
  const feeLabHistory = [{
    id: 'b1d4c2e0-1', at: daysAgo(2), adminId: 3, adminName: 'kofi_boateng', reason: 'Escrow fee back to its launch rate',
    items: [{ key: 'fee.escrow.pct', target: { kind: 'globalSettings', field: 'smartEscrowFeePct' }, old: 75, new: 50 }],
  }];
  const setByKey = (key, to) => {
    const bps = Number(to) / 10000;
    if (key === 'fee.escrow.pct') settings.smartEscrowFeePct = bps;
    else if (key === 'fee.invoice.pct') settings.businessInvoiceFeePct = bps;
    else if (key === 'fee.walletPlatform.pct') settings.cryptoPlatformFeePct = bps;
    else if (key === 'fee.p2p.default') settings.p2pFeePct = bps;
    else if (key === 'fee.susu.pct') settings.susuProfitPct = bps;
    else if (key.startsWith('fee.withdrawMomo.')) settings.withdrawalFeeByRiskTier = { ...settings.withdrawalFeeByRiskTier, [key.split('.').pop()]: bps };
    else if (key.startsWith('fee.p2p.')) settings.feeByPaymentMethod = { ...settings.feeByPaymentMethod, [key.split('.').pop()]: bps };
  };

  // ── Fee profiles (controllers/adminFeeProfileController) ─────────────────
  const SCOPES = ['ALL', 'VENDOR_TIER', 'USER_TIER', 'INFLUENCER_REFERRAL', 'HOLIDAY', 'CUSTOM'];
  let profiles = empty ? [] : [
    { id: '6f1c2a10-0001-4b7e-9a11-000000000001', name: 'Gold vendors', targetScope: 'VENDOR_TIER', targetValue: 'GOLD', platformFeePct: 0.015, adminSplitPct: 0.55, vendorSplitPct: 0.45, exitFeePct: 0.015, priority: 20, isActive: true, validFrom: null, validUntil: null },
    { id: '6f1c2a10-0002-4b7e-9a11-000000000002', name: 'Christmas in Accra', targetScope: 'HOLIDAY', targetValue: null, platformFeePct: 0.01, adminSplitPct: 0.6, vendorSplitPct: 0.4, exitFeePct: 0.01, priority: 10, isActive: true, validFrom: inDays(20), validUntil: inDays(32) },
    { id: '6f1c2a10-0003-4b7e-9a11-000000000003', name: 'Launch partners', targetScope: 'CUSTOM', targetValue: `${USERS[2].id},${USERS[5].id}`, platformFeePct: 0.005, adminSplitPct: 0.5, vendorSplitPct: 0.5, exitFeePct: 0.01, priority: 30, isActive: true, validFrom: null, validUntil: null },
    { id: '6f1c2a10-0004-4b7e-9a11-000000000004', name: 'Kumasi pilot', targetScope: 'ALL', targetValue: null, platformFeePct: 0.018, adminSplitPct: 0.6, vendorSplitPct: 0.4, exitFeePct: 0.02, priority: 1, isActive: false, validFrom: daysAgo(90), validUntil: daysAgo(30) },
  ].map((p, i) => ({ ...p, createdBy: 1, createdAt: daysAgo(60 - i * 7), updatedAt: daysAgo(10 - i) }));
  let profileSeq = 5;

  // ── Money settings (services/moneySettingsService, src/lib/moneySettingsContract)
  const MONEY_KEYS = {
    'quoteTtl.payment_topup': { kind: 'int', def: 45, min: 10, max: 900, unit: 'seconds' },
    'quoteTtl.bucket_convert': { kind: 'int', def: 60, min: 10, max: 900, unit: 'seconds' },
    'fxSpread.CONVERT_GHS_TO_USDC': { kind: 'bps', def: 150, min: 0, max: 1000, unit: 'basis points' },
    'fxSpread.CONVERT_USDC_TO_GHS': { kind: 'bps', def: 150, min: 0, max: 1000, unit: 'basis points' },
    'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC': { kind: 'bps', def: 100, min: 0, max: 1000, unit: 'basis points' },
    'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS': { kind: 'bps', def: 100, min: 0, max: 1000, unit: 'basis points' },
    stepUpThresholdGhs: { kind: 'ghs', def: '2000.00', min: '0.00', max: '1000000000.00', unit: 'GHS' },
    balanceHeadlineMode: { kind: 'enum', def: 'NATIVE_ONLY', min: null, max: null, unit: null },
  };
  const ALIASES = { 'fxSpread.payment_topup.GHS_USDC': 'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC', 'fxSpread.payment_topup.USDC_GHS': 'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS' };
  const canon = (k) => (MONEY_KEYS[k] ? k : ALIASES[k] || null);
  // Revision ids are the server's uuids (AdminMoneySettingRevision.id).
  let revSeq = 3;
  const revisions = [
    { id: 'rev-0002', key: 'quoteTtl.payment_topup', kind: 'int', value: 45, effectiveAt: daysAgo(8), createdAt: daysAgo(8), adminId: 2, adminName: 'ama_owusu', reason: 'Match the provider window' },
    { id: 'rev-0001', key: 'quoteTtl.payment_topup', kind: 'int', value: 60, effectiveAt: daysAgo(40), createdAt: daysAgo(40), adminId: 4, adminName: 'efua_mensah', reason: 'First setting' },
  ];
  const present = (r) => ({ key: r.key, kind: r.kind, value: r.value, effectiveFrom: r.effectiveAt, effectiveAt: r.effectiveAt, createdAt: r.createdAt, updatedBy: { adminId: r.adminId, adminName: r.adminName }, reason: r.reason, revisionId: r.id });
  // The newest revision written for a key, scheduled ones included
  // (services/moneySettingsService.js findHeadRevision): what a save names.
  const headOf = (key) => revisions.filter((r) => r.key === key).sort((a, b) => (new Date(b.createdAt) - new Date(a.createdAt)) || String(b.id).localeCompare(String(a.id)))[0] || null;
  const activeOf = (key) => revisions.filter((r) => r.key === key && new Date(r.effectiveAt) <= new Date()).sort((a, b) => new Date(b.effectiveAt) - new Date(a.effectiveAt))[0] || null;
  const current = (key) => {
    const r = activeOf(key);
    if (r) return { ...present(r), source: 'revision', ownerResolved: key === 'balanceHeadlineMode' };
    const d = MONEY_KEYS[key];
    return {
      key, kind: d.kind, value: d.def, source: key === 'balanceHeadlineMode' ? 'owner_decision' : 'default', ownerResolved: key === 'balanceHeadlineMode',
      effectiveFrom: null, effectiveAt: null, createdAt: null, updatedBy: null,
      reason: key === 'balanceHeadlineMode' ? 'Owner decision D1 (protected; not editable through this API)' : 'Documented default',
    };
  };
  const moneyRefusal = (status, code, message, detail = null) => ({ status, body: { success: false, code, message, detail } });
  function validateMoney(key, raw) {
    const d = MONEY_KEYS[key];
    if (d.kind === 'ghs') {
      const t = String(raw ?? '').trim();
      if (!/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(t)) return { error: moneyRefusal(400, 'MONEY_SETTING_INVALID_VALUE', 'Use a plain GHS amount with at most two decimal places.') };
      const v = t.includes('.') ? t : `${t}.00`;
      if (Number(v) > Number(d.max)) return { error: moneyRefusal(400, 'MONEY_SETTING_OUT_OF_BOUNDS', `Maximum is ${d.max} GHS.`, { min: d.min, max: d.max }) };
      return { value: v };
    }
    const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : NaN);
    if (!Number.isInteger(n)) return { error: moneyRefusal(400, 'MONEY_SETTING_INVALID_VALUE', 'Whole numbers only.') };
    if (n < d.min || n > d.max) return { error: moneyRefusal(400, 'MONEY_SETTING_OUT_OF_BOUNDS', `${key} must be from ${d.min} to ${d.max} ${d.unit}.`, { min: d.min, max: d.max }) };
    return { value: n };
  }

  const routes = [
    // ── Revenue ────────────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/profit-breakdown$/, feed: 'profit', answer: adminOnly(gate('fees.manage', (m, b, url) => {
      const period = sp(url).get('period') || '30d';
      if (!PERIOD_DAYS[period]) return { status: 400, body: { success: false, message: 'Invalid profit period. Use one of: 24h, 7d, 30d, 90d.', allowedPeriods: Object.keys(PERIOD_DAYS) } };
      return ok({ success: true, data: breakdown(period) });
    })) },

    // ── Withdrawals ────────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/withdrawals\/pending$/, feed: 'withdrawals', answer: adminOnly(gate('withdrawals.review', (m, b, url) => {
      const params = sp(url);
      const rows = pending.filter((w) => w.status === 'PENDING').sort((a, b2) => b2.id - a.id);
      const take = Math.min(parseInt(params.get('limit') || '100', 10) || 100, 100);
      const cursor = params.get('cursor');
      const start = cursor ? rows.findIndex((r) => String(r.id) === cursor) + 1 : 0;
      const page = rows.slice(start, start + take);
      const hasMore = page.length === take;
      return ok({
        success: true,
        data: {
          pending: page, frozen, counts: { pending: page.length, frozen: frozen.length },
          pagination: { nextCursor: hasMore ? page[page.length - 1].id : null, hasMore, limit: take, ...(cursor ? {} : { page: 1, total: rows.length }) },
        },
      });
    })) },
    // approveWithdrawal: no route gate; the handler checks withdrawals.approve and the tier quorum.
    { verb: 'POST', pattern: /^\/api\/admin\/withdrawals\/([^/]+)\/approve$/, feed: null, answer: adminOnly((m) => {
      const w = pending.find((x) => String(x.id) === m[1]);
      if (!w) return notFound('Withdrawal not found.');
      if (w.status !== 'PENDING') return invalid(`Cannot approve: status is ${w.status}.`);
      if (!holds('withdrawals.approve')) return { status: 403, body: { success: false, message: 'You are not authorized to approve withdrawals.', yourRole: 'READ_ONLY_ADMIN' } };
      if (Number(w.amount) >= 10000) {
        const need = Number(w.amount) >= 50000 ? 3 : 2;
        return { status: 403, body: { success: false, code: 'WITHDRAWAL_APPROVAL_QUORUM_REQUIRED', message: `Withdrawal #${w.id} (${Number(w.amount).toFixed(8)}) requires ${need} approvals under the RBAC tier policy. No consumable approval evidence: No approval request exists for this withdrawal yet.` } };
      }
      w.status = 'APPROVED';
      return ok({ success: true, message: `Withdrawal #${w.id} approved.`, data: { withdrawalId: w.id, userId: w.userId, amount: w.amount } });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/withdrawals\/([^/]+)\/reject$/, feed: null, answer: adminOnly(gate('withdrawals.approve', (m, body) => {
      const w = pending.find((x) => String(x.id) === m[1]);
      if (!body?.reason || !String(body.reason).trim()) return invalid('Rejection reason is required.');
      if (!w) return notFound('Withdrawal not found.');
      if (w.status !== 'PENDING' && w.status !== 'APPROVED') return invalid(`Cannot reject: status is ${w.status}.`);
      w.status = w.settlementCurrency === 'GHS_NATIVE' ? 'FAILED' : 'REJECTED';
      return ok({
        success: true,
        message: `Withdrawal #${w.id} rejected. Funds refunded through the canonical reversal state machine.`,
        data: { withdrawalId: w.id, userId: w.userId, amount: w.amount, reason: body.reason, canonicalReference: w.transactionHistoryId, refundedAmount: w.settlementCurrency === 'GHS_NATIVE' ? w.amountGhs : w.amount },
      });
    })) },

    // ── Pools ──────────────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/system-health$/, feed: 'health', answer: adminOnly(gate('reports.view', () => ok({
      success: true,
      data: {
        pools: {
          masterCrypto: pools.masterCrypto, hotWallet: pools.hotWallet, fiatPool: pools.fiatPool, fiatPoolUnit: 'GHS', fiatPoolRegime: 'GHS_AUTHORITY',
          profitFees: pools.profitFees, totalSystemValue: round(pools.masterCrypto + pools.hotWallet + pools.profitFees, 8), totalSystemValueUnit: 'USDC', fiatPoolExcludedFromUsdcTotal: true,
        },
        oracle: {
          liveUsdToGhs: settings.liveUsdToGhs, liveRetailRate: settings.liveRetailRate, liveCorporateRate: settings.liveCorporateRate, rateSource: settings.liveRateSource,
          lastRateSync: settings.lastRateSync, lastExternalSync: settings.lastExternalSync, lastAdminSetAt: null, lastEchoAt: null,
        },
        engine: { status: 'ONLINE', lastTradeCompleted: minutesAgo(14), lastDeposit: minutesAgo(41), uptime: '3d 4h 12m', memoryUsage: '212.4 MB', nodeVersion: 'v20.17.0' },
        recentActivity: { trades: [], deposits: [] },
        timestamp: new Date().toISOString(),
      },
    }))) },
    { verb: 'GET', pattern: /^\/api\/admin\/payouts\/settings$/, feed: 'payout-settings', answer: adminOnly(gate('withdrawals.review', () => ok({
      success: true,
      settings: { autoPayoutEnabled: settings.autoPayoutEnabled, autoPayoutThresholdUsdc: settings.autoPayoutThresholdUsdc, autoPayoutMaxAmountUsdc: settings.autoPayoutMaxAmountUsdc, autoPayoutIntervalMs: settings.autoPayoutIntervalMs },
      // FIAT_POOL_ALERT_THRESH 5000 USDC at the retail rate, in the pool's unit.
      pool: { balance: pools.fiatPool, currency: 'GHS', alertThreshold: round(5000 * settings.liveRetailRate, 2), alertThresholdUsdc: 5000, alertThresholdCurrency: 'GHS' },
    }))) },
    // routes/warRoomRoutes.js: admin only, no permission gate; the purchase needs an Idempotency-Key (not visible here).
    { verb: 'POST', pattern: /^\/api\/war-room\/corporate-purchase$/, feed: null, answer: adminOnly((m, body) => {
      const { usdcAmount, fiatSentTotal, discountRate, actualMarketRate } = body || {};
      if (!usdcAmount || !fiatSentTotal || !discountRate || !actualMarketRate) return invalid('usdcAmount, fiatSentTotal, discountRate, and actualMarketRate are required.');
      for (const [label, v] of Object.entries({ usdcAmount, fiatSentTotal, discountRate, actualMarketRate })) {
        if (!EXACT.test(String(v))) return invalid('All numeric fields must be exact positive decimals (<= 8 decimal places).');
        if (Number(v) === 0) return invalid(`${label} must be positive.`);
      }
      pools.masterCrypto = round(pools.masterCrypto + Number(usdcAmount));
      const log = { id: `cp-${logId++}`, usdcAmount: Number(usdcAmount), fiatSentTotal: Number(fiatSentTotal), discountRate: Number(discountRate), actualMarketRate: Number(actualMarketRate), screenshotUrl: null, purchaseMethod: body.purchaseMethod === 'API' ? 'API' : 'MANUAL', adminId: 1, createdAt: new Date().toISOString() };
      return created({ success: true, message: 'Corporate purchase logged. SystemMasterCrypto credited.', data: { purchaseLog: log, systemMasterCrypto: pools.masterCrypto } });
    }) },
    { verb: 'POST', pattern: /^\/api\/war-room\/cold-storage$/, feed: null, answer: adminOnly((m, body) => {
      if (!body?.amountUsdc || Number(body.amountUsdc) <= 0) return invalid('Invalid amount.');
      if (!['TO_COLD', 'TO_HOT'].includes(body.direction)) return invalid('Direction must be TO_COLD or TO_HOT.');
      const log = { id: `cs-${logId++}`, amountUsdc: Number(body.amountUsdc), direction: body.direction, adminId: 1, notes: body.notes || null, createdAt: new Date().toISOString() };
      return created({ success: true, message: `Cold storage movement logged: ${body.direction}.`, data: { log } });
    }) },

    // ── Fee Lab ────────────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/fee-lab$/, feed: 'fee-lab', answer: adminOnly(gate('fees.manage', (m, b, url) => {
      const period = sp(url).get('period') || '30d';
      const days = { '7d': 7, '30d': 30, '90d': 90 }[period];
      if (!days) return { status: 400, body: { success: false, code: 'FEE_LAB_PERIOD_INVALID', message: 'period must be one of 7d, 30d, 90d.' } };
      const r = breakdown(period === '7d' ? '7d' : period === '90d' ? '90d' : '30d');
      const actuals = Object.fromEntries(Object.entries(r.sourceBreakdown).map(([s, v]) => [s, { revenueUsdc: v.totalUsdc, count: v.count }]));
      const volumes = empty ? {} : {
        'escrow.fee': volume(days, 4, 38),
        'business.invoice': volume(days, 6, 22),
        'wallet.withdrawMomo': { ...volume(days, 9, 31), segments: { STANDARD: volume(days, 6, 30), TRUSTED: volume(days, 2, 44), HIGH_RISK: volume(days, 1, 12) } },
        'p2p.trade': { ...volume(days, 7, 120), segments: { ZELLE: volume(days, 2, 140), PAYPAL: volume(days, 1, 90), '*': volume(days, 4, 110) } },
      };
      return ok({
        success: true,
        data: {
          period, periodDays: days, from: new Date(Date.now() - days * DAY).toISOString(), to: new Date().toISOString(),
          flows: FLOWS, catalog: catalog(), actuals, volumes,
          volumeErrors: empty ? {} : { 'wallet.platform': 'Volume unavailable' },
          bucketEdgesUsdc: EDGES, usdToGhs: settings.liveUsdToGhs,
        },
      });
    })) },
    { verb: 'GET', pattern: /^\/api\/admin\/fee-lab\/history$/, feed: 'fee-lab-history', answer: adminOnly(gate('fees.manage', () => ok({ success: true, data: empty ? [] : feeLabHistory }))) },
    { verb: 'POST', pattern: /^\/api\/admin\/fee-lab\/publish$/, feed: null, answer: adminOnly(gate('fees.manage', (m, body) => {
      const refuse = (code, message, status = 400, detail) => ({ status, body: { success: false, code, message, ...(detail !== undefined ? { detail } : {}) } });
      // precheckPublish (before the second factor)
      const why = typeof body?.reason === 'string' ? body.reason.trim() : '';
      if (why.length < 5 || why.length > 500) return refuse('FEE_LAB_REASON_REQUIRED', 'Say why (5 to 500 characters).');
      if (!Array.isArray(body?.changes) || body.changes.length === 0) return refuse('FEE_LAB_NOTHING_TO_PUBLISH', 'There are no changes to publish.');
      const params = new Map(catalog().flatMap((p) => p.params.map((x) => [x.key, x])));
      for (const c of body.changes) {
        const p = params.get(c?.key);
        if (!p) return refuse('FEE_LAB_UNKNOWN_KEY', `Unknown fee setting: ${c?.key || '(none)'}.`);
        if (!p.publishable) return refuse('FEE_NOT_PUBLISHABLE', `${p.label} is modelled only: the app does not charge it yet.`, 409, { key: p.key });
        if (!Number.isInteger(Number(c.to)) || Number(c.to) < p.min || Number(c.to) > p.max) return refuse('FEE_LAB_OUT_OF_BOUNDS', `${p.label}: the new value is not allowed.`, 400, { key: p.key, min: p.min, max: p.max });
      }
      // require2FA (after precheckPublish): this account has an authenticator.
      const factor = secondFactor(body);
      if (factor) return factor;
      // publish: refuse a value someone changed meanwhile.
      const stale = body.changes.filter((c) => Number(params.get(c.key).live) !== Number(c.from)).map((c) => ({ key: c.key, from: c.from, live: params.get(c.key).live }));
      if (stale.length) return refuse('FEE_CHANGED_MEANWHILE', 'Someone changed these fees after you loaded them. Reload and check before publishing.', 409, { stale });
      const publishId = `pub-${Date.now()}`;
      const items = body.changes.map((c) => ({ key: c.key, target: {}, old: params.get(c.key).live, new: Number(c.to) }));
      body.changes.forEach((c) => setByKey(c.key, c.to));
      feeLabHistory.unshift({ id: publishId, at: new Date().toISOString(), adminId: 1, adminName: 'ops', reason: why, items });
      logSettings('FEE_LAB', publishId, { reason: why, items });
      return ok({ success: true, data: { publishId, published: items.map((i) => ({ key: i.key, from: i.old, to: i.new })), catalog: catalog() } });
    })) },

    // ── Global settings ────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/settings$/, feed: 'settings', answer: adminOnly(gate('platform.settings', () => {
      const { businessInvoiceFeePct, ...shown } = settings;
      return ok({ success: true, settings: shown });
    })) },
    { verb: 'PUT', pattern: /^\/api\/admin\/settings$/, feed: null, answer: adminOnly(gate('platform.settings', (m, body) => {
      const b = body || {};
      const owned = [];
      for (const f of OWNED) if (b[f] !== undefined && Math.abs(Number(b[f]) - Number(settings[f])) > 1e-9) owned.push(f);
      for (const [field, keys] of Object.entries(OWNED_MAPS)) {
        if (b[field] === undefined) continue;
        for (const k of keys) if (Math.abs(Number(b[field]?.[k]) - Number(settings[field][k])) > 1e-9) owned.push(`${field}.${k}`);
      }
      if (owned.length) return { status: 409, body: { success: false, code: 'FEE_MANAGED_IN_FEE_LAB', fields: owned, message: `Fee rates are changed in the Fee Lab (with a second factor): ${owned.join(', ')}. Reload this page: it may show an old value.` } };
      for (const f of ['liveRetailRate', 'liveRateSource']) if (f in b) return invalid(`'${f}' is a provider-owned canonical rate field: it is written only by a validated Kotani observation and cannot be set through admin settings.`);
      const PCT = ['bankMargin', 'thirdPartyMargin', 'vendorShareUnder1k', 'vendorShareOver1k', 'baseExitFeePct', 'fiatWithdrawalFeePct', 'cryptoWithdrawalFeePct'];
      const ALLOWED = [...PCT, 'tierThreshold', 'vendorMinCollateral', 'feeByPaymentMethod', 'supportedPaymentMethods', 'escrowDraftExpiryHours', 'escrowFundedExpiryDays', 'withdrawalFeeByRiskTier', ...OWNED];
      const update = {};
      const changes = {};
      for (const f of ALLOWED) {
        if (b[f] === undefined || OWNED.includes(f)) continue;
        let v = b[f];
        if (PCT.includes(f)) { v = parseFloat(v); if (!(v >= 0 && v <= 1)) return invalid(`${f} must be a number between 0 and 1 (got ${b[f]}).`); }
        if (f === 'tierThreshold' && !(Number(v) >= 0)) return invalid('tierThreshold must be a non-negative number.');
        if (f === 'escrowDraftExpiryHours' && !(Number.isInteger(v) && v >= 1 && v <= 720)) return invalid('escrowDraftExpiryHours must be an integer between 1 and 720.');
        if (f === 'escrowFundedExpiryDays' && !(Number.isInteger(v) && v >= 1 && v <= 3650)) return invalid('escrowFundedExpiryDays must be an integer between 1 and 3650.');
        changes[f] = { old: settings[f], new: v };
        update[f] = v;
      }
      if (Object.keys(update).length === 0) return invalid('No valid fields to update.');
      Object.assign(settings, update);
      logSettings('GLOBAL_SETTINGS', '1', changes);
      return ok({ success: true, message: 'Settings updated. Changes apply to the next transaction immediately.', settings: update });
    })) },
    // adminSettingsController.getAuditLog
    { verb: 'GET', pattern: /^\/api\/admin\/audit-log$/, feed: 'settings-audit', answer: adminOnly(gate('audit.view', (m, b, url) => {
      const params = sp(url);
      const page = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(params.get('limit') || '50', 10) || 50));
      const rows = (empty ? [] : auditLogs).filter((l) => (!params.get('action') || l.action === params.get('action')) && (!params.get('targetType') || l.targetType === params.get('targetType')));
      return ok({ success: true, logs: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) } });
    })) },

    // ── Fee profiles ───────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/fee-profiles$/, feed: 'fee-profiles', answer: adminOnly(gate('fees.manage', (m, b, url) => {
      const all = sp(url).get('includeInactive') === 'true';
      const list = profiles.filter((p) => all || p.isActive).sort((a, b2) => b2.priority - a.priority || new Date(b2.createdAt) - new Date(a.createdAt));
      return ok({ success: true, profiles: list });
    })) },
    { verb: 'GET', pattern: /^\/api\/admin\/fee-profiles\/resolve$/, feed: null, answer: adminOnly(gate('fees.manage', (m, b, url) => {
      const params = sp(url);
      const vendorId = parseInt(params.get('vendorId') || '', 10);
      const buyerId = parseInt(params.get('buyerId') || '', 10);
      const now = new Date();
      const live = profiles.filter((p) => p.isActive && (!p.validFrom || new Date(p.validFrom) <= now) && (!p.validUntil || new Date(p.validUntil) >= now)).sort((a, b2) => b2.priority - a.priority);
      const match = live.find((p) => {
        if (p.targetScope === 'ALL' || p.targetScope === 'HOLIDAY') return true;
        if (p.targetScope === 'CUSTOM') { const ids = (p.targetValue || '').split(',').map((s) => parseInt(s.trim(), 10)); return ids.includes(vendorId) || ids.includes(buyerId); }
        if (p.targetScope === 'VENDOR_TIER') return vendorId === USERS[3].id; // the one gold vendor here
        return false;
      }) || live.find((p) => p.targetScope === 'ALL');
      return ok({
        success: true,
        resolvedProfile: match
          ? { matchedProfile: true, platformFeePct: match.platformFeePct, adminSplitPct: match.adminSplitPct, vendorSplitPct: match.vendorSplitPct, exitFeePct: match.exitFeePct, profileId: match.id, profileName: match.name }
          : { matchedProfile: false, platformFeePct: 0, adminSplitPct: 0, vendorSplitPct: 0, exitFeePct: 0, profileId: 'no-profile-matched', profileName: 'No Profile (using GlobalSettings)' },
      });
    })) },
    { verb: 'POST', pattern: /^\/api\/admin\/fee-profiles$/, feed: null, answer: adminOnly(gate('fees.manage', (m, body) => {
      const b = body || {};
      if (!b.name || !b.targetScope) return invalid('name and targetScope are required.');
      const pFee = parseFloat(b.platformFeePct); const a = parseFloat(b.adminSplitPct); const v = parseFloat(b.vendorSplitPct);
      if (!(pFee >= 0 && pFee <= 1)) return invalid('platformFeePct must be between 0 and 1.');
      if (Number.isNaN(a) || Number.isNaN(v) || Math.abs(a + v - 1) > 0.001) return invalid('adminSplitPct + vendorSplitPct must equal 1.0.');
      if (!SCOPES.includes(b.targetScope)) return invalid(`targetScope must be one of: ${SCOPES.join(', ')}`);
      const e = parseFloat(b.exitFeePct ?? b.platformFeePct);
      const profile = {
        id: `6f1c2a10-${String(profileSeq++).padStart(4, '0')}-4b7e-9a11-standin`, name: b.name, targetScope: b.targetScope, targetValue: b.targetValue || null,
        platformFeePct: pFee, adminSplitPct: a, vendorSplitPct: v, exitFeePct: Number.isNaN(e) ? pFee : e, priority: parseInt(b.priority, 10) || 0, isActive: true,
        validFrom: b.validFrom ? new Date(b.validFrom).toISOString() : null, validUntil: b.validUntil ? new Date(b.validUntil).toISOString() : null,
        createdBy: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      profiles.push(profile);
      return created({ success: true, message: 'Fee profile created.', profile });
    })) },
    { verb: 'PUT', pattern: /^\/api\/admin\/fee-profiles\/([^/]+)$/, feed: null, answer: adminOnly(gate('fees.manage', (m, body) => {
      const p = profiles.find((x) => x.id === m[1]);
      if (!p) return notFound('Fee profile not found.');
      const b = body || {};
      const next = { ...p };
      for (const f of ['name', 'targetScope', 'targetValue']) if (b[f] !== undefined) next[f] = b[f];
      if (b.priority !== undefined) next.priority = parseInt(b.priority, 10);
      if (b.isActive !== undefined) next.isActive = Boolean(b.isActive);
      if (b.validFrom !== undefined) next.validFrom = b.validFrom ? new Date(b.validFrom).toISOString() : null;
      if (b.validUntil !== undefined) next.validUntil = b.validUntil ? new Date(b.validUntil).toISOString() : null;
      if (b.platformFeePct !== undefined) { const f = parseFloat(b.platformFeePct); if (!(f >= 0 && f <= 1)) return invalid('platformFeePct must be between 0 and 1.'); next.platformFeePct = f; }
      if (b.adminSplitPct !== undefined && b.vendorSplitPct !== undefined) {
        const a = parseFloat(b.adminSplitPct); const v = parseFloat(b.vendorSplitPct);
        if (Math.abs(a + v - 1) > 0.001) return invalid('adminSplitPct + vendorSplitPct must equal 1.0.');
        next.adminSplitPct = a; next.vendorSplitPct = v;
      }
      if (b.exitFeePct !== undefined) { const f = parseFloat(b.exitFeePct); if (!(f >= 0 && f <= 1)) return invalid('exitFeePct must be between 0 and 1.'); next.exitFeePct = f; }
      next.updatedAt = new Date().toISOString();
      Object.assign(p, next);
      return ok({ success: true, message: 'Fee profile updated.', profile: p });
    })) },
    { verb: 'DELETE', pattern: /^\/api\/admin\/fee-profiles\/([^/]+)$/, feed: null, answer: adminOnly(gate('fees.manage', (m) => {
      if (m[1] === 'default-fee-profile') return invalid('Cannot deactivate the system default fee profile.');
      const p = profiles.find((x) => x.id === m[1]);
      if (!p) return notFound('Fee profile not found.');
      p.isActive = false;
      return ok({ success: true, message: 'Fee profile deactivated.' });
    })) },

    // ── Money settings ─────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/money-settings$/, feed: 'money-settings', answer: adminOnly(gate('money.settings.view', () => {
      const snapshot = {
        settings: Object.keys(MONEY_KEYS).map((k) => ({ ...current(k), headRevisionId: headOf(k)?.id ?? null })),
        flags: { nativeGhsSettlementEnabled: true, nativeGhsWithdrawalEnabled: true, fiatLiquidityAuthorityEnabled: true, modelBSettlementEnabled: 'unknown' },
        bounds: Object.fromEntries(Object.entries(MONEY_KEYS).map(([k, d]) => [k, { min: d.min, max: d.max, unit: d.unit }])),
        ownerResolved: { key: 'balanceHeadlineMode', value: 'NATIVE_ONLY', editableThroughThisApi: false, note: 'Owner decision D1.' },
        asOf: new Date().toISOString(),
      };
      snapshot.rolloutFlags = snapshot.flags;
      return ok({ success: true, data: snapshot, ...snapshot });
    })) },
    { verb: 'GET', pattern: /^\/api\/admin\/money-settings\/([^/]+)\/history$/, feed: 'money-history', answer: adminOnly(gate('money.settings.view', (m) => {
      const key = canon(decodeURIComponent(m[1]));
      if (!key) return moneyRefusal(400, 'MONEY_SETTING_UNKNOWN_KEY', `Unknown money setting: ${decodeURIComponent(m[1])}`);
      const active = activeOf(key);
      const history = revisions.filter((r) => r.key === key).sort((a, b) => new Date(b.effectiveAt) - new Date(a.effectiveAt))
        .map((r) => ({ ...present(r), status: active && r.id === active.id ? 'active' : (new Date(r.effectiveAt) > new Date() ? 'scheduled' : 'superseded') }));
      return ok({ success: true, key, history, data: { key, history } });
    })) },
    { verb: 'PUT', pattern: /^\/api\/admin\/money-settings\/([^/]+)$/, feed: null, answer: adminOnly(gate('money.settings.write', (m, body) => {
      // Every check on the change runs before the second factor, so a refused
      // value does not spend the admin's one-time code.
      const key = canon(decodeURIComponent(m[1]));
      if (!key) return moneyRefusal(400, 'MONEY_SETTING_UNKNOWN_KEY', `Unknown money setting: ${decodeURIComponent(m[1])}`);
      if (key === 'balanceHeadlineMode') return moneyRefusal(409, 'MONEY_SETTING_OWNER_RESOLVED', `${key} is an owner-resolved decision (NATIVE_ONLY) and cannot be changed through this API. A change requires the separate owner procedure.`, { key, currentValue: 'NATIVE_ONLY', editableThroughThisApi: false });
      const v = validateMoney(key, body?.value);
      if (v.error) return v.error;
      const reason = String(body?.reason ?? body?.note ?? '').trim();
      if (!reason) return moneyRefusal(400, 'MONEY_SETTING_REASON_REQUIRED', 'A reason is required for every money-settings change.');
      const raw = body?.effectiveAt ?? body?.effectiveFrom;
      const when = raw ? new Date(raw) : new Date();
      if (Number.isNaN(when.getTime())) return moneyRefusal(400, 'MONEY_SETTING_INVALID_VALUE', 'effectiveAt must be a valid ISO-8601 timestamp.');
      // The write names the revision it replaces: missing is 428, stale 409.
      if (!body || !Object.prototype.hasOwnProperty.call(body, 'expectedRevisionId')) {
        return moneyRefusal(428, 'MONEY_SETTING_EXPECTED_REVISION_REQUIRED', 'Say which revision this change replaces: expectedRevisionId.');
      }
      const factor = secondFactor(body);
      if (factor) return factor;
      const head = headOf(key);
      if ((body.expectedRevisionId ?? null) !== (head ? head.id : null)) {
        return moneyRefusal(409, 'MONEY_SETTING_CHANGED_MEANWHILE', 'This setting changed since that revision; nothing was stored.', { key, headRevisionId: head ? head.id : null });
      }
      const rev = { id: `rev-${String(revSeq++).padStart(4, '0')}`, key, kind: MONEY_KEYS[key].kind, value: v.value, effectiveAt: when.toISOString(), createdAt: new Date().toISOString(), adminId: 1, adminName: 'ops', reason };
      revisions.unshift(rev);
      logSettings('MONEY_SETTING', key, { key, kind: rev.kind, new: String(v.value), reason, effectiveAt: rev.effectiveAt, revisionId: rev.id });
      const result = { revision: present(rev), current: current(key), scheduled: when > new Date() };
      return ok({ success: true, data: result, key, value: result.current.value, scheduled: result.scheduled });
    })) },
  ];

  return { routes };
}
