import { z } from 'zod';
import { usdcOn } from './cryptoScope';
import { rightsOf } from './rights';

/**
 * Money settings — directive 1-E contract, with the bound corrections from the
 * follow-up review.
 *
 * Canonical setting keys are the Money Contract Part 4 §8 names. The work packet
 * Part 5 §1-E spells the two payment-topup directions differently; rather than
 * invent a nested scheme, this file owns one explicit mapping
 * (LEGACY_KEY_ALIASES) and records the discrepancy for the owner.
 */

// ── Keys ─────────────────────────────────────────────────────────────────────
export const MONEY_SETTING_KEYS = [
    'quoteTtl.payment_topup',
    'quoteTtl.bucket_convert',
    'fxSpread.CONVERT_GHS_TO_USDC',
    'fxSpread.CONVERT_USDC_TO_GHS',
    'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC',
    'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS',
    'stepUpThresholdGhs',
    'balanceHeadlineMode',
    'bankPayoutFeeGhs',
];

/**
 * Part 5 §1-E names for the payment-topup directions, mapped onto the Part 4 §8
 * canonical keys. Recorded, not silently dropped: the owner must confirm which
 * spelling the backend will expose before the live gateway is connected.
 */
export const LEGACY_KEY_ALIASES = {
    'fxSpread.payment_topup.GHS_USDC': 'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC',
    'fxSpread.payment_topup.USDC_GHS': 'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS',
};

export const MONEY_SETTINGS_WRITE_PERMISSION = 'money.settings.write';
/** The backend requires this for GET /api/admin/money-settings. */
export const MONEY_SETTINGS_VIEW_PERMISSION = 'money.settings.view';

// ── Bounds ───────────────────────────────────────────────────────────────────
/**
 * Whole seconds, inclusive. Defaults are the documented ones: a top-up quote
 * lives 45s, a bucket-convert quote 60s.
 */
export const QUOTE_TTL = { min: 10, max: 900, unit: 'seconds' };
export const QUOTE_TTL_DEFAULTS = { 'quoteTtl.payment_topup': 45, 'quoteTtl.bucket_convert': 60 };

/** Spreads are held as integer basis points; 0–10% inclusive is 0–1000 bps. */
export const FX_SPREAD = { min: 0, max: 1000, unit: 'basis points' };

/**
 * GHS threshold: 0.00 is meaningful (always step up), so the floor is zero.
 * The ceiling is the BACKEND's (src/lib/moneySettingsContract.js, PR #405):
 * '1000000000.00', inclusive. An unbounded client would let an operator type a
 * value the backend then refuses — and a portal that accepts what the server
 * rejects is a lie about what was saved.
 */
export const STEP_UP_THRESHOLD = { min: '0.00', max: '1000000000.00', maxInclusive: true, unit: 'GHS' };
/** Cedi fee on one bank payout. Same bounds as the backend (0.00 to 1000.00). */
export const BANK_PAYOUT_FEE = { min: '0.00', max: '1000.00', maxInclusive: true, unit: 'GHS' };

export const HEADLINE_MODES = ['COMBINED_ESTIMATE', 'NATIVE_ONLY'];

export const OWNER_RESOLVED_KEY = 'balanceHeadlineMode';

/**
 * Owner decision D1, as the BACKEND now implements it (PR #405 + the GHS-first
 * valuation contract, backend PR #369). The value is NATIVE_ONLY: the headline
 * is the authoritative native-GHS balance only, and any USDC figure is an
 * estimate beneath it — never folded in. COMBINED_ESTIMATE is superseded.
 * The key stays protected: money.settings.write cannot change it, and the
 * backend refuses with MONEY_SETTING_OWNER_RESOLVED.
 */
export const OWNER_RESOLVED_VALUE = 'NATIVE_ONLY';
export const SUPERSEDED_HEADLINE_MODES = {
    COMBINED_ESTIMATE:
        'Superseded by the GHS-first valuation contract (backend PR #369): the headline is the native GHS balance only, and the USDC figure is an estimate displayed beneath it, never folded into the headline.',
};


