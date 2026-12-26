// src/lib/feeLabModel.js
// =============================================================================
// FEE LAB MODEL — the pure functions behind the Fee Lab page.
//
// The backend (GET /api/admin/fee-lab) sends the catalog of charge points,
// each with its parameters and their LIVE values, and the period's real
// volumes per point (count, volume, and a size histogram). Everything the page
// shows is computed here from that, so it can be tested without React:
//   • a draft is the live values with the admin's edits on top;
//   • the projection applies a rule (percent + flat, then min/max caps) to
//     each histogram bucket's average transaction, so caps and flat fees are
//     modelled per transaction, not on the total;
//   • the diff lists exactly what a publish would change, from → to;
//   • scenarios are saved in this browser and can be exported/imported.
//
// Units: 'bps' (integer, 100 bps = 1%), 'usdc' (decimal string, at most 6
// decimals, never a float on the wire), 'policy' ('REFUND' | 'KEEP').
// Projections are estimates and use plain numbers; published values are
// canonical (integers and exact decimal strings).
// =============================================================================

import { z } from 'zod';

export const UNITS = Object.freeze({ BPS: 'bps', USDC: 'usdc', POLICY: 'policy' });
export const ROLES = Object.freeze({ PCT: 'pct', FLAT: 'flat', MIN: 'min', MAX: 'max', SHARE: 'share', POLICY: 'policy' });
export const POLICY_VALUES = Object.freeze(['REFUND', 'KEEP']);

const USDC_RE = /^\d+(\.\d{1,6})?$/;
const round6 = (n) => Math.round(n * 1e6) / 1e6;

/** Canonical USDC text: no leading zeros, no trailing fractional zeros. */
export function canonicalUsdc(text) {
    const [whole, frac = ''] = String(text).split('.');
    const w = String(BigInt(whole));
    const f = frac.replace(/0+$/, '');
    return f ? `${w}.${f}` : w;
}

/**
 * Validate one parameter value against its catalog bounds.
 * @param {{unit: string, min?: number|string|null, max?: number|string|null, label?: string}} param
 * @param {unknown} raw
 * @returns {{ok: true, value: number|string} | {ok: false, message: string}}
 */
export function validateParamValue(param, raw) {
    const label = param.label || 'This value';
    if (param.unit === UNITS.BPS) {
        const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
        if (typeof n !== 'number' || !Number.isInteger(n)) {
            return { ok: false, message: `${label} must be a whole number of basis points (100 = 1%).` };
        }
        if (param.min != null && n < Number(param.min)) return { ok: false, message: `${label} can't be below ${formatValue(param.unit, param.min)}.` };
        if (param.max != null && n > Number(param.max)) return { ok: false, message: `${label} can't be above ${formatValue(param.unit, param.max)}.` };
        return { ok: true, value: n };
    }
    if (param.unit === UNITS.USDC) {
        const text = typeof raw === 'number' ? (Number.isFinite(raw) ? String(raw) : '') : String(raw ?? '').trim();
        if (!USDC_RE.test(text)) {
            return { ok: false, message: `${label} must be an amount in USDC with at most 6 decimals.` };
        }
        const v = canonicalUsdc(text);
        if (param.min != null && Number(v) < Number(param.min)) return { ok: false, message: `${label} can't be below ${formatValue(param.unit, param.min)}.` };
        if (param.max != null && Number(v) > Number(param.max)) return { ok: false, message: `${label} can't be above ${formatValue(param.unit, param.max)}.` };
        return { ok: true, value: v };
    }
    if (param.unit === UNITS.POLICY) {
        if (!POLICY_VALUES.includes(/** @type {string} */ (raw))) {
            return { ok: false, message: `${label} must be "Refund" or "Keep".` };
        }
        return { ok: true, value: /** @type {string} */ (raw) };
    }
    return { ok: false, message: `${label} has an unknown unit.` };
}

/** How a value reads to a person. */
export function formatValue(unit, value) {
    if (value == null || value === '') return '—';
    // 150 bps → "1.5%", 25 bps → "0.25%", 200 bps → "2%".
    if (unit === UNITS.BPS) return `${Number((Number(value) / 100).toFixed(2))}%`;
    if (unit === UNITS.USDC) return formatUsdc(Number(value));
    if (unit === UNITS.POLICY) return value === 'REFUND' ? 'Refunded' : 'Kept';
    return String(value);
}

