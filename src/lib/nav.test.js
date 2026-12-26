import { describe, it, expect, vi, afterEach } from 'vitest';

// The admin portal's map (src/lib/nav.js): categories, their sections, the
// sections' pages. Every bar, the jump palette and the page registry read
// this one list.

import {
  DOMAINS, barCategories, leftAt, locate, resolveNav, sectionHref,
} from './nav';
import { PAGE_READ_RIGHT, pageRefusal } from './rights';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

const nav = resolveNav();
const pages = (map) => map.flatMap((c) => c.groups.flatMap((s) => s.items.map((i) => i.to)));
const sectionIds = (category) => nav.find((c) => c.id === category)?.groups.map((s) => s.id) || [];
const labels = (map) => map.flatMap((c) => [c.label, ...c.groups.flatMap((s) => [s.label, ...s.items.map((i) => i.label)])]);

describe('the map', () => {
  it('the bottom bar has five categories at most, and Settings is never one', () => {
    const bar = barCategories(nav);
    expect(bar.length).toBeLessThanOrEqual(5);
    expect(bar.map((c) => c.id)).toEqual(['home', 'operations', 'compliance', 'money', 'merchants']);
    expect(nav.find((c) => c.id === 'settings').bar).toBe(false);
  });

  it('no page is listed twice, so where an admin is is never in doubt', () => {
    const all = pages(nav);
    expect(all.length).toBe(new Set(all).size);
  });

  it('each category holds its sections, in order', () => {
    expect(sectionIds('home')).toEqual(['today', 'system', 'executive', 'notifications']);
    expect(sectionIds('operations')).toEqual(['disputes', 'susu', 'control-plane', 'ai-ops']);
    expect(sectionIds('compliance')).toEqual(['business-kyb', 'users', 'reports', 'residency']);
    expect(sectionIds('money')).toEqual(['paid-direct', 'revenue', 'withdrawals', 'pools', 'fees', 'rules']);
    expect(sectionIds('merchants')).toEqual(['businesses', 'storefronts', 'store-rewards', 'qr']);
    expect(sectionIds('settings')).toEqual(['platform', 'team', 'look']);
  });

  it('the support desk is listed only when the server has it', () => {
    const operations = (map) => map.find((c) => c.id === 'operations').groups.map((s) => s.id);
    expect(pages(nav).filter((to) => to.startsWith('/support'))).toEqual([]);
    const there = resolveNav({ support: true, counts: { support: 4 } });
    expect(operations(there)).toEqual(['disputes', 'susu', 'support', 'control-plane', 'ai-ops']);
    expect(locate(there, '/support/abc').item).toMatchObject({ to: '/support', badge: 4 });
    expect(locate(there, '/support/people').item.to).toBe('/support/people');
  });

  it('every section has an id, a label and an icon, and every page an icon', () => {
    for (const c of nav) {
      expect(c.icon, c.id).toBeTruthy();
      for (const s of c.groups) {
        expect(s.id && s.label && s.icon, `${c.id}/${s.id}`).toBeTruthy();
        for (const i of s.items) expect(i.icon, i.to).toBeTruthy();
      }
    }
  });

  it('labels are in sentence case: no capital after the first word, but names', () => {
    const NAMES = /^(AI|KYC|QR|Susu|Azaman)$/;
    for (const label of labels(nav)) {
      const [, ...rest] = label.split(' ');
      for (const word of rest) expect(/^[A-Z]/.test(word) && !NAMES.test(word), `"${label}"`).toBe(false);
      expect(label, 'no ampersands').not.toMatch(/&/);
    }
  });

  it('the queues keep their counts on the same pages', () => {
    const counted = Object.fromEntries(DOMAINS.flatMap((c) => c.groups.flatMap((s) => s.items)).filter((i) => i.count).map((i) => [i.to, i.count]));
    expect(counted).toEqual({
      '/war-room': 'disputes',
      '/escrow-disputes': 'escrow_disputes',
      '/business-kyb': 'biz_kyb',
      '/users': 'kyc',
      '/withdrawals': 'withdrawals',
      '/support': 'support',
      '/reports': 'reports',
      '/account-deletions': 'deletions',
      '/paid-direct': 'paid_direct',
    });
  });

  it('a page’s badge is its queue’s count, a number or "50+", and nothing when not known', () => {
    const withCounts = resolveNav({ counts: { disputes: 3, biz_kyb: '50+' } });
    const item = (to) => withCounts.flatMap((c) => c.groups.flatMap((s) => s.items)).find((i) => i.to === to);
    expect(item('/war-room').badge).toBe(3);
    expect(item('/business-kyb').badge).toBe('50+');
    expect(item('/withdrawals').badge).toBeUndefined();
    expect(item('/profits').badge).toBeUndefined();
  });

  it('every page with a read right is on the map, so a refused page has a bar to be switched off in', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const nav = resolveNav();
    for (const to of Object.keys(PAGE_READ_RIGHT)) expect(pages(nav), to).toContain(to);
  });
});