export const MONEY_SETTING_BOUNDS = {
    'quoteTtl.payment_topup': { kind: 'int', ...QUOTE_TTL },
    'quoteTtl.bucket_convert': { kind: 'int', ...QUOTE_TTL },
    'fxSpread.CONVERT_GHS_TO_USDC': { kind: 'bps', ...FX_SPREAD },
    'fxSpread.CONVERT_USDC_TO_GHS': { kind: 'bps', ...FX_SPREAD },
    'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC': { kind: 'bps', ...FX_SPREAD },
    'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS': { kind: 'bps', ...FX_SPREAD },
    balanceHeadlineMode: { kind: 'enum', values: HEADLINE_MODES, default: OWNER_RESOLVED_VALUE, unit: '' },
    stepUpThresholdGhs: { kind: 'ghs', ...STEP_UP_THRESHOLD },
    bankPayoutFeeGhs: { kind: 'ghs', ...BANK_PAYOUT_FEE },
};

/** Backend refusal codes (src/lib/moneySettingsContract.js CODES). */
export const MONEY_SETTING_CODES = {
    UNKNOWN_KEY: 'MONEY_SETTING_UNKNOWN_KEY',
    INVALID_VALUE: 'MONEY_SETTING_INVALID_VALUE',
    OUT_OF_BOUNDS: 'MONEY_SETTING_OUT_OF_BOUNDS',
    REASON_REQUIRED: 'MONEY_SETTING_REASON_REQUIRED',
    OWNER_RESOLVED: 'MONEY_SETTING_OWNER_RESOLVED',
    UNKNOWN_ROLLOUT_FLAG: 'MONEY_SETTING_UNKNOWN_ROLLOUT_FLAG',
    STORE_UNAVAILABLE: 'MONEY_SETTING_STORE_UNAVAILABLE',
    INTERNAL_ERROR: 'MONEY_SETTING_INTERNAL_ERROR',
    // The write said which revision it replaces, and that is no longer the
    // newest: another admin changed it meanwhile, or this very change was
    // already stored (a resend). Nothing was stored by this request.
    CHANGED_MEANWHILE: 'MONEY_SETTING_CHANGED_MEANWHILE',
    EXPECTED_REVISION_REQUIRED: 'MONEY_SETTING_EXPECTED_REVISION_REQUIRED',
};

/**
 * Operator copy for a typed backend refusal. Branching on the CODE (never the
 * message) is the backend contract; this map is the only place the portal turns
 * a code into a sentence.
 */
export function refusalCopyForCode(code) {
    switch (code) {
        case MONEY_SETTING_CODES.OWNER_RESOLVED:
            return 'This setting is an owner-resolved decision and cannot be changed here. It requires the separate owner procedure.';
        case MONEY_SETTING_CODES.OUT_OF_BOUNDS:
            return 'That value is outside the bounds the backend enforces. The change was not saved.';
        case MONEY_SETTING_CODES.INVALID_VALUE:
            return 'The backend refused this value as invalid. The change was not saved.';
        case MONEY_SETTING_CODES.REASON_REQUIRED:
            return 'The backend requires a reason for every money-settings change. The change was not saved.';
        case MONEY_SETTING_CODES.UNKNOWN_KEY:
            return 'The backend does not recognise this setting key. The change was not saved.';
        case MONEY_SETTING_CODES.STORE_UNAVAILABLE:
            return 'The settings store is unreachable, so nothing was saved. Try again when the service is back.';
        case MONEY_SETTING_CODES.INTERNAL_ERROR:
            return 'The backend could not complete the change. Nothing was saved — check History before retrying.';
        case MONEY_SETTING_CODES.CHANGED_MEANWHILE:
            return 'This setting changed since you opened it (another admin saved it, or this change was already stored). Nothing was saved now: the current value and History are shown again.';
        case MONEY_SETTING_CODES.EXPECTED_REVISION_REQUIRED:
            return 'The server needs to know which version of this setting the change replaces. Nothing was saved: reload the page and try again.';
        default:
            return null;
    }
}

