// src/lib/readers/compliance.js
// =============================================================================
// What the server sends to the compliance and merchant pages (Business KYB,
// Users & KYC, Residency Queue, Businesses, a business, Storefronts), read in
// one place.
//
// Each reader names its route and the shape the backend sends (backend at
// main: routes/adminRoutes.js, controllers/*). A reader answers null when the
// answer is not in that shape: a failure to read, never a list of nothing or
// a row of zeros. Prisma Decimals reach the client as JSON numbers.
// =============================================================================

import { NOT_IN_CEDIS, hidesCurrency } from '../cryptoScope';
import { mayOffer } from '../rights';
import { safeUrl } from '../safeUrl';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : null);
/** A number the server sent, or null (a Decimal arrives as a number; a numeric string is accepted). */
const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const int = (v) => { const n = num(v); return n == null ? null : Math.trunc(n); };
const bool = (v) => (typeof v === 'boolean' ? v : null);
const idOf = (v) => (typeof v === 'string' && v ? v : typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Every row read by `read`, or null when the list is not a list or any row is unreadable. */
function each(list, read) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const row of list) {
    const r = read(row);
    if (r == null) return null;
    out.push(r);
  }
  return out;
}

// ── Money ────────────────────────────────────────────────────────────────────

/**
 * USDC as dollars: $12.50. Null (not $0.00) when there is no figure, and
 * "Not in cedis" while USDC is out of the portal (lib/cryptoScope).
 */
export function usdc(v) {
  const n = num(v);
  if (n == null) return null;
  if (hidesCurrency('USDC')) return NOT_IN_CEDIS;
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '-' : ''}$${s}`;
}

/** Cedis: GH₵ 1,250.00. */
export function ghs(v) {
  const n = num(v);
  if (n == null) return null;
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '-' : ''}GH₵ ${s}`;
}

/**
 * One price: the cedi one whenever the server sent it, else the USDC one.
 * @param {unknown} cedis @param {unknown} dollars
 */
export const price = (cedis, dollars) => ghs(cedis) ?? usdc(dollars);

/** A count that may be only the first page: "50+" when the server said there is more. */
export function countLabel(n, more = false) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return `${n.toLocaleString('en-US')}${more ? '+' : ''}`;
}

// ── Refusals and rights ──────────────────────────────────────────────────────

/**
 * A refusal from the server, read from a failed request (lib/api.js puts the
 * HTTP status on `statusCode` and a permission refusal's wanted permissions
 * on `requiredPermissions`). Null when the error is not a refusal (403).
 * @param {any} error
 * @returns {{ message: string, required: string[] } | null}
 */
export function refusalOf(error) {
  if (!error || error.statusCode !== 403) return null;
  const message = typeof error.message === 'string' && error.message ? error.message : 'The server refused this.';
  let required = Array.isArray(error.requiredPermissions) ? error.requiredPermissions.filter((p) => typeof p === 'string') : [];
  // banUser narrows inside the handler and names the permission in its message only.
  if (!required.length) {
    const m = /^Admin permission required: (.+)$/.exec(message);
    if (m) required = m[1].split(' or ').map((s) => s.trim()).filter(Boolean);
  }
  return { message, required };
}

/**
 * Whether the page should offer an action guarded by `permission`.
 *
 * A remembered refusal always wins. Otherwise lib/rights decides: the
 * server's list when it is known ('*' holds everything); while it is not
 * known, an action that moves money or cannot be undone is not offered and
 * any other is, the server's refusal being shown if it comes.
 * @param {any} user                      the signed-in admin (AuthContext)
 * @param {string} permission
 * @param {Record<string, string>} [refused]   permission -> the server's refusal
 */
export function mayAct(user, permission, refused = {}) {
  if (refused && refused[permission]) return false;
  return mayOffer(user, permission);
}

/** The words for a failed request: the server's own message when it sent one. */
export function failureText(error, fallback = 'This could not be loaded just now.') {
  if (error && error.statusCode === 404) return 'This is not available yet.';
  const m = error && typeof error.message === 'string' ? error.message : '';
  return m && m !== 'Request failed' ? m : fallback;
}

/** The server has no such route (a 404 with no record behind it). */
export const isMissingRoute = (error) => Boolean(error && error.statusCode === 404);

// ── Business KYB ─────────────────────────────────────────────────────────────

