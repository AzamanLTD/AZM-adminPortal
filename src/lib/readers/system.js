// src/lib/readers/system.js
// =============================================================================
// What the server sends to the "system" pages (Susu Groups, Susu Incidents,
// AI Operations, QR Forge, System Config, Staff & Access, Control Plane and
// its Executive view), read into the shapes the pages draw.
//
// Every reader names the route and the shape it reads. A shape it does not
// recognise reads as null: a failure to read, never zeros or an empty list.
// Pure functions only (no React, no fetch), so they are unit-tested in node.
// =============================================================================

import { NOT_IN_CEDIS, hidesCurrency } from '../cryptoScope';
import { holds } from '../rights';

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/**
 * A finite number from a number or a numeric string (Prisma Decimals reach the
 * client as JSON numbers, but some controllers stringify them first).
 * @param {unknown} v @returns {number|null}
 */
export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return null;
}
/** @param {unknown} v @returns {string|null} */
const str = (v) => (typeof v === 'string' && v !== '' ? v : null);
/** @param {unknown} v @returns {string|null} */
const idOf = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null);
/** @param {unknown} v @returns {boolean} */
const bool = (v) => v === true;
/** @param {unknown} v @returns {string|null} a date the server sent, as it sent it */
const when = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

/**
 * Map a list with a row reader; a list with a row that cannot be read is
 * unreadable as a whole (a half-drawn list would pass for the whole one).
 * @template T
 * @param {unknown} list
 * @param {(row: any) => T|null} readRow
 * @returns {T[]|null}
 */
