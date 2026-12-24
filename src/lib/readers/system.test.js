import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  num, money,
  readSusuList, readSusuDetail, readSusuMember, readSusuResolve, readWarRoomAlerts, alertState, alertFreezesSusu,
  readCfoInsights, readDiscountCandidates, readCfoAnalysis,
  readQrDestination, readQrCampaigns, readQrCampaign, readQrAnalytics, fillScanDays,
  readVersionGate, readPayoutSettings, readBatchResult, readRateSettings, readTwoFactorStatus, readTwoFactorSetup,
  readStaffList, readStaffDetail, readDepartments, readDutyCatalog, readPermissionCatalog,
  readWorkforceSummary, readActivityPage, readExceptionsPage, claimActive, readExecutiveSummary,
  holdsRight, refusalOf,
} from './system';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

describe('num and money', () => {
  it('reads numbers and numeric strings, nothing else', () => {
    expect(num(12.5)).toBe(12.5);
    expect(num('12.50000000')).toBe(12.5);
    expect(num('')).toBeNull();
    expect(num(null)).toBeNull();
    expect(num('abc')).toBeNull();
    expect(num(Number.NaN)).toBeNull();
  });
  it('prints money in its own currency and never a missing amount as 0', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    expect(money(1250, 'GHS')).toBe('GH₵ 1,250.00');
    expect(money(12.5, 'USDC')).toBe('$12.50');
    expect(money(-3, 'USDC')).toBe('−$3.00');
    expect(money(null, 'GHS')).toBe('—');
    expect(money(5, 'EUR')).toBe('5.00 EUR');
  });
});

const susuRow = {
  id: 'f2a1', name: 'Makola Traders', groupChatId: 'g1', status: 'FROZEN_DISPUTE', contributionUsdc: '25',
  frequency: 'WEEKLY', totalCycles: 6, memberCount: 6, cycleCount: 6, activeMembers: 4, defaultedMembers: 2,
  frozen: true, frozenAt: '2026-11-20T10:00:00.000Z', frozenReason: 'MASS_DEFAULT_THRESHOLD',
  activatedAt: '2026-10-01T10:00:00.000Z', initiationDeadline: null, createdAt: '2026-09-28T10:00:00.000Z',
  nextCycle: { id: 'c3', cycleNumber: 3, collectionDate: '2026-11-21T10:00:00.000Z', status: 'COLLECTING_GRACE', graceUntil: '2026-11-22T10:00:00.000Z' },
};

