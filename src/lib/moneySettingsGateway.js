import {
    moneySettingsResponseSchema,
    canonicalKey,
    normaliseHistoryResponse,
    refusalCopyForCode,
    OWNER_RESOLVED_VALUE,
    MONEY_SETTING_KEYS,
    QUOTE_TTL_DEFAULTS,
} from './moneySettingsContract';

/**
 * Money settings gateway.
 *
 * The backend 1-E API is NOT implemented yet, so this module is deliberately
 * split: a live gateway that speaks the agreed contract and reports an honest
 * unavailable state when no client is supplied, and a mock gateway that is only
 * reachable when a caller explicitly asks for it outside a production build.
 */

export const MONEY_SETTINGS_MODE = { LIVE: 'live', MOCK: 'mock' };

export class MoneySettingsUnavailable extends Error {
    constructor(message = 'Money settings API is not available.') {
        super(message);
        this.name = 'MoneySettingsUnavailable';
        this.code = 'MONEY_SETTINGS_UNAVAILABLE';
    }
}

export class MoneySettingsRejected extends Error {
    /** @param {string} message */
    constructor(message) {
        super(message);
        this.name = 'MoneySettingsRejected';
        /** @type {string} */
        this.code = 'MONEY_SETTINGS_REJECTED';
        /** @type {number | undefined} */
        this.statusCode = undefined;
    }
}

/** A default-off flag row, used only to shape mock data. */
function mockSnapshot() {
    return {
        settings: MONEY_SETTING_KEYS.map((key) => ({
            key,
            value: key === 'balanceHeadlineMode'
                ? OWNER_RESOLVED_VALUE
                : (QUOTE_TTL_DEFAULTS[key] ?? (key === 'stepUpThresholdGhs' ? '0.00' : null)),
            effectiveFrom: null,
            source: 'mock',
        })),
        flags: {
            nativeGhsSettlementEnabled: false,
            nativeGhsWithdrawalEnabled: false,
            fiatLiquidityAuthorityEnabled: false,
            modelBSettlementEnabled: false,
        },
        bounds: {},
    };
}

/**
 * Live gateway over the existing AdminPortal API client (api.moneySettings).
 * No second HTTP or auth layer: the client owns base URL, token and refresh.
 */
export function createLiveMoneySettingsGateway(client) {
    if (!client || typeof client.get !== 'function') {
        return {
            mode: MONEY_SETTINGS_MODE.LIVE,
            async get() { throw new MoneySettingsUnavailable(); },
            async update() { throw new MoneySettingsUnavailable(); },
            async history() { throw new MoneySettingsUnavailable(); },
        };
    }
    return {
        mode: MONEY_SETTINGS_MODE.LIVE,
        async get() {
            const raw = await client.get();
            const parsed = moneySettingsResponseSchema.safeParse(raw);
            if (!parsed.success) {
                throw new MoneySettingsRejected('Money settings response did not match the agreed shape.');
            }
            return parsed.data;
        },
        async update(key, { value, effectiveFrom, note, factor, expectedRevisionId }) {
            if (!note || !String(note).trim()) {
                throw new MoneySettingsRejected('A reason is required for every money-settings change.');
            }
            const body = { value, note: String(note).trim() };
            if (effectiveFrom) body.effectiveFrom = effectiveFrom;
            // The revision this change replaces (null when the setting has
            // none): the server refuses a stale one, so a resend or a change
            // made meanwhile is never stored twice or overwritten blind.
            if (expectedRevisionId !== undefined) body.expectedRevisionId = expectedRevisionId;
            // The second factor the server asks for a money-setting write
            // (middleware/require2FA): the authenticator code, or the password
            // of an account without one. Sent only when given.
            if (factor && factor.totpToken) body.totpToken = String(factor.totpToken).trim();
            else if (factor && factor.password) body.password = factor.password;
            try {
                return await client.update(canonicalKey(key), body);
            } catch (err) {
                // Typed backend refusal: keep the code, render the mapped copy.
                const code = /** @type {{ code?: string, statusCode?: number }} */ (err)?.code;
                const statusCode = /** @type {{ code?: string, statusCode?: number }} */ (err)?.statusCode;
                const mapped = refusalCopyForCode(code ?? null);
                if (mapped) {
                    // The operator sentence, then the server's own words (they
                    // carry the specifics, such as the bounds it enforces).
                    const said = /** @type {{ message?: string }} */ (err)?.message;
                    const rejected = new MoneySettingsRejected(
                        typeof said === 'string' && said.trim() && said !== 'Request failed' ? `${mapped} The server said: ${said.trim()}` : mapped,
                    );
                    // Preserve the backend's exact code and status so callers can
                    // branch on them; the message is only the operator sentence.
                    rejected.code = code || 'MONEY_SETTINGS_REJECTED';
                    rejected.statusCode = statusCode;
                    throw rejected;
                }
                // The second factor was refused or missing, or the session
                // lapsed: the server stopped before the write, so nothing was
                // stored. The code is kept so the page can ask again.
                const FACTOR = {
                    '2FA_REQUIRED': 'This change needs your authenticator code. Nothing was saved.',
                    PASSWORD_REQUIRED: 'This change needs your password (your account has no authenticator). Nothing was saved.',
                    FACTOR_REJECTED: 'The code or password was not accepted. Nothing was saved.',
                    // require2FA refuses a code already used (409), and one it
                    // could not check (503), before the change is looked at.
                    TOTP_REPLAYED: 'That authenticator code was already used, so this request saved nothing. Wait for the next code, then confirm again.',
                    TOTP_CLAIM_STORE_UNAVAILABLE: 'Your code could not be checked just now. Nothing was saved; try again shortly.',
                    SESSION_RENEWED: 'Your session had lapsed and has been renewed. Nothing was saved: confirm the change again.',
                    SESSION_EXPIRED: 'Your session has expired. Sign in again; nothing was saved.',
                };
                if (code && FACTOR[code]) {
                    const factorRefused = new MoneySettingsRejected(FACTOR[code]);
                    factorRefused.code = code;
                    factorRefused.statusCode = statusCode;
                    throw factorRefused;
                }
                // A permission refusal is decided before anything is stored:
                // it is a refusal, not an unknown outcome.
                if (statusCode === 403) {
                    const forbidden = new MoneySettingsRejected(
                        'The server refused: changing money settings needs the money.settings.write permission. Nothing was saved.'
                    );
                    forbidden.code = code || 'MONEY_SETTINGS_FORBIDDEN';
                    forbidden.statusCode = 403;
                    throw forbidden;
                }
                // The rate limiter answers before the route runs.
                if (statusCode === 429) {
                    const limited = new MoneySettingsRejected(
                        'The server is limiting requests from this connection just now. Nothing was saved; wait a minute and confirm again.'
                    );
                    limited.code = 'RATE_LIMITED';
                    limited.statusCode = 429;
                    throw limited;
                }
                // No typed code: the change may or may not have landed. Never
                // claim it was refused outright — say it is unconfirmed.
                const unconfirmed = new MoneySettingsRejected(
                    'The change could not be confirmed. Nothing is claimed either way — check History before retrying.'
                );
                unconfirmed.code = 'MONEY_SETTINGS_UNCONFIRMED';
                unconfirmed.statusCode = statusCode;
                throw unconfirmed;
            }
        },
        async history(key) {
            const raw = await client.history(canonicalKey(key));
            return normaliseHistoryResponse(raw);
        },
    };
}