/** True when the change provably did not happen (safe to retry as a fresh edit). */
export function refusalIsPreSave(code) {
    return (
        code === MONEY_SETTING_CODES.OUT_OF_BOUNDS ||
        code === MONEY_SETTING_CODES.INVALID_VALUE ||
        code === MONEY_SETTING_CODES.REASON_REQUIRED ||
        code === MONEY_SETTING_CODES.UNKNOWN_KEY ||
        code === MONEY_SETTING_CODES.CHANGED_MEANWHILE ||
        code === MONEY_SETTING_CODES.EXPECTED_REVISION_REQUIRED ||
        code === MONEY_SETTING_CODES.OWNER_RESOLVED
    );
}

/** Settings about converting cedis to or from USDC. @param {string} key */
const isConversionSetting = (key) => /USDC/.test(key) || key === 'quoteTtl.bucket_convert';

/** A setting's words, without USDC while it is out of the portal (lib/cryptoScope). @param {any} meta */
const wordsOf = (meta) => (usdcOn() ? meta : { ...meta, description: meta.cediDescription ?? meta.description, explanation: meta.cediExplanation ?? meta.explanation });

export const MONEY_SETTING_META = {
    'quoteTtl.payment_topup': {
        group: 'Quote lifetime',
        label: 'Payment top-up quote TTL',
        description: 'How long a top-up quote stays payable, in whole seconds.',
    },
    'quoteTtl.bucket_convert': {
        group: 'Quote lifetime',
        label: 'Bucket convert quote TTL',
        description: 'How long a bucket-conversion quote stays valid, in whole seconds.',
    },
    'fxSpread.CONVERT_GHS_TO_USDC': {
        group: 'FX spread',
        label: 'Convert GHS → USDC',
        description: 'Spread applied when GHS is converted into a USDC bucket.',
    },
    'fxSpread.CONVERT_USDC_TO_GHS': {
        group: 'FX spread',
        label: 'Convert USDC → GHS',
        description: 'Spread applied when a USDC bucket is converted into GHS.',
    },
    'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC': {
        group: 'FX spread',
        label: 'Payment top-up — GHS from USDC',
        description: 'USDC is converted to cover a GHS shortfall at payment time.',
    },
    'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS': {
        group: 'FX spread',
        label: 'Payment top-up — USDC from GHS',
        description: 'GHS is converted to cover a USDC shortfall at payment time.',
    },
    stepUpThresholdGhs: {
        group: 'Step-up',
        label: 'Step-up threshold (GHS)',
        description: 'Direct GHS payments at or above this amount require step-up. 0.00 means always.',
    },
    bankPayoutFeeGhs: {
        group: 'Payout fees',
        label: 'Bank payout fee (GHS)',
        description: 'The cedi fee on one bank payout. 0.00 means no fee. Bank payouts with a fee above 0.00 stay closed until the refund policy for that fee is approved.',
    },
    'balanceHeadlineMode': {
        group: 'Headline',
        label: 'Balance headline mode',
        description: 'Owner decision D1 (protected): the headline is the authoritative native-GHS balance only. Any USDC figure is an estimate displayed beneath it, never spendable GHS and never folded into the headline.',
        cediDescription: 'Owner decision D1 (protected): the headline is the cedi balance only.',
        ownerDecision: OWNER_RESOLVED_VALUE,
    },
};

/**
 * Read-only rollout flags. There is deliberately no writer for these anywhere in
 * the portal: they are displayed with an explanation and nothing else.
 */
export const READ_ONLY_FLAGS = [
    {
        key: 'nativeGhsSettlementEnabled',
        label: 'Native GHS settlement',
        explanation: 'Settles GHS legs from the native GHS book instead of crossing through USDC.',
        cediExplanation: 'Settles cedi payments straight from the cedi book.',
    },
    {
        key: 'nativeGhsWithdrawalEnabled',
        label: 'Native GHS withdrawal',
        explanation: 'Allows withdrawal paid from native GHS. Off until the authority regime is activated.',
    },
    {
        key: 'fiatLiquidityAuthorityEnabled',
        label: 'Fiat liquidity authority',
        explanation: 'Makes fiat liquidity authoritative for settlement decisions. One-way latch once on.',
    },
    {
        key: 'modelBSettlementEnabled',
        label: 'Model B settlement',
        explanation: 'Routes settlement through the provider-side GHS model. Off by default.',
    },
];

