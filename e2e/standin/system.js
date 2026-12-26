// e2e/standin/system.js
// =============================================================================
// A stand-in server for the system pages: Susu Groups, Susu Incidents,
// AI Operations, QR Forge, System Config, Staff & Access, Control Plane and
// its Executive view. Test infrastructure only.
//
// It answers as the backend at main does (shapes, refusals and its known
// faults), from deterministic data that lives as long as the page:
//   routes/adminSusuRoutes.js, adminWarRoomRoutes.js, aiRoutes.js, qrRoutes.js,
//   adminRoutes.js (version gate, payouts, settings, 2FA status),
//   securityRoutes.js (2FA setup/verify/disable, backup codes), adminControlPlane*.js,
//   adminReconciliationRoutes.js; adminRoutes.js (Azaman team).
//
// Faults kept as the server has them:
//   • GET /api/admin/ai/cfo-insights always 500 (it reads prisma.fee and
//     prisma.susuPool, which do not exist).
//   • GET /api/admin/ai/discount-candidates always [] (its query reads User
//     fields that do not exist and answers [] when it fails).
//   • GET /api/admin/control-plane/activity 500 while there are events (the
//     BIGSERIAL id cannot be serialised). `?fixed=activity` answers as it
//     would once the server sends the id as a string.
// Other switches: `?noprofile=1` takes away the caller's staff profile;
// `?noroutes=team` answers as a server from before the Azaman team;
// `?fail=<feed>` turns a feed into a 500 (feeds are named on each route).
//
// `who` is { isAdmin, permissions, userId? }: an empty or missing permission
// list stands for a legacy full ADMIN, whom the server grants everything.
// =============================================================================

import {
  ok, created, notFound, invalid, daysAgo, hoursAgo, minutesAgo, inHours, inDays, pick, PEOPLE,
} from './kit.js';

const json = (status, body) => ({ status, body });
const handle = (name) => name.toLowerCase().replace(/\s+/g, '.');

/**
 * @param {URLSearchParams} q
 * @param {{ isAdmin?: boolean, permissions?: string[], userId?: number }} who
 */