export const KYB_STATUSES = ['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'];
export const KYB_DOC_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];
export const KYB_DOC_LABELS = {
  BUSINESS_REGISTRATION_CERT: 'Business registration certificate',
  DIRECTOR_ID_FRONT: 'Director ID (front)',
  DIRECTOR_ID_BACK: 'Director ID (back)',
  TAX_IDENTIFICATION: 'Tax identification',
  PROOF_OF_ADDRESS: 'Proof of address',
  SELFIE_WITH_ID: 'Selfie with ID',
  OTHER: 'Other document',
};

function readKybDoc(d) {
  if (!isObj(d) || !str(d.id) || !str(d.documentType) || !KYB_DOC_STATUSES.includes(d.status)) return null;
  return {
    id: d.id,
    documentType: d.documentType,
    label: KYB_DOC_LABELS[d.documentType] || d.documentType,
    documentUrl: str(d.documentUrl),
    status: d.status,
    reviewNotes: str(d.reviewNotes),
    reviewedAt: str(d.reviewedAt),
    createdAt: str(d.createdAt),
  };
}

function readOwner(u) {
  if (!isObj(u)) return null;
  return { id: idOf(u.id), username: str(u.username), email: str(u.email) };
}

/**
 * GET /api/admin/business-kyb?status=&limit=&cursor=  (businessKybController.getKybQueue)
 * → { success, businesses: [BusinessProfile + verificationDocuments[] + user{id,username,email}],
 *     hasMore, nextCursor }
 */
export function readKybQueue(body) {
  if (!isObj(body) || !Array.isArray(body.businesses)) return null;
  const rows = each(body.businesses, (b) => {
    if (!isObj(b) || !str(b.id) || !str(b.bizId) || !KYB_STATUSES.includes(b.kybStatus)) return null;
    const documents = b.verificationDocuments == null ? [] : each(b.verificationDocuments, readKybDoc);
    if (documents == null) return null;
    return {
      id: b.id,
      bizId: b.bizId,
      businessName: str(b.businessName) || b.bizId,
      kybStatus: b.kybStatus,
      category: str(b.category),
      country: str(b.country),
      createdAt: str(b.createdAt),
      updatedAt: str(b.updatedAt),
      owner: readOwner(b.user),
      documents,
    };
  });
  if (rows == null) return null;
  return { rows, hasMore: body.hasMore === true, nextCursor: str(body.nextCursor) };
}

/**
 * Whether the business may be verified. The server refuses while any document
 * is PENDING or REJECTED; the page also asks for at least one document (the
 * server would verify a business that sent none).
 */
export function kybReady(documents) {
  return Array.isArray(documents) && documents.length > 0 && documents.every((d) => d.status === 'APPROVED');
}

// ── Users & KYC ──────────────────────────────────────────────────────────────

export const BAN_LABELS = { ACTIVE: 'Active', BANNED_24H: 'Banned 24 hours', BANNED_1W: 'Banned 1 week', BANNED_INDEF: 'Banned' };
export const RISK_TIERS = ['STANDARD', 'TRUSTED', 'HIGH_RISK'];
export const ROLES = ['USER', 'VENDOR', 'ADMIN'];

function readUserRow(u) {
  if (!isObj(u) || int(u.id) == null || !str(u.username)) return null;
  return {
    id: int(u.id),
    username: u.username,
    displayName: str(u.displayName),
    azamanId: str(u.azamanId),
    picture: str(u.profilePictureUrl),
    email: str(u.email),
    role: str(u.role),
    kycStatus: str(u.kycStatus),
    banStatus: str(u.banStatus),
    banUntil: str(u.banUntil),
    strikeCount: int(u.strikeCount),
    tradesCompleted: int(u.tradesCompleted),
    completionRate: num(u.completionRate),
    availableBalance: num(u.availableBalance),
    azmBalance: num(u.azmBalance),
    lastLoginAt: str(u.lastLoginAt),
    createdAt: str(u.createdAt),
  };
}

/**
 * GET /api/admin/users?page=&search=  (adminController.getUsers)
 * → { success, data: { users: [...], pagination: { page, limit, totalCount, totalPages, hasNext, hasPrev } } }
 * The list does not carry the withdrawal risk tier (only the user detail does).
 */
