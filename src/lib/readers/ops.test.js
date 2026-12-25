import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  toNumber, money, count, sumByCurrency, moneyList, age, adminMay, failureOf,
  readStats, readHealth, readProfit, readDineIn, readTotal, readKybWaiting,
  readDisputeQueue, readLiveTrades, readTradeMessage, disputePatterns, checkTradeRuling, isExtremeSplit,
  readEscrowDisputes, escrowRulingBody, withdrawalMoney, readPendingWithdrawals, readNeedsReview,
  readPendingKyc, readVendorApplications, readResidencyQueue, readWarRoomAlerts, readResolutions, buildFeed,
  readChanges, readGeneralAudit, readSettingsAudit, auditCsvCells, csvCell,
} from './ops';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

// ── Bodies as the backend (main, fa2312d) sends them ─────────────────────────

// routes/adminStatsRoutes.js → controllers/adminStatsController.getPlatformStats
const STATS = {
  success: true,
  stats: {
    totalUsers: 1840, activeDisputes: 3, totalFiatVolume: 2841200.5, fiatVolume24h: 41200, cryptoVolume24h: 2750.25,
    totalAdminProfit: '42618.01', currencies: { fiat: 'GHS', crypto: 'USDC' },
  },
};

// adminController.getSystemHealth
const HEALTH = {
  success: true,
  data: {
    pools: {
      masterCrypto: 120000, hotWallet: 8400.5, fiatPool: 310000, fiatPoolUnit: 'GHS', fiatPoolRegime: 'GHS_AUTHORITY',
      profitFees: 1520.75, totalSystemValue: 129921.25, totalSystemValueUnit: 'USDC', fiatPoolExcludedFromUsdcTotal: true,
    },
    oracle: { liveUsdToGhs: 15.42, liveRetailRate: 15.6, liveCorporateRate: 15.3, rateSource: 'BINANCE_P2P', lastRateSync: '2026-11-30T09:00:00.000Z' },
    engine: { status: 'ONLINE', lastTradeCompleted: '2026-11-30T08:40:00.000Z', lastDeposit: null, uptime: '3d 4h 12m', memoryUsage: '180.2 MB', nodeVersion: 'v20.11.0' },
    recentActivity: { trades: [], deposits: [] },
    timestamp: '2026-11-30T09:01:00.000Z',
  },
};

// adminProfitBreakdownController.getProfitBreakdown
const PROFIT = {
  success: true,
  data: {
    pools: { profitFees: 1520.75, fiatPool: 310000, fiatPoolUnit: 'GHS', fiatPoolRegime: 'GHS_AUTHORITY', hotWallet: 8400.5, masterCrypto: 120000 },
    sourceBreakdown: {},
    dailyPnl: [
      { date: '2026-11-28', profit: 12.5, volume: null, users: null, bySource: {} },
      { date: '2026-11-29', profit: 30, volume: 1500, users: 7, bySource: { P2P_MARGIN: 30 } },
      { date: '2026-11-30', profit: 0, volume: 0, users: 0, bySource: {} },
    ],
    totalProfit: 42.5, totalTransactions: 5, reversals: { totalUsdc: 0, count: 0 }, excluded: { totalUsdc: 0, count: 0, items: [] },
    period: { key: '7d', from: '2026-11-23T09:00:00.000Z', to: '2026-11-30T09:00:00.000Z' },
  },
};

const TRADE = {
  id: 412, crypto: 'USDT', amountCrypto: 92.1, amountFiat: 1250, currency: 'GHS', type: 'SELL', rate: 13.57,
  paymentMethod: 'MTN MoMo', status: 'DISPUTED', proofUrl: 'https://res.cloudinary.com/x/proof.jpg', paidAt: '2026-11-30T06:10:00.000Z',
  userId: 7, vendorId: 9, createdAt: '2026-11-30T06:00:00.000Z',
  user: { id: 7, username: 'ama_owusu', email: 'ama@example.com' },
  vendor: { id: 9, username: 'kofi_fx', email: 'kofi@example.com' },
  messages: [
    { id: 'm1', conversationId: 'c', senderId: 7, tradeId: 412, messageType: 'TEXT', content: 'I have paid', createdAt: '2026-11-30T06:11:00.000Z' },
    { id: 'm2', conversationId: 'c', senderId: 9, tradeId: 412, messageType: 'TEXT', content: 'Not received', createdAt: '2026-11-30T06:20:00.000Z' },
    { id: 'm3', conversationId: 'c', senderId: 1, tradeId: 412, messageType: 'ADMIN_INTERVENTION', content: 'Looking into it', createdAt: '2026-11-30T06:30:00.000Z' },
    { id: 'm4', conversationId: 'c', senderId: null, tradeId: 412, messageType: 'SYSTEM_URGENCY', content: '15 minutes left', createdAt: '2026-11-30T06:05:00.000Z' },
  ],
};

