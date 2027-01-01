import { connectAdminSocket, updateAdminSocketToken, disconnectAdminSocket } from './adminSocket';
import { API_BASE_URL as BASE_URL } from './apiBase';
import { askForProof, forgetProof, proofNow } from './adminProof';

/**
 * Central API layer for the Admin Dashboard.
 *
 * Access JWTs live only in memory. The refresh credential is kept by the
 * backend in the `azm_admin_refresh` HttpOnly cookie and is never exposed to
 * JavaScript storage. Every authenticated request and the Admin Socket.IO
 * handshake therefore use the same current access-token generation.
 */

const REQUEST_TIMEOUT_MS = 30_000;
let accessToken = null;
let nextReadRenewal = Infinity;
let refreshPromise = null;
// A login starts a different session. Token rotation stays in the same one.
let signedOut = false;
let session = 0;
let rotation = 0;

// These reads feed the live System view and queue badges. Only retain a
// deadline within the current signed-in session. A 429 on a PIN, an address
// disclosure or a write must never suppress a separate operation.
let resumeMonitoringAt = 0;
const monitoringPaths = new Set([
  '/api/admin/system-health',
  '/api/admin/system-health/overview',
  '/api/admin/system-health/attention',
  '/api/admin/system-health/requests',
  '/api/admin/system-health/operations',
  '/api/admin/escrow-disputes',
  '/api/admin/withdrawals/pending',
  '/api/admin/payouts/needs-review',
]);

/** @param {Response} response */
function pauseMonitoring(response) {
  const header = response.headers?.get('retry-after') ?? response.headers?.get('ratelimit-reset');
  const seconds = header && /^\d+$/.test(header) ? Number(header) : 30;
  resumeMonitoringAt = Math.max(resumeMonitoringAt, Date.now() + Math.max(1, Math.min(seconds, 120)) * 1000);
}

function endExpiredSession() {
  clearAccessToken();
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    window.location.assign('/login');
  }
  throw new Error('Session expired. Please log in again.');
}

function requireSession(start) {
  if (start !== session) throw new Error('The signed-in account changed. Please try again.');
}

// This is only a scheduling hint. Only the server accepts credentials.
// If the phone clock is ahead or this is an opaque credential, retain
// the usual 401 path rather than rotating on every dashboard read.
function readRenewalTime(token) {
  try {
    if (typeof token !== 'string') return Infinity;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1] || parts[1].length > 8192) return Infinity;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    const expires = payload.exp;
    if (!Number.isSafeInteger(expires)) return Infinity;
    const when = expires * 1000;
    return Number.isSafeInteger(when) && when > Date.now() ? when : Infinity;
  } catch {
    return Infinity;
  }
}

function rotateToken(token) {
  rotation += 1;
  accessToken = token || null;
  nextReadRenewal = readRenewalTime(accessToken);
  if (accessToken) updateAdminSocketToken(accessToken);
}

export function setAccessToken(token) {
  signedOut = false;
  session += 1;
  resumeMonitoringAt = 0;
  refreshPromise = null;
  forgetProof();
  if (accessToken) disconnectAdminSocket();
  rotateToken(token);
}

export function getAccessToken() { return accessToken; }

export function clearAccessToken() {
  session += 1;
  resumeMonitoringAt = 0;
  refreshPromise = null;
  accessToken = null;
  nextReadRenewal = Infinity;
  forgetProof();
  disconnectAdminSocket();
}