export function systemStandIn(q, who = {}) {
  const ME = Number(who.userId ?? 1);
  const perms = Array.isArray(who.permissions) ? who.permissions : [];
  const holds = (p) => perms.length === 0 || perms.includes('*') || perms.includes(p);
  const fixed = new Set((q.get('fixed') || '').split(',').filter(Boolean));

  // middleware/authMiddleware.js adminOnly
  const adminOnly = (fn) => (m, b, u) => (who.isAdmin
    ? fn(m, b, u)
    : json(403, { success: false, message: 'Access denied: Admin clearance required for this operation.' }));
  // middleware/requireEffectivePermission.js
  const needs = (perm, fn) => adminOnly((m, b, u) => (holds(perm)
    ? fn(m, b, u)
    : json(403, { success: false, message: `Admin permission required: ${perm}`, requiredPermissions: [perm], yourRole: 'READ_ONLY_ADMIN' })));
  // services/controlPlaneService.js hasPermission: role ADMIN passes everything.
  const control = (perm, fn) => (m, b, u) => (who.isAdmin
    ? fn(m, b, u)
    : json(403, { success: false, message: `Control-plane permission required: ${perm}` }));

  // ── Users (people the data refers to) ─────────────────────────────────────
  const users = PEOPLE.map((name, i) => ({
    id: i + 1, name, username: handle(name), email: `${handle(name)}@azaman.example`,
    phoneNumber: `+23324${String(5100000 + i * 7919).slice(0, 7)}`,
  }));
  const userById = new Map(users.map((u) => [u.id, u]));

  // ── Azaman team (services/azamanTeamService.js) ───────────────────────────
  const devGiven = new Map([[4, daysAgo(12)], [7, daysAgo(40)]]);
  const SUSPENDED = 7;
  // services/identity/specialNumbers.js: the first numbers, given by hand; one that was given is not given to somebody else.
  const special = new Map([[1, 'AZM-000000001']]);
  const usedBefore = new Map([['AZM-000000003', 0]]);
  const azamanId = (id) => special.get(id) || `AZM-${String(100000000 + id)}`;
  const teamPerson = ({ id, name, username }) => ({ id, azamanId: azamanId(id), username, displayName: name, profilePictureUrl: null });
  const teamRow = (id) => ({
    user: teamPerson(userById.get(id)), teamBadge: id === SUSPENDED ? null : 'DEV',
    roles: [{ role: 'DEV', givenAt: devGiven.get(id), givenBy: (({ id: by, username, name }) => ({ id: by, username, displayName: name }))(userById.get(1)) }],
  });
  const coded = (status, code, message) => json(status, { success: false, code, message });
  const teamRoute = (fn) => (q.get('noroutes') === 'team' ? () => notFound('Route not found') : needs('users.role_change', fn));
  const teamAccount = (fn) => teamRoute((m, b) => {
    if (Boolean(b?.email) === Boolean(b?.azamanId)) return coded(400, 'PERSON_REQUIRED', 'Enter an email or an Azaman ID.');
    const u = users.find((x) => (b.email ? x.email === String(b.email).trim().toLowerCase() : azamanId(x.id) === b.azamanId));
    if (!u) return coded(404, 'ACCOUNT_NOT_FOUND', `Nobody on Azaman uses this ${b.azamanId ? 'Azaman ID' : 'email'}. The person must join Azaman first.`);
    if (u.id === SUSPENDED) return coded(409, 'ACCOUNT_NOT_ACTIVE', 'This account is suspended, so it cannot join the team.');
    return fn(u, b);
  });

  // ── Administrators and their jobs (controllers/adminRoleAdminController.js) ─
  // `?team=noleader`: before the first leader is set, nobody may read the list.
  const JOBS = {
    SUPER_ADMIN: { name: 'Super Admin', job: 'Everything', can: ['Do everything in this portal', 'Add and remove people of the Azaman team'], cannot: [] },
    FINANCE_ADMIN: { name: 'Finance Admin', job: 'Money', can: ['See what was paid and what is owed back', 'Change fees and money limits', 'Approve money going out', 'Look after Susu'], cannot: ['Ban people', 'Verify people or businesses', 'Change how the app works'] },
    SUPPORT_ADMIN: { name: 'Support Admin', job: 'Support', can: ['Answer people who write to Azaman', 'Act on reports and ban people', 'Decide disputes', 'Check identity papers'], cannot: ['Change fees', 'Approve money going out', 'Change how the app works'] },
    COMPLIANCE_ADMIN: { name: 'Compliance Admin', job: 'Business checks', can: ['Verify people and businesses', 'Take a verification back', 'Approve money going out', 'Read and save the audit log'], cannot: ['Ban people', 'Change fees', 'Change how the app works'] },
    DEVELOPER_ADMIN: { name: 'Developer Admin', job: 'Developer', can: ['See how the servers are doing, their errors and slow parts', 'Answer people who write to Azaman', 'Read the audit log'], cannot: ['See money figures', 'See identity papers', 'Ban people or change accounts', 'Change how the app works'] },
    READ_ONLY_ADMIN: { name: 'Read-Only Admin', job: 'Read only', can: ['See people, trades, disputes, reports and money settings', 'Read the audit log'], cannot: ['Change anything'] },
  };
  const jobOf = new Map([[1, ['SUPER_ADMIN', 90]], [2, ['SUPPORT_ADMIN', 30]], [3, null]]);
  const isLed = q.get('team') !== 'noleader';
  const leads = (fn) => (q.get('noroutes') === 'jobs' ? () => notFound('Route not found') : adminOnly((m, b) => (isLed && holds('*')
    ? fn(m, b)
    : json(403, { success: false, code: 'RBAC_SUPER_ADMIN_REQUIRED', message: 'Only the team leader can do this.', teamHasLeader: isLed }))));
  const jobChange = (fn) => leads((m, b) => {
    if (!b?.password && !b?.totpToken) return coded(401, 'PASSWORD_REQUIRED', 'Password required to confirm this operation.');
    if (b.password === 'wrong') return json(401, { success: false, message: 'Invalid password.' });
    if (String(b.reason || '').trim().length < 5) return coded(400, 'REASON_NEEDED', 'Write why this person joins the team.');
    return fn(m, b);
  });
  const adminRow = ([id, held]) => ({
    ...teamPerson(userById.get(id)), email: userById.get(id).email, twoStepOn: id === 2, banStatus: 'ACTIVE', createdAt: daysAgo(120),
    effectiveRole: held ? held[0] : 'ADMIN', legacyFullAdmin: !held,
    assignment: held ? { role: held[0], assignedBy: 1, assignedByName: userById.get(1).username, assignedAt: daysAgo(held[1]) } : null,
  });

  // ── Susu ─────────────────────────────────────────────────────────────────
  const GROUPS = [
    ['Makola Market Traders', 'FROZEN_DISPUTE', '25', 'WEEKLY', 6, 'MASS_DEFAULT_THRESHOLD'],
    ['Kejetia Shop Owners', 'ACTIVE', '50', 'MONTHLY', 8, null],
    ['Tema Fishermen Circle', 'ACTIVE', '10', 'WEEKLY', 5, null],
    ['Ho Teachers Susu', 'FROZEN_DISPUTE', '40', 'BIWEEKLY', 6, 'ADMIN_DEFAULT'],
    ['Adum Hairdressers', 'CONFIGURING', '15', 'WEEKLY', 4, null],
    ['Takoradi Taxi Drivers', 'ACTIVE', '20', 'DAILY', 7, null],
    ['Cape Coast Nurses', 'COMPLETED', '30', 'MONTHLY', 4, null],
    ['Tamale Shea Collective', 'CANCELLED', '12.5', 'WEEKLY', 5, null],
  ];
  const susus = GROUPS.map(([name, status, contribution, frequency, cycles, frozenReason], gi) => {
    const id = `5a${String(gi + 1).padStart(2, '0')}c0de-41f2-4b7a-9d3e-00000000${String(gi + 1).padStart(4, '0')}`;
    const members = Array.from({ length: cycles }, (_, k) => {
      const u = users[(gi * 3 + k) % users.length];
      const defaulted = status === 'FROZEN_DISPUTE' && k >= cycles - 2;
      return {
        susuMemberId: `${id.slice(0, 8)}-m${k + 1}`, userId: u.id, displayName: u.username, avatar: null,
        payoutSlot: k + 1, status: status === 'CONFIGURING' ? (k % 2 ? 'PENDING_CONTRACT' : 'ACTIVE') : defaulted ? 'DEFAULTED' : status === 'CANCELLED' ? 'REMOVED' : 'ACTIVE',
        autoRetainNextCycle: k === 1, defaultedAt: defaulted ? daysAgo(3) : null, totalSeizedUsdc: defaulted ? String(Number(contribution) * 0.6) : '0',
        kycStatus: 'VERIFIED', proofOfResidencyStatus: 'VERIFIED', trustRating: defaulted ? 35 : 80 + (k % 3) * 5, inviterId: k ? users[(gi * 3) % users.length].id : null,
      };
    });
    const startAgo = 40 - gi * 3;
    const step = { DAILY: 1, WEEKLY: 7, BIWEEKLY: 14, MONTHLY: 30 }[frequency];
    const done = status === 'COMPLETED' ? cycles : status === 'CONFIGURING' ? 0 : Math.min(cycles - 1, Math.floor(startAgo / step));
    const cycleRows = status === 'CONFIGURING' ? [] : Array.from({ length: cycles }, (_, k) => {
      const n = k + 1;
      const st = k < done ? 'PAID_OUT'
        : status === 'CANCELLED' ? 'DEFAULTED'
          : k === done ? (status === 'FROZEN_DISPUTE' ? 'COLLECTING_GRACE' : 'COLLECTING') : 'PENDING';
      return {
        id: `${id.slice(0, 8)}-c${n}`, cycleNumber: n, collectionDate: daysAgo(startAgo - k * step), status: st,
        payoutUserId: members[k].userId, payoutAmount: String(Number(contribution) * cycles),
        paidOutAt: st === 'PAID_OUT' ? daysAgo(startAgo - k * step) : null,
        escrowDivertedAt: gi === 1 && k === 0 ? daysAgo(startAgo) : null,
        graceUntil: st === 'COLLECTING_GRACE' ? inHours(9) : null, defaultsCount: st === 'COLLECTING_GRACE' ? 2 : 0,
      };
    });
    return {
      id, name, status, contributionUsdc: contribution, frequency, totalCycles: cycles,
      startDate: daysAgo(startAgo), activatedAt: status === 'CONFIGURING' ? null : daysAgo(startAgo),
      frozenAt: frozenReason ? daysAgo(2, 9) : null, frozenReason,
      initiationDeadline: status === 'CONFIGURING' ? inDays(2) : null, createdAt: daysAgo(startAgo + 2, 8 + gi),
      contractVersion: status === 'CONFIGURING' ? null : 'v3', members, cycles: cycleRows,
    };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const susuById = new Map(susus.map((s) => [s.id, s]));

  let alertSeq = 0;
  const alert = (s, alertType, extra = {}) => ({
    id: `a1e47${String(++alertSeq).padStart(3, '0')}-9c2d-4e11-8f00-${String(alertSeq).padStart(12, '0')}`,
    alertType, susuGroupId: s.id, cycleId: s.cycles.find((c) => c.status === 'COLLECTING_GRACE')?.id || s.cycles[0]?.id || null,
    payload: {}, createdAt: hoursAgo(alertSeq * 7), acknowledgedAt: null, acknowledgedBy: null,
    resolution: null, resolvedAt: null, resolvedBy: null, ...extra,
  });
  const byName = (n) => susus.find((s) => s.name === n);
  const alerts = [
    alert(byName('Makola Market Traders'), 'MASS_DEFAULT_THRESHOLD', { payload: { summary: '2 simultaneous defaults — Susu frozen', defaultingUserIds: [5, 6], cycleNumber: 3 } }),
    alert(byName('Ho Teachers Susu'), 'ADMIN_DEFAULT', { payload: { summary: 'Susu admin defaulted — Susu frozen', defaultingUserIds: [10], cycleNumber: 2 }, acknowledgedAt: hoursAgo(5), acknowledgedBy: 2 }),
    alert(byName('Kejetia Shop Owners'), 'ESCROW_DIVERSION', { payload: { summary: 'Cycle 1 diverted to treasury', defaultedRecipientId: 4, pooled: '400' } }),
    alert(byName('Tamale Shea Collective'), 'MASS_DEFAULT_THRESHOLD', { payload: { summary: '3 simultaneous defaults — Susu frozen', cycleNumber: 2 }, acknowledgedAt: daysAgo(6), acknowledgedBy: 1, resolution: 'REFUND_AND_CLOSE', resolvedAt: daysAgo(6), resolvedBy: 1 }),
  ];

  const listRow = (s) => {
    const next = s.cycles.find((c) => ['PENDING', 'COLLECTING', 'COLLECTING_GRACE'].includes(c.status));
    return {
      id: s.id, name: s.name, groupChatId: `gc-${s.id.slice(0, 6)}`, status: s.status, contributionUsdc: s.contributionUsdc,
      frequency: s.frequency, totalCycles: s.totalCycles, memberCount: s.members.length, cycleCount: s.cycles.length,
      activeMembers: s.members.filter((m) => m.status === 'ACTIVE').length,
      defaultedMembers: s.members.filter((m) => m.status === 'DEFAULTED').length,
      frozen: s.status === 'FROZEN_DISPUTE', frozenAt: s.frozenAt, frozenReason: s.frozenReason,
      activatedAt: s.activatedAt, initiationDeadline: s.initiationDeadline, createdAt: s.createdAt,
      nextCycle: next ? { id: next.id, cycleNumber: next.cycleNumber, collectionDate: next.collectionDate, status: next.status, graceUntil: next.graceUntil } : null,
    };
  };
  /** findMany({ take, cursor: { id }, skip: 1 }) */
  const pageOf = (rows, url, cap = Infinity) => {
    const p = new URL(url, 'http://x').searchParams;
    const take = Math.min(parseInt(p.get('take') || '50', 10), cap);
    const cursor = p.get('cursor');
    const start = cursor ? rows.findIndex((r) => r.id === cursor) + 1 : 0;
    return rows.slice(start, start + take);
  };
  const susuFail = (status, message, errorCode) => json(status, { success: false, message, errorCode });

  // ── QR ───────────────────────────────────────────────────────────────────
  const qrState = { url: 'https://azaman.app/launch', label: 'Azaman launch page' };
  const campaigns = [
    { id: 'c0a1b2c3-0001-4000-8000-000000000001', name: 'Kumasi Market Launch', slug: 'kumasi-market-launch', destinationUrl: 'https://azaman.app/kumasi', label: 'Kumasi Market Launch', isActive: true, totalScans: 0, createdAt: daysAgo(21), updatedAt: daysAgo(3) },
    { id: 'c0a1b2c3-0002-4000-8000-000000000002', name: 'Accra Mall Posters', slug: 'accra-mall-posters', destinationUrl: 'https://azaman.app/accra', label: 'Accra Mall Posters', isActive: true, totalScans: 0, createdAt: daysAgo(14), updatedAt: daysAgo(14) },
    { id: 'c0a1b2c3-0003-4000-8000-000000000003', name: 'Ho Radio Spot', slug: 'ho-radio-spot', destinationUrl: 'https://azaman.app/ho', label: 'Ho Radio Spot', isActive: false, totalScans: 0, createdAt: daysAgo(40), updatedAt: daysAgo(9) },
  ];
  const scans = Array.from({ length: 140 }, (_, i) => {
    const dayAgo = (i * 7) % 44;
    const c = i % 3 === 0 ? null : campaigns[i % campaigns.length];
    if (c) c.totalScans += 1;
    return {
      id: `5c${String(i).padStart(6, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`,
      ipAddress: `41.66.${(i * 13) % 255}.${(i * 29) % 255}`,
      userAgent: i % 2 ? 'Mozilla/5.0 (Linux; Android 13; TECNO KI5k) Chrome/124' : 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) Safari/604.1',
      referrer: i % 5 === 0 ? 'https://www.facebook.com/' : null,
      campaignId: c ? c.id : null,
      createdAt: daysAgo(dayAgo, 8 + (i % 12)),
    };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const slugify = (s) => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);

  // ── Config ───────────────────────────────────────────────────────────────
  // The limits as AzamanLTD/AZM-backend#571 describes them; what was set is by "key:business", null for the platform.
  const expiry = [
    { key: 'eat.payNowMinutes', default: 15, min: 5, max: 60, unit: 'minutes' },
    { key: 'eat.merchantAcceptMinutes', default: 8, min: 2, max: 30, unit: 'minutes' },
    { key: 'shop.payNowMinutes', default: 45, min: 15, max: 240, unit: 'minutes' },
    { key: 'shop.payAtPickupHoldMinutes', default: 1440, min: 60, max: 4320, unit: 'minutes' },
    { key: 'stay.unpaidHoldMinutes', default: 20, min: 10, max: 120, unit: 'minutes' },
    { key: 'stay.merchantAcceptMinutes', default: 120, min: 15, max: 1440, unit: 'minutes' },
    { key: 'ride.seatHoldMinutes', default: 8, min: 3, max: 30, unit: 'minutes' },
    { key: 'ride.reserveHoldMinutes', default: 240, min: 30, max: 2880, unit: 'minutes' },
    { key: 'ride.reserveCutoffMinutes', default: 120, min: 30, max: 1440, unit: 'minutes' },
    { key: 'fuel.pumpRequestMinutes', default: 5, min: 2, max: 15, unit: 'minutes' },
    { key: 'request.friendMinutes', default: 10080, min: 1440, max: 43200, unit: 'minutes' },
    { key: 'momo.promptMinutes', default: 3, min: 1, max: 10, unit: 'minutes' },
    { key: 'ride.reserveSeatsPerTrip', default: 4, min: 1, max: 10, unit: 'count' },
    { key: 'ride.reserveOpenTrips', default: 3, min: 1, max: 10, platformOnly: true, unit: 'count' },
    { key: 'story.productsPerDay', default: 5, min: 1, max: 50, unit: 'count' },
  ];
  const expirySet = {};
  const gs = {
    minAppVersion: '1.8.0', forceUpdateUrl: 'https://play.google.com/store/apps/details?id=com.azaman.app',
    updateMessage: 'A new version of Azaman is available. Please update to continue.',
    autoPayoutEnabled: true, autoPayoutThresholdUsdc: 500, autoPayoutMaxAmountUsdc: 200, autoPayoutIntervalMs: 120000,
    liveUsdToGhs: 12.5, liveRetailRate: 15.42, liveCorporateRate: 15.05, liveRateSource: 'KOTANI_PAY',
    lastRateSync: minutesAgo(18), lastExternalSync: minutesAgo(18), lastAdminSetAt: daysAgo(12), lastEchoAt: null,
    susuProfitPct: 0.03,
    // Smart Escrow policy, as adminSettingsController.getSettings sends it (numbers).
    smartEscrowFeePct: 0.005, escrowDraftExpiryHours: 24, escrowFundedExpiryDays: 30,
    // Ride payout timings, whole minutes (AzamanLTD/AZM-backend#475).
    rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 60,
  };
  const twoFa = { enabled: false, secret: null, codesLeft: 0, sets: 0 };
  const makeCodes = () => {
    Object.assign(twoFa, { codesLeft: 10, sets: twoFa.sets + 1 });
    return Array.from({ length: 10 }, (_, i) => `SET${twoFa.sets}${i}-DEMO${i}`);
  };
  const qrPicture = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21" shape-rendering="crispEdges"><rect width="21" height="21" fill="white"/><path d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0zM9 9h3v3H9zM15 15h2v2h-2zM9 1h2v2H9zM1 9h2v2H1z" fill="black"/></svg>')}`;

  // ── Control plane ────────────────────────────────────────────────────────
  const departments = [
    { id: 1, name: 'Customer Support', description: 'Calls, chats and complaints', isActive: true },
    { id: 2, name: 'Finance Operations', description: 'Payouts and reconciliation', isActive: true },
    { id: 3, name: 'Compliance', description: 'KYC, KYB and residency reviews', isActive: true },
    { id: 4, name: 'Merchant Desk', description: null, isActive: false },
  ];
  const duties = [
    { id: 1, key: 'ESCROW_DISPUTES', name: 'Escrow Disputes', description: 'Investigate and process assigned escrow disputes', departmentId: null },
    { id: 2, key: 'CUSTOMER_SUPPORT', name: 'Customer Support', description: 'Handle customer support and operational cases', departmentId: 1 },
    { id: 3, key: 'FINANCE_OPERATIONS', name: 'Finance Operations', description: 'Review operational finance queues', departmentId: 2 },
    { id: 4, key: 'COMPLIANCE_OPERATIONS', name: 'Compliance Operations', description: 'Handle compliance review queues', departmentId: 3 },
    { id: 5, key: 'MERCHANT_OPERATIONS', name: 'Merchant Operations', description: 'Handle business and merchant operations', departmentId: 4 },
    { id: 6, key: 'TECHNICAL_OPERATIONS', name: 'Technical Operations', description: 'Handle technical operations and incidents', departmentId: null },
  ];
  const permissionCatalog = ['staff.view', 'staff.manage', 'staff.permissions.manage', 'staff.duties.manage', 'staff.activity.view', 'departments.manage',
    'disputes.view', 'disputes.investigate', 'disputes.resolve', 'withdrawals.review', 'withdrawals.approve', 'fees.manage', 'audit.view', 'audit.export']
    .map((key, i) => ({ id: i + 1, key, description: null }));
  const STAFF = [
    [1, 'ADMIN', 'SUPER_ADMIN', null, 2, false, 'ACTIVE', 'ONLINE'],
    [2, 'ADMIN', 'SUPER_ADMIN', null, null, true, 'ACTIVE', 'AWAY'],
    [3, 'ADMIN', 'FINANCE_ADMIN', null, 2, false, 'ACTIVE', 'ONLINE'],
    [4, 'EMPLOYEE', null, 'CUSTOMER_SUPPORT', 1, false, 'ACTIVE', 'ONLINE'],
    [5, 'EMPLOYEE', null, 'CUSTOMER_SUPPORT', 1, false, 'ACTIVE', 'OFFLINE'],
    [6, 'EMPLOYEE', null, 'COMPLIANCE_OPERATIONS', 3, false, 'SUSPENDED', 'OFFLINE'],
    [7, 'ADMIN', 'COMPLIANCE_ADMIN', null, 3, false, 'ACTIVE', 'OFFLINE'],
    [8, 'EMPLOYEE', null, 'FINANCE_OPERATIONS', 2, false, 'INACTIVE', 'OFFLINE'],
  ];
  let staffSeq = 0;
  const staff = STAFF
    .filter(([uid]) => !(q.has('noprofile') && uid === ME))
    .map(([uid, authorityClass, adminType, employeeType, departmentId, isGlobalSuperAdmin, status, presence], i) => ({
      id: ++staffSeq, userId: uid, authorityClass, adminType, employeeType, departmentId, supervisorId: i > 2 ? 1 : null,
      isGlobalSuperAdmin, status, presence, lastActiveAt: minutesAgo(5 + i * 37), createdAt: daysAgo(60 - i * 4), updatedAt: daysAgo(2),
    }));
  const grants = new Map([[3, ['withdrawals.review', 'withdrawals.approve', 'fees.manage']], [4, ['staff.view', 'disputes.view']], [5, ['disputes.view']]]);
  const assignments = [
    { id: 1, staffProfileId: 4, dutyId: 2, status: 'ACTIVE', assignedAt: daysAgo(30) },
    { id: 2, staffProfileId: 5, dutyId: 2, status: 'ACTIVE', assignedAt: daysAgo(20) },
    { id: 3, staffProfileId: 3, dutyId: 3, status: 'ACTIVE', assignedAt: daysAgo(18) },
    { id: 4, staffProfileId: 6, dutyId: 4, status: 'PAUSED', assignedAt: daysAgo(40) },
    { id: 5, staffProfileId: 4, dutyId: 1, status: 'COMPLETED', assignedAt: daysAgo(50) },
  ];
  const deptName = (id) => departments.find((d) => d.id === id)?.name ?? null;
  const staffRow = (s) => ({ ...s, username: userById.get(s.userId)?.username, email: userById.get(s.userId)?.email, departmentName: deptName(s.departmentId) });
  const activity = Array.from({ length: 64 }, (_, i) => {
    const s = staff[i % staff.length];
    const type = pick(['STAFF_PRESENCE_UPDATED', 'DUTY_ASSIGNED', 'STAFF_PROFILE_UPDATED', 'RECONCILIATION_EXCEPTION_CLAIMED', 'DEPARTMENT_UPDATED', 'STAFF_SUSPENDED'], i);
    const actor = userById.get(pick([1, 2, 3], i));
    return {
      id: String(900 - i), staffProfileId: s?.id ?? null, actorUserId: actor.id, eventType: type,
      targetType: type.startsWith('RECON') ? 'RECONCILIATION_EXCEPTION' : type === 'DEPARTMENT_UPDATED' ? 'CONTROL_DEPARTMENT' : 'STAFF_PROFILE',
      targetId: String(s?.id ?? 1), metadata: {}, createdAt: hoursAgo(i * 5 + 1),
      actorUsername: actor.username, actorEmail: actor.email,
      staffUsername: s ? userById.get(s.userId)?.username : null, staffEmail: s ? userById.get(s.userId)?.email : null,
    };
  });
  const exceptions = [
    ['DEPOSIT', 'MOOLRE-7731', 'TX-2026-11-30-0091', 'AMOUNT_MISMATCH', 'OPEN', null],
    ['WITHDRAWAL', '4182', 'WD-4182', 'PROVIDER_OUTCOME_UNKNOWN', 'OPEN', { actorUserId: 5, expiresAt: inHours(0.2) }],
    ['DEPOSIT', 'MOOLRE-7744', null, 'UNMATCHED_PROVIDER_CREDIT', 'OPEN', { actorUserId: ME, expiresAt: inHours(0.15) }],
    ['WITHDRAWAL', '4177', 'WD-4177', 'DUPLICATE_PROVIDER_REFERENCE', 'OPEN', { actorUserId: 4, expiresAt: hoursAgo(2) }],
    ['DEPOSIT', 'MOOLRE-7690', 'TX-2026-11-27-0412', 'AMOUNT_MISMATCH', 'RESOLVED', null],
    ['WITHDRAWAL', '4101', 'WD-4101', 'PROVIDER_OUTCOME_UNKNOWN', 'RESOLVED', null],
  ].map(([entityType, entityId, reference, reason, status, claim], i) => ({
    id: `e7c0ffee-${String(i + 1).padStart(4, '0')}-4000-8000-000000000000`, entityType, entityId, reference, reason, status,
    details: claim ? { claim: { staffProfileId: 1, claimedAt: minutesAgo(10), ...claim } } : {},
    firstSeenAt: daysAgo(i + 1), lastSeenAt: hoursAgo(i * 3 + 1),
    resolvedAt: status === 'RESOLVED' ? daysAgo(i - 2) : null, resolvedBy: status === 'RESOLVED' ? 3 : null,
  }));
  const myProfile = () => staff.find((s) => s.userId === ME) || null;
  const claimOpen = (x) => !x.details?.claim || Date.parse(x.details.claim.expiresAt) <= Date.now() || x.details.claim.actorUserId === ME;
  const excRow = (x) => ({ ...x, resolvedByUsername: x.resolvedBy ? userById.get(x.resolvedBy)?.username : null, resolvedByEmail: x.resolvedBy ? userById.get(x.resolvedBy)?.email : null });

  const reasonCheck = (body, required) => {
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (required && reason.length < 3) return invalid('A reason is required for this staff lifecycle change.');
    if (reason.length > 500) return invalid('Reason cannot exceed 500 characters.');
    return null;
  };
  const lifecycle = (next) => control('staff.manage', (m, b) => {
    const bad = reasonCheck(b, next !== 'ACTIVE');
    if (bad) return bad;
    const s = staff.find((x) => x.id === Number(m[1]));
    if (!s) return notFound('Staff profile not found.');
    const me = myProfile();
    if (s.isGlobalSuperAdmin && !(me?.status === 'ACTIVE' && me?.isGlobalSuperAdmin)) return json(403, { success: false, message: 'Only a global super admin may modify a global super-admin profile.' });
    if (s.userId === ME && next !== 'ACTIVE') return json(403, { success: false, message: 'You cannot suspend or deactivate your own staff profile.' });
    s.status = next;
    if (next !== 'ACTIVE') s.presence = 'OFFLINE';
    return ok({ success: true, staff: s });
  });

  const routes = [
    // ── Susu ────────────────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/susu\/members\/([^/]+)$/, feed: 'susu-member', answer: adminOnly((m) => {
      const uid = parseInt(m[1], 10);
      if (Number.isNaN(uid)) return susuFail(400, 'Invalid user id.', 'SUSU_VALIDATION_FAILED');
      const u = userById.get(uid);
      if (!u) return susuFail(404, 'User not found.', 'SUSU_NOT_FOUND');
      const mine = susus.flatMap((s) => s.members.filter((x) => x.userId === uid).map((x) => ({ s, x })));
      const defaulted = mine.filter(({ x }) => x.status === 'DEFAULTED');
      return ok({ success: true, data: {
        user: {
          id: u.id, username: u.username, email: u.email, displayName: u.name, phoneNumber: u.phoneNumber, country: 'GH', avatar: null,
          kycStatus: 'VERIFIED', legalName: u.name, idType: 'GHANA_CARD', idNumber: uid % 4 === 0 ? null : `GHA-${String(712345678 + uid * 1013).slice(0, 9)}-${uid % 10}`,
          idNumberOnFile: true, idImageFront: null, idImageBack: null, proofOfResidencyStatus: 'VERIFIED', proofOfResidencyUrl: null,
          proofOfResidencySubmittedAt: daysAgo(90), proofOfResidencyVerifiedAt: daysAgo(88), proofOfResidencyRejectionReason: null,
          trustRating: defaulted.length ? 35 : 86, azmBalance: String(120 + uid * 15), availableBalance: String((uid * 7.25).toFixed(2)),
          strikeCount: defaulted.length, banStatus: 'ACTIVE', createdAt: daysAgo(200),
        },
        history: {
          defaultCount: defaulted.length,
          memberships: mine.map(({ s, x }) => ({ susuMemberId: x.susuMemberId, susuGroupId: s.id, susuName: s.name, susuStatus: s.status, memberStatus: x.status, payoutSlot: x.payoutSlot, defaultedAt: x.defaultedAt, totalSeizedUsdc: x.totalSeizedUsdc })),
          seizures: defaulted.map(({ s, x }) => ({ id: `${x.susuMemberId}-seize`, cycleId: s.cycles[0]?.id, seizedFromAvailable: x.totalSeizedUsdc, shortfall: String(Number(s.contributionUsdc) - Number(x.totalSeizedUsdc)), at: x.defaultedAt })),
          slashesReceived: defaulted.map(({ s, x }) => ({ id: `${x.susuMemberId}-slash`, voucherId: 1, susuGroupId: s.id, azmDeducted: '25', at: x.defaultedAt })),
          slashesIssued: [],
        },
      } });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/susu$/, feed: 'susu', answer: adminOnly((m, b, url) => {
      const status = new URL(url, 'http://x').searchParams.get('status');
      const rows = susus.filter((s) => !status || s.status === status).map(listRow);
      return ok({ success: true, data: { susus: pageOf(rows, url, 100) } });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/susu\/([^/]+)$/, feed: 'susu-detail', answer: adminOnly((m) => {
      const s = susuById.get(m[1]);
      if (!s) return susuFail(404, 'Susu not found.', 'SUSU_NOT_FOUND');
      const { name, members, cycles, ...rest } = s;
      return ok({ success: true, data: { susu: {
        ...rest, groupChat: { id: `gc-${s.id.slice(0, 6)}`, name }, rotationSnapshot: s.members.map((x) => x.userId),
        projectedPool: String(Number(s.contributionUsdc) * s.totalCycles), members, cycles,
        warRoomAlerts: alerts.filter((a) => a.susuGroupId === s.id).map(({ susuGroupId, acknowledgedBy, resolvedBy, ...a }) => a),
      } } });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/susu\/([^/]+)\/resolve$/, feed: null, answer: adminOnly((m, body) => {
      const { action, notes, alertId } = body || {};
      if (!['RESUME', 'REFUND_AND_CLOSE'].includes(action)) return susuFail(400, 'action must be RESUME or REFUND_AND_CLOSE.', 'SUSU_VALIDATION_FAILED');
      const trimmed = String(notes || '').trim();
      if (trimmed.length < 1 || trimmed.length > 500) return susuFail(400, 'notes must be 1..500 characters.', 'SUSU_VALIDATION_FAILED');
      const s = susuById.get(m[1]);
      if (!s) return susuFail(404, 'Susu not found.', 'SUSU_NOT_FOUND');
      if (s.status !== 'FROZEN_DISPUTE') return susuFail(409, `Susu is ${s.status}, not FROZEN_DISPUTE.`, 'SUSU_FROZEN');
      let result;
      if (action === 'RESUME') {
        Object.assign(s, { status: 'ACTIVE', frozenAt: null, frozenReason: null });
        result = { status: 'ACTIVE', refundedMembers: 0, refundedTotal: '0' };
      } else {
        const open = s.cycles.filter((c) => ['PENDING', 'COLLECTING', 'COLLECTING_GRACE'].includes(c.status));
        open.forEach((c) => { c.status = 'DEFAULTED'; });
        const paying = open.length ? s.members.filter((x) => x.status === 'ACTIVE').length : 0;
        s.status = 'CANCELLED';
        result = { status: 'CANCELLED', refundedMembers: paying, refundedTotal: String(paying * Number(s.contributionUsdc)) };
      }
      const now = new Date().toISOString();
      alerts.filter((a) => (alertId ? a.id === alertId : a.susuGroupId === s.id && !a.resolvedAt))
        .forEach((a) => Object.assign(a, { resolution: action, resolvedAt: now, resolvedBy: ME, acknowledgedAt: now, acknowledgedBy: ME }));
      return ok({ success: true, data: { susu: { id: s.id, status: result.status }, ...result } });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/war-room\/alerts$/, feed: 'war-room', answer: adminOnly((m, b, url) => {
      const ack = new URL(url, 'http://x').searchParams.get('acknowledged');
      const rows = alerts
        .filter((a) => (ack === 'false' ? !a.acknowledgedAt : ack === 'true' ? !!a.acknowledgedAt : true))
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      return ok({ success: true, data: { alerts: pageOf(rows, url) } });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/war-room\/alerts\/([^/]+)\/acknowledge$/, feed: null, answer: adminOnly((m) => {
      const a = alerts.find((x) => x.id === m[1]);
      if (!a) return json(500, { success: false, message: 'Internal server error', errorCode: 'INTERNAL' });
      Object.assign(a, { acknowledgedAt: new Date().toISOString(), acknowledgedBy: ME });
      return ok({ success: true, data: { alert: a } });
    }) },

    // ── AI ──────────────────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/(admin\/)?ai\/cfo-insights$/, feed: 'ai-insights', answer: adminOnly(() => json(500, { message: "Cannot read properties of undefined (reading 'aggregate')" })) },
    { verb: 'GET', pattern: /^\/api\/(admin\/)?ai\/discount-candidates$/, feed: 'ai-candidates', answer: adminOnly(() => ok([])) },
    { verb: 'POST', pattern: /^\/api\/(admin\/)?ai\/approve-discount$/, feed: null, answer: adminOnly(() => json(500, { message: 'Invalid `prisma.user.findUnique()` invocation: Unknown field `full_name` for select statement on model `User`.' })) },
    { verb: 'POST', pattern: /^\/api\/(admin\/)?ai\/cfo\/analyze$/, feed: 'cfo-analyze', answer: adminOnly(() => ok({ success: true, analysis: {
      totalExpense: 0, expenseByService: {}, hotWalletBalance: 642.18, isBalanceCritical: false, severity: 'INFO',
      aiAnalysis: 'No operational expenses were recorded in the last seven days. The hot wallet holds 642.18 USDC, comfortably above the 50 USDC alert line, so no top-up is needed this week. Keep logging provider costs so the next report can show where the money goes.',
    } })) },

    // ── QR ──────────────────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/qr\/destination$/, feed: 'qr-destination', answer: () => ok({ success: true, ...qrState }) },
    { verb: 'PATCH', pattern: /^\/api\/qr\/destination$/, feed: null, answer: adminOnly((m, b) => {
      if (!b?.url || typeof b.url !== 'string' || !b.url.startsWith('http')) return invalid('A valid URL is required.');
      qrState.url = b.url;
      if (b.label !== undefined) qrState.label = b.label;
      return ok({ success: true, ...qrState });
    }) },
    { verb: 'GET', pattern: /^\/api\/qr\/analytics$/, feed: 'qr-analytics', answer: adminOnly((m, b, url) => {
      const days = parseInt(new URL(url, 'http://x').searchParams.get('days'), 10) || 30;
      const since = Date.now() - days * 86_400_000;
      const recent = scans.filter((s) => Date.parse(s.createdAt) >= since);
      const daily = {};
      recent.forEach((s) => { const d = s.createdAt.slice(0, 10); daily[d] = (daily[d] || 0) + 1; });
      return ok({
        success: true, totalScans: scans.length, recentScans: recent.length,
        uniqueVisitors: new Set(recent.map((s) => s.ipAddress)).size,
        daily: Object.entries(daily).map(([date, count]) => ({ date, count })).sort((x, y) => x.date.localeCompare(y.date)),
        campaigns: campaigns.filter((c) => c.isActive).map(({ id, name, slug, totalScans, destinationUrl }) => ({ id, name, slug, totalScans, destinationUrl })),
        lastScans: scans.slice(0, 10).map(({ id, ipAddress, userAgent, referrer, campaignId, createdAt }) => ({ id, ipAddress, userAgent, referrer, campaignId, createdAt })),
      });
    }) },
    { verb: 'GET', pattern: /^\/api\/qr\/campaigns$/, feed: 'qr-campaigns', answer: adminOnly(() => ok({ success: true, campaigns: [...campaigns].sort((x, y) => y.createdAt.localeCompare(x.createdAt)) })) },
    { verb: 'POST', pattern: /^\/api\/qr\/campaigns$/, feed: null, answer: adminOnly((m, b) => {
      if (!b?.name || !b?.destinationUrl) return invalid('Name and destinationUrl are required.');
      if (!String(b.destinationUrl).startsWith('http')) return invalid('destinationUrl must be a valid URL.');
      let slug = slugify(b.name);
      if (campaigns.some((c) => c.slug === slug)) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
      const c = { id: `c0a1b2c3-${String(campaigns.length + 1).padStart(4, '0')}-4000-8000-${Date.now().toString().padStart(12, '0').slice(-12)}`, name: b.name, slug, destinationUrl: b.destinationUrl, label: b.label || b.name, isActive: true, totalScans: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      campaigns.push(c);
      return created({ success: true, campaign: c });
    }) },
    { verb: 'PATCH', pattern: /^\/api\/qr\/campaigns\/([^/]+)$/, feed: null, answer: adminOnly((m, b) => {
      const c = campaigns.find((x) => x.id === m[1]);
      if (!c) return notFound('Campaign not found.');
      if (b.destinationUrl !== undefined && !String(b.destinationUrl).startsWith('http')) return invalid('Invalid URL.');
      ['name', 'destinationUrl', 'label', 'isActive'].forEach((k) => { if (b[k] !== undefined) c[k] = b[k]; });
      c.updatedAt = new Date().toISOString();
      return ok({ success: true, campaign: c });
    }) },
    { verb: 'DELETE', pattern: /^\/api\/qr\/campaigns\/([^/]+)$/, feed: null, answer: adminOnly((m) => {
      const i = campaigns.findIndex((x) => x.id === m[1]);
      if (i < 0) return notFound('Campaign not found.');
      campaigns.splice(i, 1);
      return ok({ success: true, message: 'Campaign deleted.' });
    }) },

    // ── System Config ───────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/version-gate$/, feed: 'version-gate', answer: needs('platform.settings', () => ok({ success: true, data: { minAppVersion: gs.minAppVersion, forceUpdateUrl: gs.forceUpdateUrl, updateMessage: gs.updateMessage } })) },
    { verb: 'PUT', pattern: /^\/api\/admin\/version-gate$/, feed: null, answer: needs('platform.settings', (m, b) => {
      if (b.minAppVersion && !/^\d+\.\d+\.\d+$/.test(b.minAppVersion)) return invalid('minAppVersion must be semver (e.g., 1.2.3)');
      const data = {};
      ['minAppVersion', 'forceUpdateUrl', 'updateMessage'].forEach((k) => { if (b[k]) data[k] = b[k]; });
      if (!Object.keys(data).length) return invalid('No fields to update');
      Object.assign(gs, data);
      return ok({ success: true, data: { minAppVersion: gs.minAppVersion, forceUpdateUrl: gs.forceUpdateUrl, updateMessage: gs.updateMessage } });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/payouts\/settings$/, feed: 'payout-settings', answer: needs('withdrawals.review', () => ok({
      success: true,
      settings: { autoPayoutEnabled: gs.autoPayoutEnabled, autoPayoutThresholdUsdc: gs.autoPayoutThresholdUsdc, autoPayoutMaxAmountUsdc: gs.autoPayoutMaxAmountUsdc, autoPayoutIntervalMs: gs.autoPayoutIntervalMs },
      pool: { balance: 48210.55, currency: 'GHS', alertThreshold: Number((5000 * gs.liveRetailRate).toFixed(2)), alertThresholdUsdc: 5000, alertThresholdCurrency: 'GHS' },
    })) },
    { verb: 'PUT', pattern: /^\/api\/admin\/payouts\/settings$/, feed: null, answer: needs('withdrawals.approve', (m, b) => {
      const data = {};
      if (typeof b.autoPayoutEnabled === 'boolean') data.autoPayoutEnabled = b.autoPayoutEnabled;
      for (const k of ['autoPayoutThresholdUsdc', 'autoPayoutMaxAmountUsdc']) {
        if (b[k] != null) { const v = parseFloat(b[k]); if (Number.isNaN(v) || v < 0) return invalid(`${k} must be >= 0.`); data[k] = v; }
      }
      if (b.autoPayoutIntervalMs != null) { const v = parseInt(b.autoPayoutIntervalMs, 10); if (Number.isNaN(v) || v < 10000) return invalid('autoPayoutIntervalMs must be >= 10000 (10 seconds).'); data.autoPayoutIntervalMs = v; }
      if (!Object.keys(data).length) return invalid('No valid fields to update.');
      Object.assign(gs, data);
      return ok({ success: true, message: 'Payout settings updated.', settings: data });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/payouts\/batch-process$/, feed: 'payout-batch', answer: needs('withdrawals.approve', () => (gs.autoPayoutEnabled
      ? ok({ success: true, message: 'Batch complete: 2 dispatched, 1 flagged for review, 0 pending provider reconciliation.', processed: 2, flagged: 1, unknownOutcome: 0, poolBalance: null })
      : ok({ success: false, message: 'Auto-payout is disabled. Pass force=true to override.', autoPayoutEnabled: false }))) },
    // Holds and time limits (controllers/adminExpiryWindowsController.js, services/orderExpirySettingsService.js).
    { verb: 'GET', pattern: /^\/api\/admin\/expiry-windows$/, feed: 'expiry-windows', answer: needs('platform.settings', (m, b, url) => {
      const biz = new URL(url, 'http://localhost').searchParams.get('businessProfileId') || null;
      return ok({ success: true, businessProfileId: biz, windows: expiry.map((w) => ({ ...w, minutes: expirySet[`${w.key}:${biz}`] ?? expirySet[`${w.key}:null`] ?? w.default })) });
    }) },
    { verb: 'PUT', pattern: /^\/api\/admin\/expiry-windows\/([^/]+)$/, feed: null, answer: needs('platform.settings', (m, b) => {
      const w = expiry.find((x) => x.key === m[1]);
      const biz = b.businessProfileId || null;
      const no = (code, message) => ({ status: 400, body: { success: false, code, message } });
      if (!w) return no('UNKNOWN_WINDOW', `Unknown expiry window ${m[1]}.`);
      if (w.platformOnly && biz) return no('PLATFORM_ONLY', `${w.key} is one platform value, not a business setting.`);
      if (!Number.isInteger(b.minutes)) return no('NOT_WHOLE_MINUTES', 'Minutes must be a whole number.');
      if (b.minutes < w.min || b.minutes > w.max) return no('OUT_OF_BOUNDS', `${w.key} must be between ${w.min} and ${w.max}${w.unit === 'count' ? '' : ' minutes'}.`);
      expirySet[`${w.key}:${biz}`] = b.minutes;
      return ok({ success: true, key: w.key, businessProfileId: biz, minutes: b.minutes });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/settings$/, feed: 'settings', answer: needs('platform.settings', () => ok({ success: true, settings: { ...gs } })) },
    { verb: 'PUT', pattern: /^\/api\/admin\/settings$/, feed: null, answer: needs('platform.settings', (m, b) => {
      if (b.susuProfitPct !== undefined && Number(b.susuProfitPct) !== gs.susuProfitPct) {
        return json(409, { success: false, code: 'FEE_MANAGED_IN_FEE_LAB', fields: ['susuProfitPct'], message: 'Fee rates are changed in the Fee Lab (with a second factor): susuProfitPct. Reload this page: it may show an old value.' });
      }
      for (const f of ['liveRetailRate', 'liveRateSource']) {
        if (f in b) return invalid(`'${f}' is a provider-owned canonical rate field: it is written only by a validated Kotani observation and cannot be set through admin settings.`);
      }
      // Ride payout timings: a real whole number of minutes within range, else 400.
      const RIDE_MAX = { rideArrivalMinMinutes: 240, rideSettleDelayMinutes: 1440 };
      const ride = Object.keys(RIDE_MAX).filter((f) => b[f] !== undefined);
      for (const f of ride) {
        if (!Number.isInteger(b[f]) || b[f] < 0 || b[f] > RIDE_MAX[f]) return invalid(`${f} must be a whole number of minutes from 0 to ${RIDE_MAX[f]} (got ${b[f]}).`);
      }
      if (ride.length && b.liveUsdToGhs === undefined) {
        for (const f of ride) gs[f] = b[f];
        return ok({ success: true, message: 'Settings updated. Changes apply to the next transaction immediately.', settings: Object.fromEntries(ride.map((f) => [f, b[f]])) });
      }
      if (b.liveUsdToGhs === undefined) return invalid('No valid fields to update.');
      const v = typeof b.liveUsdToGhs === 'number' ? b.liveUsdToGhs : parseFloat(b.liveUsdToGhs);
      if (!Number.isFinite(v) || v <= 0 || v > 1000000) return invalid('liveUsdToGhs must be a positive number no greater than 1,000,000.');
      Object.assign(gs, { liveUsdToGhs: v, lastAdminSetAt: new Date().toISOString(), liveRateSource: 'AZM_ADMIN_OVERRIDE' });
      return ok({ success: true, message: 'Settings updated. Changes apply to the next transaction immediately.', settings: { liveUsdToGhs: v, lastAdminSetAt: gs.lastAdminSetAt, liveRateSource: gs.liveRateSource } });
    }) },
    // routes/adminRoutes.js GET /me/permissions: the effective role and its
    // list, as AuthContext reads them at sign-in ('*' for SUPER_ADMIN and the
    // legacy full ADMIN, whom an absent or empty list stands for here).
    { verb: 'GET', pattern: /^\/api\/admin\/me\/permissions$/, feed: null, answer: adminOnly(() => ok({
      success: true,
      role: perms.length === 0 ? 'ADMIN' : perms.includes('*') ? 'SUPER_ADMIN' : (who.role || 'READ_ONLY_ADMIN'),
      permissions: perms.length === 0 ? ['*'] : perms,
    })) },
    { verb: 'GET', pattern: /^\/api\/admin\/2fa\/status$/, feed: '2fa', answer: adminOnly(() => ok({ success: true, enabled: twoFa.enabled, hasSecret: !!twoFa.secret })) },
    { verb: 'POST', pattern: /^\/api\/security\/2fa\/setup$/, feed: null, answer: () => {
      if (twoFa.enabled) return invalid('2FA is already enabled');
      twoFa.secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
      return ok({ success: true, message: '2FA secret generated. Scan the QR code with Google Authenticator.', secret: twoFa.secret, qrCodeDataURL: qrPicture });
    } },
    { verb: 'POST', pattern: /^\/api\/security\/2fa\/verify$/, feed: null, answer: (m, b) => {
      if (!b?.token) return invalid('Token is required');
      if (!twoFa.secret) return invalid('2FA not set up. Call setup endpoint first.');
      if (b.token === '000000') return invalid('Invalid 2FA token');
      twoFa.enabled = true;
      return ok({ success: true, message: '2FA verified and enabled successfully', ...(b.withBackupCodes === true && { backupCodes: makeCodes() }) });
    } },
    { verb: 'POST', pattern: /^\/api\/security\/2fa\/disable$/, feed: null, answer: (m, b) => {
      if (!b?.token) return invalid('Token is required to disable 2FA.');
      if (!twoFa.enabled) return invalid('2FA is not currently enabled.');
      if (b.token === '000000') return invalid('Invalid 2FA token. Cannot disable.');
      Object.assign(twoFa, { enabled: false, secret: null, codesLeft: 0 });
      return ok({ success: true, message: '2FA disabled successfully' });
    } },
    { verb: 'GET', pattern: /^\/api\/security\/2fa\/backup-codes$/, feed: 'backup-codes', answer: () => ok({ success: true, authenticatorOn: twoFa.enabled, left: twoFa.codesLeft, total: 10, madeAt: null }) },
    { verb: 'POST', pattern: /^\/api\/security\/2fa\/backup-codes$/, feed: null, answer: (m, b) => {
      if (!twoFa.enabled) return json(409, { success: false, code: 'AUTHENTICATOR_OFF', message: 'Turn your authenticator on first.' });
      if (!b?.token || b.token === '000000') return invalid('That code is not right.');
      return json(201, { success: true, backupCodes: makeCodes() });
    } },

    // ── Control plane ───────────────────────────────────────────────────────
    { verb: 'GET', pattern: /^\/api\/admin\/rbac\/roles$/, feed: 'jobs', answer: adminOnly(() => ok({ success: true, roles: JOBS })) },
    { verb: 'GET', pattern: /^\/api\/admin\/rbac\/admins$/, feed: 'administrators', answer: leads(() => ok({ success: true, count: jobOf.size, admins: [...jobOf].map(adminRow) })) },
    { verb: 'POST', pattern: /^\/api\/admin\/rbac\/admins$/, feed: null, answer: jobChange((_m, b) => {
      if (jobOf.has(b.userId)) return coded(409, 'ALREADY_ADMIN', 'This person is already an administrator. Change their job instead.');
      jobOf.set(b.userId, [b.role, 0]);
      return created({ success: true, admin: { id: b.userId, username: userById.get(b.userId).username, effectiveRole: b.role, job: JOBS[b.role].job } });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/rbac\/admins\/(\d+)\/role$/, feed: null, answer: jobChange((m, b) => { jobOf.set(Number(m[1]), [b.role, 0]); return ok({ success: true, message: 'Changed.' }); }) },
    { verb: 'POST', pattern: /^\/api\/admin\/rbac\/admins\/(\d+)\/deprovision$/, feed: null, answer: jobChange((m) => { jobOf.delete(Number(m[1])); return ok({ success: true, message: 'Removed.' }); }) },
    { verb: 'GET', pattern: /^\/api\/admin\/team$/, feed: 'azaman-team', answer: teamRoute(() => ok({
      success: true, members: [...devGiven.keys()].map(teamRow), admins: [1, 2].map((id) => ({ user: teamPerson(userById.get(id)), teamBadge: 'ADMIN' })),
    })) },
    { verb: 'POST', pattern: /^\/api\/admin\/team\/find$/, feed: null, answer: teamAccount((u) => ok({
      success: true, person: { ...teamPerson(u), createdAt: daysAgo(60) }, roles: devGiven.has(u.id) ? ['DEV'] : [],
    })) },
    { verb: 'POST', pattern: /^\/api\/admin\/team\/roles$/, feed: null, answer: teamAccount((u, b) => {
      if (b.role !== 'DEV') return coded(400, 'INVALID_TEAM_ROLE', 'Choose a team role: DEV.');
      const given = !devGiven.has(u.id);
      if (given) devGiven.set(u.id, new Date().toISOString());
      return (given ? created : ok)({ success: true, member: teamRow(u.id), given });
    }) },
    { verb: 'DELETE', pattern: /^\/api\/admin\/team\/(\d+)\/roles\/DEV$/, feed: null, answer: teamRoute((m) => ok({ success: true, removed: devGiven.delete(Number(m[1])) })) },
    { verb: 'GET', pattern: /^\/api\/admin\/team\/numbers$/, feed: 'special-numbers', answer: teamRoute(() => {
      const taken = new Set([...special.values(), ...usedBefore.keys()]);
      let next = 2;
      while (taken.has(`AZM-${String(next).padStart(9, '0')}`)) next += 1;
      return ok({ success: true, people: [...special.keys()].map((id) => teamPerson(userById.get(id))), next: `AZM-${String(next).padStart(9, '0')}` });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/team\/numbers$/, feed: null, answer: teamAccount((u, b) => {
      const n = Number(/^(?:AZM-)?(\d{1,9})$/i.exec(String(b.number ?? ''))?.[1] ?? NaN);
      const to = `AZM-${String(n).padStart(9, '0')}`;
      if (!(n >= 2 && (n < 10_000 || n % 1_000_000 === 0 || /^(\d)\1{8}$/.test(String(n))))) return coded(400, 'NOT_A_SPECIAL_NUMBER', 'Choose a number from 2 to 9,999, or one that is easy to remember.');
      if (azamanId(u.id) === to) return ok({ success: true, person: teamPerson(u), given: false });
      if (usedBefore.has(to) && usedBefore.get(to) !== u.id) return coded(409, 'NUMBER_USED_BEFORE', 'Somebody had this number before. Choose another.');
      if ([...special.values()].includes(to)) return coded(409, 'NUMBER_TAKEN', 'Somebody has this number. Choose another.');
      special.set(u.id, to); usedBefore.set(to, u.id);
      return created({ success: true, person: teamPerson(u), given: true });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/staff$/, feed: 'cp-staff', answer: control('staff.view', () => ok({ success: true, staff: staff.map(staffRow).sort((x, y) => y.createdAt.localeCompare(x.createdAt)) })) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/staff\/(\d+)$/, feed: 'cp-staff-detail', answer: control('staff.view', (m) => {
      const s = staff.find((x) => x.id === Number(m[1]));
      if (!s) return notFound('Staff profile not found.');
      return ok({
        success: true, staff: staffRow(s),
        permissions: (grants.get(s.id) || []).map((key) => ({ key, description: null, expiresAt: null })),
        duties: assignments.filter((a) => a.staffProfileId === s.id).map((a) => {
          const d = duties.find((x) => x.id === a.dutyId);
          return { id: a.id, key: d.key, name: d.name, description: d.description, status: a.status, assignedAt: a.assignedAt, startedAt: null, completedAt: a.status === 'COMPLETED' ? daysAgo(10) : null };
        }),
      });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/control-plane\/staff$/, feed: null, answer: control('staff.manage', (m, b) => {
      const authority = String(b.authorityClass || '').toUpperCase();
      const admin = b.adminType ? String(b.adminType).toUpperCase() : null;
      if (!Number.isInteger(Number(b.userId)) || !['ADMIN', 'EMPLOYEE'].includes(authority)) return invalid('userId and a valid authorityClass are required.');
      if (authority === 'ADMIN' && !['SUPER_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_ADMIN', 'COMPLIANCE_ADMIN', 'READ_ONLY_ADMIN'].includes(admin)) return invalid('A valid adminType is required for administrators.');
      if (authority === 'EMPLOYEE' && !b.employeeType) return invalid('employeeType is required for employees.');
      if (!userById.has(Number(b.userId))) return notFound('User not found.');
      if (staff.some((s) => s.userId === Number(b.userId))) return json(409, { success: false, message: 'User already has a staff profile.' });
      const s = { id: ++staffSeq, userId: Number(b.userId), authorityClass: authority, adminType: admin, employeeType: authority === 'EMPLOYEE' ? String(b.employeeType) : null, departmentId: b.departmentId == null ? null : Number(b.departmentId), supervisorId: b.supervisorId == null ? null : Number(b.supervisorId), isGlobalSuperAdmin: false, status: 'ACTIVE', presence: 'OFFLINE', lastActiveAt: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      staff.push(s);
      return created({ success: true, staff: s });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/control-plane\/staff\/(\d+)\/suspend$/, feed: null, answer: lifecycle('SUSPENDED') },
    { verb: 'POST', pattern: /^\/api\/admin\/control-plane\/staff\/(\d+)\/deactivate$/, feed: null, answer: lifecycle('INACTIVE') },
    { verb: 'POST', pattern: /^\/api\/admin\/control-plane\/staff\/(\d+)\/activate$/, feed: null, answer: lifecycle('ACTIVE') },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/departments$/, feed: 'cp-departments', answer: control('staff.view', () => ok({ success: true, departments: [...departments].sort((x, y) => x.name.localeCompare(y.name)).map((d) => ({ ...d, createdAt: daysAgo(90), updatedAt: daysAgo(9), staffCount: staff.filter((s) => s.departmentId === d.id).length })) })) },
    { verb: 'POST', pattern: /^\/api\/admin\/control-plane\/departments$/, feed: null, answer: control('departments.manage', (m, b) => {
      const name = String(b.name || '').trim();
      if (name.length < 2 || name.length > 80) return invalid('Department name must be between 2 and 80 characters.');
      if (departments.some((d) => d.name === name)) return json(409, { success: false, message: 'Department already exists.' });
      const d = { id: departments.length + 1, name, description: null, isActive: true };
      departments.push(d);
      return created({ success: true, department: d });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/duties$/, feed: 'cp-duties', answer: control('staff.view', () => ok({ success: true, duties: [...duties].sort((x, y) => x.name.localeCompare(y.name)).map((d) => ({ ...d, departmentName: deptName(d.departmentId) })) })) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/permissions$/, feed: 'cp-permissions', answer: control('staff.view', () => ok({ success: true, permissions: permissionCatalog })) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/summary$/, feed: 'cp-summary', answer: control('staff.view', () => {
      const n = (f) => staff.filter(f).length;
      const act = (s) => s.status === 'ACTIVE';
      return ok({ success: true, summary: {
        staff: { totalStaff: staff.length, activeStaff: n(act), suspendedStaff: n((s) => s.status === 'SUSPENDED'), inactiveStaff: n((s) => s.status === 'INACTIVE'), onlineStaff: n((s) => act(s) && s.presence === 'ONLINE'), awayStaff: n((s) => act(s) && s.presence === 'AWAY'), offlineStaff: n((s) => act(s) && s.presence === 'OFFLINE'), activeAdmins: n((s) => act(s) && s.authorityClass === 'ADMIN'), activeEmployees: n((s) => act(s) && s.authorityClass === 'EMPLOYEE') },
        departments: [...departments].sort((x, y) => x.name.localeCompare(y.name)).map((d) => ({ id: d.id, name: d.name, isActive: d.isActive, staffCount: n((s) => s.departmentId === d.id), activeStaff: n((s) => s.departmentId === d.id && act(s)), onlineStaff: n((s) => s.departmentId === d.id && act(s) && s.presence === 'ONLINE') })),
        activity: { totalEvents: activity.length, eventsLast24h: activity.filter((e) => Date.parse(e.createdAt) > Date.now() - 86_400_000).length, eventsLast7d: activity.filter((e) => Date.parse(e.createdAt) > Date.now() - 7 * 86_400_000).length },
        duties: { totalDuties: assignments.length, activeDuties: assignments.filter((a) => a.status === 'ACTIVE').length, completedDuties: assignments.filter((a) => a.status === 'COMPLETED').length, pendingDuties: 0 },
      } });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/activity$/, feed: 'cp-activity', answer: control('staff.activity.view', (m, b, url) => {
      const p = new URL(url, 'http://x').searchParams;
      const limit = p.get('limit') == null ? 50 : Number(p.get('limit'));
      const page = p.get('page') == null ? 1 : Number(p.get('page'));
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid('limit must be an integer between 1 and 100.');
      if (!Number.isInteger(page) || page < 1 || page > 10000) return invalid('page must be an integer between 1 and 10000.');
      const rows = activity.slice((page - 1) * limit, page * limit + 1);
      // The id is a BIGSERIAL: res.json cannot serialise it and the handler answers 500.
      if (rows.length && !fixed.has('activity')) return json(500, { success: false, message: 'Failed to load activity feed.' });
      const hasMore = rows.length > limit;
      return ok({ success: true, events: rows.slice(0, limit), pagination: { page, limit, hasMore, nextPage: hasMore ? page + 1 : null } });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/executive-summary$/, feed: 'cp-executive', answer: control('staff.view', () => {
      const act = (s) => s.status === 'ACTIVE';
      const byStatus = { PENDING: 3, ASSIGNED: 2, UNDER_REVIEW: 1, RESOLVED: 27 };
      return ok({ success: true, executiveSummary: {
        generatedAt: new Date().toISOString(),
        workforce: { totalStaff: staff.length, activeStaff: staff.filter(act).length, onlineStaff: staff.filter((s) => act(s) && s.presence === 'ONLINE').length, activeAdmins: staff.filter((s) => act(s) && s.authorityClass === 'ADMIN').length },
        disputes: { byStatus, open: 6 },
        treasury: { balance: 18342.61, updatedAt: hoursAgo(2) },
        financialExceptions: { exceptionCount: 14, pendingCount: 11, failedCount: 2, frozenDisputeCount: 1 },
        profit: { last24h: 412.37, last7d: 2981.04 },
        policy: { readOnly: true, canonicalSources: ['StaffProfile', 'EscrowDispute', 'SystemProfitFees', 'TransactionHistory', 'AdminProfitLog'], financialMutationsAllowed: false },
      } });
    }) },
    { verb: 'GET', pattern: /^\/api\/admin\/control-plane\/exceptions$/, feed: 'cp-exceptions', answer: control('staff.view', (m, b, url) => {
      const p = new URL(url, 'http://x').searchParams;
      const limit = p.get('limit') == null ? 50 : Number(p.get('limit'));
      const page = p.get('page') == null ? 1 : Number(p.get('page'));
      const status = (p.get('status') || 'OPEN').toUpperCase();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid('limit must be an integer between 1 and 100.');
      if (!['OPEN', 'RESOLVED', 'ALL'].includes(status)) return invalid('status must be OPEN, RESOLVED, or ALL.');
      const rows = exceptions.filter((x) => status === 'ALL' || x.status === status)
        .sort((x, y) => (x.status === 'OPEN' ? 0 : 1) - (y.status === 'OPEN' ? 0 : 1) || y.lastSeenAt.localeCompare(x.lastSeenAt))
        .slice((page - 1) * limit, page * limit + 1);
      const hasMore = rows.length > limit;
      return ok({ success: true, exceptions: rows.slice(0, limit).map(excRow), pagination: { page, limit, hasMore, nextPage: hasMore ? page + 1 : null } });
    }) },
    { verb: 'POST', pattern: /^\/api\/admin\/control-plane\/exceptions\/([^/]+)\/(claim|release|resolve)$/, feed: null, answer: control('staff.manage', (m, b) => {
      const [, id, act] = m;
      if (act === 'resolve') {
        const reason = typeof b?.reason === 'string' ? b.reason.trim() : '';
        if (reason.length < 3 || reason.length > 500) return invalid('A resolution reason between 3 and 500 characters is required.');
      }
      const actor = myProfile();
      if (!actor) return json(403, { success: false, message: 'Staff profile is required.' });
      const x = exceptions.find((e) => e.id === id);
      if (act === 'claim') {
        if (!x) return notFound('Reconciliation exception not found.');
        if (x.status !== 'OPEN') return json(409, { success: false, message: 'Only open reconciliation exceptions can be claimed.' });
        if (!claimOpen(x)) return json(409, { success: false, message: 'Reconciliation exception is currently claimed by another operator.' });
        x.details = { ...x.details, claim: { staffProfileId: actor.id, actorUserId: ME, claimedAt: new Date().toISOString(), expiresAt: inHours(0.25) } };
      } else if (act === 'release') {
        if (!x || x.status !== 'OPEN' || !claimOpen(x)) return json(409, { success: false, message: 'Exception is claimed by another active operator.' });
        const { claim, ...rest } = x.details || {};
        x.details = rest;
      } else {
        if (!x || x.status !== 'OPEN' || !claimOpen(x)) return json(409, { success: false, message: 'Exception is claimed by another active operator or is no longer open.' });
        const { claim, ...rest } = x.details || {};
        Object.assign(x, { status: 'RESOLVED', resolvedAt: new Date().toISOString(), resolvedBy: ME, details: { ...rest, resolutionReason: b.reason.trim() } });
      }
      x.lastSeenAt = new Date().toISOString();
      return ok({ success: true, exception: x });
    }) },
  ];

  return { routes };
}
