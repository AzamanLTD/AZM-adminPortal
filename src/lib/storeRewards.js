// src/lib/storeRewards.js
// =============================================================================
// Store rewards, the admin side: what the server answers on
// /api/store-rewards/admin/* (backend PR 491), read into plain values, and the
// checks and words the page uses. Pure functions only (tested in node).
//
// The server's shapes (controllers/storeRewardsController.js):
//   GET  /limits           { success, limits: { <limit>: number|string|boolean, source, updatedAt, updatedById } }
//   PUT  /limits           the same body, after the write; 400 INVALID_LIMIT / UNKNOWN_LIMIT { code, message, detail: { key } }
//   GET  /draws            { success, draws: [draw] }   (?businessProfileId=)
//   POST /draws            201 { success, draw, alreadyRun: false } | 200 { success, draw, alreadyRun: true }
//   POST /grants/:id/revoke  { success, grantId, status: 'REVOKED' }; 400 REASON_REQUIRED, 404 GRANT_NOT_FOUND, 409 ALREADY_REDEEMED / VOUCHER_UNAVAILABLE
//   a draw: { id, businessProfileId, weekKey, weekStart, weekEnd, status, skipReason, algorithm, seed, seedCommitment,
//             entries: [{ userId, orders, entries, excluded? }], winners: [{ userId, grantId }],
//             budgetCedi, spentCedi, triggeredById, createdAt, verification: { commitmentOk, winnersOk } }
//   503 NOT_INSTALLED when the tables are not there yet; 403 from the platform.settings check.
//
// Rules this file keeps:
//   - Cedi limits are exact decimal strings, never floating point; the portal
//     never converts them to another currency and never shows USDC.
//   - A value the server did not send is null, shown as a dash. Never 0.
//   - Nothing is shown as saved, switched or revoked until the server's answer
//     says so (readLimits / readRunDraw / readRevoke return null otherwise).
//   - The ranges of the limits belong to the server: this file checks the form
//     of a value (a whole number, a decimal), not whether it is within range.
// =============================================================================

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The right the server asks for on every route here (routes/storeRewardsRoutes.js). */
export const STORE_REWARDS_RIGHT = 'platform.settings';

/**
 * Every limit the server accepts, in the order the form shows them.
 * kind: int (a whole number), cedi (an exact amount in cedis), percent (an
 * exact percentage), bool.
 * @typedef {{ key: string, label: string, kind: 'int' | 'cedi' | 'percent' | 'bool', unit?: string, hint: string }} LimitSpec
 * @type {ReadonlyArray<{ id: string, title: string, lede: string, fields: ReadonlyArray<LimitSpec> }>}
 */
