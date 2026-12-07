import { describe, expect, it } from 'vitest';
import {
    OWNER_RESOLVED_VALUE,
    SUPERSEDED_HEADLINE_MODES,
    MONEY_SETTING_META,
    refusalCopyForCode,
    refusalIsPreSave,
    normaliseHistoryResponse,
    canViewMoneySettings,
    MONEY_SETTING_BOUNDS,
    MONEY_SETTING_KEYS,
    LEGACY_KEY_ALIASES,
    READ_ONLY_FLAGS,
    HEADLINE_MODES,
    buildConfirmation,
    buildMoneySettingsModel,
    canWriteMoneySettings,
    canonicalKey,
    compareGhs,
    describeBound,
    displayValue,
    editableState,
    spreadPercent,
    validateSettingValue,
    moneySettingsResponseSchema,
} from './moneySettingsContract';
import {
    MONEY_SETTINGS_MODE,
    MoneySettingsUnavailable,
    createLiveMoneySettingsGateway,
    createMockMoneySettingsGateway,
    resolveMoneySettingsGateway,
} from './moneySettingsGateway';

// Role names must be REAL catalogue roles. 'ADMIN' is the legacy full-admin
// that the backend's checkAdminPermission() grants everything, so using it as a
// neutral label made these fixtures model a permission set that cannot exist.
const WRITER = { role: 'FINANCE_ADMIN', permissions: ['money.settings.view', 'money.settings.write'] };
const READER = { role: 'READ_ONLY_ADMIN', permissions: ['money.settings.view'] };

// ── 1. quote TTL bounds ──────────────────────────────────────────────────────
describe('quote TTL bounds are [10, 900] whole seconds', () => {
    it.each(['quoteTtl.payment_topup', 'quoteTtl.bucket_convert'])('%s accepts the inclusive edges', (key) => {
        expect(validateSettingValue(key, 10).ok).toBe(true);
        expect(validateSettingValue(key, 900).ok).toBe(true);
        expect(validateSettingValue(key, '45').ok).toBe(true);
    });

    it.each(['quoteTtl.payment_topup', 'quoteTtl.bucket_convert'])('%s rejects outside the range', (key) => {
        expect(validateSettingValue(key, 9).ok).toBe(false);
        expect(validateSettingValue(key, 901).ok).toBe(false);
        expect(validateSettingValue(key, 0).ok).toBe(false);
        expect(validateSettingValue(key, -1).ok).toBe(false);
    });

    it('rejects the old 60–3600 window as a bound source', () => {
        expect(MONEY_SETTING_BOUNDS['quoteTtl.payment_topup'].min).toBe(10);
        expect(MONEY_SETTING_BOUNDS['quoteTtl.payment_topup'].max).toBe(900);
        expect(validateSettingValue('quoteTtl.payment_topup', 3600).ok).toBe(false);
    });

    it('documented defaults are 45 and 60 seconds', () => {
        expect(validateSettingValue('quoteTtl.payment_topup', 45).value).toBe(45);
        expect(validateSettingValue('quoteTtl.bucket_convert', 60).value).toBe(60);
    });
});