async function fetchWithTimeout(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${BASE_URL}${path}`, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshSession() {
  if (signedOut) throw new Error("You signed out. Please sign in again.");
  if (!refreshPromise) {
    const start = session;
    refreshPromise = fetchWithTimeout('/api/auth/admin-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        requireSession(start);
        if (!res.ok || !data.accessToken) {
          throw Object.assign(new Error(data.message || 'Session refresh failed'), { statusCode: res.status });
        }
        rotateToken(data.accessToken);
        return data;
      })
      .finally(() => { if (start === session) refreshPromise = null; });
  }
  return refreshPromise;
}

export async function restoreAdminSession() {
  return refreshSession();
}

export async function logoutAdminSession() {
  signedOut = true;
  clearAccessToken();
  await fetchWithTimeout('/api/auth/admin-session/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
  });
}

/**
 * A failed API request.
 *
 * `statusCode` is the HTTP status. `code` is the backend's typed refusal code
 * (e.g. MONEY_SETTING_OUT_OF_BOUNDS) when one was sent — the money-settings
 * contract requires callers to branch on the code, never on the message text.
 *
 * @typedef {Error & {
 *   statusCode?: number,
 *   code?: string,
 *   detail?: unknown,
 *   violations?: unknown,
 *   tier?: unknown,
 *   stakedBalance?: unknown,
 *   requiredPermissions?: string[],
 *   data?: unknown,
 *   teamHasLeader?: boolean
 * }} ApiRequestError
 */

// The backend's second-factor refusals (middleware/require2FA.js). Their
// bodies are pinned for the apps, so they are recognised here as they are.
const FACTOR_CODES = new Set(['2FA_REQUIRED', 'PASSWORD_REQUIRED']);
const FACTOR_MESSAGES = new Set(['Invalid 2FA token.', 'Invalid password.']);

// middleware/validate.js refuses with { success:false, errors:{ field:[msg] } }
// and no message: say the first field's first complaint, not "Request failed".
function firstFieldError(errors) {
  if (!errors || typeof errors !== 'object' || Array.isArray(errors)) return null;
  const [field, list] = Object.entries(errors)[0] || [];
  const msg = Array.isArray(list) ? list[0] : list;
  return field && typeof msg === 'string' ? `${field}: ${msg}` : null;
}

/**
 * @param {string} path
 * @param {RequestInit & { factorBearing?: boolean }} [options]
 *   factorBearing: the body carries a second factor (totpToken / password).
 *   Such a request is never resent: a 401 is either the factor refused
 *   (code FACTOR_REJECTED, 2FA_REQUIRED or PASSWORD_REQUIRED) or an expired
 *   session, which is renewed WITHOUT resending the factor (code
 *   SESSION_RENEWED, or SESSION_EXPIRED if renewal failed). Nothing is
 *   redirected, so the page keeps the admin's work.
 */
async function request(path, options = {}) {
  const { factorBearing = false, ...fetchOptions } = options;
  const isLoginCall = path === '/api/auth/admin-session/login';
  const isSessionCall = path.startsWith('/api/auth/admin-session');

  const monitoring = (fetchOptions.method || 'GET') === 'GET' && monitoringPaths.has(path.split('?')[0]);
  async function send(token) {
    if (monitoring && Date.now() < resumeMonitoringAt) {
      throw Object.assign(new Error('The server asked for a pause. Try again shortly.'), { statusCode: 429 });
    }
    // Caller headers remain available for non-security concerns. Authentication
    // is computed last so stale caller input can never replace the live session.
    const headers = new Headers(fetchOptions.headers || {});
    headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    else headers.delete('Authorization');
    // "It is really me", for a quarter of an hour after it was answered.
    const proof = proofNow();
    if (proof) headers.set('X-Admin-Proof', proof);

    return fetchWithTimeout(path, {
      ...fetchOptions,
      credentials: 'include',
      headers,
    });
  }

  const start = session;
  // A desk can wake with several panels due together. Join the same
  // renewal before sending any of their reads. No timer runs while idle.
  const ordinaryRead = !isSessionCall && !factorBearing && (fetchOptions.method || 'GET') === 'GET';
  const renewing = ordinaryRead && accessToken && (refreshPromise || Date.now() >= nextReadRenewal)
    && !(monitoring && Date.now() < resumeMonitoringAt);
  if (renewing) {
    try {
      await refreshSession();
    } catch (error) {
      requireSession(start);
      if ([401, 403].includes(error.statusCode)) endExpiredSession();
      throw error;
    }
    requireSession(start);
  }
  let sentAt = rotation;
  let res = await send(accessToken);
  requireSession(start);

  if (res.status === 401 && !isLoginCall && !isSessionCall && !factorBearing && !renewing) {
    // A slower 401 can arrive after a sibling request already finished
    // renewing this session. Reuse that token without rotating the cookie again.
    if (sentAt === rotation) {
      try {
        await refreshSession();
      } catch (error) {
        requireSession(start);
        if (![401, 403].includes(error.statusCode)) throw error;
      }
    }
    requireSession(start);
    if (sentAt !== rotation) {
      sentAt = rotation;
      res = await send(accessToken);
    }
  }

  let data = await res.json().catch(() => ({ message: res.statusText }));
  requireSession(start);
  // A grave act: the server did nothing yet and wants to know it is really this
  // person. The box asks, and the same request goes once more.
  if (res.status === 403 && data.code === 'ADMIN_PROOF_REQUIRED') {
    forgetProof();
    if (!await askForProof(Array.isArray(data.ways) ? data.ways : [])) {
      /** @type {ApiRequestError} */
      const error = new Error('You did not confirm it is you. Nothing was changed.');
      error.statusCode = 403;
      error.code = 'ADMIN_PROOF_REQUIRED';
      throw error;
    }
    requireSession(start);
    sentAt = rotation;
    res = await send(accessToken);
    data = await res.json().catch(() => ({ message: res.statusText }));
  }
  requireSession(start);
  if (!res.ok) {
    if (monitoring && res.status === 429) pauseMonitoring(res);
    if (res.status === 401 && factorBearing) {
      /** @type {ApiRequestError} */
      const error = new Error(data.message || 'Not authorised.');
      error.statusCode = 401;
      if (FACTOR_CODES.has(data.code) || FACTOR_MESSAGES.has(data.message)) {
        error.code = data.code || 'FACTOR_REJECTED';
        throw error;
      }
      try {
        if (sentAt === rotation) await refreshSession();
        requireSession(start);
        error.code = 'SESSION_RENEWED';
      } catch (problem) {
        requireSession(start);
        if (![401, 403].includes(problem.statusCode)) throw problem;
        clearAccessToken();
        error.code = 'SESSION_EXPIRED';
      }
      throw error;
    }
    if (res.status === 401 && !isLoginCall && !isSessionCall && sentAt === rotation) {
      endExpiredSession();
    }
    /** @type {ApiRequestError} */
    const error = new Error(data.message || data.error || firstFieldError(data.errors) || 'Request failed');
    error.statusCode = res.status;
    // A permission refusal (middleware/requireEffectivePermission) names the
    // permissions it wanted, so a page can say which and stop offering it.
    if (Array.isArray(data.requiredPermissions)) error.requiredPermissions = data.requiredPermissions;
    // Typed refusal codes (e.g. MONEY_SETTING_*): the backend's contract says
    // callers must branch on the code, never parse the prose. Carry it through.
    if (typeof data.code === 'string' && data.code) error.code = data.code;
    if (data.detail !== undefined) error.detail = data.detail;
    // A refusal's own evidence (e.g. resolve-review's 409 { data: { blockers } })
    // reaches the page as the server sent it.
    if (data.data !== undefined) error.data = data.data;
    if (typeof data.teamHasLeader === 'boolean') error.teamHasLeader = data.teamHasLeader;
    if (res.status === 402) {
      error.violations = data.violations;
      error.tier = data.tier;
      error.stakedBalance = data.stakedBalance;
    }
    throw error;
  }
  return data;
}

// The one authenticated request, for request modules outside this file
// (controlPlaneApi.js) so none of them reads a token of its own.
export { request as apiRequest };

// ── Auth ──────────────────────────────────────────────────────────────────────
const opened = (data) => {
  if (data.accessToken) {
    setAccessToken(data.accessToken);
    // The realtime feed is the admins'. A support person's session has none.
    if (data.user?.access !== 'support') connectAdminSocket(data.accessToken);
  }
  return data;
};

const SESSION_ENDED = new Set(['TOKEN_EXPIRED', 'TOKEN_STALE']);

export const auth = {
  // `totpToken` goes with it when the server answers SSO_TOTP_REQUIRED.
  login: async (email, password, totpToken) => opened(await request('/api/auth/admin-session/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, totpToken }),
  })),
  // Google or Apple, for accounts that already are admins: { provider, idToken,
  // password?, totpToken? }. The last two when the server asks for them.
  loginWithProvider: async (proof) => opened(await request('/api/auth/admin-session/sso', {
    method: 'POST',
    body: JSON.stringify(proof),
  })),
  // "Is it really you?" { totpToken } | { password } | { ssoProvider, ssoIdToken }
  // → { proof, until }. A session that ended while the box was open is renewed
  // first; the answer itself was not read then, so it is still good.
  prove: async (answer) => {
    const start = session;
    const sentAt = rotation;
    const ask = () => request('/api/auth/admin-session/proof', { method: 'POST', body: JSON.stringify(answer) });
    try {
      return await ask();
    } catch (error) {
      if (!SESSION_ENDED.has(error.code)) throw error;
      requireSession(start);
      if (sentAt === rotation) await refreshSession();
      requireSession(start);
      return ask();
    }
  },
  restore: refreshSession,
  logout: logoutAdminSession,
};

// A new password without signing in. The answer to `ask` is the same whether or
// not there is an account, so the page repeats it and claims nothing more.
const RESET = '/api/auth/password-reset';
export const passwordReset = {
  /** What the server can send now. One without the route can send neither. */
  options: async () => {
    try {
      const answer = await request(`${RESET}/options?place=admin`);
      return { email: answer.email === true, text: answer.text === true };
    } catch (error) {
      if (error.statusCode === 404) return { email: false, text: false };
      throw error;
    }
  },
  ask: (body) => request(RESET, { method: 'POST', body: JSON.stringify({ ...body, place: 'admin' }) }),
  confirm: (body) => request(`${RESET}/confirm`, { method: 'POST', body: JSON.stringify(body) }),
};

// ── Admin Stats & Health ──────────────────────────────────────────────────────

/**
 * The public readiness probe no longer identifies which dependency failed.
 * Keep the database detail only when an older server actually reports it.
 * @returns {Promise<{ answered: boolean, database: boolean | null, ready?: boolean }>}
 */
async function readiness() {
  try {
    const body = await (await fetchWithTimeout('/readyz', { cache: 'no-store' })).json();
    const check = body?.checks?.database;
    const database = check === 'connected' ? true : check === 'unavailable' ? false : null;
    if (body?.status === 'ready' || body?.status === 'not_ready') {
      return { answered: true, ready: body.status === 'ready', database };
    }
    return { answered: typeof check === 'string', database };
  } catch (_) {
    return { answered: false, database: null };
  }
}

export const admin = {
  // The caller's effective admin role and its permission list, resolved by the
  // server from the role assignment (never from the token): { role, permissions }.
  myPermissions: () => request('/api/admin/me/permissions'),
  stats: () => request('/api/admin/stats'),
  systemHealth: () => request('/api/admin/system-health'),
  serviceTraces: () => request('/api/admin/system-health/traces'),
  smsDispatches: () => request('/api/admin/system-health/sms'),
  smsReport: (body) => request('/api/admin/system-health/sms/check', {
    method: 'POST', body: JSON.stringify(body),
  }),
  serviceOperations: () => request('/api/admin/system-health/operations'),
  // The System page: the whole system in one answer (reports.view), and the
  // work waiting in each queue (every admin; each count needs its own right).
  systemOverview: () => request('/api/admin/system-health/overview'),
  systemAttention: () => request('/api/admin/system-health/attention'),
  recentRequests: () => request('/api/admin/system-health/requests', { cache: 'no-store' }),
  requestAddress: (id) => request(`/api/admin/system-health/requests/${encodeURIComponent(id)}/address`, { cache: 'no-store' }),
  readiness,
  profitBreakdown: (period = '30d') => request(`/api/admin/profit-breakdown?period=${encodeURIComponent(period)}`),
  dineInOverview: () => request('/api/admin/dine-in/overview'),
  // People who joined, businesses that joined and orders, day by day.
  platformDays: (days) => request(`/api/admin/platform-days?days=${encodeURIComponent(days)}`),
};

// ── Global Settings (Financial Parameters) ───────────────────────────────────
export const settings = {
  get: () => request('/api/admin/settings'),
  update: (data) => request('/api/admin/settings', { method: 'PUT', body: JSON.stringify(data) }),
};

// ── Money Settings (directive 1-E) ───────────────────────────────────────────
export const moneySettings = {
  get: () => request('/api/admin/money-settings'),
  // body: { value, note, effectiveFrom?, totpToken? | password? }. A write
  // carrying a second factor is never resent (see request()).
  update: (key, body) => request(`/api/admin/money-settings/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
    factorBearing: Boolean(body && (body.totpToken || body.password)),
  }),
  history: (key) => request(`/api/admin/money-settings/${encodeURIComponent(key)}/history`),
};