export const LIMIT_GROUPS = Object.freeze([
  {
    id: 'value', title: 'What a reward may be worth',
    lede: 'The ceilings every business program is held to. Cedis only.',
    fields: [
      { key: 'maxPercentOff', label: 'Highest discount', kind: 'percent', hint: 'A percentage-off reward may not exceed this.' },
      { key: 'maxRewardValueCedi', label: 'Highest reward value', kind: 'cedi', hint: 'The most a single reward may be worth, in cedis.' },
      { key: 'minOrderCedi', label: 'Smallest order that counts', kind: 'cedi', hint: 'An order below this earns nothing, in cedis.' },
    ],
  },
  {
    id: 'validity', title: 'How long a voucher lasts',
    lede: 'The range a business may set for a voucher, and how long a till code lives.',
    fields: [
      { key: 'minValidDays', label: 'Shortest validity', kind: 'int', unit: 'days', hint: 'A voucher is valid for at least this long.' },
      { key: 'maxValidDays', label: 'Longest validity', kind: 'int', unit: 'days', hint: 'A voucher is valid for at most this long.' },
      { key: 'codeTtlMinutes', label: 'Till code lifetime', kind: 'int', unit: 'minutes', hint: 'How long the code a customer shows at the till stays usable.' },
    ],
  },
  {
    id: 'customer', title: 'What one customer may get',
    lede: 'Caps on a single customer, so no one drains a store.',
    fields: [
      { key: 'maxGrantsPerCustomerPerWeek', label: 'Vouchers per customer per business per week', kind: 'int', unit: 'vouchers', hint: 'Issued to one customer by one business in a week.' },
      { key: 'maxRedemptionsPerCustomerPerDay', label: 'Redemptions per customer per store per day', kind: 'int', unit: 'redemptions', hint: 'Used by one customer at one store in a day.' },
    ],
  },
  {
    id: 'program', title: 'How a program is built',
    lede: 'The size of a business\'s own rules and reward list.',
    fields: [
      { key: 'minThreshold', label: 'Lowest target a rule may set', kind: 'int', unit: 'orders', hint: 'The fewest orders (or periods) a rule may ask for.' },
      { key: 'maxThreshold', label: 'Highest target a rule may set', kind: 'int', unit: 'orders', hint: 'The most orders (or periods) a rule may ask for.' },
      { key: 'maxGraceUnits', label: 'Grace on a streak', kind: 'int', unit: 'periods', hint: 'Missed periods a streak may forgive.' },
      { key: 'maxRewardsPerProgram', label: 'Rewards per program', kind: 'int', unit: 'rewards', hint: 'The most rewards one business may list.' },
      { key: 'maxRulesPerProgram', label: 'Rules per program', kind: 'int', unit: 'rules', hint: 'The most earning rules one business may set.' },
    ],
  },
  {
    id: 'draw', title: 'The weekly lucky customer draw',
    lede: 'Fairness limits on the draw. Winners are chosen by activity, with a cap.',
    fields: [
      { key: 'drawEntryCapPerCustomer', label: 'Entries per customer per week', kind: 'int', unit: 'entries', hint: 'Stops one heavy user from owning the draw.' },
      { key: 'drawCooloffDays', label: 'Cool-off after a win at the same store', kind: 'int', unit: 'days', hint: 'A winner cannot win there again for this long.' },
      { key: 'drawMonthlyWinCap', label: 'Wins per customer per 30 days', kind: 'int', unit: 'wins', hint: 'Across all stores.' },
      { key: 'maxDrawWinnersPerWeek', label: 'Winners per store per week', kind: 'int', unit: 'winners', hint: 'The most winners one store\'s draw may pick.' },
      { key: 'maxDrawWeeklyBudgetCedi', label: 'Prize budget per store per week', kind: 'cedi', hint: 'The most a store\'s draw may give away in a week, in cedis.' },
    ],
  },
  {
    id: 'gate', title: 'Who may switch a program on',
    lede: 'Applies to every business.',
    fields: [
      { key: 'requireKybVerified', label: 'Business must be verified (KYB) to switch a program on', kind: 'bool', hint: 'On is the safe setting.' },
    ],
  },
]);

/** @type {ReadonlyArray<LimitSpec>} */
export const LIMIT_FIELDS = Object.freeze(LIMIT_GROUPS.flatMap((g) => g.fields));
const SPEC = Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, f]));
export const limitSpec = (/** @type {string} */ key) => SPEC[key] || null;

const INT_TEXT = /^\d+$/;
const DECIMAL_TEXT = /^\d+(\.\d{1,2})?$/;

/** "20" and "20.5" go to the server as "20.00" and "20.50": exact decimals, as it expects. @param {string} t */
const exactDecimal = (t) => {
  const s = t.trim();
  if (!s.includes('.')) return `${s}.00`;
  const [w, f] = s.split('.');
  return `${w}.${f.padEnd(2, '0')}`;
};

/** @param {unknown} v @param {LimitSpec['kind']} kind */
function readOne(v, kind) {
  if (kind === 'bool') return typeof v === 'boolean' ? v : null;
  if (kind === 'int') return typeof v === 'number' && Number.isInteger(v) ? v : null;
  const text = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
  return DECIMAL_TEXT.test(text) ? exactDecimal(text) : null;
}

/**
 * @typedef {{
 *   values: Record<string, number | string | boolean | null>,
 *   killSwitch: boolean | null,
 *   source: 'defaults' | 'admin' | null,
 *   updatedAt: string | null,
 *   updatedById: number | string | null,
 * }} Limits
 */

/**
 * The limits the server answered with, or null when the answer is not one
 * ({ success: true, limits: {...} }).
 * @param {unknown} body
 * @returns {Limits | null}
 */