/**
 * Mock gateway for tests and an explicitly selected development preview.
 * It never pretends a write succeeded unless the caller asked it to accept.
 */
export function createMockMoneySettingsGateway(options = {}) {
    const seed = options.seed || mockSnapshot();
    const state = {
        settings: seed.settings.map((s) => ({ ...s })),
        flags: { ...seed.flags },
        bounds: seed.bounds || {},
    };
    const revisions = options.history || [];
    const calls = [];
    const failWrites = options.failWrites === true;
    const unavailable = options.unavailable === true;

    return {
        mode: MONEY_SETTINGS_MODE.MOCK,
        calls,
        async get() {
            if (unavailable) throw new MoneySettingsUnavailable('Mock gateway is configured as unavailable.');
            return JSON.parse(JSON.stringify(state));
        },
        async update(key, payload) {
            calls.push({ op: 'update', key, payload });
            if (unavailable) throw new MoneySettingsUnavailable('Mock gateway is configured as unavailable.');
            if (failWrites) throw new MoneySettingsRejected('The server rejected this change.');
            if (!payload || !payload.note || !String(payload.note).trim()) {
                throw new MoneySettingsRejected('A reason is required for every money-settings change.');
            }
            const entry = state.settings.find((s) => s.key === key);
            if (!entry) throw new MoneySettingsRejected('Unknown money setting.');
            revisions.unshift({
                key,
                value: entry.value,
                effectiveFrom: entry.effectiveFrom,
                source: entry.source,
                note: payload.note,
            });
            entry.value = payload.value;
            entry.effectiveFrom = payload.effectiveFrom || entry.effectiveFrom;
            entry.source = 'mock-gateway';
            return { key, value: entry.value, effectiveFrom: entry.effectiveFrom };
        },
        async history(key) {
            if (unavailable) throw new MoneySettingsUnavailable('Mock gateway is configured as unavailable.');
            return revisions.filter((r) => r.key === key);
        },
    };
}

/**
 * Choose a gateway explicitly. Production never falls back to mock data: an
 * unset mode in a production build yields the unavailable live gateway.
 */
/**
 * @param {{mode?: string, client?: object|null, mockOptions?: object, isProduction?: boolean}} [options]
 */
export function resolveMoneySettingsGateway({ mode, client, mockOptions, isProduction } = {}) {
    if (mode === MONEY_SETTINGS_MODE.MOCK) {
        if (isProduction) {
            throw new MoneySettingsRejected('Mock money settings are not available in a production build.');
        }
        return createMockMoneySettingsGateway(mockOptions || {});
    }
    return createLiveMoneySettingsGateway(client || null);
}