// ── Response shapes ──────────────────────────────────────────────────────────
const moneySettingEntry = z.object({
    key: z.string(),
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
    effectiveFrom: z.string().nullable(),
    source: z.string().nullable(),
    // The newest revision written for this key (scheduled ones included); a
    // save sends it back as expectedRevisionId. Absent from an older server.
    headRevisionId: z.string().nullable().optional(),
});

export const moneySettingsResponseSchema = z.object({
    settings: z.array(moneySettingEntry),
    flags: z.record(z.string(), z.union([z.boolean(), z.string(), z.number(), z.null()])),
    bounds: z.record(z.string(), z.object({
        min: z.union([z.number(), z.string()]).nullable(),
        max: z.union([z.number(), z.string()]).nullable(),
        unit: z.string().nullable(),
    })).optional(),
});

// ── Validation ───────────────────────────────────────────────────────────────
const GHS_AMOUNT = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;

function isPlainInteger(text) {
    return typeof text === 'string' && /^\d+$/.test(text);
}

/** Exact comparison of two GHS decimal strings by pesewas. No floats anywhere. */
export function compareGhs(a, b) {
    const toPesewas = (v) => {
        const [whole, frac = ''] = String(v).split('.');
        return BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2));
    };
    const pa = toPesewas(a);
    const pb = toPesewas(b);
    if (pa === pb) return 0;
    return pa > pb ? 1 : -1;
}

export function canonicalKey(key) {
    return LEGACY_KEY_ALIASES[key] || key;
}

export function spreadPercent(bps) {
    const n = Number(bps);
    if (!Number.isInteger(n) || n < 0) return null;
    return `${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}%`;
}

/**
 * One shape always: ok/value/error together, so type narrowing never breaks.
 * @returns {{ok: boolean, value: (string|number|null), error: (string|null)}}
 */
export function validateSettingValue(rawKey, rawValue) {
    const key = canonicalKey(rawKey);
    const bound = MONEY_SETTING_BOUNDS[key];
    if (!bound) {
        return { ok: false, value: null, error: 'This key is not an editable money setting.' };
    }
    if (bound.kind === 'enum') {
        const chosen = String(rawValue ?? '');
        return bound.values.includes(chosen)
            ? { ok: true, value: chosen, error: null }
            : { ok: false, value: null, error: `One of ${bound.values.join(' or ')}.` };
    }
    const text = typeof rawValue === 'number' ? String(rawValue) : String(rawValue ?? '').trim();

    if (bound.kind === 'ghs') {
        if (text === '') return { ok: false, value: null, error: 'Enter an amount.' };
        if (/[eE]/.test(text)) return { ok: false, value: null, error: 'Exponent notation is not allowed.' };
        if (text.startsWith('-')) return { ok: false, value: null, error: 'Negative amounts are not allowed.' };
        if (!GHS_AMOUNT.test(text)) {
            return { ok: false, value: null, error: 'Use a plain amount with at most two decimal places.' };
        }
        const normalised = text.includes('.') ? text : `${text}.00`;
        if (compareGhs(normalised, bound.min) < 0) {
            return { ok: false, value: null, error: `Minimum is ${bound.min} ${bound.unit}.` };
        }
        if (bound.max !== null && bound.max !== undefined && compareGhs(normalised, bound.max) > 0) {
            return { ok: false, value: null, error: `Maximum is ${bound.max} ${bound.unit}.` };
        }
        return { ok: true, value: normalised, error: null };
    }

    if (text !== '' && !isPlainInteger(text)) {
        return {
            ok: false,
            value: null,
            error: bound.kind === 'bps' ? 'Whole basis points only.' : 'Whole numbers only.',
        };
    }
    const numeric = Number(text);
    if (!Number.isInteger(numeric)) {
        return { ok: false, value: null, error: 'Whole numbers only.' };
    }
    if (numeric < bound.min) {
        const human = bound.kind === 'bps' ? `${spreadPercent(bound.min)} (${bound.min} bps)` : `${bound.min} ${bound.unit}`;
        return { ok: false, value: null, error: `Minimum is ${human}.` };
    }
    if (bound.max !== null && numeric > bound.max) {
        const human = bound.kind === 'bps' ? `${spreadPercent(bound.max)} (${bound.max} bps)` : `${bound.max} ${bound.unit}`;
        return { ok: false, value: null, error: `Maximum is ${human}.` };
    }
    return { ok: true, value: numeric, error: null };
}