export function readLimits(body) {
  if (!isObj(body) || body.success !== true || !isObj(body.limits)) return null;
  const l = body.limits;
  /** @type {Limits['values']} */
  const values = {};
  for (const f of LIMIT_FIELDS) values[f.key] = readOne(l[f.key], f.kind);
  return {
    values,
    killSwitch: typeof l.killSwitch === 'boolean' ? l.killSwitch : null,
    source: l.source === 'defaults' || l.source === 'admin' ? l.source : null,
    updatedAt: typeof l.updatedAt === 'string' && l.updatedAt ? l.updatedAt : null,
    updatedById: typeof l.updatedById === 'number' || (typeof l.updatedById === 'string' && l.updatedById) ? l.updatedById : null,
  };
}

/** The form's text for each limit, from what the server holds: empty when it did not say. @param {Limits | null} limits */
export function formFrom(limits) {
  /** @type {Record<string, string>} */
  const form = {};
  for (const f of LIMIT_FIELDS) {
    if (f.kind === 'bool') continue;
    const v = limits?.values[f.key];
    form[f.key] = v === null || v === undefined ? '' : String(v);
  }
  return form;
}

/**
 * A value as the page says it. null (unknown) is a dash, never 0.
 * @param {LimitSpec | null} spec @param {unknown} value
 */
export function showLimit(spec, value) {
  if (!spec || value === null || value === undefined || value === '') return '—';
  if (spec.kind === 'bool') return value === true ? 'Yes' : value === false ? 'No' : '—';
  if (spec.kind === 'cedi') return `GH₵ ${value}`;
  if (spec.kind === 'percent') return `${value}%`;
  return spec.unit ? `${value} ${spec.unit}` : String(value);
}

/**
 * The form of one typed value (not its range, which the server decides).
 * @param {LimitSpec} spec @param {string} text
 * @returns {string | null}  what is wrong, or null
 */
export function checkLimitText(spec, text) {
  const t = String(text ?? '').trim();
  if (t === '') return 'Enter a value.';
  if (spec.kind === 'int') return INT_TEXT.test(t) ? null : 'A whole number, such as 7.';
  if (spec.kind === 'cedi' || spec.kind === 'percent') return DECIMAL_TEXT.test(t) ? null : 'A number with at most two decimal places, such as 20.00.';
  return null;
}

/**
 * What to send: only the limits that differ from what the server holds, in
 * the types it takes (counts as numbers, cedi as exact strings, switches as
 * booleans). A limit the server did not report is sent when the admin typed one.
 *
 * @param {Record<string, string>} form
 * @param {Record<string, boolean | null>} switches   the form's switches (requireKybVerified)
 * @param {Limits | null} base                         what the server holds
 * @returns {{ ok: boolean, patch: Record<string, number | string | boolean>, changes: Array<{ key: string, label: string, from: string, to: string }>, errors: Record<string, string> }}
 */
export function buildPatch(form, switches, base) {
  /** @type {Record<string, number | string | boolean>} */
  const patch = {};
  /** @type {Array<{ key: string, label: string, from: string, to: string }>} */
  const changes = [];
  /** @type {Record<string, string>} */
  const errors = {};
  for (const f of LIMIT_FIELDS) {
    const before = base?.values[f.key] ?? null;
    if (f.kind === 'bool') {
      const want = switches[f.key];
      if (typeof want === 'boolean' && want !== before) {
        patch[f.key] = want;
        changes.push({ key: f.key, label: f.label, from: showLimit(f, before), to: showLimit(f, want) });
      }
      continue;
    }
    const text = String(form[f.key] ?? '').trim();
    const was = before === null ? '' : String(before);
    if (text === was) continue;
    if (text === '') { if (was !== '') errors[f.key] = 'Enter a value.'; continue; }
    const bad = checkLimitText(f, text);
    if (bad) { errors[f.key] = bad; continue; }
    const sent = f.kind === 'int' ? Number(text) : exactDecimal(text);
    if (String(sent) === was) continue;
    patch[f.key] = sent;
    changes.push({ key: f.key, label: f.label, from: showLimit(f, before), to: showLimit(f, sent) });
  }
  return { ok: Object.keys(errors).length === 0 && changes.length > 0, patch, changes, errors };
}