describe('money and counts', () => {
  it('names the currency the server named, never another', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    expect(money(1250, 'GHS')).toBe('GH₵ 1,250.00');
    expect(money(12.5, 'USDC')).toBe('$12.50');
    expect(money(12.5, 'USD')).toBe('US$ 12.50');
    expect(money(92.1, 'USDT')).toBe('92.10 USDT');
    expect(money(0.00012, 'BTC')).toBe('0.00012 BTC');
    expect(money(-3, 'GHS')).toBe('-GH₵ 3.00');
  });
  it('shows an unknown amount as a dash, never as 0', () => {
    expect(money(null, 'GHS')).toBe('—');
    expect(money(undefined, 'USDC')).toBe('—');
    expect(money('abc', 'USDC')).toBe('—');
    expect(count(null)).toBe('—');
    expect(count(0)).toBe('0');
    expect(count(12345)).toBe('12,345');
  });
  it('reads numbers and numeric strings only', () => {
    expect(toNumber('42618.01')).toBe(42618.01);
    expect(toNumber('')).toBeNull();
    expect(toNumber('12abc')).toBeNull();
    expect(toNumber(Infinity)).toBeNull();
  });
  it('keeps totals per currency', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const t = sumByCurrency([{ a: 10, c: 'USDT' }, { a: 5, c: 'USDC' }, { a: 2.5, c: 'USDT' }, { a: null, c: 'USDT' }], (r) => ({ amount: r.a, currency: r.c }));
    expect(t).toEqual([{ currency: 'USDT', total: 12.5 }, { currency: 'USDC', total: 5 }]);
    expect(moneyList(t)).toBe('12.50 USDT · $5.00');
    expect(moneyList([])).toBe('—');
  });
  it('says how long ago, or nothing', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(age('2026-11-30T11:45:00Z', now)).toBe('15m');
    expect(age('2026-11-30T06:00:00Z', now)).toBe('6h');
    expect(age('2026-11-25T12:00:00Z', now)).toBe('5d');
    expect(age(null, now)).toBeNull();
  });
});

describe('rights and refusals', () => {
  it('while the list is not known: a ruling is not offered, other actions are and the server decides', () => {
    expect(adminMay({ role: 'ADMIN' }, 'disputes.resolve')).toBe(false);
    expect(adminMay({ role: 'ADMIN', permissions: [] }, 'disputes.resolve')).toBe(false);
    expect(adminMay({ role: 'ADMIN', rights: 'unknown' }, 'disputes.resolve')).toBe(false);
    expect(adminMay({ role: 'ADMIN' }, 'messages.inject')).toBe(true);
  });
  it('follows a known permission list', () => {
    expect(adminMay({ permissions: ['disputes.view'] }, 'disputes.resolve')).toBe(false);
    expect(adminMay({ permissions: ['disputes.view', 'disputes.resolve'] }, 'disputes.resolve')).toBe(true);
    expect(adminMay({ permissions: ['*'] }, 'messages.inject')).toBe(true);
  });
  it('says a 403 is a refusal, not a failure', () => {
    const err = Object.assign(new Error('Admin permission required: disputes.view'), { statusCode: 403 });
    expect(failureOf(err, 'the dispute queue')).toEqual({ refused: true, title: 'You do not have access to the dispute queue.', body: 'Admin permission required: disputes.view' });
    expect(failureOf(Object.assign(new Error('Internal error'), { statusCode: 500 }), 'the dispute queue').refused).toBe(false);
    expect(failureOf({ shape: true }, 'the audit log').title).toBe('The audit log could not be read.');
  });
});