describe('where an address is on the map', () => {
  const at = (path, map = nav) => {
    const here = locate(map, path);
    return here && [here.category.id, here.section.id, here.item.to];
  };

  it('the longest page address it starts with', () => {
    expect(at('/')).toEqual(['home', 'today', '/']);
    expect(at('/control-plane')).toEqual(['operations', 'control-plane', '/control-plane']);
    expect(at('/control-plane/executive')).toEqual(['home', 'executive', '/control-plane/executive']);
    expect(at('/control-plane/workforce')).toEqual(['settings', 'team', '/control-plane/workforce']);
    expect(at('/escrow-disputes')).toEqual(['operations', 'disputes', '/escrow-disputes']);
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    expect(at('/fee-profiles', resolveNav())).toEqual(['money', 'fees', '/fee-profiles']);
    expect(at('/smart-escrow')).toEqual(['money', 'rules', '/smart-escrow']);
    expect(at('/store-rewards')).toEqual(['merchants', 'store-rewards', '/store-rewards']);
    expect(at('/appearance')).toEqual(['settings', 'look', '/appearance']);
  });

  it('a business’s own page is Businesses; an address with a query or a slash is its page', () => {
    expect(at('/businesses/BIZ-123')).toEqual(['merchants', 'businesses', '/businesses']);
    expect(at('/users?tab=kyc')).toEqual(['compliance', 'users', '/users']);
    expect(at('/withdrawals/')).toEqual(['money', 'withdrawals', '/withdrawals']);
  });

  it('nothing for an address on no bar', () => {
    expect(at('/nowhere')).toBe(null);
    expect(at('/login')).toBe(null);
    // A page whose address only begins the same way is not that page.
    expect(at('/susu-incidents-old')).toBe(null);
  });
});

describe('who may open what', () => {
  const finance = { rights: 'known', permissions: ['withdrawals.review', 'reports.view'] };
  const refusal = (to) => pageRefusal(finance, to);

  it('a section opens at its first page the admin may open, or nowhere', () => {
    const fees = nav.find((c) => c.id === 'money').groups.find((s) => s.id === 'fees');
    expect(sectionHref(fees)).toBe('/fee-lab');
    expect(sectionHref(fees, refusal)).toBe(null); // fee lab, engine and profiles all need rights finance lacks
    const disputes = nav.find((c) => c.id === 'operations').groups.find((s) => s.id === 'disputes');
    expect(sectionHref(disputes, refusal)).toBe(null);
    const rules = nav.find((c) => c.id === 'money').groups.find((s) => s.id === 'rules');
    expect(sectionHref(rules, (to) => (to === '/money-settings' ? 'refused' : null))).toBe('/smart-escrow');
  });

  it('each category remembers where it was left, unless that page is refused', () => {
    const money = locate(nav, '/withdrawals');
    let last = leftAt({}, money, '/withdrawals?filter=care', refusal);
    expect(last).toEqual({ money: '/withdrawals?filter=care' });
    expect(leftAt(last, money, '/withdrawals?filter=care', refusal)).toBe(last); // nothing new
    last = leftAt(last, locate(nav, '/fee-lab'), '/fee-lab', refusal);
    expect(last).toEqual({ money: '/withdrawals?filter=care' }); // the fee lab is refused
    expect(leftAt(last, null, '/nowhere', refusal)).toBe(last);
  });
});
