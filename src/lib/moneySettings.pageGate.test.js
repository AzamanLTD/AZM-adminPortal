// Admin Portal #101 — the page-level gates the CI review called out.
//
// These assert the CONTRACT the page implements, without mounting React:
// the model must deny a viewer with no permission, deny a writer nothing it
// should not write, and the confirmation must carry an ISO instant.
import { describe, expect, it } from 'vitest';
import {
    buildConfirmation,
    buildMoneySettingsModel,
    canViewMoneySettings,
    canWriteMoneySettings,
    validateSettingValue,
} from './moneySettingsContract.js';

const WRITER = { permissions: ['money.settings.view', 'money.settings.write'] };
const VIEWER = { permissions: ['money.settings.view'] };
const NOBODY = { permissions: [] };

const snapshot = {
    settings: [
        { key: 'quoteTtl.payment_topup', value: 45, effectiveFrom: null, source: 'default' },
        { key: 'stepUpThresholdGhs', value: '250.00', effectiveFrom: null, source: 'revision' },
        { key: 'balanceHeadlineMode', value: 'NATIVE_ONLY', effectiveFrom: null, source: 'owner_decision' },
    ],
    flags: { nativeGhsSettlementEnabled: 'unknown' },
};

describe('view permission gates the request itself', () => {
    it('no user, no view: denied and no read is implied', () => {
        expect(canViewMoneySettings(null)).toBe(false);
        const model = buildMoneySettingsModel({ admin: null, snapshot: null, mode: 'live', error: null });
        expect(model.denied).toBe(true);
        expect(model.canView).toBe(false);
    });

    it('an account without the permission is denied', () => {
        const model = buildMoneySettingsModel({ admin: NOBODY, snapshot: null, mode: 'live', error: null });
        expect(model.denied).toBe(true);
    });

    it('a viewer is allowed to read but never to write', () => {
        expect(canViewMoneySettings(VIEWER)).toBe(true);
        expect(canWriteMoneySettings(VIEWER)).toBe(false);
        const model = buildMoneySettingsModel({ admin: VIEWER, snapshot, mode: 'live', error: null });
        expect(model.denied).toBe(false);
        expect(model.canWrite).toBe(false);
        expect(model.settings.every((s) => s.editable === false)).toBe(true);
    });
});

describe('writer scope', () => {
    it('a writer may edit bounded keys but not the owner-resolved one', () => {
        const model = buildMoneySettingsModel({ admin: WRITER, snapshot, mode: 'live', error: null });
        const headline = model.settings.find((s) => s.key === 'balanceHeadlineMode');
        const ttl = model.settings.find((s) => s.key === 'quoteTtl.payment_topup');
        expect(headline.editable).toBe(false);
        expect(ttl.editable).toBe(true);
    });

    it('rollout flags stay read-only even for a writer', () => {
        const model = buildMoneySettingsModel({ admin: WRITER, snapshot, mode: 'live', error: null });
        expect(model.flagWritesAllowed).toBe(false);
        expect(model.flags.every((f) => typeof f.explanation === 'string')).toBe(true);
    });
});

describe('effective time and money validation', () => {
    it('confirmation standardises on effectiveFrom and keeps it verbatim', () => {
        const iso = '2026-11-20T09:30:00.000Z';
        const c = buildConfirmation('stepUpThresholdGhs', '250.00', iso, 'tune');
        expect(c.effectiveFrom).toBe(iso);
        expect(c.valid).toBe(true);
        expect(c.note).toBe('tune');
    });

    it('an empty effective time stays empty (backend then uses now)', () => {
        const c = buildConfirmation('quoteTtl.payment_topup', '45', '', '');
        expect(c.effectiveFrom).toBe('');
    });

    it('GHS validation matches the backend bounds exactly', () => {
        expect(validateSettingValue('stepUpThresholdGhs', '0.00').ok).toBe(true);
        expect(validateSettingValue('stepUpThresholdGhs', '1000000000.00').ok).toBe(true);
        expect(validateSettingValue('stepUpThresholdGhs', '1000000000.01').ok).toBe(false);
        expect(validateSettingValue('stepUpThresholdGhs', '1e3').ok).toBe(false);
        expect(validateSettingValue('stepUpThresholdGhs', '-1.00').ok).toBe(false);
        expect(validateSettingValue('fxSpread.CONVERT_GHS_TO_USDC', 1001).ok).toBe(false);
    });
});
