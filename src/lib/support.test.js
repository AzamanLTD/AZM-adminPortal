import { beforeEach, describe, expect, it } from 'vitest';
import { clock, gapsOn, ghanaTime, minutesOf, readDesk, readList, readPeople, readThread, sayShift } from './support';
import { doorOf } from './support.hooks';
import { clearDrafts, draftOf, forgetSent, typeDraft } from './supportDrafts';
import { readSession } from './session';

const shift = (day, startMinute, endMinute) => ({ day, startMinute, endMinute });

describe('the week in Ghana time', () => {
  it('says a shift, also past midnight and up to midnight', () => {
    expect(sayShift(shift(1, 540, 1020))).toBe('Mon 09:00 to 17:00');
    expect(sayShift(shift(6, 1320, 360))).toBe('Sat 22:00 to Sun 06:00');
    expect(sayShift(shift(0, 1080, 0))).toBe('Sun 18:00 to 24:00');
  });

  it('finds the hours nobody covers', () => {
    expect(gapsOn([], 1)).toEqual([{ from: 0, to: 1440 }]);
    // Overlapping shifts, and the morning of a shift that began the day before.
    const shifts = [shift(1, 540, 1020), shift(1, 960, 1200), shift(0, 1320, 360)];
    expect(gapsOn(shifts, 1)).toEqual([{ from: 360, to: 540 }, { from: 1200, to: 1440 }]);
    expect(gapsOn([shift(1, 0, 720), shift(1, 720, 0)], 1)).toEqual([]);
  });

  it('reads and writes times of day', () => {
    expect([minutesOf('09:05'), minutesOf('24:00'), minutesOf('')]).toEqual([545, null, null]);
    expect([clock(545), clock(1440)]).toEqual(['09:05', '24:00']);
    expect([ghanaTime('2026-12-24T14:30:00.000Z'), ghanaTime(null)]).toEqual(['Thu 14:30', '—']);
  });
});

describe('answers this page cannot read are failures, never empty lists', () => {
  it('refuses unknown shapes', () => {
    expect([readList({}), readList({ conversations: [{ id: 'c1' }] }), readPeople({ people: null }), readDesk({ counts: { mine: 1 } }), readThread({ messages: [] })])
      .toEqual([null, null, null, null, null]);
    expect(readList({ conversations: [], nextCursor: null })).toEqual({ items: [], next: null });
  });
});

describe('the place on the menu', () => {
  it('is there once the server answered for it, and never on an older server', () => {
    expect(doorOf({}).listed).toBe(false);
    expect(doorOf({ error: { statusCode: 404 } }).listed).toBe(false);
    expect(doorOf({ error: new Error('offline') }).listed).toBe(false);
    expect(doorOf({ error: { statusCode: 500 } })).toMatchObject({ listed: true, refusal: null });
    expect(doorOf({ error: { statusCode: 403 } })).toMatchObject({ listed: true, refusal: expect.stringContaining('support right') });
    expect(doorOf({ data: { mine: 1, waiting: 2 } })).toEqual({ listed: true, refusal: null, waiting: 3 });
    expect(doorOf({ data: { mine: 0, waiting: 0 } }).waiting).toBeUndefined();
  });
});

describe('what is typed and not sent', () => {
  beforeEach(clearDrafts);

  it('keeps one send id for the same words and takes a new one when they change', () => {
    typeDraft('c1:answer', 'Hello');
    const first = draftOf('c1:answer');
    expect(draftOf('c1:answer')).toBe(first);
    typeDraft('c1:answer', 'Hello there');
    expect(draftOf('c1:answer').sendOnceId).not.toBe(first.sendOnceId);
    // The first one arrives late: the newer words stay.
    forgetSent('c1:answer', first);
    expect(draftOf('c1:answer').text).toBe('Hello there');
    forgetSent('c1:answer', draftOf('c1:answer'));
    expect(draftOf('c1:answer')).toBeUndefined();
  });
});

describe('who a session belongs to', () => {
  const session = (claims, user) => ({ accessToken: `h.${btoa(JSON.stringify(claims))}.s`, user });

  it('an admin, whatever the answer says about rights', () => {
    expect(readSession(session({ id: 1, username: 'ops', role: 'ADMIN' }, { id: 1, permissions: ['*'] })))
      .toMatchObject({ access: 'admin', user: { id: 1, role: 'ADMIN', username: 'ops', access: 'admin' } });
    expect(readSession(session({ id: 1, role: 'ADMIN' }, { permissions: ['*'] })).user).not.toHaveProperty('permissions');
  });

  it('a support person only by the signed token, and nobody else', () => {
    expect(readSession(session({ id: 7, role: 'USER', scope: 'support' }, { id: 7, access: 'support' }))).toMatchObject({ access: 'support', user: { id: 7, role: 'USER' } });
    expect(() => readSession(session({ id: 7, role: 'USER' }, { id: 7, access: 'support' }))).toThrow('Access denied');
    // A support token never opens the admin portal, even with an admin's role in it.
    expect(readSession(session({ id: 1, role: 'ADMIN', scope: 'support' })).access).toBe('support');
    expect(() => readSession({})).toThrow('No access token');
  });
});
