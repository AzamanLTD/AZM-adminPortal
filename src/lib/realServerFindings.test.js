// What the run against a real backend (e2e/real) found, pinned without a
// server: each case is a shape or an outcome the real server produced.
import { describe, expect, it } from 'vitest';
import { DEVELOPMENT_API_URL, PRODUCTION_API_URL, resolveApiBaseUrl } from './apiBase';
import { canViewMoneySettings, canWriteMoneySettings } from './moneySettingsContract';
import { createLiveMoneySettingsGateway } from './moneySettingsGateway';
import { changesAreLive, publishErrorCopy } from './feeLabModel';
import { queryClientInstance } from './query-client';
import { refusedBy } from '@/components/kit/StatCard';

describe('which backend the portal talks to', () => {
    it('development never falls back to the live server', () => {
        expect(resolveApiBaseUrl({ PROD: false })).toBe(DEVELOPMENT_API_URL);
        expect(resolveApiBaseUrl({ PROD: false, VITE_API_URL: '' })).toBe('http://localhost:3000');
        expect(resolveApiBaseUrl({})).toBe('http://localhost:3000');
    });
    it('a production build keeps the live server as its default', () => {
        expect(resolveApiBaseUrl({ PROD: true })).toBe(PRODUCTION_API_URL);
    });
    it('VITE_API_URL wins, without a trailing slash', () => {
        expect(resolveApiBaseUrl({ PROD: true, VITE_API_URL: 'http://127.0.0.1:4102/' })).toBe('http://127.0.0.1:4102');
        expect(resolveApiBaseUrl({ PROD: false, VITE_API_URL: ' https://staging.example.com ' })).toBe('https://staging.example.com');
    });
});

describe('money-settings rights follow the server\'s permission list', () => {
    // Every admin's account role is ADMIN; GET /api/admin/me/permissions says
    // what this one may do (here, as for a READ_ONLY_ADMIN).
    const readOnly = { role: 'ADMIN', adminRole: 'READ_ONLY_ADMIN', permissions: ['users.view', 'money.settings.view'] };
    const support = { role: 'ADMIN', adminRole: 'SUPPORT_ADMIN', permissions: ['users.view', 'disputes.view'] };
    const superAdmin = { role: 'ADMIN', adminRole: 'SUPER_ADMIN', permissions: ['*'] };
    it('a read-only admin may view and not write, although its account role is ADMIN', () => {
        expect(canViewMoneySettings(readOnly)).toBe(true);
        expect(canWriteMoneySettings(readOnly)).toBe(false);
    });
    it('an admin without the view right is denied', () => {
        expect(canViewMoneySettings(support)).toBe(false);
    });
    it('a super admin keeps every right; an admin whose list is not known may read and not write', () => {
        expect(canWriteMoneySettings(superAdmin)).toBe(true);
        expect(canWriteMoneySettings({ role: 'ADMIN' })).toBe(false);
        expect(canViewMoneySettings({ role: 'ADMIN' })).toBe(true);
    });
});