// ── Fee Lab (every charge point; publish changes the live app) ───────────────
export const feeLab = {
  get: (period = '30d') => request(`/api/admin/fee-lab?period=${encodeURIComponent(period)}`),
  history: () => request('/api/admin/fee-lab/history'),
  /** body: { changes: [{key, from, to}], reason, totpToken? | password? } */
  publish: (body) => request('/api/admin/fee-lab/publish', { method: 'POST', body: JSON.stringify(body), factorBearing: true }),
};

// ── Fee Profiles ──────────────────────────────────────────────────────────────
export const feeProfiles = {
  // The server lists active profiles only, unless asked for the inactive too.
  list: (includeInactive = false) => request(`/api/admin/fee-profiles${includeInactive ? '?includeInactive=true' : ''}`),
  create: (data) => request('/api/admin/fee-profiles', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) => request(`/api/admin/fee-profiles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id) => request(`/api/admin/fee-profiles/${id}`, { method: 'DELETE' }),
  resolve: (context) => request(`/api/admin/fee-profiles/resolve?${new URLSearchParams(context)}`),
};

// ── Trades ────────────────────────────────────────────────────────────────────
export const trades = {
  live: (page = 1) => request(`/api/admin/trades/live?page=${page}`),
  disputes: (page = 1) => request(`/api/admin/disputes?page=${page}`),
  forceRelease: (tradeId, reason) => request('/api/admin/disputes/force-release', { method: 'POST', body: JSON.stringify({ tradeId, adminNotes: reason }) }),
  forceCancel: (tradeId, reason) => request('/api/admin/disputes/force-cancel', { method: 'POST', body: JSON.stringify({ tradeId, adminNotes: reason }) }),
  resolve: (tradeId, ruling, reason, buyerPercent, override) => request(`/api/admin/disputes/${tradeId}/resolve`, { method: 'POST', body: JSON.stringify({ ruling, reason, buyerPercent, ...(override ? { override: true } : {}) }) }),
  resolutions: () => request('/api/admin/disputes/resolutions'),
  injectMessage: (tradeId, message) => request('/api/admin/chat/inject', { method: 'POST', body: JSON.stringify({ tradeId, message }) }),
};

// ── Users ─────────────────────────────────────────────────────────────────────
export const users = {
  /** @param {number} [page] @param {string} [search] @param {Record<string, string>} [only]  role, kycStatus, banStatus; an empty one is any */
  list: (page = 1, search = '', only = {}) => {
    const said = Object.entries(only).filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
    return request(`/api/admin/users?page=${page}&search=${encodeURIComponent(search)}${said}`);
  },
  // The server takes { action: 'BAN_24H'|'BAN_1W'|'BAN_INDEF'|'UNBAN', reason? }
  // (services/validation/financialSchemas.js banUserSchema).
  ban: (id, action, reason) => request(`/api/admin/users/${id}/ban`, { method: 'POST', body: JSON.stringify({ action, ...(reason ? { reason } : {}) }) }),
  changeRole: (id, role, reason) => request(`/api/admin/users/${id}/role`, { method: 'POST', body: JSON.stringify({ role, ...(reason ? { reason } : {}) }) }),
  setRiskTier: (id, tier) => request(`/api/admin/users/${id}/risk-tier`, { method: 'POST', body: JSON.stringify({ tier }) }),
  detail: (id) => request(`/api/admin/users/${id}/detail`),
  // What was done with the account, newest first; `before` is the last entry of the page above.
  /** @param {number} id @param {{ before?: string, only?: string }} [asked] */
  activity: (id, { before, only } = {}) => request(`/api/admin/users/${id}/activity${opsQuery({ before, only })}`),
  // The route runs under the idempotency authority and refuses a request
  // without an Idempotency-Key (IDEMPOTENCY_KEY_REQUIRED). Send one key per
  // credit the admin means; a retry of that same credit sends the same key.
  credit: (id, amount, { reason = 'Admin credit via portal', idempotencyKey = '' } = {}) => request(`/api/admin/users/${id}/credit`, {
    method: 'POST',
    body: JSON.stringify({ amount, reason }),
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  }),
};

// ── KYC ───────────────────────────────────────────────────────────────────────
export const kyc = {
  pending: () => request('/api/admin/kyc/pending'),
  // The server reads { userId } (approveKycSchema / rejectKycSchema); { id } is refused.
  approve: (id) => request('/api/admin/kyc/approve', { method: 'POST', body: JSON.stringify({ userId: id }) }),
  reject: (id, reason) => request('/api/admin/kyc/reject', { method: 'POST', body: JSON.stringify({ userId: id, ...(reason ? { reason } : {}) }) }),
};

// ── Withdrawals ───────────────────────────────────────────────────────────────
export const withdrawals = {
  // Backend paginates the pending queue (default limit 100) with a cursor
  // envelope: { nextCursor, hasMore }. Pass the last row id to fetch the
  // next page.
  pending: (cursor) => request(`/api/admin/withdrawals/pending${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  approve: (id) => request(`/api/admin/withdrawals/${id}/approve`, { method: 'POST' }),
  reject: (id, reason) => request(`/api/admin/withdrawals/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  needsReview: () => request('/api/admin/payouts/needs-review'),
  // POST /api/admin/withdrawals/:id/resolve-review (withdrawals.approve):
  // { action: RESUME | REJECT | ESCALATE, reason: 3-500 chars }.
  resolveReview: (id, action, reason) => request(`/api/admin/withdrawals/${id}/resolve-review`, {
    method: 'POST', body: JSON.stringify({ action, reason }),
  }),
};

// ── Payout Settings ───────────────────────────────────────────────────────────
export const payouts = {
  getSettings: () => request('/api/admin/payouts/settings'),
  updateSettings: (data) => request('/api/admin/payouts/settings', { method: 'PUT', body: JSON.stringify(data) }),
  batchProcess: () => request('/api/admin/payouts/batch-process', { method: 'POST' }),
};

// ── Vendors ───────────────────────────────────────────────────────────────────
export const vendors = {
  applications: (status = 'PENDING') => request(`/api/vendor/applications?status=${status}`),
  // The server reads { decision: 'APPROVED'|'REJECTED', reason? } (vendorApplicationController.reviewApplication).
  review: (id, decision, reason) => request(`/api/vendor/applications/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }) }),
};

