import { describe, expect, it } from 'vitest';
import { RIDE_TIMINGS, checkRideTimings, readCounterSms, readRideTimings, rideTimingsForm } from './rideTimings';
import { adminSettingsUpdateSchema } from './settingsContracts';

describe('the ride payout timings', () => {
  it('are the two the settings route writes, with their ranges', () => {
    expect(RIDE_TIMINGS.map((t) => [t.key, t.max, t.serverDefault])).toEqual([
      ['rideArrivalMinMinutes', 240, 10],
      ['rideSettleDelayMinutes', 1440, 60],
    ]);
  });
});

describe('reading GET /api/admin/settings', () => {
  it('reads both as the server sent them', () => {
    expect(readRideTimings({ success: true, settings: { rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 0 } }))
      .toEqual({ rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 0 });
  });

  it('a timing an older server does not send is not reported (null), never a default', () => {
    expect(readRideTimings({ success: true, settings: { smartEscrowFeePct: 0.02 } }))
      .toEqual({ rideArrivalMinMinutes: null, rideSettleDelayMinutes: null });
    expect(readRideTimings({ success: true, settings: { rideArrivalMinMinutes: '10', rideSettleDelayMinutes: 2.5 } }))
      .toEqual({ rideArrivalMinMinutes: null, rideSettleDelayMinutes: null });
  });

  it('an answer without settings is unreadable', () => {
    expect(readRideTimings({ success: true })).toBeNull();
    expect(readRideTimings(null)).toBeNull();
  });
});

describe('the form', () => {
  const current = { rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 60 };

  it('starts from what the server holds', () => {
    expect(rideTimingsForm(current)).toEqual({ rideArrivalMinMinutes: '10', rideSettleDelayMinutes: '60' });
    expect(rideTimingsForm({ rideArrivalMinMinutes: null, rideSettleDelayMinutes: 60 })).toEqual({ rideArrivalMinMinutes: '', rideSettleDelayMinutes: '60' });
  });

  it('sends only what changed', () => {
    expect(checkRideTimings({ rideArrivalMinMinutes: '10', rideSettleDelayMinutes: '60' }, current)).toEqual({ ok: true, body: {} });
    expect(checkRideTimings({ rideArrivalMinMinutes: ' 15 ', rideSettleDelayMinutes: '60' }, current)).toEqual({ ok: true, body: { rideArrivalMinMinutes: 15 } });
    expect(checkRideTimings({ rideArrivalMinMinutes: '0', rideSettleDelayMinutes: '1440' }, current))
      .toEqual({ ok: true, body: { rideArrivalMinMinutes: 0, rideSettleDelayMinutes: 1440 } });
  });

  it('never sends a timing the server does not report', () => {
    expect(checkRideTimings({ rideArrivalMinMinutes: '30', rideSettleDelayMinutes: '' }, { rideArrivalMinMinutes: 10, rideSettleDelayMinutes: null }))
      .toEqual({ ok: true, body: { rideArrivalMinMinutes: 30 } });
  });

  it('refuses anything but whole minutes in range', () => {
    for (const bad of ['', '-1', '2.5', 'ten', '241']) {
      expect(checkRideTimings({ rideArrivalMinMinutes: bad, rideSettleDelayMinutes: '60' }, current)).toMatchObject({ ok: false });
    }
    expect(checkRideTimings({ rideArrivalMinMinutes: '10', rideSettleDelayMinutes: '1441' }, current))
      .toEqual({ ok: false, error: 'Wait before a conductor’s arrival settles is a whole number of minutes from 0 to 1440.' });
  });
});

describe('the strict update schema', () => {
  it('takes whole minutes within range only', () => {
    expect(() => adminSettingsUpdateSchema.parse({ rideArrivalMinMinutes: 0, rideSettleDelayMinutes: 1440 })).not.toThrow();
    for (const body of [
      { rideArrivalMinMinutes: 2.5 }, { rideArrivalMinMinutes: -1 }, { rideArrivalMinMinutes: 241 },
      { rideArrivalMinMinutes: '10' }, { rideSettleDelayMinutes: 1441 }, { rideSettleDelayMinutes: null },
    ]) {
      expect(() => adminSettingsUpdateSchema.parse(body)).toThrow();
    }
  });
});

describe('the station counter SMS switch', () => {
  it('reads a real boolean and nothing else', () => {
    expect(readCounterSms({ settings: { rideCounterSmsEnabled: true } })).toBe(true);
    expect(readCounterSms({ settings: { rideCounterSmsEnabled: false } })).toBe(false);
    expect(readCounterSms({ settings: {} })).toBeNull();
    expect(readCounterSms({ settings: { rideCounterSmsEnabled: 'true' } })).toBeNull();
    expect(readCounterSms(null)).toBeNull();
  });

  it('the update schema takes only true or false', () => {
    expect(adminSettingsUpdateSchema.safeParse({ rideCounterSmsEnabled: true }).success).toBe(true);
    expect(adminSettingsUpdateSchema.safeParse({ rideCounterSmsEnabled: 'yes' }).success).toBe(false);
    expect(adminSettingsUpdateSchema.safeParse({ rideCounterSmsEnabled: 1 }).success).toBe(false);
  });
});