describe('Command Center readers', () => {
  it('reads the stats the live route sends, whole or unwrapped by useStats', () => {
    const s = readStats(STATS);
    expect(s).toEqual({
      totalUsers: 1840, activeDisputes: 3, totalFiatVolume: 2841200.5, fiatVolume24h: 41200, cryptoVolume24h: 2750.25,
      fiatCurrency: 'GHS', cryptoCurrency: 'USDC',
    });
    expect(readStats(STATS.stats)).toEqual(s);
  });
  it('leaves a figure the server did not send as null, never 0', () => {
    expect(readStats({ success: true, stats: { totalUsers: 4 } }).activeDisputes).toBeNull();
  });
  it('does not recognise an answer without the stats', () => {
    expect(readStats({ success: true })).toBeNull();
    expect(readStats(null)).toBeNull();
    expect(readStats({ message: 'Not found' })).toBeNull();
  });
  it('reads the system health', () => {
    const h = readHealth(HEALTH);
    expect(h.answeredAt).toBe('2026-11-30T09:01:00.000Z');
    expect(h.uptime).toBe('3d 4h 12m');
    expect(h.lastDeposit).toBeNull();
    expect(h.pools.fiatPoolUnit).toBe('GHS');
    expect(h.pools.profitFees).toBe(1520.75);
    // The rate quoted to a customer is the retail rate, not the old admin fallback (liveUsdToGhs).
    expect(h.rate).toEqual({ retailGhsPerUsdc: 15.6, source: 'BINANCE_P2P', lastSync: '2026-11-30T09:00:00.000Z' });
    expect(readHealth(HEALTH.data)).toEqual(h);
    expect(readHealth({ success: true, data: { status: 'ok' } })).toBeNull();
  });
  it('reads revenue by day, with unknown volume left unknown', () => {
    const p = readProfit(PROFIT);
    expect(p.totalProfit).toBe(42.5);
    expect(p.days.map((d) => d.volume)).toEqual([null, 1500, 0]);
    expect(p.volumeDaysKnown).toBe(2);
    expect(p.volumeKnownTotal).toBe(1500);
    expect(p.period).toBe('7d');
    expect(readProfit({ success: true, data: { dailyPnl: [] } })).toBeNull();
    expect(readProfit({ success: true, data: {} })).toBeNull();
  });
  it('reads the dine-in overview (USDC columns only)', () => {
    const d = readDineIn({
      success: true,
      overview: {
        tabsByStatus: { OPEN: 2, FINALIZED: 1, CLOSED: 9, CANCELLED: 0 }, openTabs: 2, finalizedTabs: 1, closedToday: 4,
        volume24h: { totalUsdc: 88.4, tipsUsdc: 6 },
        recentTabs: [{ id: 'tab-0001-abcdef', status: 'OPEN', openedAt: '2026-11-30T08:00:00.000Z', closedAt: null, subtotalUsdc: 10, tipUsdc: 0, grandTotalUsdc: 11.5, paymentMethod: null, invoice: null, businessProfile: { id: 'b1', businessName: 'Kumasi Chop Bar' } }],
        currencies: { crypto: 'USDC' }, generatedAt: '2026-11-30T09:00:00.000Z',
      },
    });
    expect(d.openTabs).toBe(2);
    expect(d.volumeUsdc).toBe(88.4);
    expect(d.recent[0]).toEqual({ id: 'tab-0001-abcdef', status: 'OPEN', business: 'Kumasi Chop Bar', invoiceStatus: null, total: { amount: 11.5, currency: 'USDC', note: null }, openedAt: '2026-11-30T08:00:00.000Z' });
    expect(readDineIn({ success: true, overview: { openTabs: 0 } })).toBeNull();
  });
  it('reads a queue total from page 1, or nothing', () => {
    expect(readTotal({ success: true, applications: [], pagination: { nextCursor: null, hasMore: false, limit: 1, page: 1, total: 17 } })).toBe(17);
    expect(readTotal({ success: true, data: { pending: [], pagination: { hasMore: false, limit: 1, page: 1, total: 0 } } })).toBe(0);
    expect(readTotal({ success: true, disputes: [], pagination: { page: 1, limit: 1, total: 6, totalPages: 6 } })).toBe(6);
    // A cursor page carries no total: unknown, not 0.
    expect(readTotal({ success: true, applications: [], pagination: { nextCursor: null, hasMore: false, limit: 1 } })).toBeNull();
    expect(readTotal({ success: true, applications: [] })).toBeNull();
  });
  it('reads the business verification queue, which has no total', () => {
    expect(readKybWaiting({ success: true, businesses: [{ id: 'a' }, { id: 'b' }], hasMore: true, nextCursor: 'b' })).toEqual({ count: 2, more: true });
    expect(readKybWaiting({ success: true, businesses: [], hasMore: false, nextCursor: null })).toEqual({ count: 0, more: false });
    expect(readKybWaiting({ success: true })).toBeNull();
  });
});