/**
 * The words for the confirmation before limits are saved.
 * @param {Array<{ label: string, from: string, to: string }>} changes
 */
export function savePlan(changes) {
  return {
    ok: changes.length > 0,
    title: 'Save the platform limits?',
    lines: changes.map((c) => `${c.label}: ${c.from} → ${c.to}`),
    undo: 'Takes effect for every business at once and is written to the audit log. Programs already running are held to the new limits.',
  };
}

/**
 * The words for the confirmation before the global switch is flipped.
 * @param {boolean} off  true: switch store rewards off for everyone
 */
export function killSwitchPlan(off) {
  return off
    ? {
      ok: true,
      title: 'Switch store rewards off for everyone?',
      lines: [
        'Every business program stops earning and issuing vouchers at once.',
        'No new voucher is issued and the weekly draw does not run while it is off.',
        'Vouchers customers already hold are not deleted.',
      ],
      undo: 'You can switch it back on from this page. The change is written to the audit log.',
    }
    : {
      ok: true,
      title: 'Switch store rewards back on?',
      lines: ['Business programs that are active start earning and issuing vouchers again.'],
      undo: 'The change is written to the audit log.',
    };
}

/**
 * The answer to a limits save, which is only a save when the server's own
 * limits say so: every key that was sent is back with the value that was sent.
 * @param {unknown} body @param {Record<string, number | string | boolean>} sent
 * @returns {Limits | null}
 */
export function readSavedLimits(body, sent) {
  const limits = readLimits(body);
  if (!limits) return null;
  for (const [key, want] of Object.entries(sent)) {
    const got = key === 'killSwitch' ? limits.killSwitch : limits.values[key];
    if (got !== want) return null;
  }
  return limits;
}

// ── Failures ────────────────────────────────────────────────────────────────

/**
 * What a failed request means, in words, and whether anything was saved.
 * @param {any} err   an ApiRequestError (lib/api.js)
 * @param {string} doing  e.g. "save the limits"
 * @returns {{ kind: 'unavailable' | 'refused' | 'rejected' | 'session' | 'unconfirmed', title: string, body: string | null, key: string | null }}
 */
export function failureOf(err, doing) {
  const status = typeof err?.statusCode === 'number' ? err.statusCode : null;
  const code = typeof err?.code === 'string' ? err.code : null;
  const message = typeof err?.message === 'string' && err.message ? err.message : '';
  if (status === 503) {
    return { kind: 'unavailable', title: 'Store rewards are not available yet.', body: 'The server has not been set up for them. Nothing was changed.', key: null };
  }
  if (status === 403) {
    const wanted = Array.isArray(err?.requiredPermissions) && err.requiredPermissions.length ? err.requiredPermissions.join(' or ') : STORE_REWARDS_RIGHT;
    return { kind: 'refused', title: `The server refused: store rewards need the ${wanted} permission, held by super admins.`, body: message || null, key: null };
  }
  if (status === 401 && (code === 'SESSION_RENEWED' || code === 'SESSION_EXPIRED')) {
    return { kind: 'session', title: 'Your session had expired, so nothing was done.', body: 'It has been renewed. Try again.', key: null };
  }
  if (status !== null && [400, 404, 409, 422, 429].includes(status)) {
    const key = typeof err?.detail?.key === 'string' ? err.detail.key : null;
    return { kind: 'rejected', title: message || `The server did not accept it, so nothing was done.`, body: null, key };
  }
  return {
    kind: 'unconfirmed',
    title: `Not confirmed: the server did not confirm that it could ${doing}.`,
    body: `${message ? `${message} ` : ''}Reload to see what the server holds before trying again.`,
    key: null,
  };
}

// ── Draws ───────────────────────────────────────────────────────────────────

const text = (/** @type {unknown} */ v) => (typeof v === 'string' && v ? v : null);
const count = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
/** @param {unknown} v @returns {string | null} an exact cedi amount */
const cedi = (v) => /** @type {string | null} */ (readOne(v, 'cedi'));