// ── 2. FX spread bounds and naming ───────────────────────────────────────────
describe('FX spreads are 0–10% inclusive, held as 0–1000 basis points', () => {
    it.each([
        'fxSpread.CONVERT_GHS_TO_USDC',
        'fxSpread.CONVERT_USDC_TO_GHS',
        'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC',
        'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS',
    ])('%s accepts 0, 10% and rejects just outside', (key) => {
        expect(validateSettingValue(key, 0).ok).toBe(true);
        expect(validateSettingValue(key, 1000).ok).toBe(true);
        expect(validateSettingValue(key, 1001).ok).toBe(false);
        expect(validateSettingValue(key, -1).ok).toBe(false);
    });

    it('displays basis points as the equivalent percentage', () => {
        expect(spreadPercent(0)).toBe('0.00%');
        expect(spreadPercent(1000)).toBe('10.00%');
        expect(spreadPercent(250)).toBe('2.50%');
        expect(displayValue('fxSpread.CONVERT_USDC_TO_GHS', 1000)).toBe('10.00% (1000 bps)');
    });

    it('uses the four canonical Part 4 §8 keys and no nested scheme', () => {
        const spreadKeys = MONEY_SETTING_KEYS.filter((k) => k.startsWith('fxSpread.'));
        expect(spreadKeys).toEqual([
            'fxSpread.CONVERT_GHS_TO_USDC',
            'fxSpread.CONVERT_USDC_TO_GHS',
            'fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC',
            'fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS',
        ]);
        expect(Object.keys(LEGACY_KEY_ALIASES)).toEqual([
            'fxSpread.payment_topup.GHS_USDC',
            'fxSpread.payment_topup.USDC_GHS',
        ]);
        expect(canonicalKey('fxSpread.payment_topup.GHS_USDC')).toBe('fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC');
    });

    it('the two payment-topup directions mean different things', () => {
        const ghsFromUsdc = describeBound('fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC');
        const usdcFromGhs = describeBound('fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS');
        expect(ghsFromUsdc).toBe(usdcFromGhs); // same bound, different meaning
        expect(canonicalKey('fxSpread.PAYMENT_TOPUP_GHS_FROM_USDC'))
            .not.toBe(canonicalKey('fxSpread.PAYMENT_TOPUP_USDC_FROM_GHS'));
    });
});

// ── 3. step-up threshold ────────────────────────────────────────────────────
describe('stepUpThresholdGhs allows any non-negative amount at two decimals', () => {
    it('accepts 0.00 and positive amounts up to the backend ceiling', () => {
        expect(validateSettingValue('stepUpThresholdGhs', '0.00')).toEqual({ ok: true, value: '0.00', error: null });
        expect(validateSettingValue('stepUpThresholdGhs', '2500.50').ok).toBe(true);
        expect(validateSettingValue('stepUpThresholdGhs', '5000000.00').ok).toBe(true);
        // The ceiling is the backend's (PR #405): '1000000000.00', inclusive.
        expect(MONEY_SETTING_BOUNDS.stepUpThresholdGhs.max).toBe('1000000000.00');
        expect(validateSettingValue('stepUpThresholdGhs', '1000000000.00').ok).toBe(true);
        expect(validateSettingValue('stepUpThresholdGhs', '1000000000.01').ok).toBe(false);
    });

    it('normalises a whole number to two decimals', () => {
        expect(validateSettingValue('stepUpThresholdGhs', '100').value).toBe('100.00');
    });

    it('rejects negatives, exponents and more than two decimals', () => {
        expect(validateSettingValue('stepUpThresholdGhs', '-1.00').ok).toBe(false);
        expect(validateSettingValue('stepUpThresholdGhs', '1e3').ok).toBe(false);
        expect(validateSettingValue('stepUpThresholdGhs', '12.345').ok).toBe(false);
        expect(validateSettingValue('stepUpThresholdGhs', '0.001').ok).toBe(false);
        expect(validateSettingValue('stepUpThresholdGhs', 'abc').ok).toBe(false);
        expect(validateSettingValue('stepUpThresholdGhs', '').ok).toBe(false);
    });

    it('compares GHS amounts exactly, never with floats', () => {
        expect(compareGhs('0.10', '0.1')).toBe(0);
        expect(compareGhs('9007199254740993.00', '9007199254740992.00')).toBe(1);
        expect(compareGhs('0.00', '0.00')).toBe(0);
    });
});

// ── 4. confirmation carries value, effective time and reason ────────────────
describe('confirmation shows value, effective time and reason', () => {
    it('builds a confirmation with an effective time', () => {
        const c = buildConfirmation('fxSpread.CONVERT_GHS_TO_USDC', '250', '2026-11-09T09:00');
        expect(c.valid).toBe(true);
        expect(c.displayValue).toBe('2.50% (250 bps)');
        expect(c.effectiveFrom).toBe('2026-11-09T09:00');
    });

    it('carries validation errors rather than hiding them', () => {
        const c = buildConfirmation('quoteTtl.payment_topup', '901', '2026-11-09T09:00');
        expect(c.valid).toBe(false);
        expect(c.error).toMatch(/Maximum is 900 seconds/);
    });
});