describe('War Room readers', () => {
  const QUEUE = { success: true, disputes: [TRADE], pagination: { nextCursor: 412, hasMore: true, limit: 1, page: 1, total: 3 } };
  it('reads a disputed trade with the fields the server sends', () => {
    const q = readDisputeQueue(QUEUE);
    expect(q.total).toBe(3);
    expect(q.hasMore).toBe(true);
    const t = q.items[0];
    expect(t.amountFiat).toBe(1250);
    expect(t.currency).toBe('GHS');
    expect(t.amountCrypto).toBe(92.1);
    expect(t.crypto).toBe('USDT');
    expect(t.buyer).toEqual({ id: 7, username: 'ama_owusu' });
    expect(t.vendor).toEqual({ id: 9, username: 'kofi_fx' });
    expect(t.proofUrl).toBe('https://res.cloudinary.com/x/proof.jpg');
    expect(t.messages.map((m) => m.who)).toEqual(['buyer', 'vendor', 'admin', 'system']);
    expect(t.messages[0].text).toBe('I have paid');
  });
  it('does not take the live-trades answer for a dispute queue, or the other way', () => {
    expect(readDisputeQueue({ success: true, trades: [TRADE] })).toBeNull();
    expect(readLiveTrades({ success: true, trades: [TRADE], pagination: { hasMore: false, limit: 100, page: 1, total: 1 } }).items).toHaveLength(1);
    expect(readLiveTrades({ success: true, disputes: [] })).toBeNull();
  });
  it('says what a message without readable text is', () => {
    expect(readTradeMessage({ id: 'e', senderId: 7, messageType: 'TEXT', content: '', e2eeEnvelope: { v: 1 } }, TRADE).text).toMatch(/Encrypted/);
    expect(readTradeMessage({ id: 'd', senderId: 7, messageType: 'TEXT', content: 'x', deletedAt: '2026-11-30T06:00:00.000Z' }, TRADE).text).toMatch(/deleted/);
    expect(readTradeMessage({ id: 'i', senderId: 9, messageType: 'IMAGE_PROOF', content: '', mediaUrl: 'https://x/y.jpg', mediaType: 'image' }, TRADE).text).toBe('image attached.');
    expect(readTradeMessage({ id: 'o', senderId: 55, messageType: 'TEXT', content: 'hi' }, TRADE).who).toBe('other');
  });
  it('finds the same party in other loaded disputes, and large trades', () => {
    const a = readDisputeQueue(QUEUE).items[0];
    const b = { ...a, id: 413, vendor: { id: 10, username: 'yaw' } };
    const c = { ...a, id: 414, amountCrypto: 6000, buyer: { id: 8, username: 'efua' } };
    const p = disputePatterns([a, b, c], a);
    expect(p.map((x) => x.label)).toEqual(['ama_owusu is in 1 other open dispute.', 'kofi_fx is in 1 other open dispute.']);
    expect(disputePatterns([a, b, c], c).some((x) => x.label.startsWith('Large trade'))).toBe(true);
  });
  it('checks a ruling as the server does', () => {
    expect(checkTradeRuling({ ruling: '', reason: 'long enough reason', buyerPercent: 50 })).toBe('Choose a ruling.');
    expect(checkTradeRuling({ ruling: 'BUYER_WINS', reason: 'too short', buyerPercent: 50 })).toMatch(/10 characters/);
    expect(checkTradeRuling({ ruling: 'SPLIT', reason: 'a proper reason here', buyerPercent: 101 })).toMatch(/0 to 100/);
    expect(checkTradeRuling({ ruling: 'SPLIT', reason: 'a proper reason here', buyerPercent: 40 })).toBeNull();
    expect(isExtremeSplit(4)).toBe(true);
    expect(isExtremeSplit(5)).toBe(false);
    expect(isExtremeSplit(96)).toBe(true);
  });
});

