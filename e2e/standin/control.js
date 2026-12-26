// e2e/standin/control.js
// =============================================================================
// A stand-in server for the System page and the control pages: Money checks,
// Reports, Account deletions, Launch and features, and a featured business.
// Test infrastructure only. Shapes and guards are the backend's:
//   src/observability/systemView.js + attention.js, adminReconciliationRoutes.js,
//   contentReportController.js, accountDeletionController.js,
//   earlyAccessController.js, businessAdminController.js (featured).
//
//   ?calm     everything works and no queue is waiting
//   ?older    a server from before the System routes and the reports (404)
//   ?down     no route of the overview answers and /readyz does not either
//   ?empty    the lists are empty
//   Feeds for ?fail=: overview, attention, checks, paid, reports, deletions, launch
// =============================================================================
import { ok, refused, notFound, invalid, minutesAgo, hoursAgo, daysAgo, inDays } from './kit.js';

const MB = 1048576;
const known = (value) => ({ value, reason: null });

const JOBS = [
  ['deposit-recon', 60_000, 1], ['withdrawal-recon', 60_000, 1], ['payout-batch', 120_000, 2], ['order-expiry', 60_000, 1], ['stay-expiry', 60_000, 1],
  ['transit-reminders', 300_000, 3], ['webhook-retry', 30_000, 1], ['webhook-delivery-retry', 60_000, 1], ['escrow-expiry', 1_800_000, 12],
  ['savings', 3_600_000, 41], ['analytics', 3_600_000, 41], ['stories-expire', 900_000, 7], ['susu-reminder', 3_600_000, 41], ['store-rewards-expiry', 3_600_000, 40],
];