export function readUsersPage(body) {
  const data = isObj(body) ? body.data : null;
  if (!isObj(data) || !isObj(data.pagination)) return null;
  const users = each(data.users, readUserRow);
  const total = int(data.pagination.totalCount);
  if (users == null || total == null) return null;
  return {
    users,
    total,
    page: int(data.pagination.page) ?? 1,
    totalPages: Math.max(1, int(data.pagination.totalPages) ?? 1),
    hasNext: data.pagination.hasNext === true,
    hasPrev: data.pagination.hasPrev === true,
  };
}

/**
 * GET /api/admin/kyc/pending  (adminController.getPendingKyc)
 * → { success, applications: [{ id, username, email, legalName, idType, idNumber,
 *     idImageFront, idImageBack, kycStatus, createdAt }],
 *     pagination: { nextCursor, hasMore, limit, page, total? } }
 * `createdAt` is when the account was made: the user row keeps no submission time.
 */
export function readKycPending(body) {
  if (!isObj(body)) return null;
  const rows = each(body.applications, (a) => {
    if (!isObj(a) || int(a.id) == null) return null;
    return {
      id: int(a.id),
      username: str(a.username),
      email: str(a.email),
      legalName: str(a.legalName),
      idType: str(a.idType),
      idNumber: str(a.idNumber),
      idImageFront: str(a.idImageFront),
      idImageBack: str(a.idImageBack),
      createdAt: str(a.createdAt),
    };
  });
  if (rows == null) return null;
  const p = isObj(body.pagination) ? body.pagination : {};
  return { rows, total: int(p.total), hasMore: p.hasMore === true };
}

/**
 * GET /api/vendor/applications?status=PENDING  (vendorApplicationController.listApplications)
 * → { success, applications: [VendorApplication + user{id,username,email,kycStatus,tradesCompleted,createdAt}],
 *     pagination: { total, page, limit, pages } }
 */
export function readVendorApplications(body) {
  if (!isObj(body)) return null;
  const rows = each(body.applications, (a) => {
    if (!isObj(a) || !str(a.id)) return null;
    return {
      id: a.id,
      status: str(a.status),
      legalName: str(a.legalName),
      country: str(a.country),
      idType: str(a.idType),
      idImageFront: str(a.idImageFront),
      idImageBack: str(a.idImageBack),
      selfieWithId: str(a.selfieWithId),
      proofOfAddress: str(a.proofOfAddress),
      addressCity: str(a.addressCity),
      addressRegion: str(a.addressRegion),
      sourceOfFunds: str(a.sourceOfFunds),
      monthlyVolumeEstimate: str(a.monthlyVolumeEstimate),
      hasPreviousExperience: bool(a.hasPreviousExperience),
      createdAt: str(a.createdAt),
      user: isObj(a.user) ? { id: idOf(a.user.id), username: str(a.user.username), email: str(a.user.email), kycStatus: str(a.user.kycStatus), tradesCompleted: int(a.user.tradesCompleted) } : null,
    };
  });
  if (rows == null) return null;
  const total = isObj(body.pagination) ? int(body.pagination.total) : null;
  return { rows, total: total ?? rows.length };
}

/**
 * GET /api/admin/trade-accounts/pending  (routes/adminRoutes.js)
 * → { success, accounts: [TradeAccount + user{id,username,email,role}] }
 */
export function readTradeAccounts(body) {
  if (!isObj(body)) return null;
  return each(body.accounts, (a) => {
    if (!isObj(a) || !str(a.id)) return null;
    return {
      id: a.id,
      methodType: str(a.methodType),
      accountDetails: isObj(a.accountDetails) ? a.accountDetails : null,
      verificationScreenshot: str(a.verificationScreenshot),
      riskLevel: str(a.riskLevel),
      createdAt: str(a.createdAt),
      user: readOwner(a.user),
    };
  });
}

/**
 * GET /api/admin/users/:id/detail  (routes/adminRoutes.js)
 * → { success, data: { user, recentTrades, recentWithdrawals, recentTransactions,
 *     recentDisputes, activeAds, recentActions } }
 * A list the answer lacks is null (not sent), never an empty list.
 */