describe('Escrow readers', () => {
  const BODY = {
    success: true,
    disputes: [{
      id: 'd1', escrowId: 'e1', raisedById: 7, reason: 'Goods never arrived', evidenceUrls: null, status: 'PENDING', assignedToId: null,
      ruling: null, rulingNotes: null, payerPct: null, payeePct: null, resolvedAt: null, createdAt: '2026-11-29T10:00:00.000Z', updatedAt: '2026-11-29T10:00:00.000Z',
      escrow: {
        id: 'e1', ticketId: 't1', payerId: 7, payeeId: 9, amountUsdc: 120.5, feeUsdc: 1.2, status: 'DISPUTED', fundedAt: '2026-11-28T10:00:00.000Z',
        ticket: { id: 't1', name: 'Kente order', status: 'OPEN' }, payer: { id: 7, username: 'ama_owusu' }, payee: { id: 9, username: 'kofi_fx' },
      },
      raisedBy: { id: 7, username: 'ama_owusu' }, assignedTo: null,
    }],
    pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
  };
  it('reads the escrow dispute queue', () => {
    const v = readEscrowDisputes(BODY);
    expect(v.total).toBe(1);
    expect(v.items[0].escrow.amountUsdc).toBe(120.5);
    expect(v.items[0].escrow.ticketName).toBe('Kente order');
    expect(v.items[0].assignedTo).toBeNull();
  });
  it('keeps the pictures sent with a dispute, and what it is about when the server says', () => {
    const [plain] = readEscrowDisputes(BODY).items;
    expect(plain.pictures).toEqual([]);
    expect(plain.about).toBeNull();
    const [full] = readEscrowDisputes({ ...BODY, disputes: [{
      ...BODY.disputes[0], evidenceUrls: ['https://res.cloudinary.com/a.jpg', '', 4],
      about: { kind: 'ORDER', id: 'o1', reference: 'AZM-20261225-AB12CD', businessName: 'Kente House' },
    }] }).items;
    expect(full.pictures).toEqual(['https://res.cloudinary.com/a.jpg']);
    expect(full.about).toEqual({ kind: 'ORDER', reference: 'AZM-20261225-AB12CD', businessName: 'Kente House' });
  });
  it('does not recognise the old cursor envelope or a bare list', () => {
    expect(readEscrowDisputes({ success: true, disputes: [] })).toBeNull();
    expect(readEscrowDisputes([])).toBeNull();
  });
  it('builds the ruling body the server takes', () => {
    expect(escrowRulingBody({ ruling: 'FULL_RELEASE', notes: ' Delivered ', payerPct: 50 })).toEqual({ error: null, body: { ruling: 'FULL_RELEASE', rulingNotes: 'Delivered', payerPct: 0, payeePct: 100 } });
    expect(escrowRulingBody({ ruling: 'FULL_REFUND', notes: 'Not delivered', payerPct: 50 }).body).toEqual({ ruling: 'FULL_REFUND', rulingNotes: 'Not delivered', payerPct: 100, payeePct: 0 });
    expect(escrowRulingBody({ ruling: 'SPLIT', notes: 'Half delivered', payerPct: 30 }).body).toEqual({ ruling: 'SPLIT', rulingNotes: 'Half delivered', payerPct: 30, payeePct: 70 });
    expect(escrowRulingBody({ ruling: 'SPLIT', notes: '', payerPct: 30 }).error).toMatch(/notes/);
    expect(escrowRulingBody({ ruling: 'X', notes: 'n', payerPct: 30 }).body).toBeNull();
  });
});