/** $1,234.56 for big numbers; up to 4 decimals for small fees. */
export function formatUsdc(n) {
    if (n == null || !Number.isFinite(Number(n))) return '—';
    const v = Number(n);
    const abs = Math.abs(v);
    const digits = abs !== 0 && abs < 1 ? 4 : 2;
    const text = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits });
    return `${v < 0 ? '−' : ''}$${text}`;
}

/** Live values from the catalog: { [paramKey]: value }. */
export function liveValues(catalog) {
    /** @type {Record<string, number|string|null>} */
    const out = {};
    for (const point of catalog || []) {
        for (const param of point.params || []) out[param.key] = param.live ?? null;
    }
    return out;
}

/** The draft: live values with the admin's edits on top. */
export function mergeValues(live, draft) {
    return { ...(live || {}), ...(draft || {}) };
}

/**
 * The fee rule a point's parameters describe, for one segment (a payment
 * method, a risk tier). A segmented point uses the segment's own parameters,
 * or the '*' ones for a segment it has no rate for. shareBps is Azaman's
 * share of the fee (10000 = all of it).
 * @returns {{pctBps: number, flatUsdc: number, minUsdc: number|null, maxUsdc: number|null, shareBps: number}}
 */
export function ruleFor(point, values, segment = null) {
    const rule = { pctBps: 0, flatUsdc: 0, minUsdc: null, maxUsdc: null, shareBps: 10000 };
    const params = point.params || [];
    const segmented = params.filter((p) => p.segment);
    const pick = segmented.length
        ? (segment != null && segmented.some((p) => p.segment === segment) ? segment : '*')
        : null;
    for (const param of params) {
        if (param.segment && param.segment !== pick) continue;
        const v = values[param.key];
        if (v == null || v === '') continue;
        if (param.role === ROLES.PCT) rule.pctBps += Number(v);
        else if (param.role === ROLES.FLAT) rule.flatUsdc += Number(v);
        else if (param.role === ROLES.MIN) rule.minUsdc = Number(v);
        else if (param.role === ROLES.MAX) rule.maxUsdc = Number(v);
        else if (param.role === ROLES.SHARE) rule.shareBps = Number(v);
    }
    return rule;
}

/** The fee on one transaction of `amount` USDC. Never negative. */
export function feeOnAmount(rule, amount) {
    const a = Number(amount);
    if (!Number.isFinite(a) || a <= 0) return 0;
    let fee = (a * rule.pctBps) / 10000 + rule.flatUsdc;
    if (rule.minUsdc != null) fee = Math.max(fee, rule.minUsdc);
    if (rule.maxUsdc != null) fee = Math.min(fee, rule.maxUsdc);
    return Math.max(0, round6(fee));
}

/** Worked examples for a rule: what a customer pays on typical amounts. */
export function examplesFor(rule, amounts = [5, 20, 100, 500]) {
    return amounts.map((amount) => {
        const fee = feeOnAmount(rule, amount);
        return { amount, fee, total: round6(amount + fee), effectiveBps: amount > 0 ? Math.round((fee / amount) * 10000) : 0 };
    });
}

/**
 * How many times the period's volume to project: to a month or a year,
 * then grown by growthPct.
 */
export function projectionFactor({ periodDays = 30, horizon = 'month', growthPct = 0, cadence = 'per-transaction' } = {}) {
    const growth = 1 + Number(growthPct || 0) / 100;
    // A monthly item (a plan per business) is counted per month, whatever
    // the period: a month is 1, a year 12, the period its share of a month.
    if (cadence === 'monthly') {
        const months = horizon === 'year' ? 12 : horizon === 'period' ? periodDays / 30 : 1;
        return months * growth;
    }
    const days = horizon === 'year' ? 365 : horizon === 'period' ? periodDays : 30;
    return (days / Math.max(1, periodDays)) * growth;
}

/**
 * The volume to project for a point: the period's real volume, or the
 * scenario's assumption for a point with no data (a fee not charged today).
 */