/** GET /api/admin/system-health/overview */
export function overviewBody({ calm = false } = {}) {
  const jobs = JOBS.map(([name, everyMillis, mins], i) => ({
    name, everyMillis, state: 'ok', lastStartedAt: minutesAgo(mins), lastFinishedAt: minutesAgo(mins), lastSuccessAt: minutesAgo(mins),
    lastFailureAt: null, lastDurationMillis: 18 + ((i * 37) % 240), runs: 400 - i * 9, failures: 0, lastError: null,
  }));
  jobs.push({ name: 'leaderboard', everyMillis: 604_800_000, state: 'waiting', lastStartedAt: null, lastFinishedAt: null, lastSuccessAt: null, lastFailureAt: null, lastDurationMillis: null, runs: 0, failures: 0, lastError: null });
  if (!calm) {
    Object.assign(jobs[4], { state: 'failed', lastFailureAt: minutesAgo(1), lastSuccessAt: minutesAgo(94), failures: 6, lastError: 'Timed out waiting for the database.' });
    Object.assign(jobs[8], { state: 'late', lastSuccessAt: minutesAgo(112) });
  }
  const provider = (key, label, state, service, more = {}) => ({
    key, label, state, configured: state === 'unknown' ? null : state !== 'not_set_up', mode: ['not_set_up', 'unknown'].includes(state) ? null : 'live', service,
    lastSuccessAt: state === 'working' || state === 'failing' ? minutesAgo(6) : null, lastFailureAt: null, lastError: null, reason: null, ...more,
  });
  return { success: true, data: {
    generatedAt: new Date().toISOString(),
    server: {
      commit: '8d41c07be2f95a6c1e0b3d7f48a92c5e6f7a1b20', branch: 'main', version: '1.42.0', startedAt: hoursAgo(76.2), uptimeSeconds: 274320, node: 'v20.11.0', environment: 'production',
      memory: { rssBytes: 288 * MB, heapUsedBytes: 136 * MB, heapTotalBytes: 170 * MB, limitBytes: 2048 * MB },
    },
    requests: known({ windowSeconds: 300, requests: 361, clientErrors: 9, serverErrors: calm ? 0 : 3, aborted: 1, p95Millis: calm ? 142 : 318.4, errorRate: calm ? 0 : 3 / 361, slowOrFailingAreas: calm ? [] : ['payments'], cpuPercent: 4.2 }),
    database: { reachable: true, pingMillis: 11.6, reason: null, details: known({ sizeBytes: 412 * MB, connections: 14, maxConnections: 112 }) },
    cache: { state: 'connected' },
    jobs: known({ mode: 'queue', scheduling: true, jobs }),
    queue: known({ key: 'webhooks', label: 'Messages to business systems', waiting: 2, failedLastDay: 0 }),
    connected: known({ people: 128, admins: 2 }),
    activity: known({ since: hoursAgo(9), countedAt: new Date().toISOString(), items: [
      { key: 'orders', label: 'Orders', about: 'Every order started, including those still waiting for payment. Dine-in tables are not in this count.', today: 214, yesterdayByNow: 187, reason: null },
      { key: 'bookings', label: 'Bookings', about: 'Stays and table or service bookings made.', today: 36, yesterdayByNow: 41, reason: null },
      { key: 'rides', label: 'Rides', about: 'Rides and trips booked.', today: 92, yesterdayByNow: 88, reason: null },
      { key: 'chats', label: 'Chat messages', about: 'Messages between two people. Group messages are not in this count. What was said is never read.', today: 1840, yesterdayByNow: 1612, reason: null },
      { key: 'signUps', label: 'Sign-ups', about: 'New accounts.', today: calm ? 27 : null, yesterdayByNow: calm ? 22 : null, reason: calm ? null : 'This count took too long, so it was left out.' },
    ] }),
    providers: known({ since: hoursAgo(76.2), items: [
      provider('collections', 'Money in', 'working', 'Moolre', { lastSuccessAt: minutesAgo(3) }),
      calm ? provider('payouts', 'Money out', 'working', 'Moolre') : provider('payouts', 'Money out', 'failing', 'Moolre', { lastSuccessAt: hoursAgo(5), lastFailureAt: minutesAgo(22), lastError: 'The provider refused: insufficient float.' }),
      calm ? provider('sms', 'SMS', 'working', 'Moolre') : provider('sms', 'SMS', 'not_set_up', null, { reason: 'No working SMS service is set, so phone codes cannot be sent.' }),
      provider('email', 'Email', 'working', 'Resend'),
      provider('push', 'Push notifications', 'working', 'Firebase', { lastSuccessAt: minutesAgo(1) }),
      provider('storage', 'Photo and file storage', 'working', 'Cloudinary', { lastSuccessAt: minutesAgo(18) }),
      provider('identity', 'Identity checks', 'unused', null, { reason: 'Not used since the server started.' }),
      provider('errors', 'Error reports', 'unknown', 'Sentry', { configured: true, mode: 'live', reason: 'Set up. The server does not learn whether a report arrived.' }),
      provider('maps', 'Maps', 'unknown', null, { reason: 'Maps load inside the app. The server does not call a map service, so it cannot say.' }),
    ] }),
  } };
}

/** @type {Array<[string, string, string | null, number, string | null, object?]>} */
const QUEUES = [
  ['withdrawals', 'Withdrawals waiting for approval', 'withdrawals.review', 4, hoursAgo(31), { stuck: 1 }],
  ['payoutReview', 'Payouts stopped for a check by hand', 'withdrawals.review', 0, null],
  ['reconciliation', 'Money records that do not match', 'reconciliation.view', 3, daysAgo(2), { stuckDeposits: 2 }],
  ['tradeDisputes', 'Trades in dispute', 'disputes.view', 0, null],
  ['escrowDisputes', 'Order and booking disputes', 'disputes.view', 2, hoursAgo(7)],
  ['shopSaysNotPaid', 'Payments a shop says it did not get', 'disputes.view', 2, hoursAgo(52)],
  ['refundsOwed', 'Money shops still owe back to customers', 'disputes.view', 1, daysAgo(4)],
  ['support', 'People waiting for an answer', 'support.desk', 3, hoursAgo(1)],
  ['receivingAccounts', 'Receiving accounts to check', 'users.kyc_approve', 0, null],
  ['reports', 'People and content reported', 'messages.view', 5, hoursAgo(20)],
  ['identity', 'Identity checks', 'users.view', 0, null],
  ['businesses', 'Businesses waiting to be verified', 'users.view', 6, daysAgo(3)],
  ['vendors', 'Vendor applications', 'users.view', 0, null],
  ['susu', 'Susu incidents', null, 0, null],
  ['deletions', 'Account deletions past their date', 'users.view', 0, null],
];