describe('susu readers', () => {
  it('reads the admin susu list (data.susus) with stringified decimals as numbers', () => {
    const rows = readSusuList({ success: true, data: { susus: [susuRow] } });
    expect(rows).toHaveLength(1);
    expect(rows?.[0].contributionUsdc).toBe(25);
    expect(rows?.[0].frozen).toBe(true);
    expect(rows?.[0].nextCycle?.cycleNumber).toBe(3);
  });
  it('an empty list is an empty list; an unknown shape is null', () => {
    expect(readSusuList({ success: true, data: { susus: [] } })).toEqual([]);
    expect(readSusuList({ susus: [susuRow] })).toBeNull();
    expect(readSusuList({ success: true, data: {} })).toBeNull();
    expect(readSusuList({ success: true, data: { susus: [{ name: 'no id' }] } })).toBeNull();
    expect(readSusuList(null)).toBeNull();
  });
  it('reads the drill-down with the group name from groupChat', () => {
    const d = readSusuDetail({ success: true, data: { susu: {
      id: 'f2a1', status: 'ACTIVE', contributionUsdc: '25', frequency: 'WEEKLY', totalCycles: 2,
      projectedPool: '50', groupChat: { id: 'g1', name: 'Makola Traders' },
      members: [{ susuMemberId: 'm1', userId: 7, displayName: 'ama', payoutSlot: 1, status: 'ACTIVE', autoRetainNextCycle: true, totalSeizedUsdc: '0' }],
      cycles: [{ id: 'c1', cycleNumber: 1, collectionDate: '2026-11-01T00:00:00.000Z', status: 'PAID_OUT', payoutUserId: 7, payoutAmount: '50' }],
      warRoomAlerts: [{ id: 'a1', alertType: 'ESCROW_DIVERSION', payload: { summary: 'x', pooled: '50' }, createdAt: '2026-11-01T00:00:00.000Z' }],
    } } });
    expect(d?.name).toBe('Makola Traders');
    expect(d?.projectedPoolUsdc).toBe(50);
    expect(d?.cycles[0].payoutAmountUsdc).toBe(50);
    expect(d?.alerts[0].pooledUsdc).toBe(50);
    expect(d?.members[0].autoRetainNextCycle).toBe(true);
    expect(readSusuDetail({ success: true, data: {} })).toBeNull();
  });
  it('reads a member, and an unrecognised one as null', () => {
    const m = readSusuMember({ success: true, data: {
      user: { id: 7, username: 'ama', displayName: 'Ama Owusu', idNumber: null, idNumberOnFile: true, azmBalance: '120', trustRating: 80, strikeCount: 1 },
      history: { defaultCount: 1, memberships: [{ susuMemberId: 'm1', susuName: 'Makola', memberStatus: 'DEFAULTED', payoutSlot: 2, totalSeizedUsdc: '12.5' }],
        seizures: [{ id: 's1', seizedFromAvailable: '10', shortfall: '2.5', at: '2026-11-01T00:00:00.000Z' }], slashesReceived: [], slashesIssued: [] },
    } });
    expect(m?.user.idNumberOnFile).toBe(true);
    expect(m?.user.azmBalance).toBe(120);
    expect(m?.history.seizures[0].shortfallUsdc).toBe(2.5);
    expect(m?.history.memberships[0].totalSeizedUsdc).toBe(12.5);
    expect(readSusuMember({ success: true, data: { user: { id: 7 } } })).toBeNull();
  });
  it('reads a resolution', () => {
    expect(readSusuResolve({ success: true, data: { susu: { id: 'x', status: 'CANCELLED' }, status: 'CANCELLED', refundedMembers: 3, refundedTotal: '75' } }))
      .toEqual({ status: 'CANCELLED', refundedMembers: 3, refundedTotalUsdc: 75 });
    expect(readSusuResolve({ success: true })).toBeNull();
  });
  it('reads war room alerts and where each stands', () => {
    const alerts = readWarRoomAlerts({ success: true, data: { alerts: [
      { id: 'a1', alertType: 'ADMIN_DEFAULT', susuGroupId: 'f2a1', cycleId: 'c3', payload: { summary: 'Susu admin defaulted', cycleNumber: 3 }, createdAt: '2026-11-20T00:00:00.000Z', acknowledgedAt: null, resolution: null },
      { id: 'a2', alertType: 'ESCROW_DIVERSION', susuGroupId: 'f2a1', payload: { pooled: '150' }, createdAt: '2026-11-20T00:00:00.000Z', acknowledgedAt: '2026-11-20T01:00:00.000Z', resolution: null },
      { id: 'a3', alertType: 'MASS_DEFAULT_THRESHOLD', susuGroupId: 'f2a1', payload: {}, createdAt: '2026-11-20T00:00:00.000Z', acknowledgedAt: '2026-11-20T01:00:00.000Z', resolution: 'RESUME' },
    ] } });
    expect(alerts?.map(alertState)).toEqual(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']);
    expect(alerts?.[1].pooledUsdc).toBe(150);
    expect(alertFreezesSusu('ADMIN_DEFAULT')).toBe(true);
    expect(alertFreezesSusu('ESCROW_DIVERSION')).toBe(false);
    expect(readWarRoomAlerts({ success: true, alerts: [] })).toBeNull();
  });
});

describe('ai readers', () => {
  it('reads the bare insights shape', () => {
    expect(readCfoInsights({ summary: 'x', recommendations: ['a', 3] })).toEqual({ summary: 'x', recommendations: ['a'] });
    expect(readCfoInsights({ message: 'boom' })).toBeNull();
  });
  it('reads a bare candidate array', () => {
    expect(readDiscountCandidates([{ userId: 4, userName: 'Kofi', tradeCount: 9, reason: 'High trade activity' }])?.[0].tradeCount).toBe(9);
    expect(readDiscountCandidates([])).toEqual([]);
    expect(readDiscountCandidates({ candidates: [] })).toBeNull();
  });
  it('tells a run with an analysis from a run that produced none', () => {
    const ran = readCfoAnalysis({ success: true, analysis: { totalExpense: 0, expenseByService: { render: 12 }, hotWalletBalance: 640.5, isBalanceCritical: false, aiAnalysis: 'Fine.', severity: 'INFO' } });
    expect(ran?.analysis?.hotWalletBalanceUsdc).toBe(640.5);
    expect(ran?.analysis?.expenseByService).toEqual([{ service: 'render', usdc: 12 }]);
    expect(readCfoAnalysis({ success: true })).toEqual({ analysis: null });
    expect(readCfoAnalysis({ message: 'Not authorized' })).toBeNull();
  });
});

describe('qr readers', () => {
  it('reads the destination and campaigns', () => {
    expect(readQrDestination({ success: true, url: 'https://azaman.app/vote', label: 'Vote' })).toEqual({ url: 'https://azaman.app/vote', label: 'Vote' });
    expect(readQrDestination({ success: false })).toBeNull();
    const c = readQrCampaigns({ success: true, campaigns: [{ id: 'q1', name: 'Accra Launch', slug: 'accra-launch', destinationUrl: 'https://x', isActive: false, totalScans: 41 }] });
    expect(c?.[0].isActive).toBe(false);
    expect(readQrCampaigns({ success: true })).toBeNull();
    expect(readQrCampaign({ success: true, campaign: { id: 'q2', slug: 'tema', name: 'Tema' } })?.slug).toBe('tema');
  });
  it('reads analytics; a failed one is null, not zeros', () => {
    const a = readQrAnalytics({ success: true, totalScans: 120, recentScans: 30, uniqueVisitors: 18, daily: [{ date: '2026-11-29', count: 4 }], campaigns: [], lastScans: [{ id: 's1', ipAddress: '1.2.3.4', createdAt: '2026-11-29T10:00:00.000Z' }] });
    expect(a?.totalScans).toBe(120);
    expect(a?.lastScans[0].referrer).toBeNull();
    expect(readQrAnalytics({ message: 'Not authorized' })).toBeNull();
  });
  it('fills the quiet days of the window with the zero the server counted', () => {
    const now = Date.UTC(2026, 10, 30, 15);
    const days = fillScanDays([{ date: '2026-11-29', count: 4 }], 3, now);
    expect(days).toEqual([{ date: '2026-11-28', count: 0 }, { date: '2026-11-29', count: 4 }, { date: '2026-11-30', count: 0 }]);
  });
});

describe('config readers', () => {
  it('reads the version gate under data with the server names', () => {
    expect(readVersionGate({ success: true, data: { minAppVersion: '1.4.0', forceUpdateUrl: 'https://play', updateMessage: 'Update' } }))
      .toEqual({ minAppVersion: '1.4.0', forceUpdateUrl: 'https://play', updateMessage: 'Update', missing: false });
    expect(readVersionGate({ success: true, data: null })?.missing).toBe(true);
    expect(readVersionGate({ minVersion: '1.0.0' })).toBeNull();
  });
  it('reads payout settings with the pool in its own currency, and an unknown balance as null', () => {
    const p = readPayoutSettings({ success: true, settings: { autoPayoutEnabled: true, autoPayoutThresholdUsdc: 500, autoPayoutMaxAmountUsdc: 200, autoPayoutIntervalMs: 120000 },
      pool: { balance: null, currency: 'GHS', alertThreshold: 62500, alertThresholdUsdc: 5000, alertThresholdCurrency: 'GHS' } });
    expect(p?.pool?.balance).toBeNull();
    expect(p?.pool?.currency).toBe('GHS');
    expect(p?.settings.autoPayoutIntervalMs).toBe(120000);
    expect(readPayoutSettings({ success: true })).toBeNull();
  });
  it('reads a batch answer: a 200 that did not run says so', () => {
    expect(readBatchResult({ success: false, message: 'Auto-payout is disabled. Pass force=true to override.', autoPayoutEnabled: false })?.ran).toBe(false);
    expect(readBatchResult({ success: true, parked: true, parkedReason: 'AUTHORITY_UNKNOWN', processed: 0, dispatched: 0 })).toMatchObject({ ran: false, parked: true });
    expect(readBatchResult({ success: true, message: 'Batch complete', processed: 2, flagged: 1, unknownOutcome: 0 })).toMatchObject({ ran: true, processed: 2, flagged: 1 });
    expect(readBatchResult({})).toBeNull();
  });
  it('reads the rate fields of the settings', () => {
    const r = readRateSettings({ success: true, settings: { liveUsdToGhs: 12.5, liveRetailRate: 12.9, liveRateSource: 'KOTANI_PAY', lastExternalSync: '2026-11-30T08:00:00.000Z', lastAdminSetAt: null, susuProfitPct: 0.03 } });
    expect(r).toMatchObject({ liveRetailRate: 12.9, liveUsdToGhs: 12.5, liveRateSource: 'KOTANI_PAY', lastAdminSetAt: null, susuProfitPct: 0.03 });
    expect(readRateSettings({ success: true, settings: {} })).toBeNull();
  });
  it('reads 2FA status and both setup shapes', () => {
    expect(readTwoFactorStatus({ success: true, enabled: false, hasSecret: true })).toEqual({ enabled: false, hasSecret: true });
    expect(readTwoFactorStatus({ success: true })).toBeNull();
    expect(readTwoFactorSetup({ success: true, secret: 'ABC', qrCodeDataURL: 'data:image/png;base64,xx' })?.qrCode).toBe('data:image/png;base64,xx');
    expect(readTwoFactorSetup({ success: true, secret: 'ABC', qrCode: 'data:image/png;base64,yy' })?.qrCode).toBe('data:image/png;base64,yy');
    expect(readTwoFactorSetup({ success: true, secret: 'ABC' })).toBeNull();
  });
});

describe('control plane readers', () => {
  const staffRow = { id: 3, userId: 12, authorityClass: 'EMPLOYEE', adminType: null, employeeType: 'CUSTOMER_SUPPORT', departmentId: 1, departmentName: 'Support', supervisorId: null, isGlobalSuperAdmin: false, status: 'ACTIVE', presence: 'ONLINE', username: 'efua', email: 'efua@example.com' };
  it('reads staff, a staff profile and the catalogs', () => {
    expect(readStaffList({ success: true, staff: [staffRow] })?.[0].departmentName).toBe('Support');
    expect(readStaffList({ success: true })).toBeNull();
    const d = readStaffDetail({ success: true, staff: staffRow, permissions: [{ key: 'staff.view' }], duties: [{ id: 1, key: 'CUSTOMER_SUPPORT', name: 'Customer Support', status: 'ACTIVE' }] });
    expect(d?.duties[0].name).toBe('Customer Support');
    expect(readStaffDetail({ success: true, staff: staffRow })).toBeNull();
    expect(readDepartments({ success: true, departments: [{ id: 1, name: 'Support', isActive: true, staffCount: 3 }] })?.[0].staffCount).toBe(3);
    expect(readDutyCatalog({ success: true, duties: [{ id: 1, key: 'ESCROW_DISPUTES', name: 'Escrow Disputes' }] })?.[0].key).toBe('ESCROW_DISPUTES');
    expect(readPermissionCatalog({ success: true, permissions: [{ id: 1, key: 'staff.view' }] })?.[0].key).toBe('staff.view');
  });
  it('reads the workforce summary; a missing block is a failure', () => {
    const s = readWorkforceSummary({ success: true, summary: {
      staff: { totalStaff: 9, activeStaff: 7, suspendedStaff: 1, inactiveStaff: 1, onlineStaff: 3, awayStaff: 1, offlineStaff: 3, activeAdmins: 2, activeEmployees: 5 },
      departments: [{ id: 1, name: 'Support', isActive: true, staffCount: 4, activeStaff: 3, onlineStaff: 2 }],
      activity: { totalEvents: 40, eventsLast24h: 2, eventsLast7d: 11 },
      duties: { totalDuties: 6, activeDuties: 5, completedDuties: 1, pendingDuties: 0 },
    } });
    expect(s?.staff.onlineStaff).toBe(3);
    expect(s?.duties.activeDuties).toBe(5);
    expect(readWorkforceSummary({ success: true, summary: { staff: {}, departments: [], activity: {}, duties: {} } })).toBeNull();
  });
  it('reads activity and exception pages', () => {
    const a = readActivityPage({ success: true, events: [{ id: '17', eventType: 'STAFF_SUSPENDED', actorUsername: 'ama', targetType: 'STAFF_PROFILE', targetId: '3', createdAt: '2026-11-30T08:00:00.000Z' }], pagination: { page: 1, limit: 50, hasMore: false, nextPage: null } });
    expect(a?.events[0].actor).toBe('ama');
    expect(readActivityPage({ success: false, message: 'Failed to load activity feed.' })).toBeNull();
    const x = readExceptionsPage({ success: true, exceptions: [{ id: 'e1', entityType: 'DEPOSIT', entityId: 'TX-1', reason: 'AMOUNT_MISMATCH', status: 'OPEN', details: { claim: { actorUserId: 4, expiresAt: '2026-11-30T09:00:00.000Z' } }, lastSeenAt: '2026-11-30T08:00:00.000Z' }], pagination: { page: 1, hasMore: true } });
    expect(x?.hasMore).toBe(true);
    expect(claimActive(/** @type {any} */ (x?.exceptions[0]), Date.parse('2026-11-30T08:30:00.000Z'))).toBe(true);
    expect(claimActive(/** @type {any} */ (x?.exceptions[0]), Date.parse('2026-11-30T09:30:00.000Z'))).toBe(false);
  });
  it('reads the executive summary; a failure is null, never zeros', () => {
    const e = readExecutiveSummary({ success: true, executiveSummary: {
      generatedAt: '2026-11-30T08:00:00.000Z', workforce: { totalStaff: 9, activeStaff: 7, onlineStaff: 3, activeAdmins: 2 },
      disputes: { byStatus: { PENDING: 2, RESOLVED: 5 }, open: 2 }, treasury: { balance: 3120.75, updatedAt: '2026-11-30T07:00:00.000Z' },
      financialExceptions: { exceptionCount: 4, pendingCount: 3, failedCount: 1, frozenDisputeCount: 0 }, profit: { last24h: 41.2, last7d: 388.9 },
    } });
    expect(e?.treasury.balanceUsdc).toBe(3120.75);
    expect(e?.disputes.byStatus.RESOLVED).toBe(5);
    expect(readExecutiveSummary({ success: true, executiveSummary: {} })).toBeNull();
    expect(readExecutiveSummary({ message: 'Control-plane permission required: staff.view' })).toBeNull();
  });
});

describe('rights', () => {
  it('knows a right only from a list the session carries', () => {
    expect(holdsRight({ permissions: [] }, 'withdrawals.approve')).toBeNull();
    expect(holdsRight({}, 'withdrawals.approve')).toBeNull();
    expect(holdsRight({ permissions: ['withdrawals.review'] }, 'withdrawals.approve')).toBe(false);
    expect(holdsRight({ permissions: ['*'] }, 'withdrawals.approve')).toBe(true);
  });
  it('carries the status of a refusal', () => {
    const e = Object.assign(new Error('Admin permission required: platform.settings'), { statusCode: 403 });
    expect(refusalOf(e)).toEqual({ status: 403, message: 'Admin permission required: platform.settings' });
    expect(refusalOf('nope')).toBeNull();
  });
});