// ── 5. API contract ─────────────────────────────────────────────────────────
describe('API contract', () => {
    const good = {
        settings: [{ key: 'stepUpThresholdGhs', value: '0.00', effectiveFrom: '2026-11-01T00:00:00Z', source: 'default' }],
        flags: { nativeGhsSettlementEnabled: false },
        bounds: { stepUpThresholdGhs: { min: '0.00', max: null, unit: 'GHS' } },
    };

    it('accepts the documented GET shape', () => {
        expect(moneySettingsResponseSchema.safeParse(good).success).toBe(true);
    });

    it('rejects a response without settings or flags', () => {
        expect(moneySettingsResponseSchema.safeParse({ settings: [] }).success).toBe(false);
        expect(moneySettingsResponseSchema.safeParse({ flags: {} }).success).toBe(false);
    });

    it('PUT sends value, effectiveFrom and note, never effectiveAt', async () => {
        const seen = [];
        const client = {
            get: async () => good,
            update: async (key, body) => { seen.push({ key, body }); return body; },
            history: async () => [],
        };
        const gateway = createLiveMoneySettingsGateway(client);
        await gateway.update('fxSpread.CONVERT_USDC_TO_GHS', {
            value: 1000, effectiveFrom: '2026-11-09T09:00', note: 'owner raised the ceiling',
        });
        expect(seen[0].key).toBe('fxSpread.CONVERT_USDC_TO_GHS');
        expect(seen[0].body).toEqual({ value: 1000, effectiveFrom: '2026-11-09T09:00', note: 'owner raised the ceiling' });
        expect('effectiveAt' in seen[0].body).toBe(false);
    });

    it('refuses a save without a reason', async () => {
        const client = { get: async () => good, update: async () => ({}), history: async () => [] };
        const gateway = createLiveMoneySettingsGateway(client);
        await expect(gateway.update('quoteTtl.payment_topup', { value: 45 })).rejects.toMatchObject({
            code: 'MONEY_SETTINGS_REJECTED',
        });
    });

    it('sends the second factor with the change, and a refused factor is a refusal, not an unknown outcome', async () => {
        const seen = [];
        const ok = { get: async () => good, update: async (k, b) => { seen.push(b); return b; }, history: async () => [] };
        await createLiveMoneySettingsGateway(ok).update('quoteTtl.payment_topup', { value: 45, note: 'tighter', factor: { totpToken: ' 123456 ' } });
        expect(seen[0]).toEqual({ value: 45, note: 'tighter', totpToken: '123456' });
        await createLiveMoneySettingsGateway(ok).update('quoteTtl.payment_topup', { value: 45, note: 'tighter', factor: { password: 'pw' } });
        expect(seen[1]).toEqual({ value: 45, note: 'tighter', password: 'pw' });
        for (const code of ['2FA_REQUIRED', 'PASSWORD_REQUIRED', 'FACTOR_REJECTED', 'SESSION_RENEWED']) {
            const refusing = { get: async () => good, update: async () => { throw Object.assign(new Error('x'), { statusCode: 401, code }); }, history: async () => [] };
            await expect(createLiveMoneySettingsGateway(refusing).update('quoteTtl.payment_topup', { value: 45, note: 'n', factor: { totpToken: '1' } }))
                .rejects.toMatchObject({ code, message: expect.stringContaining('Nothing was saved') });
        }
    });

    it('sends the revision the change replaces, and a stale one is a refusal that stored nothing', async () => {
        const seen = [];
        const ok = { get: async () => good, update: async (k, b) => { seen.push(b); return b; }, history: async () => [] };
        await createLiveMoneySettingsGateway(ok).update('quoteTtl.payment_topup', { value: 45, note: 'n', expectedRevisionId: 'rev-1' });
        expect(seen[0].expectedRevisionId).toBe('rev-1');
        await createLiveMoneySettingsGateway(ok).update('quoteTtl.payment_topup', { value: 45, note: 'n', expectedRevisionId: null });
        expect(seen[1]).toHaveProperty('expectedRevisionId', null);
        await createLiveMoneySettingsGateway(ok).update('quoteTtl.payment_topup', { value: 45, note: 'n' });
        expect(seen[2]).not.toHaveProperty('expectedRevisionId');
        const stale = { get: async () => good, update: async () => { throw Object.assign(new Error('x'), { statusCode: 409, code: 'MONEY_SETTING_CHANGED_MEANWHILE' }); }, history: async () => [] };
        await expect(createLiveMoneySettingsGateway(stale).update('quoteTtl.payment_topup', { value: 45, note: 'n', expectedRevisionId: 'rev-1' }))
            .rejects.toMatchObject({ code: 'MONEY_SETTING_CHANGED_MEANWHILE', message: expect.stringContaining('Nothing was saved') });
    });

    it('omits effectiveFrom when none was chosen', async () => {
        const seen = [];
        const client = { get: async () => good, update: async (k, b) => { seen.push(b); return b; }, history: async () => [] };
        await createLiveMoneySettingsGateway(client).update('quoteTtl.payment_topup', { value: 45, note: 'tighter quote' });
        expect(seen[0]).toEqual({ value: 45, note: 'tighter quote' });
    });

    it('rejects a response that does not match the shape', async () => {
        const client = { get: async () => ({ nope: true }), update: async () => ({}), history: async () => [] };
        await expect(createLiveMoneySettingsGateway(client).get()).rejects.toMatchObject({
            code: 'MONEY_SETTINGS_REJECTED',
        });
    });

    it('history is a separate operation', async () => {
        const client = { get: async () => good, update: async () => ({}), history: async (k) => [{ key: k, value: '1.00' }] };
        const rows = await createLiveMoneySettingsGateway(client).history('stepUpThresholdGhs');
        expect(rows).toHaveLength(1);
    });
});