export function volumeFor(pointId, volumes, assumptions, { periodDays = 30, cadence = 'per-transaction' } = {}) {
    const assumed = assumptions && assumptions.volumes && assumptions.volumes[pointId];
    if (assumed && Number(assumed.count) > 0 && Number(assumed.avgUsdc) > 0) {
        // An assumption is "per month" (a monthly item: a count of payers),
        // so it is brought to the period's length like real volume.
        const count = cadence === 'monthly' ? Number(assumed.count) : Number(assumed.count) * (periodDays / 30);
        const volumeUsdc = count * Number(assumed.avgUsdc);
        return { count, volumeUsdc, buckets: [{ count, volumeUsdc }], assumed: true };
    }
    const v = volumes && volumes[pointId];
    if (!v) return { count: 0, volumeUsdc: 0, buckets: [], assumed: false };
    const norm = (x) => ({
        count: Number(x.count || 0),
        volumeUsdc: Number(x.volumeUsdc || 0),
        buckets: (x.buckets || []).map((b) => ({ count: Number(b.count || 0), volumeUsdc: Number(b.volumeUsdc || 0) })),
    });
    /** @type {any} */
    const out = { ...norm(v), assumed: false };
    if (v.segments) {
        out.segments = {};
        for (const [seg, sv] of Object.entries(v.segments)) out.segments[seg] = norm(sv);
    }
    return out;
}

/**
 * Project one point's revenue for the given values.
 * Each histogram bucket contributes count × fee(bucket average), so minimums,
 * caps and flat fees act per transaction.
 */
export function projectPoint(point, values, volume, opts = {}) {
    const factor = projectionFactor({ ...opts, cadence: point.cadence });
    const bucketsOf = (v) => (v.buckets && v.buckets.length
        ? v.buckets
        : (v.count > 0 ? [{ count: v.count, volumeUsdc: v.volumeUsdc }] : []));
    // Azaman's revenue: the fee on each bucket's average transaction, times
    // Azaman's share of it; per segment when the volume is segmented.
    const revenueOf = (v, segment) => {
        const rule = ruleFor(point, values, segment);
        let fee = 0;
        for (const b of bucketsOf(v)) {
            if (b.count <= 0) continue;
            fee += b.count * feeOnAmount(rule, b.volumeUsdc / b.count);
        }
        return (fee * rule.shareBps) / 10000;
    };
    let revenue = 0;
    if (volume.segments && Object.keys(volume.segments).length) {
        for (const [segment, v] of Object.entries(volume.segments)) revenue += revenueOf(v, segment);
    } else {
        revenue = revenueOf(volume, null);
    }
    const count = volume.count * factor;
    const volumeUsdc = volume.volumeUsdc * factor;
    const revenueUsdc = round6(revenue * factor);
    return {
        id: point.id,
        flow: point.flow,
        name: point.name,
        status: point.status,
        count,
        volumeUsdc,
        revenueUsdc,
        takeRateBps: volumeUsdc > 0 ? Math.round((revenueUsdc / volumeUsdc) * 10000) : null,
        assumed: Boolean(volume.assumed),
    };
}

/**
 * Whether a point's volume is not known: the server could not read it
 * (`volumeErrors[pointId]`) and the scenario assumes none. Such a point is
 * never projected as $0: it is left out of every total, and said to be.
 */
function volumeUnknown(pointId, assumptions, volumeErrors) {
    if (!volumeErrors || !volumeErrors[pointId]) return false;
    const assumed = assumptions && assumptions.volumes && assumptions.volumes[pointId];
    return !(assumed && Number(assumed.count) > 0 && Number(assumed.avgUsdc) > 0);
}

/**
 * Project every point, with totals per flow. A point whose volume could not
 * be read (opts.volumeErrors) is listed with `unknown: true` and no figures,
 * and is not in any total.
 */
export function projectAll(catalog, values, volumes, assumptions, opts = {}) {
    const errors = opts.volumeErrors || null;
    const points = (catalog || [])
        .filter((p) => (p.params || []).some((x) => x.role !== ROLES.POLICY))
        .map((p) => {
            if (volumeUnknown(p.id, assumptions, errors)) {
                return {
                    id: p.id, flow: p.flow, name: p.name, status: p.status,
                    count: null, volumeUsdc: null, revenueUsdc: null, takeRateBps: null, assumed: false,
                    unknown: true, unknownWhy: String(errors[p.id]),
                };
            }
            return { ...projectPoint(p, values, volumeFor(p.id, volumes, assumptions, { periodDays: opts.periodDays, cadence: p.cadence }), opts), unknown: false };
        });
    const known = points.filter((p) => !p.unknown);
    /** @type {Record<string, number>} */
    const byFlowMap = {};
    for (const p of known) byFlowMap[p.flow] = round6((byFlowMap[p.flow] || 0) + p.revenueUsdc);
    const byFlow = Object.entries(byFlowMap).map(([flow, revenueUsdc]) => ({ flow, revenueUsdc }));
    const totalUsdc = round6(known.reduce((s, p) => s + p.revenueUsdc, 0));
    return { points, byFlow, totalUsdc, unknown: points.filter((p) => p.unknown).map((p) => ({ id: p.id, name: p.name, why: p.unknownWhy })) };
}