/**
 * @typedef {{
 *   id: string, businessProfileId: string | null, weekKey: string | null, status: string | null, skipReason: string | null,
 *   algorithm: string | null, seed: string | null, seedCommitment: string | null,
 *   entries: Array<{ userId: number | string | null, orders: number | null, entries: number | null, excluded: string | null }> | null,
 *   customers: number | null, entryTotal: number | null,
 *   winners: Array<{ userId: number | string | null, username: string | null, grantId: string | null }> | null,
 *   budgetCedi: string | null, spentCedi: string | null, triggeredById: number | string | null, createdAt: string | null,
 *   weekStart: string | null, weekEnd: string | null,
 *   verification: { commitmentOk: boolean | null, winnersOk: boolean | null } | null,
 * }} Draw
 */

/** @param {unknown} d @returns {Draw | null} */
export function readDraw(d) {
  if (!isObj(d) || (typeof d.id !== 'string' && typeof d.id !== 'number') || d.id === '') return null;
  const entries = Array.isArray(d.entries)
    ? d.entries.filter(isObj).map((e) => ({
      userId: typeof e.userId === 'number' || typeof e.userId === 'string' ? e.userId : null,
      orders: count(e.orders),
      entries: count(e.entries),
      excluded: text(e.excluded),
    }))
    : null;
  const winners = Array.isArray(d.winners)
    ? d.winners.filter(isObj).map((w) => ({
      userId: typeof w.userId === 'number' || typeof w.userId === 'string' ? w.userId : null,
      username: text(w.username),
      grantId: text(w.grantId),
    }))
    : null;
  const eligible = entries ? entries.filter((e) => !e.excluded) : null;
  const known = eligible && eligible.every((e) => e.entries !== null);
  return {
    id: String(d.id),
    businessProfileId: text(d.businessProfileId),
    weekKey: text(d.weekKey),
    status: text(d.status),
    skipReason: text(d.skipReason),
    algorithm: text(d.algorithm),
    seed: text(d.seed),
    seedCommitment: text(d.seedCommitment),
    entries,
    customers: eligible ? eligible.length : null,
    entryTotal: eligible && known ? eligible.reduce((n, e) => n + (e.entries || 0), 0) : null,
    winners,
    budgetCedi: cedi(d.budgetCedi),
    spentCedi: cedi(d.spentCedi),
    triggeredById: typeof d.triggeredById === 'number' || (typeof d.triggeredById === 'string' && d.triggeredById) ? d.triggeredById : null,
    createdAt: text(d.createdAt),
    weekStart: text(d.weekStart),
    weekEnd: text(d.weekEnd),
    verification: isObj(d.verification)
      ? { commitmentOk: typeof d.verification.commitmentOk === 'boolean' ? d.verification.commitmentOk : null, winnersOk: typeof d.verification.winnersOk === 'boolean' ? d.verification.winnersOk : null }
      : null,
  };
}

/**
 * The draws list ({ success, draws: [...] }), newest first as the server sent it; null when the answer is not one.
 * @param {unknown} body @returns {Draw[] | null}
 */
export function readDraws(body) {
  if (!isObj(body) || body.success !== true || !Array.isArray(body.draws)) return null;
  const draws = body.draws.map(readDraw);
  return draws.every(Boolean) ? /** @type {Draw[]} */ (draws) : null;
}

/**
 * The answer to triggering a draw. 201 is a draw run now; 200 with alreadyRun
 * is the draw that already existed for that week (nothing was run).
 * @param {unknown} body @returns {{ draw: Draw, alreadyRun: boolean } | null}
 */
export function readRunDraw(body) {
  if (!isObj(body) || body.success !== true || typeof body.alreadyRun !== 'boolean') return null;
  const draw = readDraw(body.draw);
  return draw ? { draw, alreadyRun: body.alreadyRun } : null;
}

const STATUS_WORDS = /** @type {Record<string, string>} */ ({ DONE: 'Drawn', SKIPPED: 'Skipped' });
const SKIP_WORDS = /** @type {Record<string, string>} */ ({
  NO_ENTRIES: 'Nobody qualified that week.',
  NO_PRIZE: 'The business had no prize set for the draw.',
  BUDGET_TOO_LOW: 'The weekly prize budget was lower than the prize.',
  PRIZE_CAP: 'The prize cap was reached before anyone could be given a prize.',
});
export const drawStatusWords = (/** @type {string | null} */ s) => (s ? STATUS_WORDS[s] || s : '—');
export const skipReasonWords = (/** @type {string | null} */ r) => (r ? SKIP_WORDS[r] || r : null);

