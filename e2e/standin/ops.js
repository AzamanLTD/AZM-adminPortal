// e2e/standin/ops.js
// The operations pages' server, standing in for the backend (main, fa2312d):
// Command Center, War Room, Escrow Disputes, Notifications, Audit Log.
// Test infrastructure only. Each answer has the shape, the guard and the
// refusals of the route it stands for; the files named are the backend's.
//
// `who.permissions`: absent or empty is a legacy full ADMIN (every right, as
// adminRbacController.checkAdminPermission grants it); otherwise the
// effective role's list, '*' for SUPER_ADMIN. A missing right is refused as
// middleware/requireEffectivePermission refuses it (403).
//
//   ?empty      every queue empty, every log empty (figures are true zeros)
//   ?fail=<feed>[,<feed>]  that feed answers 500. Feeds: stats, health, operations, profit,
//               dine-in, disputes, live-trades, resolutions, escrow-disputes,
//               withdrawals, needs-review, kyc, kyb, vendors, residency,
//               susu-alerts, audit, settings-audit
import {
  ok, refused, notFound, invalid, broken, hoursAgo, minutesAgo, daysAgo, inHours, pick, PEOPLE, PLACES,
} from './kit.js';

const handle = (name) => name.toLowerCase().replace(/\s+/g, '_');
const USERS = PEOPLE.map((name, i) => ({
  id: 100 + i, username: handle(name), email: `${handle(name).replace('_', '.')}@example.com`, legalName: name,
}));
const user = (i) => pick(USERS, i);
const party = (x) => ({ id: x.id, username: x.username, email: x.email });
const after = (iso, minutes) => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
const sp = (url) => new URL(url, 'http://standin.local').searchParams;
const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };

// utils/pagination.js: parsePagination + buildPageEnvelope, with the
// controllers' "no paging param → limit N" default.
function phaseI(rows, params, bareLimit) {
  const bare = !params.has('cursor') && !params.has('limit') && !params.has('page');
  const limitRaw = int(bare ? String(bareLimit) : params.get('limit'));
  const take = limitRaw && limitRaw > 0 ? Math.min(limitRaw, 100) : 20;
  const cursor = (params.get('cursor') || '').trim();
  const envelope = (pageRows) => {
    const hasMore = pageRows.length === take;
    return { nextCursor: hasMore && pageRows.length ? pageRows[pageRows.length - 1].id : null, hasMore, limit: take };
  };
  if (cursor) {
    const at = rows.findIndex((r) => String(r.id) === cursor);
    const pageRows = at < 0 ? [] : rows.slice(at + 1, at + 1 + take);
    return { rows: pageRows, pagination: envelope(pageRows) };
  }
  const page = int(params.get('page')) > 0 ? int(params.get('page')) : 1;
  const pageRows = rows.slice((page - 1) * take, page * take);
  return { rows: pageRows, pagination: { ...envelope(pageRows), page, ...(page === 1 ? { total: rows.length } : {}) } };
}

// ── The data ─────────────────────────────────────────────────────────────────

const METHODS = ['MTN MoMo', 'Vodafone Cash', 'GCB Bank transfer', 'AirtelTigo Money'];
const FIAT = [1250, 480, 3200, 760, 15400, 220, 990, 5400];

function makeTrade(id, i, status, hours, chat = []) {
  const buyer = user(i);
  const vendor = user(i + 5);
  const amountFiat = FIAT[i % FIAT.length];
  const rate = 13.6;
  const createdAt = hoursAgo(hours);
  const t = {
    id, crypto: 'USDT', amountCrypto: Number((amountFiat / rate).toFixed(8)), amountFiat, currency: 'GHS',
    type: i % 2 ? 'BUY' : 'SELL', rate, paymentMethod: pick(METHODS, i), status,
    proofUrl: ['DISPUTED', 'PAID'].includes(status) ? `https://res.cloudinary.com/azaman-standin/image/upload/proof-${id}.jpg` : null,
    paidAt: ['DISPUTED', 'PAID'].includes(status) ? after(createdAt, 9) : null, completedAt: null,
    selectedTimeframe: 15, tradeStartTime: createdAt, expiresAt: after(createdAt, 24 * 60), senderFiatName: buyer.legalName,
    milestone33Sent: false, milestone66Sent: false, milestone99Sent: false,
    adminBonusAmount: 0, adminBonusMessage: null, vendorProfitCut: 0,
    vendorPaymentDetails: null, buyerPaymentDetails: null,
    userId: buyer.id, vendorId: vendor.id, user: party(buyer), vendor: party(vendor), createdAt,
  };
  t.messages = chat.map(([who, content, minutes], k) => ({
    id: `msg-${id}-${k}`, conversationId: `conv-${id}`,
    senderId: who === 'buyer' ? t.userId : who === 'vendor' ? t.vendorId : who === 'admin' ? 1 : null,
    tradeId: id, messageType: who === 'admin' ? 'ADMIN_INTERVENTION' : who === 'system' ? 'SYSTEM_URGENCY' : who === 'proof' ? 'IMAGE_PROOF' : 'TEXT',
    content, createdAt: after(createdAt, minutes), mediaUrl: who === 'proof' ? `https://res.cloudinary.com/azaman-standin/image/upload/chat-${id}.jpg` : null,
    mediaType: who === 'proof' ? 'image' : null, status: 'sent', editedAt: null, deletedAt: null, reactions: {}, e2eeEnvelope: null,
    isPinned: false, isStarred: false,
  }));
  t.messages.forEach((m) => { if (m.messageType === 'IMAGE_PROOF') m.senderId = t.userId; });
  return t;
}