/** Human description of a bound, used for hints and error copy. */
export function describeBound(key) {
    const bound = MONEY_SETTING_BOUNDS[canonicalKey(key)];
    if (!bound) return '';
    if (bound.kind === 'ghs') {
        return `Any amount from ${bound.min} ${bound.unit}, two decimals.`;
    }
    if (bound.kind === 'bps') {
        return `${spreadPercent(bound.min)} to ${spreadPercent(bound.max)} (${bound.min}–${bound.max} bps).`;
    }
    if (bound.kind === 'enum') {
        return `One of ${bound.values.join(' or ')}.`;
    }
    return `Whole ${bound.unit} from ${bound.min} to ${bound.max}.`;
}

/** Display value for a stored setting value. */
export function displayValue(key, value) {
    const bound = MONEY_SETTING_BOUNDS[canonicalKey(key)];
    if (value === null || value === undefined || value === '') return '—';
    if (key === OWNER_RESOLVED_KEY) return String(value);
    if (!bound) return String(value);
    if (bound.kind === 'bps') {
        const pct = spreadPercent(value);
        return pct ? `${pct} (${value} bps)` : String(value);
    }
    if (bound.kind === 'ghs') return `${value} ${bound.unit}`;
    return `${value} ${bound.unit}`;
}

/** Whether a key may be edited at all, and why not when it may not. */
export function editableState(key) {
    if (!MONEY_SETTING_BOUNDS[key]) {
        return { editable: false, reason: 'Not an editable money setting.' };
    }
    if (key === OWNER_RESOLVED_KEY) {
        return {
            editable: false,
            reason:
                'Owner-resolved decision (protected). The backend refuses changes with MONEY_SETTING_OWNER_RESOLVED; a change requires the separate owner procedure.',
        };
    }
    return { editable: true, reason: null };
}

/**
 * The admin's permission list as the server sent it, or null when it is not
 * known (lib/rights). `permission_ids` is an older name for the same list.
 */
function knownList(admin) {
    if (!admin) return null;
    const list = admin.permissions ?? admin.permission_ids;
    const r = rightsOf({ ...admin, permissions: list });
    return r.state === 'known' ? r.list : null;
}

