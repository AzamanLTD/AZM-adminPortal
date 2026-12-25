import { describe, expect, it } from 'vitest';
import { DOMAINS } from '@/lib/nav';
import { crumbFor, pageByKey, pageFor } from './pages';
import { close, initStack, remember, trim, visit } from './paneStack';

const at = (pathname) => ({ pathname, search: '', hash: '', state: null, key: `k${pathname}` });
const keys = (state) => state.panes.map((p) => p.key);

describe('which page an address belongs to', () => {
  it('every page on the map is a page of the desk, in its own category', () => {
    DOMAINS.forEach((domain) => domain.groups.forEach((group) => group.items.forEach((item) => {
      expect(pageFor(item.to)?.key, item.to).toBe(item.to);
      expect(pageFor(item.to).area).toBe(domain.id);
    })));
  });

  it('every page the portal routes is on the map', () => {
    const routed = ['/', '/control-plane', '/control-plane/executive', '/control-plane/workforce', '/profits', '/pools',
      '/fee-engine', '/money-settings', '/fee-lab', '/fee-profiles', '/smart-escrow', '/ride-timings', '/expiry-windows', '/war-room', '/escrow-disputes',
      '/susu', '/susu-incidents', '/residency-queue', '/business-kyb', '/storefronts', '/businesses', '/notifications',
      '/users', '/withdrawals', '/audit-log', '/config', '/ai-ops', '/qr-forge', '/store-rewards', '/appearance',
      '/system', '/money-checks', '/paid-direct', '/reports', '/account-deletions', '/launch', '/support', '/support/people'];
    const listed = DOMAINS.flatMap((d) => d.groups.flatMap((g) => g.items.map((i) => i.to)));
    expect([...listed].sort()).toEqual([...routed].sort());
  });

  it('a business inside Businesses is that page, not a new one', () => {
    expect(pageFor('/businesses/BIZ-123456789').key).toBe('/businesses');
    expect(crumbFor(pageByKey('/businesses'), '/businesses/BIZ-1')).toBe('BIZ-1');
    expect(crumbFor(pageByKey('/businesses'), '/businesses/BIZ-123456789012')).toBe('…789012');
  });

  it('the control plane pages are each their own', () => {
    expect(pageFor('/control-plane').key).toBe('/control-plane');
    expect(pageFor('/control-plane/executive').key).toBe('/control-plane/executive');
    expect(pageFor('/control-plane/workforce').key).toBe('/control-plane/workforce');
  });

  it('home is only home; an unknown address is no page', () => {
    expect(pageFor('/').key).toBe('/');
    expect(pageByKey('/').label).toBe('Home');
    expect(pageFor('/login')).toBe(null);
    expect(pageFor('/nowhere')).toBe(null);
    expect(pageFor('/susu-incidents').key).toBe('/susu-incidents');
    expect(pageFor('/susu').key).toBe('/susu');
  });
});

describe('the stack, with this portal’s pages', () => {
  it('lays a page beside the one in use, keeps home, and remembers', () => {
    let s = initStack({ home: '/', key: '/', location: at('/') });
    s = visit(s, '/withdrawals', at('/withdrawals'));
    s = visit(s, '/war-room', at('/war-room'));
    s = visit(s, '/withdrawals', at('/withdrawals'));
    expect(keys(s)).toEqual(['/', '/withdrawals', '/war-room']);
    expect(s.activeKey).toBe('/withdrawals');
    expect(remember(s)).toEqual([{ key: '/withdrawals', href: '/withdrawals' }, { key: '/war-room', href: '/war-room' }]);

    s = close(s, '/withdrawals');
    expect(keys(s)).toEqual(['/', '/war-room']);
    expect(s.activeKey).toBe('/');
    expect(close(s, '/')).toBe(s);
    expect(keys(trim(s, 1))).toContain('/');
  });
});