// ── Trade Accounts ────────────────────────────────────────────────────────────
export const tradeAccounts = {
  pending: () => request('/api/admin/trade-accounts/pending'),
  approve: (id) => request(`/api/admin/trade-accounts/${id}/approve`, { method: 'POST' }),
  reject: (id, reason) => request(`/api/admin/trade-accounts/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

// ── War Room ──────────────────────────────────────────────────────────────────
export const warRoom = {
  // The server requires an Idempotency-Key (one per purchase, reused on a retry
  // of the same purchase) and refuses the request without one.
  corporatePurchase: (data, idempotencyKey) => request('/api/war-room/corporate-purchase', {
    method: 'POST',
    body: JSON.stringify(data),
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  }),
  liquidateProfits: (data) => request('/api/war-room/liquidate-profits', { method: 'POST', body: JSON.stringify(data) }),
  coldStorage: (data) => request('/api/war-room/cold-storage', { method: 'POST', body: JSON.stringify(data) }),
};

// ── Susu Incidents ────────────────────────────────────────────────────────────
export const susuIncidents = {
  alerts: (acknowledged) => {
    const qs = acknowledged === undefined ? '' : `?acknowledged=${acknowledged}`;
    return request(`/api/admin/war-room/alerts${qs}`);
  },
  acknowledge: (id) => request(`/api/admin/war-room/alerts/${id}/acknowledge`, { method: 'POST' }),
  // One page, newest first; the next page starts after the last alert's id.
  page: (/** @type {{ acknowledged?: boolean, take?: number, cursor?: string }} */ { acknowledged, take = 50, cursor } = {}) => request(`/api/admin/war-room/alerts?${new URLSearchParams({
    take: String(take),
    ...(acknowledged === undefined ? {} : { acknowledged: String(acknowledged) }),
    ...(cursor ? { cursor } : {}),
  })}`),
};

// ── Private Susu Ecosystem ────────────────────────────────────────────────────
export const susuAdmin = {
  list: (status) => request(`/api/admin/susu${status ? `?status=${status}` : ''}`),
  detail: (id) => request(`/api/admin/susu/${id}`),
  member: (userId) => request(`/api/admin/susu/members/${userId}`),
  resolve: (id, action, notes, alertId) => request(`/api/admin/susu/${id}/resolve`, { method: 'POST', body: JSON.stringify({ action, notes, alertId }) }),
  // One page (take ≤ 100), newest first; the next page starts after the last row's id.
  page: (/** @type {{ status?: string, take?: number, cursor?: string }} */ { status, take = 50, cursor } = {}) => request(`/api/admin/susu?${new URLSearchParams({
    take: String(take),
    ...(status ? { status } : {}),
    ...(cursor ? { cursor } : {}),
  })}`),
};

export const proofOfResidency = {
  queue: () => request('/api/admin/proof-of-residency/queue'),
  approve: (userId) => request(`/api/admin/proof-of-residency/${userId}/review`, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) }),
  reject: (userId, reason) => request(`/api/admin/proof-of-residency/${userId}/review`, { method: 'POST', body: JSON.stringify({ decision: 'reject', reason }) }),
};

// Identity and business papers. Each call is an opening: the server writes down
// who asked, and the address it answers ends after five minutes.
export const papers = {
  link: (of) => request(`/api/papers/link?of=${encodeURIComponent(of)}`),
};

export const versionGate = {
  get: () => request('/api/admin/version-gate'),
  update: (data) => request('/api/admin/version-gate', { method: 'PUT', body: JSON.stringify(data) }),
};

export const auditLog = {
  list: (page = 1, filters = {}) => request(`/api/admin/audit-log?page=${page}&${new URLSearchParams(filters)}`),
  refusedDoors: (hours) => request(`/api/admin/refused-doors${opsQuery({ hours })}`),
};

export const businessKyb = {
  // One page of the queue (the server's largest page is 50); pass the last
  // answer's nextCursor for the next page.
  queue: (status = 'PENDING', cursor = '') => request(`/api/admin/business-kyb?status=${encodeURIComponent(status)}&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  reviewDoc: (documentId, status, reviewNotes) => request(`/api/admin/business-kyb/${documentId}/review`, { method: 'POST', body: JSON.stringify({ status, reviewNotes }) }),
  // A business that sent no papers is verified only with a written reason.
  approve: (bizId, reason) => request(`/api/admin/business-kyb/${bizId}/approve`, { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) }),
  // Also takes back a verification given earlier.
  reject: (bizId, reason) => request(`/api/admin/business-kyb/${bizId}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

export const escrow = {
  // Backend serves this list in offset pages (default limit 20) and returns
  // { page, limit, total, totalPages }. Always send explicit page/limit so
  // the queue never silently clamps to the backend default.
  disputes: (status, page = 1, limit = 20) => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    params.set('page', String(page));
    params.set('limit', String(limit));
    return request(`/api/admin/escrow-disputes?${params.toString()}`);
  },
  resolve: (disputeId, ruling, rulingNotes, payerPct, payeePct) => request(`/api/admin/escrow-disputes/${disputeId}/resolve`, { method: 'POST', body: JSON.stringify({ ruling, rulingNotes, payerPct, payeePct }) }),
  assign: (disputeId, assignedToId) => request(`/api/admin/escrow-disputes/${disputeId}/assign`, { method: 'POST', body: JSON.stringify({ assignedToId }) }),
};

export const businesses = {
  list: (page = 1, search = '', kybStatus = '', category = '') => request(`/api/admin/businesses?page=${page}&q=${encodeURIComponent(search)}${kybStatus ? `&kybStatus=${kybStatus}` : ''}${category ? `&category=${category}` : ''}`),
  detail: (bizId) => request(`/api/business/${bizId}`).catch(() => request(`/api/admin/businesses/${bizId}/detail`)),
  finance: (bizId) => request(`/api/admin/businesses/${bizId}/finance`),
  suspend: (bizId, reason) => request(`/api/admin/businesses/${bizId}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) }),
  unsuspend: (bizId) => request(`/api/admin/businesses/${bizId}/unsuspend`, { method: 'POST' }),
  // body: { featured: true, featuredUntil?: ISO date-time | null } or { featured: false }
  feature: (bizId, body) => request(`/api/admin/businesses/${encodeURIComponent(bizId)}/featured`, { method: 'PUT', body: JSON.stringify(body) }),
  // Azaman's own testing businesses, all behind business.manage.
  testing: () => request('/api/admin/testing-businesses'),
  createTesting: (body) => request('/api/admin/testing-businesses', { method: 'POST', body: JSON.stringify(body) }),
  setTesting: (bizId, testing) => request(`/api/admin/businesses/${encodeURIComponent(bizId)}/testing`, { method: 'PUT', body: JSON.stringify({ testing }) }),
  renameTesting: (bizId, businessName) => request(`/api/admin/businesses/${encodeURIComponent(bizId)}/name`, { method: 'PATCH', body: JSON.stringify({ businessName }) }),
  // The admin list, filtered (q matches the name or the BIZ id); its `total`
  // is the count of every match, so limit=1 answers "how many".
  find: (params = {}) => request(`/api/admin/businesses?${new URLSearchParams(params)}`),
  // GET /api/admin/marketplace-businesses/:id takes the BusinessProfile uuid.
  profile: (id) => request(`/api/admin/marketplace-businesses/${encodeURIComponent(id)}`),
};

