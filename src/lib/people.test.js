import { describe, expect, it } from 'vitest';
import { peopleApi, personPath, readFoundPeople, readPersonPage, sayWrong } from './people';

describe('finding a person', () => {
  it('reads who was found and by which number', () => {
    const [p] = readFoundPeople({ people: [{ id: 7, azamanId: 'AZM-000000007', username: 'ama', by: { what: 'ORDER', reference: 'ORD-1' } }, { username: 'no id' }] });
    expect(p).toMatchObject({ id: 7, name: '@ama', email: null, by: { what: 'ORDER', reference: 'ORD-1' } });
    expect(readFoundPeople({ people: [{ username: 'no id' }] })).toEqual([]);
    expect(readFoundPeople({})).toBeNull();
  });
  it('sends an administrator and the desk to their own pages', () => {
    expect(personPath(7, true)).toBe('/users/7');
    expect(personPath(7, false)).toBe('/support/person/7');
    expect(typeof peopleApi(false).write).toBe('function');
  });
});

describe('the page of a person', () => {
  it('says what the server left out is unknown, never none', () => {
    const page = readPersonPage({ person: { id: 7, username: 'ama' }, mayBeWrong: [] });
    expect(page).toMatchObject({ full: false, reports: { made: null }, circle: { friends: null }, who: { balanceGhs: null, strikes: null } });
    expect(readPersonPage({ person: { id: 7 } })).toBeNull();
    expect(readPersonPage({ person: {}, mayBeWrong: [] })).toBeNull();
  });
});

describe('what may be wrong, in words', () => {
  it('names the shop, the bill and the amount, with the thing to do', () => {
    const w = sayWrong({ code: 'MONEY_BACK_OWED', weight: 'STOPS', amountGhs: '85', kind: 'ORDER', reference: 'ORD-9', business: { name: 'Abby Kitchen' } });
    expect(w.title).toBe('GH₵ 85.00 is owed back to them');
    expect(w.says).toContain('Abby Kitchen has to send it back for order ORD-9');
    expect(w.act).toEqual({ kind: 'open', label: 'Open direct payments', to: '/paid-direct' });
  });
  it('does not make up an amount or a shop', () => {
    const w = sayWrong({ code: 'PAYMENT_NOT_ANSWERED', kind: 'NEW_KIND' });
    expect(`${w.title} ${w.says}`).toBe('the business has not answered a payment The money for bill. The customer sent the proof and waits.');
    expect(w.weight).toBe('CARE');
  });
  it('offers signing out only when nobody came in after a refusal', () => {
    expect(sayWrong({ code: 'SIGN_IN_REFUSED', times: 1, status: 401 }).act.kind).toBe('sign-out');
    expect(sayWrong({ code: 'SIGN_IN_REFUSED', times: 3, status: 401, cameInAfter: true }).act).toBeNull();
  });
  it('still shows a sign it has no words for', () => {
    expect(sayWrong({ code: 'SOMETHING_NEW' })).toMatchObject({ title: 'Something the server says needs care', says: 'something new' });
  });
});