function rowsOf(list, readRow) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const row of list) {
    const read = readRow(row);
    if (read == null) return null;
    out.push(read);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Money
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Money as the server sent it, in its own currency. GHS reads as
 * "GH₵ 1,250.00"; USDC as "$12.50". Never converted, never added across
 * currencies. A missing amount reads as an em dash, never as 0. While USDC is
 * out of the portal (lib/cryptoScope) an amount in it reads "Not in cedis".
 * @param {number|null|undefined} amount
 * @param {string|null|undefined} currency  'GHS' | 'USDC' (anything else is printed after the figure)
 */
export function money(amount, currency = 'USDC') {
  if (amount == null || !Number.isFinite(amount)) return '—';
  const figure = Math.abs(amount).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = amount < 0 ? '−' : '';
  const unit = String(currency || '').toUpperCase();
  if (unit === 'GHS') return `${sign}GH₵ ${figure}`;
  if (hidesCurrency(unit || 'USDC')) return NOT_IN_CEDIS;
  if (unit === 'USDC' || unit === 'USD' || unit === '') return `${sign}$${figure}`;
  return `${sign}${figure} ${unit}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Susu (routes/adminSusuRoutes.js → controllers/susu/adminSusuMonitorController.js
// → services/susu/adminSusuMonitor.service.js). Every answer is
// { success: true, data: ... }. Decimals there are stringified by the service.
// ─────────────────────────────────────────────────────────────────────────────

export const SUSU_STATUSES = ['CONFIGURING', 'ACTIVE', 'FROZEN_DISPUTE', 'COMPLETED', 'CANCELLED'];

/** @param {any} c */
function readNextCycle(c) {
  if (c == null) return null;
  if (!isObj(c) || num(c.cycleNumber) == null) return null;
  return {
    id: idOf(c.id),
    cycleNumber: num(c.cycleNumber),
    collectionDate: when(c.collectionDate),
    status: str(c.status),
    graceUntil: when(c.graceUntil),
  };
}

/** @param {any} s */
function readSusuRow(s) {
  if (!isObj(s) || idOf(s.id) == null || !str(s.status)) return null;
  return {
    id: String(s.id),
    name: str(s.name) || 'Susu',
    status: String(s.status),
    contributionUsdc: num(s.contributionUsdc),
    frequency: str(s.frequency),
    totalCycles: num(s.totalCycles),
    memberCount: num(s.memberCount),
    cycleCount: num(s.cycleCount),
    activeMembers: num(s.activeMembers),
    defaultedMembers: num(s.defaultedMembers),
    frozen: s.status === 'FROZEN_DISPUTE',
    frozenAt: when(s.frozenAt),
    frozenReason: str(s.frozenReason),
    createdAt: when(s.createdAt),
    nextCycle: s.nextCycle == null ? null : readNextCycle(s.nextCycle),
  };
}

/**
 * GET /api/admin/susu?status=&take=&cursor=
 * → { success, data: { susus: [{ id, name, status, contributionUsdc: "12.5",
 *     frequency, totalCycles, memberCount, cycleCount, activeMembers,
 *     defaultedMembers, frozen, frozenAt, frozenReason, createdAt,
 *     nextCycle: { id, cycleNumber, collectionDate, status, graceUntil } | null }] } }
 * Newest first, at most `take` (≤100) rows; the next page starts after the
 * last row's id (`cursor`).
 * @param {unknown} res
 */
export function readSusuList(res) {
  if (!isObj(res) || !isObj(res.data)) return null;
  return rowsOf(res.data.susus, readSusuRow);
}

/** @param {any} a */
function readAlertRow(a) {
  if (!isObj(a) || idOf(a.id) == null || !str(a.alertType)) return null;
  const p = isObj(a.payload) ? a.payload : {};
  return {
    id: String(a.id),
    alertType: String(a.alertType),
    susuGroupId: idOf(a.susuGroupId),
    cycleId: idOf(a.cycleId),
    summary: str(p.summary),
    /** USDC that a diverted cycle sent to the treasury (ESCROW_DIVERSION) */
    pooledUsdc: num(p.pooled),
    cycleNumber: num(p.cycleNumber),
    defaultingUserIds: Array.isArray(p.defaultingUserIds) ? p.defaultingUserIds.map(String) : [],
    createdAt: when(a.createdAt),
    acknowledgedAt: when(a.acknowledgedAt),
    resolution: str(a.resolution),
    resolvedAt: when(a.resolvedAt),
  };
}

/** @param {any} m */
function readDetailMember(m) {
  if (!isObj(m) || num(m.userId) == null) return null;
  return {
    susuMemberId: idOf(m.susuMemberId) || String(m.userId),
    userId: num(m.userId),
    displayName: str(m.displayName) || `User ${m.userId}`,
    payoutSlot: num(m.payoutSlot),
    status: str(m.status),
    autoRetainNextCycle: bool(m.autoRetainNextCycle),
    defaultedAt: when(m.defaultedAt),
    totalSeizedUsdc: num(m.totalSeizedUsdc),
    kycStatus: str(m.kycStatus),
    trustRating: num(m.trustRating),
  };
}

/** @param {any} c */
function readDetailCycle(c) {
  if (!isObj(c) || num(c.cycleNumber) == null) return null;
  return {
    id: idOf(c.id) || String(c.cycleNumber),
    cycleNumber: num(c.cycleNumber),
    collectionDate: when(c.collectionDate),
    status: str(c.status),
    payoutUserId: num(c.payoutUserId),
    payoutAmountUsdc: num(c.payoutAmount),
    paidOutAt: when(c.paidOutAt),
    escrowDivertedAt: when(c.escrowDivertedAt),
    graceUntil: when(c.graceUntil),
    defaultsCount: num(c.defaultsCount),
  };
}

/**
 * GET /api/admin/susu/:id
 * → { success, data: { susu: { id, status, contributionUsdc: "12.5", frequency,
 *     totalCycles, startDate, activatedAt, frozenAt, frozenReason, createdAt,
 *     groupChat: { id, name } | null, projectedPool: "150",
 *     members: [{ susuMemberId, userId, displayName, payoutSlot, status,
 *       autoRetainNextCycle, defaultedAt, totalSeizedUsdc, kycStatus, trustRating, … }],
 *     cycles: [{ id, cycleNumber, collectionDate, status, payoutUserId,
 *       payoutAmount: "150", paidOutAt, escrowDivertedAt, graceUntil, defaultsCount }],
 *     warRoomAlerts: [{ id, alertType, cycleId, payload, createdAt,
 *       acknowledgedAt, resolution, resolvedAt }] } } }
 * @param {unknown} res
 */
export function readSusuDetail(res) {
  if (!isObj(res) || !isObj(res.data) || !isObj(res.data.susu)) return null;
  const s = res.data.susu;
  if (idOf(s.id) == null || !str(s.status)) return null;
  const members = rowsOf(s.members, readDetailMember);
  const cycles = rowsOf(s.cycles, readDetailCycle);
  const alerts = rowsOf(s.warRoomAlerts ?? [], (a) => readAlertRow({ ...a, susuGroupId: s.id }));
  if (!members || !cycles || !alerts) return null;
  return {
    id: String(s.id),
    name: str(s.groupChat?.name) || 'Susu',
    status: String(s.status),
    contributionUsdc: num(s.contributionUsdc),
    frequency: str(s.frequency),
    totalCycles: num(s.totalCycles),
    projectedPoolUsdc: num(s.projectedPool),
    startDate: when(s.startDate),
    activatedAt: when(s.activatedAt),
    frozenAt: when(s.frozenAt),
    frozenReason: str(s.frozenReason),
    createdAt: when(s.createdAt),
    members,
    cycles,
    alerts,
  };
}

/**
 * GET /api/admin/susu/members/:userId
 * → { success, data: { user: { id, username, email, displayName, phoneNumber,
 *     kycStatus, legalName, idType, idNumber (decrypted or null), idNumberOnFile,
 *     idImageFront, idImageBack, proofOfResidencyStatus, proofOfResidencyUrl,
 *     trustRating, azmBalance: "120", availableBalance: "4.5", strikeCount,
 *     banStatus, avatar, … },
 *   history: { defaultCount, memberships: [...], seizures: [...],
 *     slashesReceived: [...], slashesIssued: [...] } } }
 * @param {unknown} res
 */
export function readSusuMember(res) {
  if (!isObj(res) || !isObj(res.data) || !isObj(res.data.user) || !isObj(res.data.history)) return null;
  const u = res.data.user;
  const h = res.data.history;
  if (num(u.id) == null) return null;
  const memberships = rowsOf(h.memberships, (m) => (isObj(m) ? {
    susuMemberId: idOf(m.susuMemberId) || '',
    susuGroupId: idOf(m.susuGroupId),
    susuName: str(m.susuName) || 'Susu',
    susuStatus: str(m.susuStatus),
    memberStatus: str(m.memberStatus),
    payoutSlot: num(m.payoutSlot),
    totalSeizedUsdc: num(m.totalSeizedUsdc),
  } : null));
  const seizures = rowsOf(h.seizures, (s) => (isObj(s) ? {
    id: idOf(s.id) || '',
    seizedUsdc: num(s.seizedFromAvailable),
    shortfallUsdc: num(s.shortfall),
    at: when(s.at),
  } : null));
  const slashesReceived = rowsOf(h.slashesReceived, (s) => (isObj(s) ? {
    id: idOf(s.id) || '', voucherId: num(s.voucherId), azmDeducted: num(s.azmDeducted), at: when(s.at),
  } : null));
  const slashesIssued = rowsOf(h.slashesIssued, (s) => (isObj(s) ? {
    id: idOf(s.id) || '', vouchedUserId: num(s.vouchedUserId), azmDeducted: num(s.azmDeducted),
    trustRatingBefore: num(s.trustRatingBefore), trustRatingAfter: num(s.trustRatingAfter), at: when(s.at),
  } : null));
  if (!memberships || !seizures || !slashesReceived || !slashesIssued) return null;
  return {
    user: {
      id: num(u.id),
      username: str(u.username),
      displayName: str(u.displayName) || str(u.username),
      email: str(u.email),
      phoneNumber: str(u.phoneNumber),
      avatar: str(u.avatar),
      kycStatus: str(u.kycStatus),
      legalName: str(u.legalName),
      idType: str(u.idType),
      idNumber: str(u.idNumber),
      idNumberOnFile: bool(u.idNumberOnFile),
      idImageFront: str(u.idImageFront),
      idImageBack: str(u.idImageBack),
      proofOfResidencyStatus: str(u.proofOfResidencyStatus),
      proofOfResidencyUrl: str(u.proofOfResidencyUrl),
      trustRating: num(u.trustRating),
      strikeCount: num(u.strikeCount),
      azmBalance: num(u.azmBalance),
      banStatus: str(u.banStatus),
    },
    history: {
      defaultCount: num(h.defaultCount),
      memberships,
      seizures,
      slashesReceived,
      slashesIssued,
    },
  };
}

/**
 * POST /api/admin/susu/:id/resolve  body { action: 'RESUME'|'REFUND_AND_CLOSE', notes, alertId? }
 * → { success, data: { susu: { id, status }, status: 'ACTIVE'|'CANCELLED',
 *     refundedMembers, refundedTotal: "37.5" } }
 * Refusals: 400 (bad action / notes not 1..500), 404, 409 (no longer frozen).
 * @param {unknown} res
 */
export function readSusuResolve(res) {
  if (!isObj(res) || !isObj(res.data) || !str(res.data.status)) return null;
  return {
    status: String(res.data.status),
    refundedMembers: num(res.data.refundedMembers),
    refundedTotalUsdc: num(res.data.refundedTotal),
  };
}

/**
 * GET /api/admin/war-room/alerts?acknowledged=true|false&take=&cursor=
 * (routes/adminWarRoomRoutes.js → repositories/adminWarRoomRepo.js)
 * → { success, data: { alerts: [{ id, alertType, susuGroupId, cycleId,
 *     payload: { summary, … }, createdAt, acknowledgedAt, acknowledgedBy,
 *     resolution, resolvedAt, resolvedBy }] } }
 * `acknowledged=false` is "acknowledgedAt is null"; `true` is "acknowledged",
 * which includes resolved ones and ones only acknowledged.
 * @param {unknown} res
 */
export function readWarRoomAlerts(res) {
  if (!isObj(res) || !isObj(res.data)) return null;
  return rowsOf(res.data.alerts, readAlertRow);
}

/**
 * Where an incident stands.
 * @param {{ resolution: string|null, acknowledgedAt: string|null }} alert
 * @returns {'RESOLVED'|'ACKNOWLEDGED'|'OPEN'}
 */
export function alertState(alert) {
  if (alert.resolution) return 'RESOLVED';
  if (alert.acknowledgedAt) return 'ACKNOWLEDGED';
  return 'OPEN';
}

/**
 * The alert types fired by the Circuit Breaker, which freezes the Susu
 * (services/susu/susuCycle.service.js _fireCircuitBreaker). Only these can be
 * resolved with RESUME / REFUND_AND_CLOSE: the server refuses a Susu that is
 * not FROZEN_DISPUTE with a 409.
 * @param {string} alertType
 */
export function alertFreezesSusu(alertType) {
  return alertType === 'ADMIN_DEFAULT' || alertType === 'MASS_DEFAULT_THRESHOLD';
}

// ─────────────────────────────────────────────────────────────────────────────
// AI Operations (routes/aiRoutes.js, mounted at /api/ai and /api/admin/ai)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/admin/ai/cfo-insights → a bare { summary, recommendations: string[] }
 * (no `success` key). On the current server this route always answers 500:
 * it reads prisma.fee and prisma.susuPool, models the schema does not have.
 * @param {unknown} res
 */
export function readCfoInsights(res) {
  if (!isObj(res) || !str(res.summary)) return null;
  const recs = Array.isArray(res.recommendations) ? res.recommendations.filter((r) => typeof r === 'string') : [];
  return { summary: String(res.summary), recommendations: recs };
}

/**
 * GET /api/admin/ai/discount-candidates → a bare array of
 * { userId, userName, tradeCount, totalVolume, reason }. The server answers []
 * whenever its query fails, and its query reads fields the User model does
 * not have (isBanned, full_name, tradesAsSeller), so [] is all it sends today.
 * @param {unknown} res
 */
export function readDiscountCandidates(res) {
  return rowsOf(res, (c) => (isObj(c) && num(c.userId) != null ? {
    userId: num(c.userId),
    userName: str(c.userName) || `User ${c.userId}`,
    tradeCount: num(c.tradeCount),
    reason: str(c.reason),
  } : null));
}

/**
 * POST /api/admin/ai/cfo/analyze → { success: true, analysis: { totalExpense,
 *   expenseByService: { [service]: usdc }, hotWalletBalance, isBalanceCritical,
 *   aiAnalysis, severity: 'INFO'|'WARNING'|'CRITICAL' } }
 * The worker swallows its own errors, and then the server still answers
 * { success: true } with no analysis: `analysis: null` here means "it ran and
 * produced nothing", which the page must say.
 * @param {unknown} res
 */
export function readCfoAnalysis(res) {
  if (!isObj(res) || res.success !== true) return null;
  const a = res.analysis;
  if (a == null) return { analysis: null };
  if (!isObj(a)) return null;
  const byService = isObj(a.expenseByService)
    ? Object.entries(a.expenseByService).map(([service, usdc]) => ({ service, usdc: num(usdc) }))
    : [];
  return {
    analysis: {
      totalExpenseUsdc: num(a.totalExpense),
      expenseByService: byService,
      hotWalletBalanceUsdc: num(a.hotWalletBalance),
      isBalanceCritical: bool(a.isBalanceCritical),
      text: str(a.aiAnalysis),
      severity: str(a.severity),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// QR Forge (routes/qrRoutes.js, mounted at /api/qr)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/qr/destination (public) and PATCH /api/qr/destination (admin)
 * → { success, url, label }
 * @param {unknown} res
 */
export function readQrDestination(res) {
  if (!isObj(res) || !str(res.url)) return null;
  return { url: String(res.url), label: str(res.label) };
}

/** @param {any} c */
function readCampaignRow(c) {
  if (!isObj(c) || idOf(c.id) == null || !str(c.slug)) return null;
  return {
    id: String(c.id),
    name: str(c.name) || String(c.slug),
    slug: String(c.slug),
    destinationUrl: str(c.destinationUrl),
    label: str(c.label),
    isActive: c.isActive !== false,
    totalScans: num(c.totalScans),
    createdAt: when(c.createdAt),
  };
}

/**
 * GET /api/qr/campaigns (admin) → { success, campaigns: [{ id, name, slug,
 *   destinationUrl, label, isActive, totalScans, createdAt, updatedAt }] }
 * @param {unknown} res
 */
export function readQrCampaigns(res) {
  if (!isObj(res)) return null;
  return rowsOf(res.campaigns, readCampaignRow);
}

/**
 * POST /api/qr/campaigns → 201 { success, campaign }; PATCH /api/qr/campaigns/:id → { success, campaign }
 * @param {unknown} res
 */
export function readQrCampaign(res) {
  return isObj(res) ? readCampaignRow(res.campaign) : null;
}

/**
 * GET /api/qr/analytics?days=30 (admin) → { success, totalScans, recentScans,
 *   uniqueVisitors, daily: [{ date: 'YYYY-MM-DD' (UTC), count }] (days with
 *   scans only), campaigns: [{ id, name, slug, totalScans, destinationUrl }],
 *   lastScans: [{ id, ipAddress, userAgent, referrer, campaignId, createdAt }] }
 * @param {unknown} res
 */
export function readQrAnalytics(res) {
  if (!isObj(res) || num(res.totalScans) == null || num(res.recentScans) == null) return null;
  const daily = rowsOf(res.daily, (d) => (isObj(d) && typeof d.date === 'string' && num(d.count) != null
    ? { date: d.date, count: num(d.count) } : null));
  const lastScans = rowsOf(res.lastScans, (s) => (isObj(s) && idOf(s.id) != null ? {
    id: String(s.id),
    ipAddress: str(s.ipAddress),
    userAgent: str(s.userAgent),
    referrer: str(s.referrer),
    campaignId: idOf(s.campaignId),
    createdAt: when(s.createdAt),
  } : null));
  if (!daily || !lastScans) return null;
  return {
    totalScans: num(res.totalScans),
    recentScans: num(res.recentScans),
    uniqueVisitors: num(res.uniqueVisitors),
    daily,
    lastScans,
  };
}

/**
 * The server lists only the days that had scans. A chart of those alone
 * squeezes the quiet days out; every UTC day in the window is drawn, and a
 * day the server did not list had no scans (the server counted every scan
 * since `days` ago).
 * @param {Array<{date: string, count: number}>} daily
 * @param {number} days
 * @param {number} now  ms since epoch
 */
export function fillScanDays(daily, days, now) {
  const byDate = new Map(daily.map((d) => [d.date, d.count]));
  const out = [];
  const DAY = 86_400_000;
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(today - i * DAY).toISOString().slice(0, 10);
    out.push({ date, count: byDate.get(date) ?? 0 });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// System Config
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/admin/version-gate (requireEffectivePermission('platform.settings'))
 * → { success, data: { minAppVersion, forceUpdateUrl, updateMessage } | null }
 * (null when the GlobalSettings row does not exist yet).
 * PUT takes the same three names; empty ones are left as they are.
 * @param {unknown} res
 */
export function readVersionGate(res) {
  if (!isObj(res) || res.success !== true || !('data' in res)) return null;
  if (res.data == null) return { minAppVersion: null, forceUpdateUrl: null, updateMessage: null, missing: true };
  if (!isObj(res.data)) return null;
  return {
    minAppVersion: str(res.data.minAppVersion),
    forceUpdateUrl: str(res.data.forceUpdateUrl),
    updateMessage: str(res.data.updateMessage),
    missing: false,
  };
}

/**
 * GET /api/admin/payouts/settings (withdrawals.review; PUT and batch need withdrawals.approve)
 * → { success, settings: { autoPayoutEnabled, autoPayoutThresholdUsdc,
 *     autoPayoutMaxAmountUsdc, autoPayoutIntervalMs },
 *   pool: { balance (null when the liquidity authority's state is unknown),
 *     currency: 'GHS'|'USDC', alertThreshold (in the pool's currency),
 *     alertThresholdUsdc, alertThresholdCurrency } }
 * @param {unknown} res
 */
export function readPayoutSettings(res) {
  if (!isObj(res) || !isObj(res.settings)) return null;
  const s = res.settings;
  if (typeof s.autoPayoutEnabled !== 'boolean' || num(s.autoPayoutIntervalMs) == null) return null;
  const p = isObj(res.pool) ? res.pool : null;
  return {
    settings: {
      autoPayoutEnabled: s.autoPayoutEnabled,
      autoPayoutThresholdUsdc: num(s.autoPayoutThresholdUsdc),
      autoPayoutMaxAmountUsdc: num(s.autoPayoutMaxAmountUsdc),
      autoPayoutIntervalMs: num(s.autoPayoutIntervalMs),
    },
    pool: p ? {
      balance: num(p.balance),
      currency: str(p.currency),
      alertThreshold: num(p.alertThreshold),
      alertThresholdCurrency: str(p.alertThresholdCurrency) || str(p.currency),
    } : null,
  };
}

/**
 * POST /api/admin/payouts/batch-process (withdrawals.approve)
 * → 200 { success, message, processed, flagged, unknownOutcome, poolBalance, details? }
 *   or 200 { success: false, message: 'Auto-payout is disabled…', autoPayoutEnabled: false }
 *   or 200 { success: true, parked: true, parkedReason, processed: 0, dispatched: 0 }
 * A 200 is not always a run: `ran` says whether the batch went through.
 * @param {unknown} res
 */
export function readBatchResult(res) {
  if (!isObj(res) || typeof res.success !== 'boolean') return null;
  const parked = res.parked === true;
  return {
    ran: res.success === true && !parked,
    parked,
    parkedReason: str(res.parkedReason),
    message: str(res.message),
    processed: num(res.processed),
    flagged: num(res.flagged),
    unknownOutcome: num(res.unknownOutcome),
  };
}

/**
 * GET /api/admin/settings (platform.settings) → { success, settings: { …,
 *   liveUsdToGhs, liveRetailRate, liveCorporateRate, liveRateSource,
 *   lastRateSync, lastExternalSync, lastAdminSetAt, lastEchoAt, susuProfitPct, … } }
 * Only the rate and Susu-fee fields System Config draws.
 * @param {unknown} res
 */
export function readRateSettings(res) {
  if (!isObj(res) || !isObj(res.settings)) return null;
  const s = res.settings;
  if (num(s.liveUsdToGhs) == null && num(s.liveRetailRate) == null) return null;
  return {
    liveRetailRate: num(s.liveRetailRate),
    liveCorporateRate: num(s.liveCorporateRate),
    liveUsdToGhs: num(s.liveUsdToGhs),
    liveRateSource: str(s.liveRateSource),
    lastExternalSync: when(s.lastExternalSync),
    lastAdminSetAt: when(s.lastAdminSetAt),
    susuProfitPct: num(s.susuProfitPct),
  };
}

/**
 * GET /api/admin/2fa/status → { success, enabled, hasSecret }
 * @param {unknown} res
 */
export function readTwoFactorStatus(res) {
  if (!isObj(res) || typeof res.enabled !== 'boolean') return null;
  return { enabled: res.enabled, hasSecret: bool(res.hasSecret) };
}

/**
 * GET /api/security/2fa/backup-codes → { success, authenticatorOn, left, total, madeAt }
 * How many backup codes are left, or null for an answer without that.
 * @param {unknown} res
 */
export function readBackupCodesLeft(res) {
  return isObj(res) ? num(res.left) : null;
}

/**
 * The codes themselves, in the one answer that carries them: POST
 * /api/security/2fa/backup-codes, and /2fa/verify when it turns the
 * authenticator on. null when it has none (an older server).
 * @param {unknown} res
 * @returns {string[] | null}
 */
export function readBackupCodes(res) {
  const codes = isObj(res) && Array.isArray(res.backupCodes) ? res.backupCodes : [];
  return codes.length > 0 && codes.every((c) => typeof c === 'string' && c) ? codes : null;
}

/**
 * POST /api/security/2fa/setup → { success, message, secret, qrCodeDataURL }
 * (the admin route /api/admin/2fa/setup sends the picture as `qrCode`).
 * @param {unknown} res
 */
export function readTwoFactorSetup(res) {
  if (!isObj(res) || !str(res.secret)) return null;
  const picture = str(res.qrCodeDataURL) || str(res.qrCode);
  if (!picture || !picture.startsWith('data:image/')) return null;
  return { secret: String(res.secret), qrCode: picture };
}

// ─────────────────────────────────────────────────────────────────────────────
// Control plane (routes/adminControlPlane*.js, adminReconciliationRoutes.js;
// all mounted at /api/admin/control-plane). Raw SQL; counts are ::int.
// ─────────────────────────────────────────────────────────────────────────────

/** @param {any} r */
function readStaffRow(r) {
  if (!isObj(r) || num(r.id) == null || num(r.userId) == null) return null;
  return {
    id: num(r.id),
    userId: num(r.userId),
    username: str(r.username),
    email: str(r.email),
    authorityClass: str(r.authorityClass),
    adminType: str(r.adminType),
    employeeType: str(r.employeeType),
    departmentId: num(r.departmentId),
    departmentName: str(r.departmentName),
    supervisorId: num(r.supervisorId),
    isGlobalSuperAdmin: bool(r.isGlobalSuperAdmin),
    status: str(r.status),
    presence: str(r.presence),
    lastActiveAt: when(r.lastActiveAt),
    createdAt: when(r.createdAt),
  };
}

/**
 * GET /control-plane/staff (staff.view) → { success, staff: [{ id, userId,
 *   authorityClass, adminType, employeeType, departmentId, supervisorId,
 *   isGlobalSuperAdmin, status, presence, lastActiveAt, createdAt, updatedAt,
 *   username, email, departmentName }] }
 * @param {unknown} res
 */
export function readStaffList(res) {
  return isObj(res) ? rowsOf(res.staff, readStaffRow) : null;
}

/**
 * GET /control-plane/staff/:id (staff.view) → { success, staff: { …row, username,
 *   email, departmentName }, permissions: [{ key, description, expiresAt }],
 *   duties: [{ id, key, name, description, status, assignedAt, startedAt, completedAt }] }
 * @param {unknown} res
 */
export function readStaffDetail(res) {
  if (!isObj(res)) return null;
  const staff = readStaffRow(res.staff);
  const permissions = rowsOf(res.permissions, (p) => (isObj(p) && str(p.key) ? {
    key: String(p.key), description: str(p.description), expiresAt: when(p.expiresAt),
  } : null));
  const duties = rowsOf(res.duties, (d) => (isObj(d) && num(d.id) != null ? {
    id: num(d.id), key: str(d.key), name: str(d.name) || str(d.key), status: str(d.status), assignedAt: when(d.assignedAt),
  } : null));
  if (!staff || !permissions || !duties) return null;
  return { staff, permissions, duties };
}

/**
 * GET /control-plane/departments (staff.view) → { success, departments: [{ id,
 *   name, description, isActive, createdAt, updatedAt, staffCount }] }
 * @param {unknown} res
 */
export function readDepartments(res) {
  return isObj(res) ? rowsOf(res.departments, (d) => (isObj(d) && num(d.id) != null && str(d.name) ? {
    id: num(d.id), name: String(d.name), description: str(d.description), isActive: d.isActive !== false, staffCount: num(d.staffCount),
  } : null)) : null;
}

/**
 * GET /control-plane/duties (staff.view) → { success, duties: [{ id, key, name,
 *   description, departmentId, departmentName }] }
 * @param {unknown} res
 */
export function readDutyCatalog(res) {
  return isObj(res) ? rowsOf(res.duties, (d) => (isObj(d) && num(d.id) != null && str(d.key) ? {
    id: num(d.id), key: String(d.key), name: str(d.name) || String(d.key), description: str(d.description), departmentName: str(d.departmentName),
  } : null)) : null;
}

/**
 * GET /control-plane/permissions (staff.view) → { success, permissions: [{ id, key, description }] }
 * @param {unknown} res
 */
export function readPermissionCatalog(res) {
  return isObj(res) ? rowsOf(res.permissions, (p) => (isObj(p) && str(p.key) ? {
    id: num(p.id), key: String(p.key), description: str(p.description),
  } : null)) : null;
}

/** @param {any} o @param {string[]} keys */
function counts(o, keys) {
  if (!isObj(o)) return null;
  /** @type {Record<string, number|null>} */
  const out = {};
  for (const k of keys) out[k] = num(o[k]);
  return out;
}

/**
 * GET /control-plane/summary (staff.view) → { success, summary: {
 *   staff: { totalStaff, activeStaff, suspendedStaff, inactiveStaff, onlineStaff,
 *     awayStaff, offlineStaff, activeAdmins, activeEmployees },
 *   departments: [{ id, name, isActive, staffCount, activeStaff, onlineStaff }],
 *   activity: { totalEvents, eventsLast24h, eventsLast7d },
 *   duties: { totalDuties, activeDuties, completedDuties, pendingDuties } } }
 * (pendingDuties counts a status the duty table does not allow, so it is 0.)
 * @param {unknown} res
 */
export function readWorkforceSummary(res) {
  if (!isObj(res) || !isObj(res.summary)) return null;
  const s = res.summary;
  const staff = counts(s.staff, ['totalStaff', 'activeStaff', 'suspendedStaff', 'inactiveStaff', 'onlineStaff', 'awayStaff', 'offlineStaff', 'activeAdmins', 'activeEmployees']);
  const activity = counts(s.activity, ['totalEvents', 'eventsLast24h', 'eventsLast7d']);
  const duties = counts(s.duties, ['totalDuties', 'activeDuties', 'completedDuties']);
  const departments = rowsOf(s.departments, (d) => (isObj(d) && num(d.id) != null ? {
    id: num(d.id), name: str(d.name) || `Department ${d.id}`, isActive: d.isActive !== false,
    staffCount: num(d.staffCount), activeStaff: num(d.activeStaff), onlineStaff: num(d.onlineStaff),
  } : null));
  if (!staff || staff.totalStaff == null || !activity || !duties || !departments) return null;
  return { staff, activity, duties, departments };
}

/**
 * GET /control-plane/activity?page=&limit= (staff.activity.view)
 * → { success, events: [{ id, staffProfileId, actorUserId, eventType, targetType,
 *     targetId, metadata, createdAt, actorUsername, actorEmail, staffUsername,
 *     staffEmail }], pagination: { page, limit, hasMore, nextPage } }
 * The id is a BIGSERIAL; the current server cannot serialise it and answers 500
 * whenever there is an event to send (see the report).
 * @param {unknown} res
 */
export function readActivityPage(res) {
  if (!isObj(res) || !isObj(res.pagination)) return null;
  const events = rowsOf(res.events, (e) => (isObj(e) && idOf(e.id) != null && str(e.eventType) ? {
    id: String(e.id),
    eventType: String(e.eventType),
    actor: str(e.actorUsername) || str(e.actorEmail),
    subject: str(e.staffUsername) || str(e.staffEmail),
    targetType: str(e.targetType),
    targetId: idOf(e.targetId),
    createdAt: when(e.createdAt),
  } : null));
  if (!events) return null;
  return { events, page: num(res.pagination.page) ?? 1, hasMore: res.pagination.hasMore === true };
}

/**
 * GET /control-plane/exceptions?page=&limit=&status=OPEN|RESOLVED|ALL (staff.view)
 * → { success, exceptions: [{ id, entityType, entityId, reference, reason, status,
 *     details: { claim?: { staffProfileId, actorUserId, claimedAt, expiresAt }, … },
 *     firstSeenAt, lastSeenAt, resolvedAt, resolvedBy, resolvedByUsername,
 *     resolvedByEmail }], pagination: { page, limit, hasMore, nextPage } }
 * @param {unknown} res
 */
export function readExceptionsPage(res) {
  if (!isObj(res) || !isObj(res.pagination)) return null;
  const exceptions = rowsOf(res.exceptions, (x) => {
    if (!isObj(x) || idOf(x.id) == null || !str(x.status)) return null;
    const claim = isObj(x.details) && isObj(x.details.claim) ? x.details.claim : null;
    return {
      id: String(x.id),
      entityType: str(x.entityType),
      entityId: idOf(x.entityId),
      reference: str(x.reference),
      reason: str(x.reason),
      status: String(x.status),
      claim: claim ? { actorUserId: num(claim.actorUserId), expiresAt: when(claim.expiresAt) } : null,
      firstSeenAt: when(x.firstSeenAt),
      lastSeenAt: when(x.lastSeenAt),
      resolvedAt: when(x.resolvedAt),
      resolvedBy: str(x.resolvedByUsername) || str(x.resolvedByEmail),
    };
  });
  if (!exceptions) return null;
  return { exceptions, page: num(res.pagination.page) ?? 1, hasMore: res.pagination.hasMore === true };
}

/**
 * Whether a claim on an exception is still running at `now`.
 * @param {{ claim: { expiresAt: string|null } | null }} x
 * @param {number} now
 */
export function claimActive(x, now) {
  return Boolean(x.claim?.expiresAt && Date.parse(x.claim.expiresAt) > now);
}

/**
 * GET /control-plane/executive-summary (staff.view) → { success, executiveSummary: {
 *   generatedAt, workforce: { totalStaff, activeStaff, onlineStaff, activeAdmins },
 *   disputes: { byStatus: { PENDING: 3, … } (statuses with rows only), open },
 *   treasury: { balance (USDC, SystemProfitFees), updatedAt },
 *   financialExceptions: { exceptionCount, pendingCount, failedCount, frozenDisputeCount },
 *   profit: { last24h, last7d } (USDC, AdminProfitLog), policy } }
 * @param {unknown} res
 */
export function readExecutiveSummary(res) {
  if (!isObj(res) || !isObj(res.executiveSummary)) return null;
  const e = res.executiveSummary;
  const workforce = counts(e.workforce, ['totalStaff', 'activeStaff', 'onlineStaff', 'activeAdmins']);
  const exceptions = counts(e.financialExceptions, ['exceptionCount', 'pendingCount', 'failedCount', 'frozenDisputeCount']);
  if (!workforce || workforce.totalStaff == null || !exceptions || exceptions.exceptionCount == null) return null;
  if (!isObj(e.disputes) || !isObj(e.disputes.byStatus) || num(e.disputes.open) == null) return null;
  if (!isObj(e.treasury) || !isObj(e.profit)) return null;
  /** @type {Record<string, number>} */
  const byStatus = {};
  for (const [k, v] of Object.entries(e.disputes.byStatus)) if (num(v) != null) byStatus[k] = /** @type {number} */ (num(v));
  return {
    generatedAt: when(e.generatedAt),
    workforce,
    disputes: { open: num(e.disputes.open), byStatus },
    treasury: { balanceUsdc: num(e.treasury.balance), updatedAt: when(e.treasury.updatedAt) },
    exceptions,
    profit: { last24hUsdc: num(e.profit.last24h), last7dUsdc: num(e.profit.last7d) },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Rights
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What the portal knows of the signed-in admin's rights (lib/rights): true or
 * false when the server's list is known, null while it is not.
 * @param {{ permissions?: unknown } | null | undefined} user
 * @param {string} permission
 * @returns {boolean|null}
 */
export function holdsRight(user, permission) {
  return holds(user, permission);
}

/**
 * A refusal from the server, for the page to say as it is.
 * @param {unknown} error
 * @returns {{ status: number|null, message: string } | null}
 */
export function refusalOf(error) {
  if (!(error instanceof Error)) return null;
  const status = typeof (/** @type {any} */ (error).statusCode) === 'number' ? /** @type {any} */ (error).statusCode : null;
  return { status, message: error.message || 'The server refused this.' };
}
