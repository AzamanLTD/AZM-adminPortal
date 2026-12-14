// A stand-in for the store rewards admin routes, answering as backend PR 491
// does (controllers/storeRewardsController.js, services/storeRewards/limits.js,
// drawService.js, redemptionService.js): the same shapes, the same typed
// refusals, the same validation. Test infrastructure only; it holds state for
// as long as the object lives.

const INT = {
  minThreshold: [2, 1, 1000], maxThreshold: [100, 1, 1000], maxGraceUnits: [1, 0, 10], minValidDays: [1, 1, 365], maxValidDays: [14, 1, 365],
  maxRewardsPerProgram: [10, 1, 100], maxRulesPerProgram: [5, 1, 50], maxGrantsPerCustomerPerWeek: [2, 1, 100], maxRedemptionsPerCustomerPerDay: [2, 1, 100],
  drawEntryCapPerCustomer: [10, 1, 1000], drawCooloffDays: [7, 0, 365], drawMonthlyWinCap: [2, 1, 100], maxDrawWinnersPerWeek: [3, 1, 100], codeTtlMinutes: [10, 1, 120],
};
const CEDI = { maxRewardValueCedi: ['200.00', '1.00', '100000.00'], minOrderCedi: ['1.00', '0.00', '100000.00'], maxDrawWeeklyBudgetCedi: ['300.00', '0.00', '1000000.00'], maxPercentOff: ['30.00', '1.00', '100.00'] };
const BOOL = { killSwitch: false, requireKybVerified: true };

const pesewas = (s) => (typeof s === 'string' && /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null);
const cedi = (p) => (p / 100).toFixed(2);

const reply = (status, body) => ({ status, body });
const refuse = (status, code, message, detail) => reply(status, { success: false, code, message, ...(detail ? { detail } : {}) });

/**
 * @param {{ permissions?: string[], installed?: boolean, draws?: any[], grants?: Record<string, { status: string }>, source?: 'defaults' | 'admin' }} [opts]
 *   permissions: an empty list is a legacy full admin; a list without platform.settings is refused (403).
 *   installed: false answers 503 NOT_INSTALLED (the migration has not been applied).
 */