/**
 * Today's settings against the draft, point by point. A point whose volume
 * is not known has null figures and is in neither total (`unknown` lists it).
 */
export function compareScenario(catalog, live, draft, volumes, assumptions, opts = {}) {
    const current = projectAll(catalog, live, volumes, assumptions, opts);
    const scenario = projectAll(catalog, mergeValues(live, draft), volumes, assumptions, opts);
    const rows = current.points.map((c) => {
        if (c.unknown) return { ...c, currentUsdc: null, scenarioUsdc: null, deltaUsdc: null, scenarioTakeRateBps: null };
        const s = scenario.points.find((p) => p.id === c.id) || c;
        return { ...c, currentUsdc: c.revenueUsdc, scenarioUsdc: s.revenueUsdc, deltaUsdc: round6(s.revenueUsdc - c.revenueUsdc), scenarioTakeRateBps: s.takeRateBps };
    });
    const knownRows = rows.filter((r) => !r.unknown);
    const flows = Array.from(new Set(knownRows.map((r) => r.flow))).map((flow) => ({
        flow,
        currentUsdc: round6(knownRows.filter((r) => r.flow === flow).reduce((s, r) => s + r.currentUsdc, 0)),
        scenarioUsdc: round6(knownRows.filter((r) => r.flow === flow).reduce((s, r) => s + r.scenarioUsdc, 0)),
    }));
    return {
        rows, flows,
        currentUsdc: current.totalUsdc, scenarioUsdc: scenario.totalUsdc, deltaUsdc: round6(scenario.totalUsdc - current.totalUsdc),
        unknown: current.unknown,
    };
}

const sameValue = (unit, a, b) => {
    if (a == null || b == null) return a == null && b == null;
    if (unit === UNITS.BPS) return Number(a) === Number(b);
    if (unit === UNITS.USDC) return canonicalUsdc(String(a)) === canonicalUsdc(String(b));
    return a === b;
};

/**
 * Whether every change of a publish request is what the catalog now has live:
 * after a publish whose answer was lost, this is how the page learns that it
 * went through. False when any change is not live, or its key is not in the
 * catalog.
 * @param {any[]} catalog @param {Array<{key: string, to: unknown}>} changes
 */
export function changesAreLive(catalog, changes) {
    if (!Array.isArray(changes) || changes.length === 0) return false;
    const params = new Map((catalog || []).flatMap((p) => (p.params || []).map((/** @type {any} */ x) => [x.key, x])));
    return changes.every((c) => {
        const param = params.get(c.key);
        return Boolean(param) && sameValue(param.unit, param.live ?? null, c.to);
    });
}

/**
 * Exactly what a publish would change. Each row says whether it can be
 * published: only parameters the app reads today (a live target) can.
 */
export function diffValues(catalog, live, draft) {
    const rows = [];
    for (const point of catalog || []) {
        for (const param of point.params || []) {
            if (!draft || !Object.prototype.hasOwnProperty.call(draft, param.key)) continue;
            const from = live[param.key] ?? null;
            const to = draft[param.key];
            if (sameValue(param.unit, from, to)) continue;
            rows.push({
                key: param.key,
                pointId: point.id,
                pointName: point.name,
                label: param.label,
                unit: param.unit,
                from,
                to,
                publishable: Boolean(param.publishable),
                reason: param.publishable ? null : (param.notPublishableReason || 'The app does not charge this yet. It is modelled only.'),
            });
        }
    }
    return rows;
}

/**
 * The publish request for the publishable rows of a diff. `from` goes with
 * each change so the server can refuse if someone else changed it meanwhile.
 */
export function buildPublishRequest(diff, { reason }) {
    const text = String(reason || '').trim();
    if (text.length < 5) throw new Error('Say why you are changing these fees (at least 5 characters).');
    const changes = diff.filter((d) => d.publishable).map((d) => ({ key: d.key, from: d.from, to: d.to }));
    if (!changes.length) throw new Error('Nothing here can be published: only fees the app charges today can.');
    return { changes, reason: text.slice(0, 500) };
}

// ── the lab while the portal is in cedis only (lib/cryptoScope) ──────────────