export const aiOps = {
  cfoInsights: () => request('/api/admin/ai/cfo-insights'),
  discountCandidates: () => request('/api/admin/ai/discount-candidates'),
  // Runs the CFO worker once (workers/cfoWorker.js analyzeExpenses).
  runCfoAnalysis: () => request('/api/admin/ai/cfo/analyze', { method: 'POST' }),
};

// ── QR Forge (routes/qrRoutes.js, mounted at /api/qr) ─────────────────────────
export const qr = {
  destination: () => request('/api/qr/destination'),
  setDestination: (url, label) => request('/api/qr/destination', { method: 'PATCH', body: JSON.stringify({ url, label }) }),
  analytics: (days = 30) => request(`/api/qr/analytics?days=${days}`),
  campaigns: () => request('/api/qr/campaigns'),
  createCampaign: (data) => request('/api/qr/campaigns', { method: 'POST', body: JSON.stringify(data) }),
  updateCampaign: (id, data) => request(`/api/qr/campaigns/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteCampaign: (id) => request(`/api/qr/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const twoFactor = {
  // The customer security routes have no status endpoint; the admin one
  // reads the same column (isTwoFactorEnabled) and answers { enabled, hasSecret }.
  status: () => request('/api/admin/2fa/status'),
  setup: () => request('/api/security/2fa/setup', { method: 'POST' }),
  // Asks for the first backup codes with it. An older server ignores that.
  verify: (token) => request('/api/security/2fa/verify', { method: 'POST', body: JSON.stringify({ token, withBackupCodes: true }) }),
  disable: (token) => request('/api/security/2fa/disable', { method: 'POST', body: JSON.stringify({ token }) }),
  backupCodes: () => request('/api/security/2fa/backup-codes'),
  makeBackupCodes: (token) => request('/api/security/2fa/backup-codes', { method: 'POST', body: JSON.stringify({ token }) }),
};

export const paymentHealth = { get: () => request('/api/admin/payment-providers/health') };

// Read only: the server lets no one settle, dismiss or release these from here.
export const reconciliation = {
  summary: () => request('/api/admin/reconciliation/exceptions/summary'),
  exceptions: (params) => request(`/api/admin/reconciliation/exceptions${opsQuery(params)}`),
  quarantined: (params) => request(`/api/admin/reconciliation/quarantined${opsQuery(params)}`),
  stuckDeposits: (params) => request(`/api/admin/reconciliation/stuck-deposits${opsQuery(params)}`),
};

// What businesses confirmed as received straight from their customers, and what
// they owe back. Read only: this money never was in Azaman.
export const paidDirect = {
  totals: (params) => request(`/api/admin/outside-payments/totals${opsQuery(params)}`),
  rows: (params) => request(`/api/admin/outside-payments/rows${opsQuery(params)}`),
  refunds: (params) => request(`/api/admin/outside-refunds${opsQuery(params)}`),
  problems: (params) => request(`/api/admin/outside-payments/problems${opsQuery(params)}`),
  history: (kind, id) => request(`/api/admin/outside-payments/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/history`),
};

// Reports of people and content. Each list read is written to the audit log
// (a report can hold a private message), so it is never polled.
export const contentReports = {
  list: (params) => request(`/api/admin/reports${opsQuery(params)}`),
  review: (id, body) => request(`/api/admin/reports/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  open: (id) => request(`/api/admin/reports/${encodeURIComponent(id)}`),
  // body: { action, reason, ban? }. The person reads the reason.
  act: (id, body) => request(`/api/admin/reports/${encodeURIComponent(id)}/act`, { method: 'POST', body: JSON.stringify(body) }),
  putBack: (hideId, reason) => request(`/api/admin/hidden/${encodeURIComponent(hideId)}/put-back`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

// The launch edition the app reads before sign-in, and who asked to be told.
export const launch = {
  get: () => request('/api/early-access/admin/launch-edition'),
  // body: { launchEdition?: boolean, lockedFeatures?: string[], moneyPhase?: 1 | 2 | 3 }
  update: (body) => request('/api/early-access/admin/launch-edition', { method: 'PUT', body: JSON.stringify(body) }),
  waiting: () => request('/api/early-access/admin/summary'),
};

export const accountDeletions = {
  list: (params) => request(`/api/account-deletions/admin/requests${opsQuery(params)}`),
  one: (id) => request(`/api/account-deletions/admin/requests/${encodeURIComponent(id)}`),
  settings: () => request('/api/account-deletions/admin/settings'),
  heldMoney: (params) => request(`/api/account-deletions/admin/inbound-funds${opsQuery(params)}`),
  // Records what a person already did; moves no money. The body carries a second factor.
  settleHeld: (id, body) => request(`/api/account-deletions/admin/inbound-funds/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify(body), factorBearing: true }),
};

export const storefronts = {
  list: (page = 1, limit = 20) => request(`/api/admin/storefront?page=${page}&limit=${limit}`),
  disable: (businessProfileId) => request(`/api/admin/storefront/${businessProfileId}/disable`, { method: 'PATCH' }),
  enable: (businessProfileId) => request(`/api/admin/storefront/${businessProfileId}/enable`, { method: 'PATCH' }),
  revert: (businessProfileId, versionId) => request(`/api/admin/storefront/${businessProfileId}/revert/${versionId}`, { method: 'POST' }),
  getMedia: (businessProfileId) => request(`/api/admin/storefront/${businessProfileId}/media`),
  // There is no admin list of versions; the owner's history route serves an
  // admin acting for the business (middleware/adminBusinessScope.js).
  history: (businessProfileId) => request('/api/storefront/me/history?limit=20', { headers: { 'x-admin-business-id': String(businessProfileId) } }),
};

// ── Operations desk reads (Command Center, War Room, Escrow Disputes,
// Notifications, Audit Log). Each returns the server's own body; the pages
// read it with src/lib/readers/ops.js. `params` become the query string.
const opsQuery = (params = {}) => {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
};
export const opsReads = {
  disputes: (params) => request(`/api/admin/disputes${opsQuery(params)}`),
  liveTrades: (params) => request(`/api/admin/trades/live${opsQuery(params)}`),
  pendingKyc: (params) => request(`/api/admin/kyc/pending${opsQuery(params)}`),
  pendingWithdrawals: (params) => request(`/api/admin/withdrawals/pending${opsQuery(params)}`),
  needsReview: (params) => request(`/api/admin/payouts/needs-review${opsQuery(params)}`),
  escrowDisputes: (params) => request(`/api/admin/escrow-disputes${opsQuery(params)}`),
  businessKyb: (params) => request(`/api/admin/business-kyb${opsQuery(params)}`),
  vendorApplications: (params) => request(`/api/vendor/applications${opsQuery(params)}`),
  disputeResolutions: (params) => request(`/api/admin/disputes/resolutions${opsQuery(params)}`),
  warRoomAlerts: (params) => request(`/api/admin/war-room/alerts${opsQuery(params)}`),
  residencyQueue: () => request('/api/admin/proof-of-residency/queue'),
  settingsAuditLog: (params) => request(`/api/admin/audit-log${opsQuery(params)}`),
  // Both logs as one, found by words, days and person. `page` starts at 0.
  auditSearch: (params) => request(`/api/admin/audit-log/search${opsQuery(params)}`),
  generalAuditLog: (params) => request(`/api/admin/audit-log/general${opsQuery(params)}`),
};

// ── Store rewards, admin side (backend routes/storeRewardsRoutes.js, platform.settings) ──
export const storeRewardsAdmin = {
  limits: () => request('/api/store-rewards/admin/limits'),
  // body: a partial set of limits; the server validates each and answers the limits as saved.
  updateLimits: (body) => request('/api/store-rewards/admin/limits', { method: 'PUT', body: JSON.stringify(body) }),
  draws: (businessProfileId) => request(`/api/store-rewards/admin/draws${businessProfileId ? `?businessProfileId=${encodeURIComponent(businessProfileId)}` : ''}`),
  // body: { businessProfileId, weekKey? }
  runDraw: (body) => request('/api/store-rewards/admin/draws', { method: 'POST', body: JSON.stringify(body) }),
  revokeGrant: (grantId, reason) => request(`/api/store-rewards/admin/grants/${encodeURIComponent(grantId)}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

// ── Holds and time limits (backend routes/adminRoutes.js expiry-windows, platform.settings) ──
export const expiryWindows = {
  list: (businessProfileId) => request(`/api/admin/expiry-windows${businessProfileId ? `?businessProfileId=${encodeURIComponent(businessProfileId)}` : ''}`),
  // body: { minutes, businessProfileId? }; `minutes` is the limit's number, in its own unit.
  update: (key, body) => request(`/api/admin/expiry-windows/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify(body) }),
};

export default {
  auth, admin, settings, feeProfiles, trades, users, kyc, withdrawals,
  payouts, vendors, tradeAccounts, warRoom, susuIncidents, susuAdmin,
  proofOfResidency, papers, versionGate, auditLog, aiOps, twoFactor, passwordReset,
  businessKyb, escrow, businesses, paymentHealth, storefronts, qr, storeRewardsAdmin, expiryWindows,
};