export function readUserDetail(body) {
  const data = isObj(body) ? body.data : null;
  if (!isObj(data) || !isObj(data.user) || int(data.user.id) == null) return null;
  const u = data.user;
  const list = (v, read) => (Array.isArray(v) ? each(v, read) : null);
  return {
    user: {
      id: int(u.id),
      username: str(u.username),
      displayName: str(u.displayName),
      email: str(u.email),
      role: str(u.role),
      kycStatus: str(u.kycStatus),
      legalName: str(u.legalName),
      idType: str(u.idType),
      idNumber: str(u.idNumber),
      azamanId: str(u.azamanId),
      profilePictureUrl: str(u.profilePictureUrl),
      phoneNumber: str(u.phoneNumber),
      phoneVerified: bool(u.phoneVerified),
      country: str(u.country),
      banStatus: str(u.banStatus),
      banUntil: str(u.banUntil),
      strikeCount: int(u.strikeCount),
      cancellationAbuseCount: int(u.cancellationAbuseCount),
      withdrawalRiskTier: str(u.withdrawalRiskTier),
      availableBalance: num(u.availableBalance),
      escrowLockedBalance: num(u.escrowLockedBalance),
      disputeEscrowBalance: num(u.disputeEscrowBalance),
      azmBalance: num(u.azmBalance),
      tradesCompleted: int(u.tradesCompleted),
      completionRate: num(u.completionRate),
      positiveReviews: int(u.positiveReviews),
      negativeReviews: int(u.negativeReviews),
      vendorLevel: str(u.vendorLevel),
      totalVolumeUsdc: num(u.totalVolumeUsdc),
      totalProfitUsdc: num(u.totalProfitUsdc),
      isOnline: bool(u.isOnline),
      lastLoginAt: str(u.lastLoginAt),
      createdAt: str(u.createdAt),
    },
    trades: list(data.recentTrades, (t) => (isObj(t) && int(t.id) != null ? { id: int(t.id), status: str(t.status), createdAt: str(t.createdAt) } : null)),
    withdrawals: list(data.recentWithdrawals, (w) => (isObj(w) && int(w.id) != null ? { id: int(w.id), status: str(w.status), createdAt: str(w.createdAt) } : null)),
    transactions: list(data.recentTransactions, (t) => (isObj(t) && str(t.id) ? { id: t.id, type: str(t.type), amountUsdc: num(t.amountUsdc), feeUsdc: num(t.feeUsdc), status: str(t.status), createdAt: str(t.createdAt) } : null)),
    disputes: list(data.recentDisputes, (d) => (isObj(d) && str(d.id) ? { id: d.id, status: str(d.status), reason: str(d.reason), tradeId: int(d.tradeId), createdAt: str(d.createdAt) } : null)),
    actions: list(data.recentActions, (a) => (isObj(a) && str(a.id) ? { id: a.id, action: str(a.action), adminName: str(a.adminName), changes: a.changes ?? null, createdAt: str(a.createdAt) } : null)),
  };
}

// ── Residency ────────────────────────────────────────────────────────────────

/** The server's page of the residency queue (proofOfResidencyController.getReviewQueue, take=50). */
export const RESIDENCY_PAGE = 50;

/**
 * GET /api/admin/proof-of-residency/queue  (controllers/susu/proofOfResidencyController.getReviewQueue)
 * → { success, data: { queue: [{ id, username, email, proofOfResidencyUrl,
 *     proofOfResidencyStatus, proofOfResidencySubmittedAt }] } }
 * Oldest first, at most 50; the answer does not say whether there are more.
 */
export function readResidencyQueue(body) {
  const data = isObj(body) ? body.data : null;
  if (!isObj(data)) return null;
  const rows = each(data.queue, (s) => {
    if (!isObj(s) || int(s.id) == null) return null;
    return {
      id: int(s.id),
      username: str(s.username),
      email: str(s.email),
      url: str(s.proofOfResidencyUrl),
      status: str(s.proofOfResidencyStatus),
      submittedAt: str(s.proofOfResidencySubmittedAt),
    };
  });
  if (rows == null) return null;
  return { rows, mayHaveMore: rows.length >= RESIDENCY_PAGE };
}

/** A document link that is a PDF (opened in a new tab, never framed or drawn). */
/**
 * GET /api/papers/link?of=<record>  (routes/paperRoutes.js)
 * → { success, url, expiresAt, kind: 'image' | 'pdf', outside }
 * Null when the address is not a web address.
 */
export function readPaperLink(body) {
  if (!isObj(body)) return null;
  const url = safeUrl(body.url);
  if (!url) return null;
  return { url, kind: body.kind === 'pdf' ? 'pdf' : 'image', expiresAt: str(body.expiresAt), outside: body.outside === true };
}