export function storeRewardsStandIn(opts = {}) {
  const state = {
    limits: { ...Object.fromEntries(Object.entries(INT).map(([k, v]) => [k, v[0]])), ...Object.fromEntries(Object.entries(CEDI).map(([k, v]) => [k, v[0]])), ...BOOL },
    source: opts.source || 'defaults', updatedAt: null, updatedById: null,
    draws: opts.draws || [],
    grants: opts.grants || { 'grant-1': { status: 'AVAILABLE' }, 'grant-2': { status: 'REDEEMED' }, 'grant-3': { status: 'AVAILABLE' } },
    calls: [],
  };
  const me = { id: 7 };
  const present = () => ({ ...state.limits, source: state.source, updatedAt: state.updatedAt, updatedById: state.updatedById });

  function validate(body) {
    const data = {};
    for (const [key, value] of Object.entries(body || {})) {
      if (key in BOOL) {
        if (typeof value !== 'boolean') return refuse(400, 'INVALID_LIMIT', `${key}: must be true or false`, { key });
        data[key] = value;
      } else if (key in INT) {
        const [, min, max] = INT[key];
        if (!Number.isInteger(value) || value < min || value > max) return refuse(400, 'INVALID_LIMIT', `${key}: must be a whole number from ${min} to ${max}`, { key });
        data[key] = value;
      } else if (key in CEDI) {
        const [, min, max] = CEDI[key];
        const p = pesewas(value);
        if (p === null) return refuse(400, 'INVALID_LIMIT', `${key}: must be an exact decimal string such as "20.00"`, { key });
        if (p < pesewas(min) || p > pesewas(max)) return refuse(400, 'INVALID_LIMIT', `${key}: must be from ${min} to ${max}`, { key });
        data[key] = cedi(p);
      } else return refuse(400, 'UNKNOWN_LIMIT', `Unknown limit: ${key}`, { key });
    }
    if (!Object.keys(data).length) return refuse(400, 'INVALID_LIMIT', 'Nothing to change.');
    return { data };
  }

  /** @returns {{ status: number, body: any }} */
  function handle(method, path, body) {
    state.calls.push({ method, path, body });
    const perms = opts.permissions || [];
    if (!(perms.length === 0 || perms.includes('*') || perms.includes('platform.settings'))) {
      return reply(403, { success: false, message: 'Permission required: platform.settings', requiredPermissions: ['platform.settings'] });
    }
    if (opts.installed === false) return reply(503, { success: false, code: 'NOT_INSTALLED', message: 'Store rewards are not available yet.' });
    const url = new URL(path, 'http://x');
    const p = url.pathname.replace('/api/store-rewards/admin', '');

    if (method === 'GET' && p === '/limits') return reply(200, { success: true, limits: present() });
    if (method === 'PUT' && p === '/limits') {
      const v = /** @type {any} */ (validate(body));
      if (!v.data) return v;
      const merged = { ...state.limits, ...v.data };
      if (merged.minThreshold > merged.maxThreshold) return refuse(400, 'INVALID_LIMIT', 'minThreshold cannot exceed maxThreshold.');
      if (merged.minValidDays > merged.maxValidDays) return refuse(400, 'INVALID_LIMIT', 'minValidDays cannot exceed maxValidDays.');
      state.limits = merged; state.source = 'admin'; state.updatedAt = '2026-12-14T10:00:00.000Z'; state.updatedById = me.id;
      return reply(200, { success: true, limits: present() });
    }
    if (method === 'GET' && p === '/draws') {
      const biz = url.searchParams.get('businessProfileId');
      return reply(200, { success: true, draws: state.draws.filter((d) => !biz || d.businessProfileId === biz) });
    }
    if (method === 'POST' && p === '/draws') {
      const biz = body && body.businessProfileId;
      if (!biz) return refuse(400, 'INVALID_VALUE', 'businessProfileId is required.');
      if (biz === 'biz-none') return refuse(404, 'PROGRAM_NOT_FOUND', 'This business has no rewards program.');
      if (body.weekKey && !/^\d{4}-\d{2}-\d{2}$/.test(body.weekKey)) return refuse(400, 'INVALID_WEEK', 'weekKey must be the Monday of the week, as YYYY-MM-DD.');
      const weekKey = body.weekKey || '2026-12-07';
      const existing = state.draws.find((d) => d.businessProfileId === biz && d.weekKey === weekKey);
      if (existing) return reply(200, { success: true, draw: existing, alreadyRun: true });
      const draw = makeDraw({ id: `draw-${state.draws.length + 1}`, businessProfileId: biz, weekKey, triggeredById: me.id });
      state.draws.unshift(draw);
      return reply(201, { success: true, draw, alreadyRun: false });
    }
    const revoke = /^\/grants\/([^/]+)\/revoke$/.exec(p);
    if (method === 'POST' && revoke) {
      const id = decodeURIComponent(revoke[1]);
      const why = String((body && body.reason) || '').trim();
      if (!why || why.length > 300) return refuse(400, 'REASON_REQUIRED', 'A reason of up to 300 characters is required.');
      const g = state.grants[id];
      if (!g) return refuse(404, 'GRANT_NOT_FOUND', 'Voucher not found.');
      if (g.status === 'REDEEMED') return refuse(409, 'ALREADY_REDEEMED', 'A used voucher cannot be cancelled.');
      g.status = 'REVOKED';
      return reply(200, { success: true, grantId: id, status: 'REVOKED' });
    }
    return reply(404, { success: false, message: 'Not found' });
  }
  return { handle, state };
}

/** A draw as presentDraw() sends it. */
export function makeDraw(over = {}) {
  return {
    id: 'draw-1', businessProfileId: 'biz-1', weekKey: '2026-12-07', weekStart: '2026-12-07T00:00:00.000Z', weekEnd: '2026-12-14T00:00:00.000Z',
    status: 'DONE', skipReason: null, algorithm: 'weighted-sha256-v1', seed: 'ab12cd34ef56', seedCommitment: '9f86d081884c7d65',
    entries: [{ userId: 11, orders: 4, entries: 4 }, { userId: 12, orders: 12, entries: 10 }, { userId: 13, orders: 2, entries: 2, excluded: 'COOL_OFF' }],
    winners: [{ userId: 12, grantId: 'grant-9' }],
    budgetCedi: '300.00', spentCedi: '50.00', triggeredById: null, createdAt: '2026-12-14T00:05:00.000Z',
    verification: { commitmentOk: true, winnersOk: true },
    ...over,
  };
}

/** A fetch that answers from the stand-in. */
export function fetchFor(standIn) {
  return async (url, init = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    const { status, body } = standIn.handle((init.method || 'GET').toUpperCase(), path, init.body ? JSON.parse(init.body) : undefined);
    return { ok: status >= 200 && status < 300, status, statusText: '', json: async () => body };
  };
}
