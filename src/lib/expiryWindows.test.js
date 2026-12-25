import { describe, expect, it } from 'vitest';
import {
  EXPIRY_GROUPS, boundsWords, checkWindow, durationWords, failureOf, formOf, groupWindows, hasHours, readSavedWindow, readWindows, savePlan, valueWords,
} from './expiryWindows';

/** As services/orderExpirySettingsService.js describeWindows answers. */
const HOLD = { key: 'ride.reserveHoldMinutes', default: 240, min: 30, max: 2880, unit: 'minutes', minutes: 270 };
const SEATS = { key: 'ride.reserveSeatsPerTrip', default: 4, min: 1, max: 10, unit: 'count', minutes: 4 };
const TRIPS = { key: 'ride.reserveOpenTrips', default: 3, min: 1, max: 10, platformOnly: true, unit: 'count', minutes: 3 };
const PUMP = { key: 'fuel.pumpRequestMinutes', default: 5, min: 2, max: 15, unit: 'minutes', minutes: 5 };
const read = (...windows) => readWindows({ success: true, businessProfileId: null, windows });

describe('reading the limits', () => {
  it('keeps what the server sent, and a number it left out is unknown', () => {
    expect(read(HOLD)[0]).toEqual({ ...HOLD, platformOnly: false });
    expect(read({ key: 'eat.payNowMinutes' })[0]).toEqual({ key: 'eat.payNowMinutes', minutes: null, min: null, max: null, default: null, unit: 'minutes', platformOnly: false });
    expect(valueWords(read({ key: 'eat.payNowMinutes' })[0], null)).toBe('—');
  });
  it('an answer of another shape is not a list of limits', () => {
    for (const body of [null, {}, { success: true }, { success: false, windows: [] }, { success: true, windows: [{}] }]) expect(readWindows(body)).toBeNull();
  });
  it('groups by kind of order, and still lists a key it has no words for', () => {
    const groups = groupWindows(read({ key: 'eat.newRule', minutes: 7 }, HOLD, PUMP, SEATS));
    expect(groups.map((g) => [g.id, g.rows.map((r) => r.key)])).toEqual([
      ['ride', ['ride.reserveHoldMinutes', 'ride.reserveSeatsPerTrip']], ['fuel', ['fuel.pumpRequestMinutes']], ['other', ['eat.newRule']],
    ]);
  });
  it('has words for every limit the server keeps', () => {
    const keys = EXPIRY_GROUPS.flatMap((g) => Object.keys(g.keys)).sort();
    expect(keys).toEqual(['eat.merchantAcceptMinutes', 'eat.payNowMinutes', 'fuel.pumpRequestMinutes', 'momo.promptMinutes', 'request.friendMinutes',
      'ride.reserveCutoffMinutes', 'ride.reserveHoldMinutes', 'ride.reserveOpenTrips', 'ride.reserveSeatsPerTrip', 'ride.seatHoldMinutes',
      'shop.itemHoldMinutes', 'shop.payAtPickupHoldMinutes', 'shop.payNowMinutes', 'stay.merchantAcceptMinutes', 'stay.unpaidHoldMinutes', 'story.productsPerDay']);
  });
});

describe('in words', () => {
  it('minutes are said as days, hours and minutes', () => {
    expect([1, 45, 60, 90, 1440, 1800, 10080, 0, null].map(durationWords))
      .toEqual(['1 minute', '45 minutes', '1 hour', '1 hour 30 minutes', '1 day', '1 day 6 hours', '7 days', '0 minutes', '—']);
  });
  it('a count is a number of things, never minutes', () => {
    const [seats, trips] = read(SEATS, TRIPS);
    expect(valueWords(seats, 1)).toBe('1 seat');
    expect(boundsWords(seats)).toBe('1 seat to 10 seats');
    expect(valueWords(trips, 3)).toBe('3 trips');
    expect(valueWords(read({ key: 'x.y', unit: 'count', minutes: 5 })[0], 5)).toBe('5');
  });
});