export const isPdf = (url) => typeof url === 'string' && /\.pdf(\?|#|$)/i.test(url);

/**
 * A document's file name, from the last part of its web address
 * ("…/kyb/cert-of-incorporation.pdf" → "cert-of-incorporation.pdf"); null
 * when the address has none.
 * @param {string} href   an address already checked by lib/safeUrl
 * @returns {string | null}
 */
export function docFileName(href) {
  let last = '';
  try {
    last = new URL(href).pathname.split('/').filter(Boolean).pop() || '';
  } catch {
    return null;
  }
  if (!last) return null;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

// ── Businesses ───────────────────────────────────────────────────────────────

/** @param {any} b @param {boolean} [hiddenForAll]   the list said the owners' contacts are left out */
function readBusinessRow(b, hiddenForAll = false) {
  if (!isObj(b) || !str(b.id) || !str(b.bizId)) return null;
  return {
    // The server lists businesses to every admin role and leaves the owner's
    // account out for one without users.view, saying so with contactsHidden
    // (on the list, the row or the owner).
    contactsHidden: hiddenForAll || b.contactsHidden === true || (isObj(b.owner) && b.owner.contactsHidden === true),
    id: b.id,
    bizId: b.bizId,
    businessName: str(b.businessName) || b.bizId,
    category: str(b.category),
    logoUrl: str(b.logoUrl),
    kybStatus: str(b.kybStatus),
    // One of Azaman's own, for trying the app; null from a server without the mark.
    isTesting: bool(b.isTesting),
    isVerified: bool(b.isVerified),
    isSuspended: b.isSuspended === true,
    suspendReason: str(b.suspendReason),
    totalEscrows: int(b.totalEscrows),
    completedEscrows: int(b.completedEscrows),
    totalVolumeUsdc: num(b.totalVolume),
    createdAt: str(b.createdAt),
    owner: readOwner(b.owner),
  };
}

/**
 * GET /api/admin/businesses?page=&limit=&q=&kybStatus=&suspended=  (businessAdminController.getBusinesses)
 * → { success, businesses: [{ id, bizId, businessName, kybStatus, isVerified, isSuspended,
 *     suspendReason, totalEscrows, completedEscrows, totalVolume, createdAt, owner }],
 *     total, page, pagination: { page, limit, total, totalPages } }
 * totalVolume is escrow volume in USDC (services/escrowService.js increments it by amountUsdc).
 */
export function readBusinessesPage(body) {
  if (!isObj(body)) return null;
  const hidden = body.contactsHidden === true;
  const rows = each(body.businesses, (b) => readBusinessRow(b, hidden));
  const total = int(body.total ?? body.pagination?.total);
  if (rows == null || total == null) return null;
  const p = isObj(body.pagination) ? body.pagination : {};
  return { rows, total, page: int(p.page ?? body.page) ?? 1, totalPages: Math.max(1, int(p.totalPages) ?? 1) };
}

/** @param {any} b */
const testingBusiness = (b) => (isObj(b) && str(b.id) && str(b.bizId) ? { id: b.id, bizId: b.bizId, businessName: str(b.businessName) || b.bizId } : null);

/**
 * GET /api/admin/testing-businesses  (services/testingBusinessStarter listVerticals)
 * → { success, verticals: [{ vertical, category, suggestedName, available, business, takenDown }] }
 * `business` is the one the vertical has; `takenDown` the newest one suspended.
 */
export function readTestingVerticals(body) {
  if (!isObj(body)) return null;
  return each(body.verticals, (v) => (isObj(v) && str(v.vertical) && str(v.suggestedName) ? {
    vertical: v.vertical, suggestedName: v.suggestedName, available: v.available === true,
    business: testingBusiness(v.business), takenDown: testingBusiness(v.takenDown),
  } : null));
}

/** POST /api/admin/testing-businesses → { success, business, starter: { made, missing } } */
export function readTestingCreated(body) {
  if (!isObj(body) || !isObj(body.starter) || body.business?.isTesting !== true) return null;
  const words = (list) => each(list, str);
  const made = words(body.starter.made);
  const missing = words(body.starter.missing);
  return made && missing && testingBusiness(body.business) ? { business: testingBusiness(body.business), made, missing } : null;
}

/** What stands where a business owner's contacts would be, for an admin without users.view. */
export const CONTACTS_HIDDEN = 'Shown to admins with users.view';

/**
 * A business owner's contacts as a page shows them. Hidden when the server
 * says it left them out (contactsHidden), or when it sent none to an admin
 * known not to hold users.view: never shown as "none" then, since the owner
 * has them and this admin is not shown them.
 * @param {{ contactsHidden?: boolean, owner?: { username: string | null, email: string | null } | null } | null} row
 * @param {boolean} mayViewUsers   the admin may hold users.view (true while not known)
 * @returns {{ hidden: boolean, username: string | null, email: string | null }}   hidden: both null
 */
export function ownerContacts(row, mayViewUsers) {
  const username = row?.owner?.username ?? null;
  const email = row?.owner?.email ?? null;
  if (row?.contactsHidden || (!mayViewUsers && !username && !email)) return { hidden: true, username: null, email: null };
  return { hidden: false, username, email };
}

/** The `total` of a filtered list asked with limit=1: how many match. */
export function readBusinessCount(body) {
  if (!isObj(body) || !Array.isArray(body.businesses)) return null;
  return int(body.total ?? body.pagination?.total);
}

/**
 * The one row with exactly this BIZ id from GET /api/admin/businesses?q=<bizId>
 * (q is a contains match). { row: null } when the list was read and it is not
 * there; null when the list could not be read.
 */
export function findBusinessRow(body, bizId) {
  const page = readBusinessesPage(body);
  if (!page) return null;
  return { row: page.rows.find((r) => r.bizId === bizId) || null };
}

/**
 * GET /api/admin/marketplace-businesses/:id  (routes/adminRoutes.js; :id is the uuid)
 * → { success, business: BusinessProfile + user{id,username,email,role} + locations[]
 *     + products[≤10] + penaltyPolicy + _count{ followers, adPosts, dineInTabs,
 *     reservations, transitTrips, showcase, reviews } }
 */
export function readBusinessProfile(body) {
  const b = isObj(body) ? body.business : null;
  if (!isObj(b) || !str(b.id) || !str(b.bizId)) return null;
  const c = isObj(b._count) ? b._count : {};
  const locations = b.locations == null ? [] : each(b.locations, (l) => (isObj(l) && str(l.id) ? {
    id: l.id, label: str(l.label), address: str(l.address), city: str(l.city), region: str(l.region),
    isPrimary: l.isPrimary === true, isActive: l.isActive !== false,
  } : null));
  const products = b.products == null ? [] : each(b.products, (p) => (isObj(p) && str(p.id) ? {
    id: p.id, name: str(p.name) || 'Unnamed', priceUsdc: num(p.priceUsdc), isActive: p.isActive !== false,
    totalOrders: int(p.totalOrders),
  } : null));
  if (locations == null || products == null) return null;
  return {
    id: b.id,
    bizId: b.bizId,
    businessName: str(b.businessName) || b.bizId,
    category: str(b.category),
    subcategory: str(b.subcategory),
    description: str(b.description),
    website: str(b.website),
    logoUrl: str(b.logoUrl),
    coverPhotoUrl: str(b.coverPhotoUrl),
    country: str(b.country),
    address: str(b.address),
    phoneNumber: str(b.phoneNumber),
    contactEmail: str(b.contactEmail),
    kybStatus: str(b.kybStatus),
    isVerified: bool(b.isVerified),
    verifiedAt: str(b.verifiedAt),
    isSuspended: b.isSuspended === true,
    suspendReason: str(b.suspendReason),
    isPausedByOwner: b.isPausedByOwner === true,
    storefrontDisabled: b.storefrontDisabled === true,
    isPubliclyDiscoverable: bool(b.isPubliclyDiscoverable),
    isFeatured: bool(b.isFeatured),
    featuredUntil: str(b.featuredUntil),
    totalEscrows: int(b.totalEscrows),
    completedEscrows: int(b.completedEscrows),
    totalVolumeUsdc: num(b.totalVolume),
    averageRating: num(b.averageRating),
    reviewCount: int(b.reviewCount),
    createdAt: str(b.createdAt),
    owner: readOwner(b.user),
    locations,
    products,
    counts: {
      followers: int(c.followers), adPosts: int(c.adPosts), reservations: int(c.reservations),
      dineInTabs: int(c.dineInTabs), transitTrips: int(c.transitTrips), showcase: int(c.showcase), reviews: int(c.reviews),
    },
  };
}

export const CATEGORY_LABELS = {
  FREELANCE_SERVICES: 'Freelance services', RETAIL: 'Retail', FOOD_BEVERAGE: 'Food & beverage',
  TECHNOLOGY: 'Technology', REAL_ESTATE: 'Real estate', EDUCATION: 'Education',
  HEALTH_WELLNESS: 'Health & wellness', ENTERTAINMENT: 'Entertainment', LOGISTICS: 'Logistics',
  FINANCIAL_SERVICES: 'Financial services', OTHER: 'Other', HOSPITALITY: 'Hospitality',
};

/** A list an operations tab asked for, under `key`; null when it is not there. */
export function readOpsList(body, key) {
  if (Array.isArray(body)) return body;
  if (!isObj(body)) return null;
  if (Array.isArray(body[key])) return body[key];
  if (isObj(body.data) && Array.isArray(body.data[key])) return body.data[key];
  return null;
}

// ── Storefronts ──────────────────────────────────────────────────────────────

/**
 * GET /api/admin/storefront?page=&limit=  (routes/adminStorefrontRoutes.js)
 * → { success, data: { storefronts: [BusinessStorefrontLayout (PUBLISHED) +
 *       businessProfile{id,businessName,category,logoUrl,storefrontDisabled} + theme{id,name,key}],
 *     pagination: { page, limit, total, pages }, analytics: [{ eventType, _count }] } }
 * analytics counts every storefront event ever recorded, across all businesses.
 */
export function readStorefrontsPage(body) {
  const data = isObj(body) ? body.data : null;
  if (!isObj(data) || !isObj(data.pagination)) return null;
  const rows = each(data.storefronts, (s) => {
    if (!isObj(s) || !str(s.id) || !isObj(s.businessProfile) || !str(s.businessProfile.id)) return null;
    const bp = s.businessProfile;
    return {
      id: s.id,
      businessProfileId: bp.id,
      businessName: str(bp.businessName) || 'Unnamed business',
      category: str(bp.category),
      logoUrl: str(bp.logoUrl),
      disabled: bp.storefrontDisabled === true,
      theme: isObj(s.theme) ? str(s.theme.name) : null,
      publishedAt: str(s.publishedAt),
    };
  });
  const total = int(data.pagination.total);
  if (rows == null || total == null) return null;
  const analytics = Array.isArray(data.analytics)
    ? each(data.analytics, (a) => {
      if (!isObj(a) || !str(a.eventType)) return null;
      const n = isObj(a._count) ? int(a._count._all) : int(a._count);
      return n == null ? null : { eventType: a.eventType, count: n };
    })
    : null;
  return { rows, total, pages: Math.max(1, int(data.pagination.pages) ?? 1), analytics };
}

/**
 * GET /api/admin/storefront/:businessProfileId/media
 * → { success, data: { businessName, media: [{ url, widgetType, tileId, source }], publishedAt } }
 */
export function readStorefrontMedia(body) {
  const data = isObj(body) ? body.data : null;
  if (!isObj(data)) return null;
  const media = each(data.media, (m) => (isObj(m) && str(m.url) ? {
    url: m.url, widgetType: str(m.widgetType), source: str(m.source),
    isVideo: /\.(mp4|mov|avi|webm)(\?|$)/i.test(m.url),
  } : null));
  if (media == null) return null;
  return { businessName: str(data.businessName), media, publishedAt: str(data.publishedAt) };
}

/**
 * GET /api/storefront/me/history?limit=20 with x-admin-business-id  (routes/storefrontRoutes.js)
 * → { success, data: [BusinessStorefrontLayoutVersion { id, businessProfileId, version, themeId,
 *     layoutJson, publishedAt, publishedBy, createdAt }] }  newest first.
 */
export function readStorefrontHistory(body) {
  if (!isObj(body)) return null;
  return each(body.data, (v) => (isObj(v) && str(v.id) && int(v.version) != null ? {
    id: v.id, version: int(v.version), publishedAt: str(v.publishedAt), createdAt: str(v.createdAt),
  } : null));
}

// ── Dates ────────────────────────────────────────────────────────────────────

/** 3 Mar 2026, or null. */
export function day(iso) {
  if (typeof iso !== 'string') return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** 3 Mar, 14:05, or null. */
export function moment(iso) {
  if (typeof iso !== 'string') return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