/**
 * GET /api/admin/system-health/attention
 * @param {{ calm?: boolean, holds?: (permission: string) => boolean }} [opts]
 */
export function attentionBody({ calm = false, holds = () => true } = {}) {
  return { success: true, data: { generatedAt: new Date().toISOString(), stuckAfterHours: 24, items: QUEUES.map(([key, label, needs, count, oldestAt, more]) => {
    const allowed = !needs || holds(needs);
    if (!allowed) return { key, label, allowed, needs, count: null, oldestAt: null, reason: 'Your admin role does not include this.' };
    return { key, label, allowed, needs, reason: null, count: calm ? 0 : count, oldestAt: calm ? null : oldestAt, ...(calm ? {} : more) };
  }) } };
}

const FEATURES = ['save', 'susu', 'bills', 'send', 'wallet_tools'];

/**
 * @param {URLSearchParams} q
 * @param {{ isAdmin?: boolean, permissions?: string[] }} who
 */
export function controlStandIn(q, who = {}) {
  const perms = Array.isArray(who.permissions) ? who.permissions : [];
  const holds = (p) => perms.length === 0 || perms.includes('*') || perms.includes(p);
  const calm = q.has('calm') || q.has('empty');
  const empty = q.has('empty');
  const older = q.has('older');
  const down = q.has('down');
  const needs = (perm, fn) => (m, b, u) => (!who.isAdmin || (perm && !holds(perm)) ? refused(perm ? `Admin permission required: ${perm}` : undefined) : fn(m, b, u));
  const failed = () => ({ status: 503, body: { success: false, message: 'Service unavailable' } });
  const unlessOlder = (fn) => (m, b, u) => (down ? failed() : older ? notFound() : fn(m, b, u));
  const params = (url) => new URL(url, 'http://standin.local').searchParams;

  const exceptions = empty ? [] : [
    { id: 'rex-1', entityType: 'DEPOSIT', entityId: '9114', reference: 'MLR-2026-77120', reason: 'AMOUNT_MISMATCH', status: 'OPEN', firstSeenAt: daysAgo(2), lastSeenAt: minutesAgo(4), details: {} },
    { id: 'rex-2', entityType: 'WITHDRAWAL', entityId: '3380', reference: 'MLR-2026-76904', reason: 'PROVIDER_OUTCOME_UNCERTAIN', status: 'OPEN', firstSeenAt: hoursAgo(19), lastSeenAt: minutesAgo(4), details: {} },
    { id: 'rex-3', entityType: 'DEPOSIT', entityId: '9176', reference: null, reason: 'EXTERNAL_REFERENCE_ABSENT', status: 'OPEN', firstSeenAt: hoursAgo(3), lastSeenAt: minutesAgo(4), details: {} },
  ];
  const deposits = empty ? [] : [
    { id: 9181, type: 'DEPOSIT_FIAT', status: 'PENDING', amountGhs: '120.00', reference: 'MLR-2026-77410', createdAt: hoursAgo(2) },
    { id: 9166, type: 'DEPOSIT_FIAT', status: 'PENDING', amountGhs: '45.50', reference: 'MLR-2026-77302', createdAt: hoursAgo(26) },
  ];
  const paged = (rows) => needs('reconciliation.view', (_m, _b, url) => {
    const p = params(url); const limit = Number(p.get('limit')) || 50; const offset = Number(p.get('offset')) || 0;
    return ok({ success: true, limit, offset, maxLimit: 100, items: rows.slice(offset, offset + limit) });
  });

  // Paid straight to businesses (services/outsidePayments/totals.js, refunds.js).
  const SHOPS = [['BIZ-100200300', 'Osu Kitchen', 'EAT', 'TABLE'], ['BIZ-100200301', 'Makola Fabrics', 'SHOP', 'ORDER'], ['BIZ-100200302', 'Volta View Hotel', 'STAY', 'STAY'], ['BIZ-100200303', 'Kumasi Coaches', 'RIDE', 'SEAT']];
  const paidOn = (day) => (empty ? [] : SHOPS.flatMap(([bizId, businessName, vertical, kind], i) => ((day + i) % 3 === 2 ? [] : [{
    billId: `b-${day}-${i}`, kind, vertical, amountGhs: (38 + ((day * 53 + i * 197) % 420) + 0.5).toFixed(2), method: ['MOMO', 'MOMO', 'BANK', 'CASH'][(day + i) % 4], at: daysAgo(day), takenBack: day === 4 && i === 0, bizId, businessName }])));
  const paidIn = (url) => {
    const p = params(url); const last = Date.parse(p.get('to')); const span = Math.round((last - Date.parse(p.get('from'))) / 86400000) + 1;
    const ago = Math.max(0, Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - last) / 86400000));
    return { from: p.get('from'), to: p.get('to'), rows: Array.from({ length: span }, (_, d) => paidOn(d + ago)).flat() };
  };
  const added = (rows) => ({ payments: rows.length, amountGhs: rows.reduce((s, r) => s + Number(r.amountGhs), 0).toFixed(2) });
  const parted = (rows, name, pick) => [...new Set(rows.map(pick))].map((v) => ({ [name]: v, ...added(rows.filter((r) => pick(r) === v)) })).sort((a, b) => b.amountGhs - a.amountGhs);
  const paidTotals = (url) => {
    const { from, to, rows } = paidIn(url); const good = rows.filter((r) => !r.takenBack);
    return ok({ success: true, source: 'OUTSIDE', currency: 'GHS', from, to, confirmed: { ...added(good), takenBack: added(rows.filter((r) => r.takenBack)) },
      byDay: parted(good, 'day', (r) => r.at.slice(0, 10)), byVertical: parted(good, 'vertical', (r) => r.vertical), byKind: parted(good, 'kind', (r) => r.kind), byMethod: parted(good, 'method', (r) => r.method),
      byBusiness: SHOPS.map(([bizId, name], id) => ({ id, bizId, name, ...added(good.filter((r) => r.bizId === bizId)) })).filter((b) => b.payments).sort((a, b) => b.amountGhs - a.amountGhs),
      unconfirmed: empty ? added([]) : { payments: 3, amountGhs: '212.00' }, refundsOwed: empty ? added([]) : { payments: 2, amountGhs: '145.00' }, problems: empty ? added([]) : { payments: 2, amountGhs: '310.00' }, generatedAt: new Date().toISOString() });
  };
  // The platform by day (services/platformDays.js).
  const platformDays = (url) => {
    const n = Number(params(url).get('days')) || 14;
    const days = Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
    const line = (each, swing, seed) => days.map((day, i) => (empty ? 0 : Math.max(0, Math.round(each + swing * Math.sin((i + seed) * 0.9) + swing * 0.6 * Math.sin((i + seed) * 2.3) + ([5, 6].includes(new Date(day).getUTCDay()) ? swing * 0.8 : 0) + i * each * 0.012))));
    const byVertical = [['EAT', line(9, 5, 1)], ['SHOP', line(5, 3, 4)], ['STAY', line(1, 1, 2)], ['RIDE', line(3, 2, 6)], ['FUEL', days.map(() => 0)]].map(([vertical, byDay]) => ({ vertical: String(vertical), byDay: /** @type {number[]} */ (byDay), total: /** @type {number[]} */ (byDay).reduce((a, b) => a + b, 0) }));
    const byDay = days.map((_, i) => byVertical.reduce((s, v) => s + v.byDay[i], 0));
    const total = (list) => list.reduce((a, b) => a + b, 0);
    const joined = line(6, 4, 3); const opened = days.map((_, i) => (!empty && i % 9 === 4 ? 1 : 0));
    return ok({ success: true, days, people: { total: empty ? 0 : 1840, seenToday: empty ? 0 : 412, seenThisWeek: empty ? 0 : 960, joined, joinedTotal: total(joined), joinedBefore: 0 },
      businesses: { total: empty ? 0 : 26, verified: empty ? 0 : 18, joined: opened, joinedTotal: total(opened), joinedBefore: 0 }, orders: { byDay, total: total(byDay), before: 0, byVertical }, generatedAt: new Date().toISOString() });
  };
  const refunds = empty ? [] : [
    { kind: 'ORDER', billId: 'o-7', billReference: 'AZM-20261221-104233-7K2M', state: 'OWED', amount: '85.00', reference: null, owedAt: daysAgo(4), sentAt: null, long: true, openForHours: 96, business: { id: 2, bizId: 'BIZ-100200301', name: 'Makola Fabrics' }, customer: { id: 102, username: 'efua_mensah' } },
    { kind: 'SEAT', billId: 's-3', billReference: 'TRN-40211', state: 'SENT', amount: '60.00', reference: '88213', owedAt: hoursAgo(9), sentAt: hoursAgo(2), long: false, openForHours: 9, business: { id: 4, bizId: 'BIZ-100200303', name: 'Kumasi Coaches' }, customer: { id: 107, username: 'kojo_appiah' } },
  ];

  const problems = empty ? [] : [
    { kind: 'ORDER', billId: 'o-9', reference: 'AZM-20261223-181502-3QHD', settled: false, amountGhs: '250.00', receivedGhs: null, method: 'MOMO', proofs: 2, proofHasPicture: true, sentAt: hoursAgo(54), answer: { reason: 'NOT_RECEIVED', note: null, at: hoursAgo(52) }, openForHours: 52, business: { id: 2, bizId: 'BIZ-100200301', name: 'Makola Fabrics' }, customer: { id: 102, username: 'efua_mensah' } },
    { kind: 'TABLE', billId: 't-4', reference: 'AZM-20261225-131140-9WPA', settled: true, amountGhs: '60.00', receivedGhs: '40.00', method: 'MOMO', proofs: 1, proofHasPicture: false, sentAt: hoursAgo(9), answer: { reason: 'LESS', note: 'Only 40 came in. Please send the other 20.', at: hoursAgo(8) }, openForHours: 8, business: { id: 1, bizId: 'BIZ-100200300', name: 'Osu Kitchen' }, customer: { id: 107, username: 'kojo_appiah' } },
  ];
  const billHistory = (kind, id) => {
    const p = problems.find((x) => x.kind === kind && x.billId === id);
    if (!p) return notFound('Bill not found.');
    const step = (hash, actor, username, action, amount, reason, at) => ({ hash, actor, username, action, amount, reason, revision: null, at });
    return ok({ success: true, kind, id, reference: p.reference, intact: !q.has('broken'), fingerprint: 'f3a9', history: [
      step('h1', 2, p.business.name.toLowerCase().replace(' ', '_'), 'ISSUED', p.amountGhs, null, hoursAgo(56)), step('h2', p.customer.id, p.customer.username, 'DETAILS_SHOWN', p.amountGhs, null, hoursAgo(55)),
      step('h3', p.customer.id, p.customer.username, 'PROOF_SENT', p.amountGhs, 'PICTURE', p.sentAt), step('h4', 2, p.business.name.toLowerCase().replace(' ', '_'), 'PROBLEM', p.receivedGhs, p.answer.reason, p.answer.at),
    ] });
  };

  const reports = empty ? [] : [
    { id: 'rep-1', targetType: 'DIRECT_MESSAGE', targetId: 'm-88', reason: 'SCAM', details: 'Asked me to pay outside the app for a phone.', snapshot: { text: 'Send the 600 to my momo first then I bring it', messageType: 'TEXT', sentAt: hoursAgo(21) }, status: 'OPEN', note: null, reviewedAt: null, createdAt: hoursAgo(20), updatedAt: hoursAgo(20), reporter: { id: 102, username: 'efua_mensah' }, targetUser: { id: 107, username: 'kojo_appiah' }, reviewedBy: null },
    { id: 'rep-2', targetType: 'STORY', targetId: 's-12', reason: 'NUDITY', details: null, snapshot: { text: 'Last night', mediaUrl: 'https://files.example/one.jpg' }, status: 'OPEN', note: null, reviewedAt: null, createdAt: hoursAgo(6), updatedAt: hoursAgo(6), reporter: { id: 104, username: 'akosua_asante' }, targetUser: { id: 111, username: 'nana_agyeman' }, reviewedBy: null },
  ].map((r) => ({ ...r, hidden: null }));
  const hides = [{ id: 'hide-0', report: 'rep-1', targetType: 'STORY', reason: 'This story asked people to send money first.', hiddenAt: daysAgo(40), putBackAt: null, hiddenBy: { id: 1, username: 'ops', displayName: null } }];

  const deletions = empty ? [] : [
    { id: 'del-1', userId: 109, erasureRef: 'ER-1', status: 'PENDING', reasonCode: 'PRIVACY', requestedAt: daysAgo(26), scheduledFor: inDays(4), attempts: 0, lastError: null, lastBlockers: [] },
    { id: 'del-2', userId: 113, erasureRef: 'ER-2', status: 'PENDING', reasonCode: 'NOT_USING', requestedAt: daysAgo(8), scheduledFor: inDays(22), attempts: 0, lastError: null, lastBlockers: [] },
    { id: 'del-3', userId: 95, erasureRef: 'ER-3', status: 'CANCELLED', reasonCode: null, requestedAt: daysAgo(30), scheduledFor: null, cancelledAt: daysAgo(28), attempts: 0, lastError: null, lastBlockers: [] },
  ];
  const held = empty ? [] : [{ id: 'held-1', userId: 88, source: 'MOOLRE_DEPOSIT', providerRef: 'MLR-2026-70021', amount: '75.00', currency: 'GHS', status: 'OPEN', note: null, resolvedAt: null, createdAt: daysAgo(1) }];
  const launch = { launchEdition: true, stored: [...FEATURES], configured: true };
  const launchBody = () => ok({ success: true, setting: { launchEdition: launch.launchEdition, lockedFeatures: launch.launchEdition ? launch.stored : [], storedLockedFeatures: launch.stored, configured: launch.configured }, features: FEATURES });

  return { routes: [
    { verb: 'GET', pattern: /^\/readyz$/, feed: null, answer: () => (down ? { status: 502, body: '<html>Bad gateway</html>' } : ok({ status: 'ready', checks: { database: 'connected' } })) },
    { verb: 'GET', pattern: /^\/api\/admin\/system-health\/overview$/, feed: 'overview', answer: unlessOlder(needs('reports.view', () => ok(overviewBody({ calm })))) },
    { verb: 'GET', pattern: /^\/api\/admin\/system-health\/attention$/, feed: 'attention', answer: unlessOlder(needs(null, () => ok(attentionBody({ calm, holds })))) },
    { verb: 'GET', pattern: /^\/api\/admin\/payment-providers\/health$/, feed: null, answer: needs(null, () => ok({ success: true, data: { moolre: { healthy: true, lastSuccessAt: minutesAgo(12), lastFailureAt: null } } })) },

    { verb: 'GET', pattern: /^\/api\/admin\/reconciliation\/exceptions\/summary$/, feed: 'checks', answer: needs('reconciliation.view', () => ok({ success: true, summary: { openExceptions: exceptions.length, totalExceptions: 41, quarantinedObservations: 0, stuckPendingDeposits: deposits.length, oldestOpenCaseAt: exceptions[0]?.firstSeenAt ?? null, oldestOpenCaseAgeHours: 48, openByReason: {} } })) },
    { verb: 'GET', pattern: /^\/api\/admin\/reconciliation\/exceptions$/, feed: 'checks', answer: paged(exceptions) },
    { verb: 'GET', pattern: /^\/api\/admin\/reconciliation\/quarantined$/, feed: 'checks', answer: paged([]) },
    { verb: 'GET', pattern: /^\/api\/admin\/reconciliation\/stuck-deposits$/, feed: 'checks', answer: paged(deposits) },

    { verb: 'GET', pattern: /^\/api\/admin\/outside-payments\/totals$/, feed: 'paid', answer: needs('reports.view', (_m, _b, url) => paidTotals(url)) },
    { verb: 'GET', pattern: /^\/api\/admin\/platform-days$/, feed: 'days', answer: needs('reports.view', (_m, _b, url) => platformDays(url)) },
    { verb: 'GET', pattern: /^\/api\/admin\/outside-payments\/rows$/, feed: 'paid', answer: needs('reports.view', (_m, _b, url) => { const { from, to, rows } = paidIn(url); const page = Number(params(url).get('page')) || 0; return ok({ success: true, source: 'OUTSIDE', from, to, rows: rows.slice(page * 100, page * 100 + 100), more: rows.length > page * 100 + 100 }); }) },
    { verb: 'GET', pattern: /^\/api\/admin\/outside-payments\/problems$/, feed: 'paid', answer: needs('disputes.view', () => ok({ success: true, problems, more: false })) },
    { verb: 'GET', pattern: /^\/api\/admin\/outside-payments\/([A-Z_]+)\/([^/]+)\/history$/, feed: 'paid', answer: needs('disputes.view', (m) => billHistory(m[1], m[2])) },
    { verb: 'GET', pattern: /^\/api\/admin\/outside-refunds$/, feed: 'paid', answer: needs('disputes.view', () => ok({ success: true, refunds, more: false })) },

    { verb: 'GET', pattern: /^\/api\/admin\/reports$/, feed: 'reports', answer: unlessOlder(needs('messages.view', (_m, _b, url) => { const status = params(url).get('status'); return ok({ success: true, reports: reports.filter((r) => !status || r.status === status), nextCursor: null }); })) },
    { verb: 'GET', pattern: /^\/api\/admin\/reports\/([^/]+)$/, feed: 'report', answer: unlessOlder(needs('messages.view', (m) => {
      const r = reports.find((x) => x.id === m[1]);
      return r ? ok({ success: true, report: r, history: { sameThing: 2, aboutPerson: 4, actedOn: 1, hides: hides.filter((h) => h.report === r.id).map(({ report: _r, ...h }) => h) } }) : notFound('Report not found.');
    })) },
    { verb: 'POST', pattern: /^\/api\/admin\/reports\/([^/]+)\/act$/, feed: null, answer: unlessOlder(needs('users.ban', (m, b) => {
      const r = reports.find((x) => x.id === m[1]);
      if (!r) return notFound('Report not found.');
      if (!String(b.reason || '').trim()) return invalid('Write the reason. The person reads it.', { code: 'REASON_REQUIRED' });
      if (r.hidden && b.action !== 'HIDE_AND_BAN') return { status: 409, body: { success: false, code: 'ALREADY_HIDDEN', message: 'This is hidden already.' } };
      if (!r.hidden) {
        r.hidden = { id: `hide-${hides.length + 1}`, reason: b.reason, hiddenAt: new Date().toISOString(), hiddenBy: { id: 1, username: 'ops', displayName: null } };
        hides.unshift({ ...r.hidden, report: r.id, targetType: r.targetType, putBackAt: null });
      }
      r.status = 'ACTIONED';
      return ok({ success: true, hideId: r.hidden.id, finished: true, ...(b.action === 'HIDE_AND_BAN' ? { banStatus: { BAN_24H: 'BANNED_24H', BAN_1W: 'BANNED_1W', BAN_INDEF: 'BANNED_INDEF' }[b.ban], banUntil: null } : {}) });
    })) },
    { verb: 'POST', pattern: /^\/api\/admin\/hidden\/([^/]+)\/put-back$/, feed: null, answer: unlessOlder(needs('users.ban', (m) => {
      const r = reports.find((x) => x.hidden?.id === m[1]);
      if (!r) return { status: 409, body: { success: false, code: 'ALREADY_BACK', message: 'This is back already.' } };
      hides.find((h) => h.id === m[1]).putBackAt = new Date().toISOString();
      r.hidden = null;
      return ok({ success: true, hideId: m[1], back: true });
    })) },
    { verb: 'PATCH', pattern: /^\/api\/admin\/reports\/([^/]+)$/, feed: null, answer: unlessOlder(needs('users.ban', (m, b) => {
      const r = reports.find((x) => x.id === m[1]);
      if (!r) return notFound('Report not found.');
      Object.assign(r, { status: b.status, note: b.note ?? r.note, reviewedAt: new Date().toISOString(), reviewedBy: { id: 1, username: 'ops' } });
      return ok({ success: true, report: r });
    })) },

    { verb: 'GET', pattern: /^\/api\/account-deletions\/admin\/requests$/, feed: 'deletions', answer: needs('users.view', (_m, _b, url) => { const status = params(url).get('status'); return ok({ success: true, requests: deletions.filter((r) => !status || r.status === status) }); }) },
    { verb: 'GET', pattern: /^\/api\/account-deletions\/admin\/requests\/([^/]+)$/, feed: 'deletions', answer: needs('users.view', (m) => {
      const r = deletions.find((x) => x.id === m[1]);
      return r ? ok({ success: true, request: r, liveBlockers: r.id === 'del-1' ? [{ code: 'WALLET_BALANCE', message: 'There is still money in the wallet.' }, { code: 'OPEN_ORDERS', message: 'Orders are not finished.', count: 2 }] : [] }) : notFound();
    }) },
    { verb: 'GET', pattern: /^\/api\/account-deletions\/admin\/settings$/, feed: null, answer: needs('platform.settings', () => ok({ success: true, setting: { enabled: true, dryRun: true, graceDays: 30 } })) },
    { verb: 'GET', pattern: /^\/api\/account-deletions\/admin\/inbound-funds$/, feed: 'deletions', answer: needs('users.view', () => ok({ success: true, funds: held.filter((f) => f.status === 'OPEN') })) },
    { verb: 'POST', pattern: /^\/api\/account-deletions\/admin\/inbound-funds\/([^/]+)\/resolve$/, feed: null, answer: needs('platform.settings', (m, b) => {
      const f = held.find((x) => x.id === m[1]);
      if (!f) return notFound('No such held amount.');
      if (!b.totpToken && !b.password) return { status: 403, body: { success: false, code: '2FA_REQUIRED', message: 'Enter the code from your authenticator app.' } };
      if (b.resolution === 'REFUNDED' && !b.refundReference) return invalid('Say where the refund was made.', { code: 'REFUND_REFERENCE_REQUIRED' });
      f.status = b.resolution;
      return ok({ success: true, replayed: false, fund: f });
    }) },

    { verb: 'GET', pattern: /^\/api\/early-access\/admin\/launch-edition$/, feed: 'launch', answer: needs('platform.settings', launchBody) },
    { verb: 'PUT', pattern: /^\/api\/early-access\/admin\/launch-edition$/, feed: null, answer: needs('platform.settings', (_m, b) => {
      if ('launchEdition' in b) launch.launchEdition = b.launchEdition;
      if ('lockedFeatures' in b) launch.stored = FEATURES.filter((f) => b.lockedFeatures.includes(f));
      return launchBody();
    }) },
    { verb: 'GET', pattern: /^\/api\/early-access\/admin\/summary$/, feed: 'launch', answer: needs('platform.settings', () => ok({ success: true, counts: Object.fromEntries(FEATURES.map((f, i) => [f, { total: empty ? 0 : [212, 340, 158, 401, 67][i], signedIn: 0, anonymous: 0 }])) })) },
  ] };
}