// ── 6. permission gating ────────────────────────────────────────────────────
describe('permission gating fails closed', () => {
    it('requires the explicit permission', () => {
        expect(canWriteMoneySettings(WRITER)).toBe(true);
        expect(canWriteMoneySettings(READER)).toBe(false);
        // The legacy full admin holds every permission, and the server says so
        // with '*' (GET /api/admin/me/permissions). An admin whose list is not
        // known yet holds no write: a money setting fails closed (lib/rights).
        expect(canWriteMoneySettings({ role: 'ADMIN', rights: 'known', permissions: ['*'] })).toBe(true);
        expect(canWriteMoneySettings({ role: 'ADMIN' })).toBe(false);
        expect(canWriteMoneySettings({ role: 'ADMIN', rights: 'unknown' })).toBe(false);
        expect(canWriteMoneySettings({ role: 'SUPPORT_ADMIN', permissions: ['users.view'] })).toBe(false);
        expect(canWriteMoneySettings(null)).toBe(false);
    });

    it('a reader sees no editable rows', async () => {
        const gateway = createMockMoneySettingsGateway();
        const snapshot = await gateway.get();
        const model = buildMoneySettingsModel({ admin: READER, snapshot, mode: 'live', error: null });
        expect(model.canWrite).toBe(false);
        expect(model.settings.every((s) => s.editable === false)).toBe(true);
    });

    it('a writer sees bounded rows editable, but never the owner-resolved key', async () => {
        const gateway = createMockMoneySettingsGateway();
        const snapshot = await gateway.get();
        const model = buildMoneySettingsModel({ admin: WRITER, snapshot, mode: 'live', error: null });
        const headline = model.settings.find((s) => s.key === 'balanceHeadlineMode');
        expect(headline.editable).toBe(false);
        expect(headline.reason).toMatch(/owner/i);
        expect(headline.ownerDecision).toBe('NATIVE_ONLY');
        // Every other bounded row stays editable for a writer.
        const others = model.settings.filter((s) => s.key !== 'balanceHeadlineMode');
        expect(others.every((s) => s.editable)).toBe(true);
    });
});