describe('money-setting refusals the server sends', () => {
    const good = { get: async () => ({}), history: async () => [] };
    const failing = (/** @type {any} */ err) => createLiveMoneySettingsGateway({ ...good, update: async () => { throw err; } });
    const save = (/** @type {any} */ g) => g.update('quoteTtl.payment_topup', { value: 45, note: 'n', factor: { totpToken: '123456' } }).catch((/** @type {any} */ e) => e);

    it('a code already used (409 TOTP_REPLAYED) is a refusal of this request, not an unknown outcome', async () => {
        const e = await save(failing(Object.assign(new Error('This authenticator code has already been used. Wait for the next code and try again.'), { statusCode: 409, code: 'TOTP_REPLAYED' })));
        expect(e.code).toBe('TOTP_REPLAYED');
        expect(e.message).toContain('already used, so this request saved nothing');
    });
    it('a code that could not be checked (503) saved nothing', async () => {
        const e = await save(failing(Object.assign(new Error('x'), { statusCode: 503, code: 'TOTP_CLAIM_STORE_UNAVAILABLE' })));
        expect(e.message).toContain('Nothing was saved');
    });
    it('the rate limiter (429) answered before anything was saved', async () => {
        const e = await save(failing(Object.assign(new Error('Rate limit exceeded. Please try again shortly.'), { statusCode: 429 })));
        expect(e.code).toBe('RATE_LIMITED');
        expect(e.message).toContain('Nothing was saved');
    });
    it('a typed refusal keeps the server\'s own words', async () => {
        const e = await save(failing(Object.assign(new Error('quoteTtl.payment_topup must be a whole number of seconds from 10 to 900.'), { statusCode: 400, code: 'MONEY_SETTING_OUT_OF_BOUNDS' })));
        expect(e.message).toContain('outside the bounds the backend enforces');
        expect(e.message).toContain('The server said: quoteTtl.payment_topup must be a whole number of seconds from 10 to 900.');
    });
    it('no answer at all stays unconfirmed', async () => {
        const e = await save(failing(new TypeError('Failed to fetch')));
        expect(e.code).toBe('MONEY_SETTINGS_UNCONFIRMED');
    });
});

describe('Fee Lab outcomes', () => {
    const catalog = [{ id: 'invoice.fee', params: [{ key: 'fee.invoice.pct', unit: 'bps', live: 155 }] }, { id: 'refunds', params: [{ key: 'feeRefund.NO_SHOW', unit: 'policy', live: 'KEEP' }] }];
    it('a lost publish is recognised by the live values it left', () => {
        expect(changesAreLive(catalog, [{ key: 'fee.invoice.pct', to: 155 }])).toBe(true);
        expect(changesAreLive(catalog, [{ key: 'fee.invoice.pct', to: '155' }, { key: 'feeRefund.NO_SHOW', to: 'KEEP' }])).toBe(true);
        expect(changesAreLive(catalog, [{ key: 'fee.invoice.pct', to: 160 }])).toBe(false);
        expect(changesAreLive(catalog, [{ key: 'fee.unknown', to: 1 }])).toBe(false);
        expect(changesAreLive(catalog, [])).toBe(false);
    });
    it('a 429 from the rate limiter published nothing', () => {
        const copy = publishErrorCopy(Object.assign(new Error('Rate limit exceeded. Please try again shortly.'), { statusCode: 429 }));
        expect(copy.body).toContain('Nothing was published');
    });
    it('no answer is "not confirmed", never a refusal', () => {
        const copy = publishErrorCopy(new TypeError('Failed to fetch'));
        expect(copy.title).toBe('Publish not confirmed');
        expect(copy.reload).toBe(true);
    });
});

describe('a refused figure is named, not drawn as a failure', () => {
    it('names the permission the server asked for', () => {
        expect(refusedBy(Object.assign(new Error('Admin permission required: trades.view'), { statusCode: 403, requiredPermissions: ['trades.view'] }))).toBe('Refused: needs trades.view.');
        expect(refusedBy(Object.assign(new Error('x'), { statusCode: 403 }))).toBe('Refused for this admin.');
        expect(refusedBy(Object.assign(new Error('x'), { statusCode: 500 }))).toBe(false);
        expect(refusedBy(null)).toBe(false);
    });
});

describe('queries retry a server failure, never a refusal', () => {
    const retry = /** @type {(count: number, err: unknown) => boolean} */ (queryClientInstance.getDefaultOptions().queries?.retry);
    it('reads the status the API client sets (statusCode)', () => {
        expect(retry(0, { statusCode: 500 })).toBe(true);
        expect(retry(2, { statusCode: 500 })).toBe(false);
        expect(retry(0, { statusCode: 403 })).toBe(false);
        expect(retry(0, { statusCode: 429 })).toBe(false);
    });
});