function makeState(empty) {
  if (empty) {
    return { trades: [], resolutions: [], escrow: [], withdrawals: [], review: [], kyc: [], kyb: [], vendors: [], residency: [], alerts: [], audit: [], settingsAudit: [] };
  }
  const trades = [
    makeTrade(5041, 0, 'DISPUTED', 6.5, [['system', 'Payment window: 15 minutes left.', 1], ['buyer', 'I have sent the cedis to your MoMo.', 9], ['proof', '', 10], ['vendor', 'Nothing has arrived on my side. Please check the number.', 25], ['buyer', 'It shows delivered on my statement, reference 88213.', 31]]),
    makeTrade(5047, 3, 'DISPUTED', 2.2, [['buyer', 'Paid by bank transfer from GCB.', 12], ['vendor', 'Amount received is short by GH₵ 40.', 40]]),
    makeTrade(5052, 1, 'DISPUTED', 0.4, [['buyer', 'Vendor is not releasing.', 8], ['admin', 'An admin is looking at this trade now.', 20]]),
    makeTrade(5053, 6, 'PAID', 0.3, [['buyer', 'Sent.', 5]]),
    makeTrade(5054, 2, 'PENDING_PAYMENT', 0.2),
    makeTrade(5055, 4, 'PENDING', 0.1),
    makeTrade(5049, 7, 'AUTO_CANCELLED', 3),
    makeTrade(5030, 5, 'COMPLETED', 20),
  ];
  const resolutions = [
    { id: 'res-0001', tradeId: 5012, adminId: 1, ruling: 'BUYER_WINS', reason: 'MoMo statement and reference match the vendor number.', buyerAmount: 91.91, vendorAmount: 0, totalEscrow: 91.91, status: 'EXECUTED', executedAt: hoursAgo(20), createdAt: hoursAgo(20), trade: { id: 5012, userId: 101, vendorId: 106, amountCrypto: 91.91, type: 'SELL' } },
    { id: 'res-0002', tradeId: 5007, adminId: 1, ruling: 'SPLIT', reason: 'Partial payment proven; split by what arrived.', buyerAmount: 20, vendorAmount: 15.29, totalEscrow: 35.29, status: 'EXECUTED', executedAt: daysAgo(2), createdAt: daysAgo(2), trade: { id: 5007, userId: 104, vendorId: 109, amountCrypto: 35.29, type: 'BUY' } },
  ];
  const escrowRow = (id, i, status, escrowStatus, hours, extra = {}) => {
    const payer = user(i + 2);
    const payee = user(i + 9);
    const amountUsdc = [120.5, 48, 310, 22.75, 860][i % 5];
    return {
      id: `edp-${id}`, escrowId: `esc-${id}`, raisedById: payer.id, reason: pick(['Goods never arrived.', 'Kente cloth delivered was not the agreed pattern.', 'Service was half done.', 'Seller stopped answering after funding.'], i),
      evidenceUrls: null, status, assignedToId: null, ruling: null, rulingNotes: null, payerPct: null, payeePct: null, resolvedAt: null,
      createdAt: hoursAgo(hours), updatedAt: hoursAgo(hours),
      escrow: {
        id: `esc-${id}`, ticketId: `tkt-${id}`, payerId: payer.id, payeeId: payee.id, amountUsdc, feeUsdc: Number((amountUsdc * 0.01).toFixed(2)),
        status: escrowStatus, payerSatisfied: false, payeeSatisfied: false, deliveryTerms: `Delivery to ${pick(PLACES, i)} within 5 days.`,
        dueDate: null, fundedAt: hoursAgo(hours + 30), settledAt: null, refundedAt: null, expiresAt: inHours(24 * 20),
        createdAt: hoursAgo(hours + 31), updatedAt: hoursAgo(hours),
        ticket: { id: `tkt-${id}`, name: pick(['Kente order', 'Laptop repair', 'Wedding catering deposit', 'Shea butter wholesale'], i), status: 'OPEN' },
        payer: { id: payer.id, username: payer.username }, payee: { id: payee.id, username: payee.username },
      },
      raisedBy: { id: payer.id, username: payer.username }, assignedTo: null,
      ...extra,
    };
  };
  const escrow = [
    escrowRow('0005', 0, 'PENDING', 'DISPUTED', 1),
    escrowRow('0004', 1, 'PENDING', 'DISPUTED', 7),
    escrowRow('0003', 2, 'ASSIGNED', 'ADMIN_REVIEW', 20, { assignedToId: 1, assignedTo: { id: 1, username: 'ops' } }),
    escrowRow('0002', 3, 'UNDER_REVIEW', 'ADMIN_REVIEW', 30, { assignedToId: 1, assignedTo: { id: 1, username: 'ops' } }),
    escrowRow('0001', 4, 'RESOLVED', 'RELEASED', 72, { ruling: 'FULL_RELEASE', rulingNotes: 'Courier receipt shows delivery.', resolvedAt: hoursAgo(50), assignedToId: 1, assignedTo: { id: 1, username: 'ops' } }),
  ];
  const withdrawal = (id, i, extra) => {
    const u = user(i);
    return {
      id, amount: 50, payoutMethod: 'BINANCE_ID', network: null, destination: '4410 2290', transactionHistoryId: null, amountGhs: null, settlementCurrency: 'USDC',
      totalGasFee: 0, vendorGasShare: 0, adminGasShare: 0, status: 'PENDING', userId: u.id, createdAt: hoursAgo(i + 1), updatedAt: hoursAgo(i + 1),
      user: { id: u.id, username: u.username, email: u.email, kycStatus: 'VERIFIED', banStatus: 'ACTIVE', strikeCount: 0, tradesCompleted: 12 + i },
      ...extra,
    };
  };
  const withdrawals = [
    withdrawal(9021, 0, { amount: 0, amountGhs: 1250, settlementCurrency: 'GHS_NATIVE', payoutMethod: 'MOMO', network: 'MTN', destination: '024****381' }),
    withdrawal(9020, 1, { amount: 640, payoutMethod: 'USDT_TRC20', network: 'TRC20', destination: 'TQ7f…k2Pa' }),
    withdrawal(9019, 2, { amount: 0, amountGhs: 380.5, settlementCurrency: 'GHS_NATIVE', payoutMethod: 'BANK', network: null, destination: '****4412' }),
    withdrawal(9018, 3, { amount: 85.2 }),
  ];
  const review = [
    { ...withdrawal(9009, 4, { amount: 0, amountGhs: 2200, settlementCurrency: 'GHS_NATIVE', payoutMethod: 'MOMO', network: 'VODAFONE', destination: '050****114', status: 'NEEDS_MANUAL_REVIEW' }),
      manualReview: { reasons: ['Provider timed out after dispatch'], resolutionOptions: ['ESCALATE'] } },
  ];
  const kyc = [0, 1, 2].map((i) => {
    const u = user(i + 10);
    return { id: u.id, username: u.username, email: u.email, legalName: u.legalName, idType: 'GHANA_CARD', idNumber: `GHA-7${i}0412345-${i}`, idImageFront: `https://res.cloudinary.com/azaman-standin/kyc-${u.id}-f.jpg`, idImageBack: null, kycStatus: 'PENDING', createdAt: daysAgo(30 + i) };
  });
  const kyb = [0, 1].map((i) => ({ id: `biz-${i}`, businessName: pick(['Asante Fabrics', 'Tamale Fresh Foods'], i), kybStatus: 'PENDING', updatedAt: daysAgo(i + 1), verificationDocuments: [], user: party(user(i + 3)) }));
  const vendors = [0, 1].map((i) => {
    const u = user(i + 7);
    return {
      id: `vap-${i}`, userId: u.id, status: 'PENDING', legalName: u.legalName, dateOfBirth: '1991-04-12', country: 'GH', idType: 'NATIONAL_ID',
      addressStreet: '12 Oxford St', addressCity: pick(PLACES, i), addressRegion: 'Greater Accra', addressPostal: null,
      sourceOfFunds: 'BUSINESS', monthlyVolumeEstimate: 'TIER_2', hasPreviousExperience: true, previousPlatforms: 'Binance P2P',
      paymentMethods: [], acceptedTerms: true, collateralAmount: 500, reviewedBy: null, reviewedAt: null, rejectionReason: null, adminNotes: null,
      createdAt: hoursAgo(10 + i), updatedAt: hoursAgo(10 + i),
      user: { id: u.id, username: u.username, email: u.email, kycStatus: 'VERIFIED', tradesCompleted: 30 + i, createdAt: daysAgo(200) },
    };
  });
  const residency = [{ id: user(13).id, username: user(13).username, email: user(13).email, proofOfResidencyUrl: 'https://res.cloudinary.com/azaman-standin/por-113.pdf', proofOfResidencyStatus: 'PENDING_REVIEW', proofOfResidencySubmittedAt: hoursAgo(26) }];
  const alerts = [
    { id: 'alert-0002', alertType: 'ESCROW_DIVERSION', susuGroupId: 'susu-9f3a2c71', cycleId: null, payload: { summary: 'A payout left the group pool to an address outside the member list.' }, createdAt: hoursAgo(2), acknowledgedAt: null, acknowledgedBy: null, resolution: null, resolvedAt: null, resolvedBy: null },
    { id: 'alert-0001', alertType: 'ADMIN_DEFAULT', susuGroupId: 'susu-1b77e0d4', cycleId: null, payload: { summary: 'Member defaulted on cycle 4.' }, createdAt: daysAgo(3), acknowledgedAt: daysAgo(3), acknowledgedBy: 1, resolution: 'RESUME', resolvedAt: daysAgo(2), resolvedBy: 1 },
  ];
  const ACTIONS = [
    ['FORCE_RELEASE_TRADE', 'TRADE', (k) => ({ adminNotes: 'MoMo reference confirmed', previousStatus: 'DISPUTED' }), (k) => String(5000 + k)],
    ['APPROVE_KYC', 'USER', () => ({}), (k) => String(100 + (k % 16))],
    ['RESOLVE_ESCROW_DISPUTE', 'ESCROW', (k) => ({ disputeId: `edp-${k}`, ruling: 'FULL_REFUND', rulingNotes: 'Seller did not deliver', payerPct: null, payeePct: null }), (k) => `esc-${k}`],
    ['PUBLISH_FEES', 'FEE_LAB', () => ({ reason: 'Harmattan promo', items: [{ key: 'p2pFeePct', old: 1, new: 0.8 }] }), (k) => `pub-${k}`],
    ['FORCE_CANCEL_TRADE', 'TRADE', () => ({ adminNotes: 'Vendor unreachable', previousStatus: 'DISPUTED' }), (k) => String(4900 + k)],
  ];
  const audit = Array.from({ length: 62 }, (_, k) => {
    const [action, targetType, meta, target] = pick(ACTIONS, k);
    const system = k % 9 === 8;
    return {
      id: `aud-${String(1000 - k).padStart(4, '0')}`, actorId: system ? null : 1 + (k % 2), actorName: system ? null : pick(['ops', 'efua_admin'], k),
      action, targetType, targetId: target(k), metadata: meta(k), ipAddress: system ? null : '102.176.4.18', createdAt: hoursAgo(k * 3 + 1),
    };
  });
  const settingsAudit = [
    { id: 'sal-0006', adminId: 1, adminName: 'ops', action: 'UPDATE_SETTINGS', targetType: 'GLOBAL_SETTINGS', targetId: '1', changes: { p2pFeePct: { old: 1, new: 1.2 }, escrowFeePct: { old: 1, new: 0.9 } }, createdAt: hoursAgo(5) },
    { id: 'sal-0005', adminId: 1, adminName: 'ops', action: 'UPDATE_SETTINGS', targetType: 'FEE_LAB', targetId: 'pub-77', changes: { reason: 'Harmattan promo', items: [{ key: 'p2pFeePct', target: 'GlobalSettings.p2pFeePct', old: 1, new: 0.8 }] }, createdAt: daysAgo(1) },
    { id: 'sal-0004', adminId: 2, adminName: 'efua_admin', action: 'UPDATE_SETTINGS', targetType: 'MONEY_SETTING', targetId: 'quote.ttl.seconds', changes: { key: 'quote.ttl.seconds', kind: 'INTEGER', new: 90, reason: 'Slower MoMo confirmations', effectiveAt: daysAgo(2), revisionId: 'rev-12' }, createdAt: daysAgo(2) },
    { id: 'sal-0003', adminId: 1, adminName: 'ops', action: 'SET_USER_RISK_TIER', targetType: 'USER_RISK_TIER', targetId: '104', changes: { withdrawalRiskTier: { old: 'STANDARD', new: 'HIGH' } }, createdAt: daysAgo(4) },
    { id: 'sal-0002', adminId: 1, adminName: 'ops', action: 'CREDIT_USER_BALANCE', targetType: 'USER_BALANCE', targetId: '108', changes: { amount: 25, reason: 'Admin credit' }, createdAt: daysAgo(6) },
    { id: 'sal-0001', adminId: 0, adminName: 'operator', action: 'P5D_AUTHORITY_ACTIVATED', targetType: 'FIAT_LIQUIDITY_AUTHORITY', targetId: '1', changes: { reason: 'Cedi pool goes live', latch: { old: null, new: daysAgo(9) } }, createdAt: daysAgo(9) },
  ];
  return { trades, resolutions, escrow, withdrawals, review, kyc, kyb, vendors, residency, alerts, audit, settingsAudit };
}