describe('Notification sources and the feed', () => {
  const WD = { id: 31, amount: 50, payoutMethod: 'BINANCE_ID', network: null, destination: '123456', status: 'PENDING', userId: 7, createdAt: '2026-11-30T07:00:00.000Z', updatedAt: '2026-11-30T07:00:00.000Z', user: { id: 7, username: 'ama_owusu', kycStatus: 'VERIFIED' } };
  const GHS_WD = { ...WD, id: 32, amount: 0, amountGhs: 1250, settlementCurrency: 'GHS_NATIVE', payoutMethod: 'MOMO' };

  it('reads a withdrawal in cedis when it settles in cedis', () => {
    expect(withdrawalMoney(WD)).toEqual({ amount: 50, currency: 'USDC' });
    expect(withdrawalMoney(GHS_WD)).toEqual({ amount: 1250, currency: 'GHS' });
  });
  it('reads every source in its own envelope', () => {
    expect(readPendingWithdrawals({ success: true, data: { pending: [WD], frozen: [], counts: { pending: 1, frozen: 0 }, pagination: { hasMore: false, limit: 100, page: 1, total: 1 } } }).total).toBe(1);
    expect(readPendingWithdrawals({ success: true, pending: [WD] })).toBeNull();
    expect(readNeedsReview({ success: true, withdrawals: [WD], count: 1, pagination: { total: 1 } }).items).toHaveLength(1);
    expect(readNeedsReview({ success: true, data: { needsReview: [] } })).toBeNull();
    expect(readPendingKyc({ success: true, applications: [], pagination: { total: 0 } }).items).toEqual([]);
    expect(readVendorApplications({ success: true, applications: [{ id: 'v1' }], pagination: { total: 4, page: 1, limit: 50, pages: 1 } }).total).toBe(4);
    expect(readResidencyQueue({ success: true, data: { queue: [{ id: 3 }] } }).items).toHaveLength(1);
    expect(readResidencyQueue({ success: true, queue: [] })).toBeNull();
    expect(readWarRoomAlerts({ success: true, data: { alerts: [] } }).items).toEqual([]);
    // The rulings list is `data` itself; the old hook looked for data.resolutions.
    expect(readResolutions({ success: true, data: [{ id: 'r1' }] }).items).toHaveLength(1);
    expect(readResolutions({ success: true, data: { resolutions: [] } })).toBeNull();
  });
  it('builds one feed, most urgent first, from what the queues sent', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const trade = readDisputeQueue({ success: true, disputes: [TRADE], pagination: { total: 1 } }).items[0];
    const feed = buildFeed({
      withdrawals: { items: [WD, GHS_WD] },
      needsReview: null, // this queue failed: it adds nothing, and the page says so
      disputes: { items: [trade] },
      resolutions: { items: [{ id: 'r1', tradeId: 400, ruling: 'BUYER_WINS', reason: 'Proof checked', buyerAmount: 80, vendorAmount: 0, totalEscrow: 80, status: 'EXECUTED', executedAt: '2026-11-29T10:00:00.000Z', createdAt: '2026-11-29T10:00:00.000Z' }] },
      escrow: { items: [readEscrowDisputes({ success: true, disputes: [{ id: 'd9', escrowId: 'e9', status: 'RESOLVED', createdAt: '2026-11-20T10:00:00.000Z', escrow: { id: 'e9', amountUsdc: 5, feeUsdc: 0, status: 'RELEASED' } }], pagination: { page: 1, limit: 1, total: 1, totalPages: 1 } }).items[0]] },
      susu: { items: [{ id: 'a1', alertType: 'ESCROW_DIVERSION', susuGroupId: 'grp-12345678', payload: { summary: 'Pool moved' }, createdAt: '2026-11-30T05:00:00.000Z', acknowledgedAt: null, resolution: null }] },
      kyc: { items: [{ id: 21, username: 'efua_m', email: 'efua@example.com', legalName: 'Efua Mensah', idType: 'GHANA_CARD', kycStatus: 'PENDING', createdAt: '2025-01-01T00:00:00.000Z' }] },
      vendors: { items: [{ id: 'v1', legalName: 'Yaw Darko', country: 'GH', createdAt: '2026-11-29T08:00:00.000Z', user: { id: 30, username: 'yaw_d', email: 'yaw@example.com' } }] },
      residency: { items: [{ id: 40, username: 'abena', email: 'abena@example.com', proofOfResidencySubmittedAt: '2026-11-28T08:00:00.000Z' }] },
    });
    expect(feed[0].source).toBe('SUSU');
    expect(feed[0].severity).toBe('CRITICAL');
    expect(feed.find((n) => n.id === 'withdrawal:32').title).toBe('Withdrawal waiting: GH₵ 1,250.00');
    expect(feed.find((n) => n.id === 'withdrawal:31').title).toBe('Withdrawal waiting: $50.00');
    expect(feed.find((n) => n.id === 'withdrawal:31').description).toBe('@ama_owusu · BINANCE_ID');
    expect(feed.find((n) => n.id === 'dispute:412').title).toBe('Trade #412 in dispute: GH₵ 1,250.00');
    expect(feed.find((n) => n.id === 'kyc:21').title).toBe('Identity check: Efua Mensah');
    // The KYC queue sends the account's creation time, not the submission's.
    expect(feed.find((n) => n.id === 'kyc:21').createdAt).toBeNull();
    expect(feed.find((n) => n.id === 'vendor:v1').description).toBe('@yaw_d · yaw@example.com · GH');
    expect(feed.some((n) => n.id.startsWith('escrow-dispute:'))).toBe(false); // resolved: not waiting
    expect(feed.some((n) => n.source === 'WITHDRAWAL' && n.id.startsWith('payout-review'))).toBe(false);
    const resolved = feed.filter((n) => n.status === 'resolved');
    expect(resolved.map((n) => n.id)).toEqual(['dispute-resolution:r1']);
    expect(feed[feed.length - 1].status).toBe('resolved');
  });
});