/** Why a customer was left out of a draw, in words. @param {string | null} r */
export const excludedWords = (r) => (r ? ({ COOL_OFF: 'Cool-off after a recent win', MONTHLY_CAP: 'Monthly win cap reached' }[/** @type {'COOL_OFF'} */ (r)] || r) : null);

/** A winner as the admin sees them: by username when the server sends one, else by id. @param {{ userId: number | string | null, username: string | null }} w */
export const winnerName = (w) => (w.username ? `@${w.username}` : w.userId !== null ? `User #${w.userId}` : '—');

/** The Monday check the server makes on weekKey (YYYY-MM-DD). @param {string} key */
export function isMondayKey(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const d = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === key && d.getUTCDay() === 1;
}

/**
 * The form to run a draw: the business, and optionally the week (its Monday).
 * @param {{ businessProfileId: string, weekKey: string }} f
 * @returns {{ ok: boolean, body: { businessProfileId: string, weekKey?: string } | null, errors: { businessProfileId?: string, weekKey?: string } }}
 */
export function checkRunDraw(f) {
  const businessProfileId = String(f.businessProfileId || '').trim();
  const weekKey = String(f.weekKey || '').trim();
  /** @type {{ businessProfileId?: string, weekKey?: string }} */
  const errors = {};
  if (!businessProfileId) errors.businessProfileId = 'Enter the business id.';
  if (weekKey && !isMondayKey(weekKey)) errors.weekKey = 'The Monday of the week, as YYYY-MM-DD, or leave it empty for the last finished week.';
  if (Object.keys(errors).length) return { ok: false, body: null, errors };
  return { ok: true, body: { businessProfileId, ...(weekKey ? { weekKey } : {}) }, errors };
}

/** @param {{ businessProfileId: string, weekKey: string }} f @param {{ businessProfileId: string, weekKey?: string }} body */
export function runDrawPlan(f, body) {
  return {
    ok: true,
    title: 'Run the weekly draw?',
    lines: [
      `Business: ${body.businessProfileId}`,
      body.weekKey ? `Week starting: ${body.weekKey}` : 'Week: the server\'s default (the week that has just finished)',
      'The server picks the winners from that week\'s real orders with a recorded seed, and gives each winner a voucher.',
    ],
    undo: 'A draw cannot be run again for the same week and cannot be re-rolled. It is written to the audit log.',
  };
}

// ── Revoking a voucher ──────────────────────────────────────────────────────

/**
 * @param {{ grantId: string, reason: string }} f
 * @returns {{ ok: boolean, grantId: string, reason: string, errors: { grantId?: string, reason?: string } }}
 */
export function checkRevoke(f) {
  const grantId = String(f.grantId || '').trim();
  const reason = String(f.reason || '').trim();
  /** @type {{ grantId?: string, reason?: string }} */
  const errors = {};
  if (!grantId) errors.grantId = 'Enter the voucher id.';
  if (!reason) errors.reason = 'A reason is required.';
  else if (reason.length > 300) errors.reason = `A reason is at most 300 characters (now ${reason.length}).`;
  return { ok: Object.keys(errors).length === 0, grantId, reason, errors };
}

/** @param {string} grantId @param {string} reason */
export function revokePlan(grantId, reason) {
  return {
    ok: true,
    title: 'Cancel this voucher?',
    lines: [`Voucher: ${grantId}`, `Reason: ${reason}`, 'The customer can no longer use it. A voucher that has been used cannot be cancelled.'],
    undo: 'This cannot be undone from the portal. The reason is kept on the voucher and in the audit log.',
  };
}

/**
 * The answer to a revoke: a cancellation only when the server says this voucher is REVOKED.
 * @param {unknown} body @param {string} grantId
 * @returns {boolean}
 */
export function readRevoked(body, grantId) {
  return isObj(body) && body.success === true && body.status === 'REVOKED' && String(body.grantId) === grantId;
}