// ── The routes ───────────────────────────────────────────────────────────────

/**
 * @param {URLSearchParams} q   the harness's query string
 * @param {{ isAdmin?: boolean, permissions?: string[] }} who
 */
export function opsStandIn(q, who = {}) {
  const empty = q?.has?.('empty') ?? false;
  const s = makeState(empty);
  const holds = (right) => {
    const p = who?.permissions;
    return !Array.isArray(p) || p.length === 0 || p.includes('*') || p.includes(right);
  };
  // middleware/requireEffectivePermission.js
  const gate = (right, answer) => (match, body, url) => (holds(right)
    ? answer(match, body, url)
    : { status: 403, body: { success: false, message: `Admin permission required: ${right}`, requiredPermissions: [right], yourRole: 'READ_ONLY_ADMIN' } });
  const adminOnly = (answer) => (match, body, url) => (who?.isAdmin === false
    ? refused('Admin access required.')
    : answer(match, body, url));
  const audit = (action, targetType, targetId, metadata) => s.audit.unshift({
    id: `aud-new-${s.audit.length}`, actorId: 1, actorName: 'ops', action, targetType, targetId: String(targetId), metadata, ipAddress: '102.176.4.18', createdAt: new Date().toISOString(),
  });
  const disputed = () => s.trades.filter((t) => t.status === 'DISPUTED').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const live = () => s.trades.filter((t) => !['COMPLETED', 'CANCELLED'].includes(t.status)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const findTrade = (id) => s.trades.find((t) => t.id === int(id));

  const routes = [
    // routes/adminStatsRoutes.js → controllers/adminStatsController.getPlatformStats (admin only)
    { verb: 'GET', pattern: /^\/api\/admin\/stats$/, feed: 'stats', answer: adminOnly(() => {
      const totalFiatVolume = empty ? 0 : 2841200.5;
      return ok({ success: true, stats: {
        totalUsers: empty ? 0 : 1840, activeDisputes: disputed().length, totalFiatVolume, fiatVolume24h: empty ? 0 : 41200,
        cryptoVolume24h: empty ? 0 : 2750.25, totalAdminProfit: (totalFiatVolume * 0.015).toFixed(2), currencies: { fiat: 'GHS', crypto: 'USDC' },
      } });
    }) },
    // adminController.getSystemHealth (reports.view)
    { verb: 'GET', pattern: /^\/api\/admin\/system-health$/, feed: 'health', answer: adminOnly(gate('reports.view', () => ok({ success: true, data: {
      pools: { masterCrypto: 120000, hotWallet: 8400.5, fiatPool: 310000, fiatPoolUnit: 'GHS', fiatPoolRegime: 'GHS_AUTHORITY', profitFees: 1520.75, totalSystemValue: 129921.25, totalSystemValueUnit: 'USDC', fiatPoolExcludedFromUsdcTotal: true },
      oracle: { liveUsdToGhs: 15.42, liveRetailRate: 15.6, liveCorporateRate: 15.3, rateSource: 'BINANCE_P2P', lastRateSync: minutesAgo(4), lastExternalSync: minutesAgo(4), lastAdminSetAt: null, lastEchoAt: null },
      engine: { status: 'ONLINE', lastTradeCompleted: empty ? null : hoursAgo(1), lastDeposit: empty ? null : minutesAgo(38), uptime: '3d 4h 12m', memoryUsage: '180.2 MB', nodeVersion: 'v20.11.0' },
      recentActivity: { trades: [], deposits: [] }, timestamp: new Date().toISOString(), traceSummaryAvailable: true, operationsAvailable: true,
    } }))) },
    // src/observability/traceSummary.getSummary (reports.view)
    { verb: 'GET', pattern: /^\/api\/admin\/system-health\/traces$/, feed: 'traces', answer: adminOnly(gate('reports.view', () => ok({ success: true, data: {
      sampled: true, lookbackMinutes: 15, traceLimit: 100,
      areas: empty ? {} : {
        shop: { Samples: 15, ClientErrors: 2, ServerErrors: 0, P95Millis: 131.5 },
        ride: { Samples: 9, ClientErrors: 0, ServerErrors: 1, P95Millis: 412.25 },
      },
    } }))) },
    // The agreed contract of the operations route (reports.view)
    { verb: 'GET', pattern: /^\/api\/admin\/system-health\/operations$/, feed: 'operations', answer: adminOnly(gate('reports.view', () => ok({ success: true, data: {
      generatedAt: new Date().toISOString(), windowSeconds: 300,
      areas: empty ? {} : {
        eat: { requests: 184, clientErrors: 6, serverErrors: 0, p95Millis: 142.5 },
        ride: { requests: 61, clientErrors: 1, serverErrors: 0, p95Millis: 2310 },
        payments: { requests: 24, clientErrors: 2, serverErrors: 3, p95Millis: 640 },
        other: { requests: 92, clientErrors: 0, serverErrors: 0, p95Millis: 38 },
      },
      runtime: { uptimeSeconds: 274320, rssBytes: 268435456, heapUsedBytes: 142606336, cpuPercent: 4.2, eventLoopP95Millis: null },
      history: empty ? [] : Array.from({ length: 30 }, (_, k) => ({ at: minutesAgo(29 - k), requests: 48 + ((k * 17) % 31), serverErrors: k > 26 ? 1 : 0 })),
      alerts: empty ? [] : [{ area: 'payments', reason: 'errors' }, { area: 'ride', reason: 'latency' }],
    } }))) },
    // adminProfitBreakdownController.getProfitBreakdown (fees.manage)
    { verb: 'GET', pattern: /^\/api\/admin\/profit-breakdown$/, feed: 'profit', answer: adminOnly(gate('fees.manage', (m, b, url) => {
      const period = sp(url).get('period') || '30d';
      const days = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 }[period];
      if (!days) return { status: 400, body: { success: false, message: 'Invalid profit period. Use one of: 24h, 7d, 30d, 90d.', allowedPeriods: ['24h', '7d', '30d', '90d'] } };
      const dailyPnl = Array.from({ length: days + 1 }, (_, k) => {
        const d = new Date(Date.now() - (days - k) * 86_400_000).toISOString().slice(0, 10);
        const profit = empty ? 0 : Number((((k * 37) % 23) * 1.75 + (k % 3)).toFixed(2));
        const snap = !empty && k % 4 !== 1;
        return { date: d, profit, volume: snap ? Number((profit * 61.5).toFixed(2)) : null, users: snap ? 40 + (k % 9) : null, bySource: profit ? { P2P_MARGIN: profit } : {} };
      });
      const totalProfit = Number(dailyPnl.reduce((x, r) => x + r.profit, 0).toFixed(2));
      return ok({ success: true, data: {
        pools: { profitFees: 1520.75, fiatPool: 310000, fiatPoolUnit: 'GHS', fiatPoolRegime: 'GHS_AUTHORITY', hotWallet: 8400.5, masterCrypto: 120000 },
        sourceBreakdown: totalProfit ? { P2P_MARGIN: { totalUsdc: totalProfit, count: days * 2, grossUsdc: totalProfit, reversedUsdc: 0, reversalCount: 0 } } : {},
        dailyPnl, totalProfit, totalTransactions: empty ? 0 : days * 2,
        reversals: { totalUsdc: 0, count: 0 }, excluded: { totalUsdc: 0, count: 0, items: [] },
        period: { key: period, from: new Date(Date.now() - days * 86_400_000).toISOString(), to: new Date().toISOString() },
      } });
    })) },
    // routes/adminDineInRoutes.js → adminDineInController.getDineInOverview (admin only)
    { verb: 'GET', pattern: /^\/api\/admin\/dine-in\/overview$/, feed: 'dine-in', answer: adminOnly(() => ok({ success: true, overview: {
      tabsByStatus: empty ? { OPEN: 0, FINALIZED: 0, CLOSED: 0, CANCELLED: 0 } : { OPEN: 3, FINALIZED: 1, CLOSED: 41, CANCELLED: 2 },
      openTabs: empty ? 0 : 3, finalizedTabs: empty ? 0 : 1, closedToday: empty ? 0 : 6,
      volume24h: { totalUsdc: empty ? 0 : 212.4, tipsUsdc: empty ? 0 : 14.5 },
      recentTabs: empty ? [] : [0, 1, 2, 3].map((i) => ({
        id: `dtab-0000-${i}a7c9e2f1b${i}`, status: pick(['OPEN', 'FINALIZED', 'CLOSED', 'OPEN'], i), openedAt: hoursAgo(i + 1), closedAt: i === 2 ? minutesAgo(20) : null,
        subtotalUsdc: [18, 42.5, 31, 0][i], tipUsdc: [0, 4, 3, 0][i], grandTotalUsdc: [19.8, 50.75, 37.1, 0][i], paymentMethod: i === 2 ? 'AZAMAN_BALANCE' : null,
        invoice: i === 2 ? { id: `inv-${i}`, status: 'PAID' } : i === 1 ? { id: `inv-${i}`, status: 'SENT' } : null,
        businessProfile: { id: `biz-r${i}`, businessName: pick(['Kumasi Chop Bar', 'Osu Grill House', 'Tema Waakye Joint'], i) },
      })),
      currencies: { crypto: 'USDC' }, generatedAt: new Date().toISOString(),
    } })) },

    // adminController.getAllDisputes (disputes.view)
    { verb: 'GET', pattern: /^\/api\/admin\/disputes$/, feed: 'disputes', answer: adminOnly(gate('disputes.view', (m, b, url) => {
      const page = phaseI(disputed(), sp(url), 100);
      return ok({ success: true, disputes: page.rows, pagination: page.pagination });
    })) },
    // GET /api/admin/disputes/resolutions (disputes.view) → { data: [...] }
    { verb: 'GET', pattern: /^\/api\/admin\/disputes\/resolutions$/, feed: 'resolutions', answer: adminOnly(gate('disputes.view', (m, b, url) => {
      const limit = Math.min(int(sp(url).get('limit')) || 20, 50);
      return ok({ success: true, data: s.resolutions.slice(0, limit) });
    })) },
    // adminController.getLiveTrades (trades.view)
    { verb: 'GET', pattern: /^\/api\/admin\/trades\/live$/, feed: 'live-trades', answer: adminOnly(gate('trades.view', (m, b, url) => {
      const page = phaseI(live(), sp(url), 100);
      return ok({ success: true, trades: page.rows, pagination: page.pagination });
    })) },
    // routes/adminRoutes.js POST /disputes/:tradeId/resolve (disputes.resolve) + disputeResolutionService
    { verb: 'POST', pattern: /^\/api\/admin\/disputes\/([^/]+)\/resolve$/, feed: null, answer: adminOnly(gate('disputes.resolve', (m, body) => {
      const tradeId = int(m[1]);
      if (tradeId === null) return invalid('Invalid trade ID');
      const { ruling, reason, buyerPercent } = body;
      if (ruling === 'SPLIT') {
        const pct = int(buyerPercent);
        if (pct === null || pct < 0 || pct > 100) return invalid('buyerPercent must be an integer between 0 and 100.');
        if ((pct < 5 || pct > 95) && body.override !== true) {
          return { status: 422, body: { success: false, code: 'EXTREME_RULING_REQUIRES_OVERRIDE', message: `buyerPercent of ${pct}% is an extreme ruling. If you are certain, resend with override: true in the request body.`, requiresOverride: true } };
        }
      }
      if (!['BUYER_WINS', 'VENDOR_WINS', 'SPLIT'].includes(ruling)) return invalid('Invalid ruling. Must be BUYER_WINS, VENDOR_WINS, or SPLIT');
      if (!reason || String(reason).trim().length < 10) return invalid('Reason is required and must be at least 10 characters');
      const t = findTrade(tradeId);
      if (!t) return notFound('Trade not found');
      if (s.resolutions.some((r) => r.tradeId === tradeId)) return { status: 409, body: { success: false, message: 'This dispute has already been resolved' } };
      if (t.status !== 'DISPUTED') return broken();
      const escrowed = t.amountCrypto;
      const buyerAmount = ruling === 'BUYER_WINS' ? escrowed : ruling === 'VENDOR_WINS' ? 0 : Number((escrowed * (Number(buyerPercent) / 100)).toFixed(8));
      const resolution = { id: `res-new-${tradeId}`, tradeId, adminId: 1, ruling, reason, buyerAmount, vendorAmount: Number((escrowed - buyerAmount).toFixed(8)), totalEscrow: escrowed, status: 'EXECUTED', executedAt: new Date().toISOString(), createdAt: new Date().toISOString(), trade: { id: t.id, userId: t.userId, vendorId: t.vendorId, amountCrypto: t.amountCrypto, type: t.type } };
      s.resolutions.unshift(resolution);
      t.status = ruling === 'VENDOR_WINS' ? 'CANCELLED' : 'COMPLETED';
      return ok({ success: true, data: resolution });
    })) },
    // adminController.forceRelease / forceCancel (disputes.resolve)
    ...[['force-release', 'COMPLETED', 'FORCE_RELEASE_TRADE', 'Force Release Successful.'], ['force-cancel', 'CANCELLED', 'FORCE_CANCEL_TRADE', 'Force Cancel Successful.']].map(([path, next, action, done]) => ({
      verb: 'POST', pattern: new RegExp(`^/api/admin/disputes/${path}$`), feed: null, answer: adminOnly(gate('disputes.resolve', (m, body) => {
        if (body.tradeId === undefined || body.tradeId === '' || (body.adminNotes !== undefined && (typeof body.adminNotes !== 'string' || body.adminNotes.length > 1000))) {
          return invalid('Validation failed');
        }
        const t = findTrade(body.tradeId);
        if (!t) return notFound('Trade not found.');
        if (t.status !== 'DISPUTED') return invalid('Trade is not disputed.');
        t.status = next;
        t.messages.push({ id: `msg-${t.id}-${t.messages.length}`, conversationId: `conv-${t.id}`, senderId: 1, tradeId: t.id, messageType: 'ADMIN_INTERVENTION', content: `Admin ${path === 'force-release' ? 'force-released' : 'cancelled'} the trade. Notes: ${body.adminNotes ?? 'Resolved by admin.'}`, createdAt: new Date().toISOString(), mediaUrl: null, deletedAt: null, e2eeEnvelope: null });
        audit(action, 'TRADE', t.id, { adminNotes: body.adminNotes || null, previousStatus: 'DISPUTED' });
        return ok({ success: true, message: done });
      })),
    })),
    // adminController.sendAdminMessage (messages.inject: SUPER_ADMIN or legacy ADMIN only)
    { verb: 'POST', pattern: /^\/api\/admin\/chat\/inject$/, feed: null, answer: adminOnly(gate('messages.inject', (m, body) => {
      if (!body.message || !String(body.message).trim()) return invalid('Message content is required.');
      const t = findTrade(body.tradeId);
      if (!t) return notFound('Trade not found.');
      t.messages.push({ id: `msg-${t.id}-${t.messages.length}`, conversationId: `conv-${t.id}`, senderId: 1, tradeId: t.id, messageType: 'ADMIN_INTERVENTION', content: String(body.message).trim(), createdAt: new Date().toISOString(), mediaUrl: null, deletedAt: null, e2eeEnvelope: null });
      return ok({ success: true, message: 'Admin message injected successfully.' });
    })) },

    // adminController.getEscrowDisputes (disputes.view)
    { verb: 'GET', pattern: /^\/api\/admin\/escrow-disputes$/, feed: 'escrow-disputes', answer: adminOnly(gate('disputes.view', (m, b, url) => {
      const p = sp(url);
      const VALID = ['PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'RESOLVED'];
      let rows = [...s.escrow].sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1));
      if (p.get('status')) {
        const upper = p.get('status').toUpperCase();
        if (!VALID.includes(upper)) return invalid(`status must be one of: ${VALID.join(', ')}`);
        rows = rows.filter((d) => d.status === upper);
      }
      const page = Math.max(int(p.get('page')) || 1, 1);
      const limit = Math.min(Math.max(int(p.get('limit')) || 20, 1), 100);
      return ok({ success: true, disputes: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) } });
    })) },
    // adminController.resolveEscrowDispute (disputes.resolve) + escrowService.resolveDispute
    { verb: 'POST', pattern: /^\/api\/admin\/escrow-disputes\/([^/]+)\/resolve$/, feed: null, answer: adminOnly(gate('disputes.resolve', (m, body) => {
      const { ruling, rulingNotes, payerPct, payeePct } = body;
      if (!['FULL_RELEASE', 'FULL_REFUND', 'SPLIT'].includes(ruling)) return invalid('ruling must be FULL_RELEASE, FULL_REFUND, or SPLIT.');
      const d = s.escrow.find((x) => x.id === m[1]);
      if (!d) return notFound('Dispute not found.');
      if (d.status === 'RESOLVED' || !['DISPUTED', 'ADMIN_REVIEW'].includes(d.escrow.status)) {
        return { status: 409, body: { success: false, message: `Dispute already resolved or escrow not in a resolvable state (dispute=${d.status}, escrow=${d.escrow.status}).` } };
      }
      if (ruling === 'SPLIT' && (!Number.isFinite(Number(payerPct)) || !Number.isFinite(Number(payeePct)) || Math.abs(Number(payerPct) + Number(payeePct) - 100) > 0.001)) {
        return { status: 500, body: { success: false, message: 'For SPLIT rulings, payerPct + payeePct must equal 100.' } };
      }
      Object.assign(d, {
        status: 'RESOLVED', ruling, rulingNotes: rulingNotes || null, resolvedAt: new Date().toISOString(), assignedToId: d.assignedToId || 1,
        assignedTo: d.assignedTo || { id: 1, username: 'ops' }, payerPct: ruling === 'SPLIT' ? Number(payerPct) : null, payeePct: ruling === 'SPLIT' ? Number(payeePct) : null,
      });
      d.escrow.status = ruling === 'FULL_REFUND' ? 'REFUNDED' : 'RELEASED';
      audit('RESOLVE_ESCROW_DISPUTE', 'ESCROW', d.escrowId, { disputeId: d.id, ruling, rulingNotes: rulingNotes || null, payerPct: payerPct ?? null, payeePct: payeePct ?? null });
      return ok({ success: true, escrow: d.escrow, dispute: d });
    })) },
    // adminController.assignEscrowDispute (disputes.resolve) + escrowService.assignDisputeToAdmin
    { verb: 'POST', pattern: /^\/api\/admin\/escrow-disputes\/([^/]+)\/assign$/, feed: null, answer: adminOnly(gate('disputes.resolve', (m, body) => {
      if (!body.assignedToId) return invalid('assignedToId is required.');
      const d = s.escrow.find((x) => x.id === m[1]);
      if (!d) return notFound('Dispute not found.');
      if (!['DISPUTED', 'ADMIN_REVIEW'].includes(d.escrow.status)) return { status: 500, body: { success: false, message: `Escrow is not disputed (status ${d.escrow.status}).` } };
      if (Number(body.assignedToId) !== 1 && Number(body.assignedToId) !== 2) return { status: 500, body: { success: false, message: 'assignedToId must reference a user with the ADMIN role.' } };
      d.assignedToId = Number(body.assignedToId);
      d.assignedTo = { id: d.assignedToId, username: d.assignedToId === 1 ? 'ops' : 'efua_admin' };
      d.status = 'ASSIGNED';
      d.escrow.status = 'ADMIN_REVIEW';
      return ok({ success: true, escrow: d.escrow, dispute: d });
    })) },

    // adminController.getPendingWithdrawals (withdrawals.review)
    { verb: 'GET', pattern: /^\/api\/admin\/withdrawals\/pending$/, feed: 'withdrawals', answer: adminOnly(gate('withdrawals.review', (m, b, url) => {
      const page = phaseI(s.withdrawals, sp(url), 100);
      return ok({ success: true, data: { pending: page.rows, frozen: [], counts: { pending: page.rows.length, frozen: 0 }, pagination: page.pagination } });
    })) },
    // adminController.getNeedsManualReview (withdrawals.review)
    { verb: 'GET', pattern: /^\/api\/admin\/payouts\/needs-review$/, feed: 'needs-review', answer: adminOnly(gate('withdrawals.review', (m, b, url) => {
      const page = phaseI(s.review, sp(url), 50);
      return ok({ success: true, withdrawals: page.rows, count: page.rows.length, pagination: page.pagination });
    })) },
    // adminController.getPendingKyc (users.view)
    { verb: 'GET', pattern: /^\/api\/admin\/kyc\/pending$/, feed: 'kyc', answer: adminOnly(gate('users.view', (m, b, url) => {
      const page = phaseI(s.kyc, sp(url), 100);
      return ok({ success: true, applications: page.rows, pagination: page.pagination });
    })) },
    // businessKybController.getKybQueue (users.view): no total, at most 50
    { verb: 'GET', pattern: /^\/api\/admin\/business-kyb$/, feed: 'kyb', answer: adminOnly(gate('users.view', (m, b, url) => {
      const p = sp(url);
      const status = p.get('status') || 'PENDING';
      const take = Math.min(Math.max(int(p.get('limit')) || 20, 1), 50);
      const rows = s.kyb.filter((x) => x.kybStatus === status);
      const hasMore = rows.length > take;
      const businesses = rows.slice(0, take);
      return ok({ success: true, businesses, hasMore, nextCursor: hasMore ? businesses[businesses.length - 1].id : null });
    })) },
    // vendorApplicationController.listApplications (protect + isAdmin)
    { verb: 'GET', pattern: /^\/api\/vendor\/applications$/, feed: 'vendors', answer: adminOnly((m, b, url) => {
      const p = sp(url);
      const rows = p.get('status') ? s.vendors.filter((x) => x.status === p.get('status')) : s.vendors;
      const page = int(p.get('page')) || 1;
      const limit = int(p.get('limit')) || 20;
      return ok({ success: true, applications: rows.slice((page - 1) * limit, page * limit), pagination: { total: rows.length, page, limit, pages: Math.ceil(rows.length / limit) } });
    }) },
    // proofOfResidencyController.getReviewQueue (protect + adminOnly)
    { verb: 'GET', pattern: /^\/api\/admin\/proof-of-residency\/queue$/, feed: 'residency', answer: adminOnly(() => ok({ success: true, data: { queue: s.residency } })) },
    // susu/adminWarRoomController.listAlerts (protect + adminOnly)
    { verb: 'GET', pattern: /^\/api\/admin\/war-room\/alerts$/, feed: 'susu-alerts', answer: adminOnly((m, b, url) => {
      const a = sp(url).get('acknowledged');
      const take = int(sp(url).get('take')) || 50;
      const rows = a === 'false' ? s.alerts.filter((x) => !x.acknowledgedAt) : a === 'true' ? s.alerts.filter((x) => x.acknowledgedAt) : s.alerts;
      return ok({ success: true, data: { alerts: rows.slice(0, take) } });
    }) },

    // services/auditSearch.js → GET /audit-log/search (audit.view): both logs as one
    { verb: 'GET', pattern: /^\/api\/admin\/audit-log\/search$/, feed: 'audit', answer: adminOnly(gate('audit.view', (m, b, url) => {
      const p = sp(url);
      const page = int(p.get('page')) || 0;
      const words = (p.get('q') || '').toLowerCase().split(/\s+/).filter(Boolean);
      const rows = [
        ...s.audit.map((r) => ({ id: r.id, log: 'ACTS', action: r.action, actorId: r.actorId, actorName: r.actorName, targetType: r.targetType, targetId: r.targetId, details: r.metadata, createdAt: r.createdAt })),
        ...s.settingsAudit.map((r) => ({ id: r.id, log: 'SETTINGS', action: r.action, actorId: r.adminId, actorName: r.adminName, targetType: r.targetType, targetId: r.targetId, details: r.changes, createdAt: r.createdAt })),
      ].filter((r) => words.every((w) => `${r.action.replace(/_/g, ' ')} ${JSON.stringify(r)}`.toLowerCase().includes(w))
          && (!p.get('from') || r.createdAt.slice(0, 10) >= p.get('from')) && (!p.get('to') || r.createdAt.slice(0, 10) <= p.get('to'))
          && (!p.get('by') || r.actorId === int(p.get('by'))) && (!p.get('about') || (['USER', 'USER_RISK_TIER'].includes(r.targetType) && r.targetId === p.get('about'))))
        .sort((a, z) => z.createdAt.localeCompare(a.createdAt));
      return ok({ success: true, rows: rows.slice(page * 50, page * 50 + 50), more: rows.length > page * 50 + 50 });
    })) },
    // services/activity/read.js → GET /refused-doors (audit.view)
    { verb: 'GET', pattern: /^\/api\/admin\/refused-doors$/, feed: 'audit', answer: adminOnly(gate('audit.view', () => ok({
      success: true, hours: 24, groups: [
        { address: '203.0.113.9', device: 'curl/8.4.0', times: 46, doorCount: 4, firstAt: new Date(Date.now() - 9e5).toISOString(), at: new Date(Date.now() - 6e5).toISOString(), person: { id: 77, username: 'kwame_test', displayName: null, azamanId: 'AZM-000000077', banStatus: 'BANNED_INDEF' },
          doors: [['POST /api/withdraw', 403, 20], ['POST /api/webhooks/moolre', 401, 14], ['POST /api/admin/payouts/:id/approve', 403, 8], ['POST /api/azm-stake', 403, 4]].map(([door, status, times]) => ({ door, status, code: null, times })) },
        { address: '198.51.100.4', device: 'Azaman (Android) Flutter', times: 2, doorCount: 1, firstAt: new Date(Date.now() - 4e6).toISOString(), at: new Date(Date.now() - 4e6).toISOString(), person: null,
          doors: [{ door: 'POST /api/auth/login', status: 401, code: null, times: 2 }] },
      ],
    }))) },
    // adminController.getAuditLog → GET /audit-log/general (audit.view)
    { verb: 'GET', pattern: /^\/api\/admin\/audit-log\/general$/, feed: 'audit', answer: adminOnly(gate('audit.view', (m, b, url) => {
      const p = sp(url);
      const page = Math.max(1, int(p.get('page')) || 1);
      const limit = Math.min(100, int(p.get('limit')) || 50);
      let rows = s.audit;
      if (p.get('action')) rows = rows.filter((r) => r.action === p.get('action'));
      if (p.get('targetType')) rows = rows.filter((r) => r.targetType === p.get('targetType'));
      if (p.get('actorId')) rows = rows.filter((r) => r.actorId === int(p.get('actorId')));
      return ok({ success: true, auditLog: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit), hasNext: page * limit < rows.length } });
    })) },
    // adminSettingsController.getAuditLog → GET /audit-log (audit.view)
    { verb: 'GET', pattern: /^\/api\/admin\/audit-log$/, feed: 'settings-audit', answer: adminOnly(gate('audit.view', (m, b, url) => {
      const p = sp(url);
      const page = Math.max(1, int(p.get('page')) || 1);
      const limit = Math.min(100, Math.max(1, int(p.get('limit')) || 50));
      let rows = s.settingsAudit;
      if (p.get('action')) rows = rows.filter((r) => r.action === p.get('action'));
      if (p.get('targetType')) rows = rows.filter((r) => r.targetType === p.get('targetType'));
      if (p.get('adminId')) rows = rows.filter((r) => r.adminId === int(p.get('adminId')));
      return ok({ success: true, logs: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) } });
    })) },
  ];
  return { routes };
}