describe('typing a new number', () => {
  const [hold, seats, pump] = read(HOLD, SEATS, PUMP);
  it('hours and minutes for a long limit, one box for a short one or a count', () => {
    expect(formOf(hold)).toEqual({ hours: '4', rest: '30' });
    expect(hasHours(pump)).toBe(false);
    expect(formOf(pump)).toEqual({ hours: '', rest: '5' });
    expect(formOf(seats)).toEqual({ hours: '', rest: '4' });
    expect(formOf(read({ key: 'eat.payNowMinutes' })[0])).toEqual({ hours: '', rest: '' });
  });
  it('is checked against the server\'s own range', () => {
    expect(checkWindow(hold, { hours: '6', rest: '' })).toEqual({ ok: true, value: 360, changed: true });
    expect(checkWindow(hold, { hours: '4', rest: '30' })).toEqual({ ok: true, value: 270, changed: false });
    expect(checkWindow(hold, { hours: '', rest: '29' })).toEqual({ ok: false, error: 'It must be from 30 minutes to 2 days.' });
    expect(checkWindow(hold, { hours: '48', rest: '1' }).ok).toBe(false);
    for (const rest of ['', '1.5', '-3', 'ten']) expect(checkWindow(seats, { hours: '', rest }).ok).toBe(false);
    expect(checkWindow(seats, { hours: '', rest: '11' })).toEqual({ ok: false, error: 'It must be from 1 seat to 10 seats.' });
  });
  it('stories a shop may sell from: a number of stories, for everybody or for one shop', () => {
    const [stories] = read({ key: 'story.productsPerDay', default: 5, min: 1, max: 50, unit: 'count', minutes: 5 });
    expect(formOf(stories)).toEqual({ hours: '', rest: '5' });
    expect(checkWindow(stories, { hours: '', rest: '0' })).toEqual({ ok: false, error: 'It must be from 1 story to 50 stories.' });
    expect(savePlan(stories, 8, null).lines).toEqual([
      'Stories one shop may sell from in a day: 8 stories.', 'In force now: 5 stories.', 'For every business without its own number.',
    ]);
    expect(savePlan(stories, 20, 'Adwoa Leather').lines[2]).toMatch(/^For Adwoa Leather only\./);
  });
  it('the confirmation says the new number, the one in force, and for whom', () => {
    expect(savePlan(hold, 360, null).lines).toEqual([
      'Reserved seats are kept for: 6 hours.', 'In force now: 4 hours 30 minutes.', 'For every business without its own number.',
    ]);
    expect(savePlan(hold, 360, 'Ama Coaches').lines[2]).toMatch(/^For Ama Coaches only\./);
    expect(savePlan(read(TRIPS)[0], 5, null).lines[2]).toBe('For the whole platform.');
  });
});

describe('the server\'s answers', () => {
  it('a save counts only when it names this limit, this number and this business', () => {
    const body = { success: true, key: HOLD.key, businessProfileId: null, minutes: 360 };
    expect(readSavedWindow(body, { key: HOLD.key, value: 360, businessProfileId: null })).toBe(true);
    expect(readSavedWindow(body, { key: HOLD.key, value: 300, businessProfileId: null })).toBe(false);
    expect(readSavedWindow(body, { key: HOLD.key, value: 360, businessProfileId: 'b1' })).toBe(false);
    expect(readSavedWindow({ ...body, businessProfileId: 'b1' }, { key: HOLD.key, value: 360, businessProfileId: 'b1' })).toBe(true);
    expect(readSavedWindow({}, { key: HOLD.key, value: 360, businessProfileId: null })).toBe(false);
  });
  const err = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
  it('a server without the route is told from a business that is not there', () => {
    expect(failureOf(err(404, 'Endpoint not found')).kind).toBe('unavailable');
    expect(failureOf(err(404, 'Business not found.', 'BUSINESS_NOT_FOUND'))).toMatchObject({ kind: 'rejected', title: 'Business not found.' });
  });
  it('a refusal is shown as written, and no answer is not taken for a refusal', () => {
    const said = 'ride.reserveHoldMinutes must be between 30 and 2880 minutes.';
    expect(failureOf(err(400, said, 'OUT_OF_BOUNDS'))).toEqual({ kind: 'rejected', title: said, body: null });
    expect(failureOf(err(403, 'Admin permission required')).kind).toBe('refused');
    expect(failureOf(err(500, 'Could not load or save this setting.')).kind).toBe('unconfirmed');
    expect(failureOf(new TypeError('Failed to fetch')).kind).toBe('unconfirmed');
  });
});