const CRYPTO_FLOWS = new Set(['P2P', 'EXCHANGE']);
// Fees charged on money leaving, or entering, a wallet that is not in cedis.
const CRYPTO_POINTS = new Set(['withdraw.momo', 'withdraw.crypto', 'withdraw.walletPlatform', 'deposit.cedi']);
const CRYPTO_WORDS = /\b(USDC|USDT|MATIC|Polygon|crypto|Binance|AZM|gas)\b/i;

/** A line of the server's help text without what it says of crypto. @param {unknown} text */
function plainText(text) {
    if (typeof text !== 'string' || !CRYPTO_WORDS.test(text)) return text;
    return text
        .replace(/\s*\([^()]*\)/g, (part) => (CRYPTO_WORDS.test(part) ? '' : part))
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => !CRYPTO_WORDS.test(sentence))
        .join(' ');
}
/** @param {unknown} list */
const plainLines = (list) => (Array.isArray(list) ? list.map(plainText).filter(Boolean) : list);

/**
 * The charge points an admin sets in cedis: the ones charged today, with their
 * percentages and rules. A fee on crypto, and one that only exists to be
 * modelled in USDC, is not in the list, so it can be neither read nor
 * published from the page.
 * @param {any[]} catalog
 */
export function cediCatalog(catalog) {
    return (catalog || [])
        .filter((p) => p.status !== 'MODELED' && !CRYPTO_FLOWS.has(p.flow) && !CRYPTO_POINTS.has(p.id) && !CRYPTO_WORDS.test(String(p.name)))
        .map((p) => ({
            ...p,
            summary: plainText(p.summary),
            when: plainText(p.when),
            payer: plainText(p.payer),
            refunds: plainLines(p.refunds),
            caveats: plainLines(p.caveats),
            params: (p.params || []).filter((/** @type {any} */ x) => x.unit !== UNITS.USDC && !CRYPTO_WORDS.test(String(x.label))).map((/** @type {any} */ x) => ({ ...x, caveat: plainText(x.caveat), notPublishableReason: plainText(x.notPublishableReason) })),
        }))
        .filter((p) => p.params.length > 0);
}

// ── inputs and refusals ──────────────────────────────────────────────────────

/** "1.5" → 150 bps; "" → null; anything else (or > 2 decimals) → NaN. */
export function percentToBps(text) {
    const t = String(text ?? '').trim();
    if (t === '') return null;
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
    const [w, f = ''] = t.split('.');
    return Number(w) * 100 + Number((f + '00').slice(0, 2));
}

/** 150 bps → "1.5" (for an input box). */
export function bpsToPercent(bps) {
    if (bps == null || bps === '' || Number.isNaN(Number(bps))) return '';
    return String(Number((Number(bps) / 100).toFixed(2)));
}

/**
 * What to tell the admin when a publish fails, by the backend's code. An
 * unknown failure is "unconfirmed", never "refused": it may have landed.
 * @returns {{title: string, body: string, reload: boolean, askFactor: boolean}}
 */
export function publishErrorCopy(err) {
    const code = err && err.code;
    switch (code) {
        case 'FEE_CHANGED_MEANWHILE':
            return { title: 'Someone changed these fees', body: 'The live values changed after you loaded the Fee Lab. Reload, check them, then publish again.', reload: true, askFactor: false };
        case '2FA_REQUIRED':
            return { title: 'Authenticator code needed', body: 'Enter the 6-digit code from your authenticator app.', reload: false, askFactor: true };
        case 'PASSWORD_REQUIRED':
            return { title: 'Password needed', body: 'Your account has no authenticator, so confirm with your password.', reload: false, askFactor: true };
        case 'FACTOR_REJECTED':
            return { title: 'Not accepted', body: 'That code or password was not accepted. Nothing was published.', reload: false, askFactor: true };
        case 'TOTP_REPLAYED':
            return { title: 'Code already used', body: 'That code was already used. Wait for the next one, then publish. Nothing was published.', reload: false, askFactor: true };
        case 'SESSION_RENEWED':
            return { title: 'Session renewed', body: 'Your session had expired and was renewed. Enter a new code, then publish. Nothing was published.', reload: false, askFactor: true };
        case 'SESSION_EXPIRED':
            return { title: 'Signed out', body: 'Your session has ended. Export your scenario to keep your draft, then sign in again. Nothing was published.', reload: false, askFactor: false };
        case 'FEE_NOT_PUBLISHABLE':
            return { title: 'Modelled only', body: 'One of these fees is not charged by the app yet, so it cannot be published.', reload: false, askFactor: false };
        case 'FEE_LAB_OUT_OF_BOUNDS':
        case 'FEE_LAB_UNKNOWN_KEY':
        case 'FEE_LAB_DUPLICATE_KEY':
        case 'FEE_LAB_REASON_REQUIRED':
        case 'FEE_LAB_NOTHING_TO_PUBLISH':
        case 'FEE_LAB_TOO_MANY':
            return { title: 'Not published', body: (err && err.message) || 'The server refused this change.', reload: false, askFactor: false };
        default:
            if (err && err.statusCode === 401) {
                return { title: 'Not confirmed', body: (err && err.message) || 'The second factor was not accepted.', reload: false, askFactor: true };
            }
            // The rate limiter answers before the route runs: nothing happened.
            if (err && err.statusCode === 429) {
                return { title: 'Too many requests', body: 'The server is limiting requests from this connection just now. Nothing was published; wait a minute and try again.', reload: false, askFactor: true };
            }
            return { title: 'Publish not confirmed', body: 'We could not confirm whether this published. Reload the Fee Lab and check the live values and history before trying again.', reload: true, askFactor: false };
    }
}