// ── 7. read-only flags ──────────────────────────────────────────────────────
describe('rollout flags are read-only', () => {
    it('exposes the four flags and no writer', async () => {
        const gateway = createMockMoneySettingsGateway();
        const snapshot = await gateway.get();
        const model = buildMoneySettingsModel({ admin: WRITER, snapshot, mode: 'live', error: null });
        expect(model.flagWritesAllowed).toBe(false);
        expect(model.flags.map((f) => f.key)).toEqual(READ_ONLY_FLAGS.map((f) => f.key));
        expect(typeof gateway.update).toBe('function');
    });

    it('flags are not money settings, so they cannot be validated for writing', () => {
        for (const flag of READ_ONLY_FLAGS) {
            expect(MONEY_SETTING_BOUNDS[flag.key]).toBeUndefined();
            expect(validateSettingValue(flag.key, 'true').ok).toBe(false);
            expect(editableState(flag.key).editable).toBe(false);
        }
    });

    it('mock flags are default-off fixture values, not claims about production', async () => {
        const snapshot = await createMockMoneySettingsGateway().get();
        expect(Object.values(snapshot.flags).every((v) => v === false)).toBe(true);
    });
});

// ── 8. D1 resolved by the owner (COMBINED_ESTIMATE) ───────────────────────
describe('balanceHeadlineMode records the resolved owner decision', () => {
    it('allows only the two agreed modes', () => {
        expect(HEADLINE_MODES).toEqual(['COMBINED_ESTIMATE', 'NATIVE_ONLY']);
        expect(HEADLINE_MODES).not.toContain('GHS_LEDGER');
    });

    it('carries an enum bound whose default is the owner-resolved value, and is not editable through this API', () => {
        const bound = MONEY_SETTING_BOUNDS.balanceHeadlineMode;
        expect(bound.kind).toBe('enum');
        expect(bound.values).toEqual(['COMBINED_ESTIMATE', 'NATIVE_ONLY']);
        // Backend truth (PR #405): the owner-resolved value is NATIVE_ONLY.
        expect(bound.default).toBe('NATIVE_ONLY');
        expect(editableState('balanceHeadlineMode').editable).toBe(false);
        expect(editableState('balanceHeadlineMode').reason).toMatch(/MONEY_SETTING_OWNER_RESOLVED/);
    });

    it('reports NATIVE_ONLY as the owner decision and marks COMBINED_ESTIMATE superseded', () => {
        expect(OWNER_RESOLVED_VALUE).toBe('NATIVE_ONLY');
        expect(SUPERSEDED_HEADLINE_MODES.COMBINED_ESTIMATE).toMatch(/Superseded/);
        expect(MONEY_SETTING_META.balanceHeadlineMode.ownerDecision).toBe('NATIVE_ONLY');
    });

    it('accepts both agreed modes and refuses anything else', () => {
        expect(validateSettingValue('balanceHeadlineMode', 'COMBINED_ESTIMATE').ok).toBe(true);
        expect(validateSettingValue('balanceHeadlineMode', 'NATIVE_ONLY').ok).toBe(true);
        ['GHS_LEDGER', 'combined_estimate', '', null, 'COMBINED_ESTIMATE '].forEach((bad) => {
            expect(validateSettingValue('balanceHeadlineMode', bad).ok).toBe(false);
        });
    });

    it('mock fixtures present the owner-selected mode', async () => {
        const snapshot = await createMockMoneySettingsGateway().get();
        const entry = snapshot.settings.find((s) => s.key === 'balanceHeadlineMode');
        expect(entry.value).toBe('NATIVE_ONLY');
    });

    it('typed backend refusal codes map to operator copy, and pre-save codes are retryable', () => {
        expect(refusalCopyForCode('MONEY_SETTING_OWNER_RESOLVED')).toMatch(/owner/i);
        expect(refusalCopyForCode('MONEY_SETTING_OUT_OF_BOUNDS')).toMatch(/bounds/);
        expect(refusalCopyForCode('SOMETHING_ELSE')).toBeNull();
        expect(refusalIsPreSave('MONEY_SETTING_OUT_OF_BOUNDS')).toBe(true);
        expect(refusalIsPreSave('MONEY_SETTING_STORE_UNAVAILABLE')).toBe(false);
    });

    it('unwraps the history envelope the backend actually returns', () => {
        const raw = {
            success: true,
            key: 'stepUpThresholdGhs',
            history: [
                { key: 'stepUpThresholdGhs', value: '250.00', effectiveFrom: '2026-11-01T00:00:00.000Z', status: 'active', reason: 'tune' },
                { key: 'stepUpThresholdGhs', value: '100.00', effectiveAt: '2026-10-01T00:00:00.000Z', status: 'superseded' },
            ],
            data: { key: 'stepUpThresholdGhs', history: [] },
        };
        const rows = normaliseHistoryResponse(raw);
        expect(rows).toHaveLength(2);
        expect(rows[0].status).toBe('active');
        expect(rows[1].effectiveFrom).toBe('2026-10-01T00:00:00.000Z');
        // A bare array is tolerated, an empty/garbage payload is not invented.
        expect(normaliseHistoryResponse([{ key: 'x' }])).toHaveLength(1);
        expect(normaliseHistoryResponse(null)).toEqual([]);
    });

    it('view permission fails closed, and write implies view', () => {
        expect(canViewMoneySettings(null)).toBe(false);
        expect(canViewMoneySettings({ permissions: [] })).toBe(false);
        expect(canViewMoneySettings({ permissions: ['money.settings.view'] })).toBe(true);
        expect(canViewMoneySettings({ permissions: ['money.settings.write'] })).toBe(true);
        const model = buildMoneySettingsModel({ admin: { permissions: [] }, snapshot: { settings: [], flags: {} }, mode: 'live', error: null });
        expect(model.denied).toBe(true);
        expect(model.canView).toBe(false);
    });
});