export function canViewMoneySettings(admin) {
    if (!admin) return false;
    const list = knownList(admin);
    // A known list decides: every admin's ACCOUNT role is ADMIN, finance and
    // read-only admins included, so the role says nothing once the server has
    // said which permissions this admin holds (GET /api/admin/me/permissions).
    if (list) return list.includes('*') || list.includes(MONEY_SETTINGS_VIEW_PERMISSION) || list.includes(MONEY_SETTINGS_WRITE_PERMISSION);
    // Not known: reading is the server's to refuse, so an admin account asks.
    const role = String(admin.role ?? '').toUpperCase();
    return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

/**
 * Unwrap GET /api/admin/money-settings/:key/history.
 * Backend shape: { success, key, history: [...], data: { key, history } }.
 * Each row: { key, kind, value, effectiveFrom, effectiveAt, createdAt,
 *             updatedBy, reason, revisionId, status: active|scheduled|superseded }.
 * Reading `rows` as a bare array (the old gateway) always produced [].
 */
export function normaliseHistoryResponse(raw) {
    if (!raw) return [];
    const rows = Array.isArray(raw) ? raw : Array.isArray(raw.history) ? raw.history : Array.isArray(raw.data?.history) ? raw.data.history : [];
    return rows.map((row) => ({
        ...row,
        status: row.status || 'superseded',
        effectiveFrom: row.effectiveFrom ?? row.effectiveAt ?? null,
    }));
}

/**
 * Fail closed: an admin without the explicit permission gets no write
 * controls, and neither does one whose rights are not known yet (a money
 * setting is a money action: lib/rights MONEY_OR_FINAL).
 */
export function canWriteMoneySettings(admin) {
    const list = knownList(admin);
    if (!list) return false;
    return list.includes('*') || list.includes(MONEY_SETTINGS_WRITE_PERMISSION);
}

/** Confirmation copy: selected value, when it takes effect and why. */
export function buildConfirmation(key, rawValue, effectiveFrom, note = '') {
    const meta = MONEY_SETTING_META[canonicalKey(key)];
    const validated = validateSettingValue(key, rawValue);
    return {
        key: canonicalKey(key),
        label: meta?.label || key,
        rawValue: String(rawValue ?? ''),
        valid: validated.ok,
        error: validated.error,
        displayValue: validated.ok ? displayValue(key, validated.value) : String(rawValue ?? ''),
        // ONE name for this instant across the local model. The backend accepts
        // `effectiveFrom` (and its `effectiveAt` alias) on write, and returns
        // both on read; the portal standardises on effectiveFrom.
        effectiveFrom: effectiveFrom || '',
        note,
    };
}

/**
 * The confirmation a change starts from: the setting's key and the value
 * typed, and NO time it takes effect. Empty means "now", decided by the server
 * when the change arrives; a time filled in when the form opened would
 * backdate the change and could put it before a colleague's save made since.
 */
export function newConfirmation(key, rawValue = '') {
    return buildConfirmation(key, rawValue, '');
}

/**
 * Why a chosen "takes effect" time cannot be sent, or null. The server
 * accepts a past time, which would backdate the change: it is refused here.
 * @param {string | null | undefined} iso   the chosen instant (ISO), or empty for now
 * @param {number} [now]
 */
export function effectiveTimeProblem(iso, now = Date.now()) {
    if (!iso) return null;
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return 'That time could not be read. Leave "Takes effect" empty for now, or choose a later time.';
    if (t < now) return 'That time has passed: the change would be backdated. Leave "Takes effect" empty for now, or choose a later time.';
    return null;
}

/**
 * The screen's decision model. The page renders exactly this; tests assert it.
 * @returns {object}
 */
export function buildMoneySettingsModel({ admin, snapshot, mode, error }) {
    const canWrite = canWriteMoneySettings(admin);
    const canView = canViewMoneySettings(admin);
    const unavailable = Boolean(error) || !snapshot;
    const shown = (snapshot?.settings || []).filter((/** @type {any} */ entry) => usdcOn() || !isConversionSetting(entry.key));
    const settings = shown.map((entry) => {
        const { editable, reason } = editableState(entry.key);
        const meta = wordsOf(MONEY_SETTING_META[entry.key] || {});
        return {
            key: entry.key,
            label: meta.label || entry.key,
            group: meta.group || 'Other',
            description: meta.description || '',
            display: displayValue(entry.key, entry.value),
            effectiveFrom: entry.effectiveFrom ?? null,
            source: entry.source ?? null,
            editable: editable && canWrite,
            reason: reason || (canWrite ? null : 'Requires the money.settings.write permission.'),
            ownerDecision: meta.ownerDecision ?? null,
            boundHint: describeBound(entry.key),
            // undefined when the server does not send it (an older server).
            headRevisionId: entry.headRevisionId,
        };
    });
    return {
        mode,
        canWrite,
        canView,
        unavailable,
        // Fail closed: without money.settings.view the surface renders nothing
        // actionable, because the backend would refuse the read anyway.
        denied: !canView,
        errorText: error ? String(error) : null,
        settings,
        groups: [...new Set(settings.map((s) => s.group))],
        flags: READ_ONLY_FLAGS.map((flag) => ({
            ...wordsOf(flag),
            value: snapshot?.flags ? snapshot.flags[flag.key] ?? null : null,
        })),
        flagWritesAllowed: false,
        headlineModeDecision: OWNER_RESOLVED_VALUE,
    };
}