// ── scenarios (saved in this browser; export/import as JSON) ────────────────

export const SCENARIO_VERSION = 1;
const scenarioSchema = z.object({
    version: z.literal(SCENARIO_VERSION),
    name: z.string().trim().min(1).max(80),
    savedAt: z.string(),
    values: z.record(z.string(), z.union([z.number(), z.string()])),
    assumptions: z.object({
        growthPct: z.number().min(-100).max(10000).default(0),
        horizon: z.enum(['period', 'month', 'year']).default('month'),
        volumes: z.record(z.string(), z.object({ count: z.number().nonnegative(), avgUsdc: z.number().nonnegative() })).default({}),
    }).default({ growthPct: 0, horizon: 'month', volumes: {} }),
    notes: z.string().max(2000).optional(),
}).strict();

/** @returns {{ok: true, scenario: object} | {ok: false, message: string}} */
export function parseScenario(raw) {
    let data = raw;
    if (typeof raw === 'string') {
        try { data = JSON.parse(raw); } catch { return { ok: false, message: 'That file is not a Fee Lab scenario (not JSON).' }; }
    }
    const parsed = scenarioSchema.safeParse(data);
    if (!parsed.success) return { ok: false, message: 'That file is not a Fee Lab scenario this version can read.' };
    return { ok: true, scenario: parsed.data };
}

export function makeScenario({ name, values, assumptions, notes = '', now = new Date() }) {
    return scenarioSchema.parse({
        version: SCENARIO_VERSION,
        name,
        savedAt: now.toISOString(),
        values: values || {},
        assumptions: assumptions || { growthPct: 0, horizon: 'month', volumes: {} },
        ...(notes ? { notes } : {}),
    });
}

/**
 * Only the values a scenario changes from live, validated against the
 * catalog; unknown keys and invalid values are dropped and reported.
 */
export function applyScenario(catalog, scenario) {
    const params = new Map();
    for (const point of catalog || []) for (const p of point.params || []) params.set(p.key, p);
    /** @type {Record<string, number|string>} */
    const draft = {};
    const dropped = [];
    for (const [key, value] of Object.entries(scenario.values || {})) {
        const param = params.get(key);
        if (!param) { dropped.push({ key, message: 'No longer in the catalog.' }); continue; }
        const v = validateParamValue(param, value);
        if (!v.ok) { dropped.push({ key, message: /** @type {{message: string}} */ (v).message }); continue; }
        draft[key] = /** @type {{value: number|string}} */ (v).value;
    }
    return { draft, dropped };
}

const STORAGE_KEY = 'azm-fee-lab-scenarios-v1';

/** @param {Storage} [storage] */
export function loadScenarios(storage = globalThis.localStorage) {
    try {
        const raw = storage && storage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const list = JSON.parse(raw);
        return Array.isArray(list)
            ? list.map((s) => parseScenario(s)).filter((r) => r.ok).map((r) => /** @type {{scenario: any}} */ (r).scenario)
            : [];
    } catch {
        return [];
    }
}

/** Save (or replace by name) a scenario; returns the new list. */
export function saveScenario(scenario, storage = globalThis.localStorage) {
    const list = loadScenarios(storage).filter((s) => s.name !== scenario.name);
    list.unshift(scenario);
    storage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 50)));
    return list;
}

export function deleteScenario(name, storage = globalThis.localStorage) {
    const list = loadScenarios(storage).filter((s) => s.name !== name);
    storage.setItem(STORAGE_KEY, JSON.stringify(list));
    return list;
}