// ── 9. production mock refusal and unavailable live API ────────────────────
describe('mock and live separation', () => {
    it('refuses mock in a production build', () => {
        expect(() => resolveMoneySettingsGateway({ mode: MONEY_SETTINGS_MODE.MOCK, isProduction: true }))
            .toThrow(/production build/i);
    });

    it('allows mock in development', () => {
        const gateway = resolveMoneySettingsGateway({ mode: MONEY_SETTINGS_MODE.MOCK, isProduction: false });
        expect(gateway.mode).toBe(MONEY_SETTINGS_MODE.MOCK);
    });

    it('defaults to the live gateway, which is unavailable without a client', async () => {
        const gateway = resolveMoneySettingsGateway({ isProduction: true });
        expect(gateway.mode).toBe(MONEY_SETTINGS_MODE.LIVE);
        await expect(gateway.get()).rejects.toBeInstanceOf(MoneySettingsUnavailable);
    });

    it('renders an honest unavailable model instead of invented values', async () => {
        let error = null;
        try {
            await createLiveMoneySettingsGateway(null).get();
        } catch (err) {
            error = err.message;
        }
        const model = buildMoneySettingsModel({ admin: WRITER, snapshot: null, mode: 'live', error });
        expect(model.unavailable).toBe(true);
        expect(model.settings).toEqual([]);
        expect(model.errorText).toMatch(/not available/i);
    });
});

