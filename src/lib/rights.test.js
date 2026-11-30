import { describe, expect, it } from 'vitest';
import { holds, mayOffer, pageRefusal, rightsOf, whyNot } from './rights';

const known = (permissions) => ({ role: 'ADMIN', rights: 'known', permissions });

describe('what the portal knows of an admin\'s rights', () => {
  it('known only from the server\'s list', () => {
    expect(rightsOf(known(['users.view'])).state).toBe('known');
    expect(rightsOf(known([])).state).toBe('known');
    expect(rightsOf({ role: 'ADMIN', rights: 'unknown' }).state).toBe('unknown');
    expect(rightsOf({ role: 'ADMIN', rights: 'loading' }).state).toBe('loading');
    expect(rightsOf({ role: 'ADMIN' }).state).toBe('unknown');
    expect(rightsOf({ permissions: ['*'] }).state).toBe('known');
  });

  it('a known list decides; an empty one holds nothing', () => {
    expect(holds(known(['*']), 'withdrawals.approve')).toBe(true);
    expect(holds(known(['withdrawals.review']), 'withdrawals.approve')).toBe(false);
    expect(holds(known([]), 'users.view')).toBe(false);
    expect(holds({ role: 'ADMIN', rights: 'unknown' }, 'users.view')).toBeNull();
  });

  it('fails closed for money and irreversible actions while the rights are not known', () => {
    const unknown = { role: 'ADMIN', rights: 'unknown' };
    for (const p of ['withdrawals.approve', 'disputes.resolve', 'fees.manage', 'money.settings.write', 'platform.settings', 'users.kyc_approve']) {
      expect(mayOffer(unknown, p), p).toBe(false);
      expect(mayOffer({ role: 'ADMIN', rights: 'loading' }, p), p).toBe(false);
    }
    expect(mayOffer(unknown, 'messages.inject')).toBe(true);
    expect(mayOffer(known(['*']), 'withdrawals.approve')).toBe(true);
    expect(mayOffer(null, 'messages.inject')).toBe(false);
  });

  it('says why an action is off', () => {
    expect(whyNot({ role: 'ADMIN', rights: 'unknown' }, 'fees.manage')).toMatch(/could not be read/);
    expect(whyNot(known(['users.view']), 'fees.manage')).toBe('Your admin role does not hold fees.manage.');
    expect(whyNot(known(['*']), 'fees.manage')).toBeNull();
  });
});

describe('the menu', () => {
  it('switches off, with the reason, a page the admin\'s known rights cannot read', () => {
    const readOnly = known(['users.view', 'money.settings.view']);
    expect(pageRefusal(readOnly, '/withdrawals')).toBe('Needs withdrawals.review, which your admin role does not hold.');
    expect(pageRefusal(readOnly, '/users')).toBeNull();
    expect(pageRefusal(readOnly, '/money-settings')).toBeNull();
    expect(pageRefusal(known(['users.view']), '/money-settings')).toMatch(/money.settings.view or money.settings.write/);
    expect(pageRefusal(known(['*']), '/fee-lab')).toBeNull();
  });
  it('leaves every page open while the rights are not known (the server decides)', () => {
    expect(pageRefusal({ role: 'ADMIN', rights: 'unknown' }, '/withdrawals')).toBeNull();
    expect(pageRefusal(known([]), '/')).toBeNull();
  });
});
