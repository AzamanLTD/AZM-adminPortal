import { describe, expect, it } from 'vitest';
import {
  TILL_SWITCHES, TILL_SWITCH_FIELDS, readTillSwitches, tillSwitchBody, readAdminCashAllowed, readTillSave,
} from './tillSwitches';
import { adminSettingsUpdateSchema, adminSettingsResponseSchema } from './settingsContracts';
import { readBusinessProfile } from './readers/compliance';

describe('the platform till switches', () => {
  it('are the two the server keeps, with plain labels', () => {
    expect(TILL_SWITCH_FIELDS).toEqual(['posCashTillEnabled', 'tillQrPayEnabled']);
    expect(TILL_SWITCHES.map((s) => s.label)).toEqual(['Cash at the till', 'Azaman pay QR at the till']);
  });

  it('the helper text never mentions USDC', () => {
    for (const s of TILL_SWITCHES) expect(`${s.whenOn} ${s.whenOff}`).not.toMatch(/usdc/i);
  });

  it('are read as the server sent them; a missing one is not reported, never off', () => {
    expect(readTillSwitches({ success: true, settings: { posCashTillEnabled: true, tillQrPayEnabled: false } }))
      .toEqual({ switches: { posCashTillEnabled: true, tillQrPayEnabled: false } });
    expect(readTillSwitches({ success: true, settings: { posCashTillEnabled: 'true' } }))
      .toEqual({ switches: { posCashTillEnabled: null, tillQrPayEnabled: null } });
    expect(readTillSwitches({ success: true })).toBeNull();
    expect(readTillSwitches(null)).toBeNull();
  });

  it('a save sends a real boolean for a till switch, and nothing else', () => {
    expect(tillSwitchBody('tillQrPayEnabled', true)).toEqual({ tillQrPayEnabled: true });
    expect(tillSwitchBody('posCashTillEnabled', false)).toEqual({ posCashTillEnabled: false });
    expect(() => tillSwitchBody('autoPayoutEnabled', true)).toThrow();
  });
});

describe('the strict settings contract', () => {
  it('accepts both till switches as booleans', () => {
    expect(adminSettingsUpdateSchema.parse({ posCashTillEnabled: true })).toEqual({ posCashTillEnabled: true });
    expect(adminSettingsUpdateSchema.parse({ tillQrPayEnabled: false })).toEqual({ tillQrPayEnabled: false });
  });

  it('refuses a string or a number for them', () => {
    expect(adminSettingsUpdateSchema.safeParse({ posCashTillEnabled: 'true' }).success).toBe(false);
    expect(adminSettingsUpdateSchema.safeParse({ tillQrPayEnabled: 1 }).success).toBe(false);
  });

  it('still refuses a field it does not know', () => {
    expect(adminSettingsUpdateSchema.safeParse({ tillCashEnabled: true }).success).toBe(false);
  });

  it('the read contract types them when sent and does not require them', () => {
    const base = adminSettingsResponseSchema.shape.settings;
    expect(base.shape.posCashTillEnabled.safeParse(undefined).success).toBe(true);
    expect(base.shape.tillQrPayEnabled.safeParse('yes').success).toBe(false);
  });
});

describe("the admin's cash switch for one business", () => {
  it('absent means allowed; cashAllowed:false means stopped', () => {
    expect(readAdminCashAllowed({ businessMeta: null })).toBe(true);
    expect(readAdminCashAllowed({ businessMeta: { hours: [] } })).toBe(true);
    expect(readAdminCashAllowed({ businessMeta: { adminTill: {} } })).toBe(true);
    expect(readAdminCashAllowed({ businessMeta: { adminTill: { cashAllowed: true } } })).toBe(true);
    expect(readAdminCashAllowed({ businessMeta: { adminTill: { cashAllowed: false } } })).toBe(false);
  });

  it('an adminTill sent beside the profile is read first', () => {
    expect(readAdminCashAllowed({ adminTill: { cashAllowed: false }, businessMeta: null })).toBe(false);
  });

  it('is not known when the server did not send businessMeta', () => {
    expect(readAdminCashAllowed({ id: 'bp-1' })).toBeNull();
    expect(readAdminCashAllowed(null)).toBeNull();
  });

  it('is on the business profile the page reads', () => {
    const body = (meta) => ({ success: true, business: { id: 'bp-1', bizId: 'BIZ-1', locations: [], products: [], _count: {}, ...meta } });
    expect(readBusinessProfile(body({ businessMeta: { adminTill: { cashAllowed: false } } }))?.adminCashAllowed).toBe(false);
    expect(readBusinessProfile(body({ businessMeta: null }))?.adminCashAllowed).toBe(true);
    expect(readBusinessProfile(body({}))?.adminCashAllowed).toBeNull();
  });

  it('a save is confirmed only by the adminTill the server sends back', () => {
    expect(readTillSave({ success: true, business: { id: 'bp-1', adminTill: { cashAllowed: false } } })).toEqual({ cashAllowed: false });
    expect(readTillSave({ success: true, business: { id: 'bp-1' } })).toBeNull();
    expect(readTillSave({ success: false, message: 'no' })).toBeNull();
  });
});