describe('Audit readers', () => {
  it('reads the general audit log', () => {
    const v = readGeneralAudit({
      success: true,
      auditLog: [
        { id: 'a1', actorId: 1, actorName: 'ops_ama', action: 'FORCE_RELEASE_TRADE', targetType: 'TRADE', targetId: '412', metadata: { adminNotes: 'Proof checked', previousStatus: 'DISPUTED' }, ipAddress: '10.0.0.1', createdAt: '2026-11-30T08:00:00.000Z' },
        { id: 'a2', actorId: null, actorName: null, action: 'AUTO_EXPIRE', targetType: 'ESCROW', targetId: null, metadata: {}, ipAddress: null, createdAt: '2026-11-30T07:00:00.000Z' },
      ],
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1, hasNext: false },
    });
    expect(v.total).toBe(2);
    expect(v.rows[0].who).toBe('ops_ama');
    expect(v.rows[0].details).toEqual([{ field: 'adminNotes', value: 'Proof checked' }, { field: 'previousStatus', value: 'DISPUTED' }]);
    expect(v.rows[1].who).toBe('System');
    expect(readGeneralAudit({ success: true, entries: [], total: 0 })).toBeNull();
  });
  it('reads the settings log and its changes in each shape the server writes', () => {
    const v = readSettingsAudit({
      success: true,
      logs: [
        { id: 's1', adminId: 1, adminName: 'ops_ama', action: 'UPDATE_SETTINGS', targetType: 'GLOBAL_SETTINGS', targetId: '1', changes: { p2pFeePct: { old: 1, new: 1.2 } }, createdAt: '2026-11-30T08:00:00.000Z' },
        { id: 's2', adminId: 1, adminName: null, action: 'UPDATE_SETTINGS', targetType: 'FEE_LAB', targetId: 'pub1', changes: { reason: 'Promo', items: [{ key: 'escrowFee', target: 'x', old: 0.5, new: 0.4 }] }, createdAt: '2026-11-29T08:00:00.000Z' },
      ],
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
    });
    expect(v.rows[0].details).toEqual([{ field: 'p2pFeePct', from: '1', to: '1.2' }]);
    expect(v.rows[1].who).toBe('Admin #1');
    expect(v.rows[1].details).toEqual([{ field: 'reason', value: 'Promo' }, { field: 'escrowFee', from: '0.5', to: '0.4' }]);
    expect(readSettingsAudit({ success: true, entries: [] })).toBeNull();
    expect(readChanges(null)).toEqual([]);
  });
  it('writes CSV cells safely', () => {
    const row = readSettingsAudit({ success: true, logs: [{ id: 's1', adminId: 1, adminName: 'a, b', action: 'X', targetType: 'T', targetId: null, changes: { f: { old: 'say "hi"', new: 2 } }, createdAt: '2026-11-30T08:00:00.000Z' }], pagination: {} }).rows[0];
    const cells = auditCsvCells(row).map(csvCell);
    expect(cells[1]).toBe('"a, b"');
    expect(cells[6]).toBe('"f: say ""hi"" -> 2"');
  });
});
