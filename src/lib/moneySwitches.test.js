import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  MONEY_SWITCHES, MONEY_SWITCH_FIELDS, SWITCHES_WITHOUT_A_WRITER, readMoneySwitches, switchBody, parseGhsFee, ghsFeeText,
  ghsFeeInForce, sameFee,
} from './moneySwitches';
import { adminSettingsUpdateSchema } from './settingsContracts';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

describe('the money switches offered', () => {
  it('are the two the settings route writes, each saying what on and off do', () => {
    expect(MONEY_SWITCHES.map((s) => s.key)).toEqual(['sharedBillsEnabled', 'nativeGhsPurchaseEnabled', 'stayFolioEnabled']);
    for (const s of MONEY_SWITCHES) {
      expect(s.label).toBeTruthy();
      expect(s.whenOn.length).toBeGreaterThan(40);
      expect(s.whenOff.length).toBeGreaterThan(40);
    }
  });

  it('shared bills says it needs backend #460', () => {
    expect(MONEY_SWITCHES.find((s) => s.key === 'sharedBillsEnabled')?.needs).toMatch(/AZM-backend#460/);
  });

  it('never offers a switch with no writer on the server', () => {
    for (const key of SWITCHES_WITHOUT_A_WRITER) expect(MONEY_SWITCH_FIELDS).not.toContain(key);
  });

  it('every field it sends passes the strict update schema', () => {
    expect(() => adminSettingsUpdateSchema.parse({ sharedBillsEnabled: true })).not.toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ stayFolioEnabled: false })).not.toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ stayFolioEnabled: 1 })).toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ nativeGhsPurchaseEnabled: false })).not.toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ smartEscrowFeePctGhs: 0.015 })).not.toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ smartEscrowFeePctGhs: null })).not.toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ smartEscrowFeePctGhs: 1.2 })).toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ sharedBillsEnabled: 'true' })).toThrow();
    expect(() => adminSettingsUpdateSchema.parse({ posCashTillEnabled: true })).toThrow();
  });
});

describe('reading GET /api/admin/settings', () => {
  it('reads the switches and both fees as the server sent them', () => {
    const r = readMoneySwitches({ success: true, settings: { sharedBillsEnabled: true, nativeGhsPurchaseEnabled: false, stayFolioEnabled: true, smartEscrowFeePct: 0.02, smartEscrowFeePctGhs: 0.015 } });
    expect(r).toEqual({ switches: { sharedBillsEnabled: true, nativeGhsPurchaseEnabled: false, stayFolioEnabled: true }, escrowFeePct: 0.02, escrowFeePctGhs: 0.015, ghsFeeReported: true });
  });

  it('a switch the server did not send is not reported, never off', () => {
    const r = readMoneySwitches({ success: true, settings: { nativeGhsPurchaseEnabled: true, smartEscrowFeePct: 0.02 } });
    expect(r?.switches.sharedBillsEnabled).toBeNull();
    expect(r?.switches.nativeGhsPurchaseEnabled).toBe(true);
    expect(r?.ghsFeeReported).toBe(false);
  });

  it('a null cedi fee follows the USDC fee', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const r = readMoneySwitches({ success: true, settings: { smartEscrowFeePct: 0.02, smartEscrowFeePctGhs: null } });
    expect(r?.ghsFeeReported).toBe(true);
    expect(r && ghsFeeInForce(r)).toBe('Same as the USDC escrow fee (2%)');
  });

  it('refuses an answer with no settings', () => {
    expect(readMoneySwitches(null)).toBeNull();
    expect(readMoneySwitches({ success: true })).toBeNull();
  });
});

describe('writing', () => {
  it('a switch is sent as a real boolean on its own', () => {
    expect(switchBody('sharedBillsEnabled', true)).toEqual({ sharedBillsEnabled: true });
    expect(() => switchBody('posCashTillEnabled', true)).toThrow();
    expect(() => switchBody('sharedBillsEnabled', /** @type {any} */ ('true'))).toThrow();
  });

  it('the cedi fee is typed as a percent and sent as a fraction; empty is null', () => {
    expect(parseGhsFee('')).toEqual({ ok: true, value: null });
    expect(parseGhsFee('1.5')).toEqual({ ok: true, value: 0.015 });
    expect(parseGhsFee('1.15')).toEqual({ ok: true, value: 0.0115 });
    expect(parseGhsFee('100')).toEqual({ ok: true, value: 1 });
    expect(parseGhsFee('0')).toEqual({ ok: true, value: 0 });
    expect(parseGhsFee('100.01').ok).toBe(false);
    expect(parseGhsFee('-1').ok).toBe(false);
    expect(parseGhsFee('1.234').ok).toBe(false);
    expect(parseGhsFee('1e2').ok).toBe(false);
  });

  it('the field starts from the stored fee', () => {
    expect(ghsFeeText(null)).toBe('');
    expect(ghsFeeText(0.0115)).toBe('1.15');
    expect(sameFee(null, null)).toBe(true);
    expect(sameFee(0.015, null)).toBe(false);
    expect(sameFee(0.015, 0.015)).toBe(true);
  });
});