// ── 10. save errors and history rendering ──────────────────────────────────
describe('save failures and history are reported truthfully', () => {
    it('surfaces a rejected save', async () => {
        const gateway = createMockMoneySettingsGateway({ failWrites: true });
        await expect(gateway.update('quoteTtl.payment_topup', { value: 45, note: 'x' }))
            .rejects.toMatchObject({ code: 'MONEY_SETTINGS_REJECTED' });
    });

    it('a mock write requires a reason and records a note in history', async () => {
        const gateway = createMockMoneySettingsGateway();
        await expect(gateway.update('quoteTtl.payment_topup', { value: 45 })).rejects.toBeInstanceOf(Error);
        await gateway.update('quoteTtl.payment_topup', { value: 30, effectiveFrom: '2026-11-09T09:00', note: 'shorten to 30s' });
        const rows = await gateway.history('quoteTtl.payment_topup');
        expect(rows[0]).toMatchObject({ key: 'quoteTtl.payment_topup', note: 'shorten to 30s' });
    });

    it('mock history starts empty rather than inventing revisions', async () => {
        const rows = await createMockMoneySettingsGateway().history('fxSpread.CONVERT_GHS_TO_USDC');
        expect(rows).toEqual([]);
    });

    it('renders history rows with value, effective time and source', () => {
        expect(displayValue('fxSpread.CONVERT_GHS_TO_USDC', 100)).toBe('1.00% (100 bps)');
        expect(displayValue('quoteTtl.bucket_convert', 60)).toBe('60 seconds');
        expect(displayValue('stepUpThresholdGhs', '0.00')).toBe('0.00 GHS');
    });
});

// ── 12. owner decision D1 resolved ────────────────────────────────────────
describe('owner resolved D1 to COMBINED_ESTIMATE', () => {
    it('mock fixture presents the owner-selected mode', async () => {
        const doc = await createMockMoneySettingsGateway().get();
        const row = doc.settings.find((s) => s.key === 'balanceHeadlineMode');
        expect(row.value).toBe('NATIVE_ONLY');
    });

    it('still recognises the superseded mode as a wire value, never as the decision', () => {
        expect(HEADLINE_MODES).toEqual(['COMBINED_ESTIMATE', 'NATIVE_ONLY']);
        expect(SUPERSEDED_HEADLINE_MODES.COMBINED_ESTIMATE).toMatch(/Superseded/);
    });
});

// ── 13. headline mode under real permission and availability gates ────────
describe('headline mode respects permission and availability', () => {
    it('is not editable without money.settings.write', async () => {
        const snapshot = await createMockMoneySettingsGateway().get();
        const model = buildMoneySettingsModel({ admin: { permissions: [] }, snapshot, mode: 'live', error: null });
        const row = model.settings.find((s) => s.key === 'balanceHeadlineMode');
        expect(row.editable).toBe(false);
        // Owner-resolved protection applies first: even a writer cannot edit it,
        // and the reason names the backend refusal rather than the permission.
        expect(row.reason).toMatch(/owner|money\.settings\.write/i);
    });

    it('a writer still cannot edit the owner-resolved key (backend refuses with MONEY_SETTING_OWNER_RESOLVED)', async () => {
        const snapshot = await createMockMoneySettingsGateway().get();
        const model = buildMoneySettingsModel({ admin: WRITER, snapshot, mode: 'live', error: null });
        const row = model.settings.find((s) => s.key === 'balanceHeadlineMode');
        expect(row.editable).toBe(false);
        expect(row.reason).toMatch(/MONEY_SETTING_OWNER_RESOLVED/);
    });

    it('is not editable when the live API is unavailable', () => {
        const model = buildMoneySettingsModel({ admin: WRITER, snapshot: null, mode: 'live', error: new Error('upstream 503') });
        expect(model.unavailable).toBe(true);
        expect(model.settings.every((s) => s.editable === false)).toBe(true);
    });
});

describe('bankPayoutFeeGhs is a cedi amount from 0.00 to 1000.00 (backend #449)', () => {
    it('accepts the bounds and refuses outside them', () => {
        expect(validateSettingValue('bankPayoutFeeGhs', '0.00').ok).toBe(true);
        expect(validateSettingValue('bankPayoutFeeGhs', '5').value).toBe('5.00');
        expect(validateSettingValue('bankPayoutFeeGhs', '1000.00').ok).toBe(true);
        expect(validateSettingValue('bankPayoutFeeGhs', '1000.01').ok).toBe(false);
        expect(validateSettingValue('bankPayoutFeeGhs', '-1.00').ok).toBe(false);
        expect(validateSettingValue('bankPayoutFeeGhs', '1e2').ok).toBe(false);
    });
});
