// ── The frame every signed-in page lies in ──────────────────────────────────
// Draws the REAL admin frame (bottom bar, top bar, side bar, the stack, the
// account menu) on the server, as the other suites here draw pages (there is
// no browser in this suite), and holds:
//   - each bar holds one level: categories at the bottom, a category's
//     sections along the top, a section's pages at the side;
//   - every entry is a link, and the one in use says so (aria-current);
//   - a page this admin's role may not read stays in its bar, switched off,
//     with the reason, and pressing it goes nowhere (the admin hides nothing);
//   - settings open from the account menu, not the bottom bar;
//   - a category goes back to where it was left;
//   - every open page is a tab; the one in use has the whole width.
import { afterAll, beforeAll, describe, expect, it, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/command', () => ({ useCommandPalette: () => ({ open: vi.fn(), isOpen: false, setOpen: vi.fn() }) }));
// The queues' counts are given to the desk as props; the tabs read none.
vi.mock('@/lib/readers/queueCounts', () => ({ useQueueCounts: () => ({}) }));

import { AdminDesk } from './AdminDesk';
import { AccountMenu } from './DeskTools';
import { BarLink, BottomBar, categoryHref, sectionCount, waits } from './Bars';
import { barCategories, resolveNav } from '@/lib/nav';
import { pageRefusal } from '@/lib/rights';
import { close, initStack, visit } from './paneStack';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

// Drawn on the server, the frame's layout effects (the top bar's pill, the
// stack's measuring) do not run; React says so once per effect. Only that
// notice is quieted.
let quiet;
beforeAll(() => {
  const error = console.error;
  quiet = vi.spyOn(console, 'error').mockImplementation((...args) => {
    if (String(args[0]).includes('useLayoutEffect does nothing on the server')) return;
    error(...args);
  });
});
afterAll(() => quiet?.mockRestore());

const FULL = { id: 1, fullName: 'Ama Owusu', email: 'ama@azaman.example', rights: 'known', permissions: ['*'] };
const only = (...permissions) => ({ ...FULL, permissions });

/** The desk at an address, as markup in a detached document. */
function desk(start, { user = FULL, counts = {} } = {}) {
  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[start]}>
        <AdminDesk
          counts={counts}
          user={user}
          onLogout={() => {}}
          renderPage={(location) => <div data-testid="page-slot">Page at {location.pathname}</div>}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return parse(html);
}

/** A small reader over the markup: no DOM here, so a few regular expressions. */
function parse(markup) {
  const html = markup.replace(/<!-- -->/g, '');
  const part = (testid) => {
    const at = html.indexOf(`data-testid="${testid}"`);
    if (at < 0) return null;
    const open = html.lastIndexOf('<nav', at);
    return html.slice(open, html.indexOf('</nav>', at) + 6);
  };
  const links = (chunk) => [...(chunk || '').matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map(([, attrs, inner]) => {
    const attr = (name) => {
      const m = new RegExp(`(?:^| )${name}="([^"]*)"`).exec(attrs);
      return m ? m[1].replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"') : null;
    };
    const label = /class="az-(?:topnav|sidenav|bar)__label">([^<]*)</.exec(inner)?.[1] ?? inner.replace(/<[^>]+>/g, '');
    return {
      href: attr('href'), current: attr('aria-current'), disabled: attr('aria-disabled') === 'true',
      title: attr('title'), className: attr('class'), label, inner,
    };
  });
  return {
    html,
    bottom: links(part('bottom-bar')),
    top: links(part('top-nav')),
    side: part('side-nav') ? links(part('side-nav')) : null,
    pane: (key) => {
      const m = new RegExp(`<section class="az-pane" data-active="(true|false)" data-key="${key.replace(/\//g, '\\/')}"`).exec(html);
      return m ? { active: m[1] === 'true' } : null;
    },
  };
}

const labels = (links) => links.map((l) => l.label);
const byHref = (links, href) => links.find((l) => l.href === href);

describe('Three bars, one level each', () => {
  it('the bottom bar holds the five categories; Settings is not one of them', () => {
    const { bottom } = desk('/');
    expect(labels(bottom)).toEqual(['Home', 'Operations', 'Compliance', 'Money', 'Merchants']);
    // The category in use says so; the others do not.
    expect(bottom[0].current).toBe('true');
    expect(bottom.slice(1).every((l) => l.current === null)).toBe(true);
  });

  it('the top bar holds the sections of the category in use, the one on screen marked as the page', () => {
    const d = desk('/');
    expect(labels(d.top)).toEqual(['Today', 'System', 'Executive view', 'Notifications']);
    expect(byHref(d.top, '/').current).toBe('page');
    expect(byHref(d.top, '/notifications').current).toBe(null);
    // Today is one page: no side bar.
    expect(d.side).toBe(null);
    expect(d.pane('/')).toEqual({ active: true });
  });

  it('the side bar holds the pages of a section that has more than one', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const d = desk('/fee-engine');
    expect(labels(d.top)).toEqual(['Paid to businesses', 'Revenue', 'Withdrawals', 'Pools', 'Fees', 'Rules']);
    expect(byHref(d.top, '/fee-lab').current).toBe('true'); // the section is in use, not its first page
    expect(labels(d.side)).toEqual(['Fee lab', 'Fee engine', 'Fee profiles']);
    expect(byHref(d.side, '/fee-engine').current).toBe('page');
    expect(byHref(d.side, '/fee-lab').current).toBe(null);
    expect(d.bottom.find((l) => l.label === 'Money').current).toBe('true');
  });

  it('a business’s own page lies in Merchants, under Businesses', () => {
    const d = desk('/businesses/BIZ-42');
    expect(d.bottom.find((l) => l.label === 'Merchants').current).toBe('true');
    expect(byHref(d.top, '/businesses').current).toBe('true');
    expect(d.pane('/businesses')).toEqual({ active: true });
  });

  it('settings open from the account menu, with their own sections, and no category lit', () => {
    const menu = renderToStaticMarkup(
      <MemoryRouter>
        <AccountMenu user={FULL} role="Admin" settingsTo="/config" settingsLabel="Settings" appearanceTo="/appearance" onClose={() => {}} onShortcuts={() => {}} />
      </MemoryRouter>,
    ).replace(/<!-- -->/g, '');
    const items = parse(menu);
    const all = [...menu.matchAll(/<a [^>]*href="([^"]+)"[^>]*>.*?<\/svg> ?([^<]+)<\/a>/g)].map(([, href, words]) => [href, words.trim()]);
    expect(all).toEqual([['/config', 'Settings'], ['/appearance', 'Appearance']]);
    expect(menu).toContain('Keyboard shortcuts');
    expect(menu).toContain('Sign out');
    expect(menu).toContain('class="az-menu__role">Admin<');
    expect(menu).toContain('Ama Owusu');
    // Light, dark, or as the device is; and where the open pages stand.
    expect([...menu.matchAll(/aria-pressed="(?:true|false)">([^<]+)</g)].map((m) => m[1])).toEqual(['Light', 'Dark', 'Device', 'At the top', 'At the left']);
    expect(items.bottom).toEqual([]);

    const d = desk('/config');
    expect(labels(d.top)).toEqual(['Platform', 'Team', 'Look']);
    expect(d.bottom.filter((l) => l.current)).toHaveLength(0);
    expect(byHref(d.side, '/config').current).toBe('page');
    expect(labels(d.side)).toEqual(['System config', 'Audit log', 'Launch and features']);
  });

  it('the account menu’s settings open at the first settings page the admin may read', () => {
    const settings = resolveNav().find((c) => c.id === 'settings');
    expect(categoryHref(settings, { on: true, lastIn: {}, refusal: (to) => pageRefusal(only('users.view'), to) })).toBe('/config');
    expect(categoryHref(settings, { on: true, lastIn: {}, refusal: (to) => (to === '/config' ? 'no' : null) })).toBe('/audit-log');
  });

  it('a category goes back to where it was left; the one in use goes to its first section', () => {
    const nav = barCategories(resolveNav());
    const bar = parse(renderToStaticMarkup(
      <MemoryRouter>
        <BottomBar categories={nav} currentId="home" lastIn={{ home: '/notifications', money: '/withdrawals?filter=care' }} />
      </MemoryRouter>,
    )).bottom;
    expect(bar.find((l) => l.label === 'Money').href).toBe('/withdrawals?filter=care');
    expect(bar.find((l) => l.label === 'Home').href).toBe('/'); // in use: back to Today
    expect(bar.find((l) => l.label === 'Compliance').href).toBe('/business-kyb'); // never left: its first section
  });
});

describe('Queues waiting, in the bars', () => {
  it('a badge is a count above 0, or "50+"', () => {
    expect([3, '50+', 0, '', undefined, null].map(waits)).toEqual([true, true, false, false, false, false]);
    expect(sectionCount({ items: [{ badge: 3 }, { badge: 4 }] })).toBe(7);
    expect(sectionCount({ items: [{ badge: '50+' }, { badge: 3 }] })).toBe('53+');
    expect(sectionCount({ items: [{ badge: 0 }, {}] })).toBe(null);
  });

  it('the top bar counts a section’s queue, and the bottom bar marks the category', () => {
    const d = desk('/withdrawals', { counts: { withdrawals: 7, disputes: '50+' } });
    expect(byHref(d.top, '/withdrawals').inner).toMatch(/az-topnav__count[^>]*>7</);
    expect(byHref(d.top, '/withdrawals').inner).toMatch(/7 waiting/);
    expect(d.bottom.find((l) => l.label === 'Operations').inner).toMatch(/az-bar__count[^>]*>\d+\+?</);
    expect(d.bottom.find((l) => l.label === 'Compliance').inner).not.toContain('az-bar__count');
  });

  it('the side bar shows a page’s count at its right', () => {
    const d = desk('/escrow-disputes', { counts: { disputes: 12, escrow_disputes: 2 } });
    expect(byHref(d.side, '/war-room').inner).toMatch(/az-sidenav__count[^>]*>12</);
    expect(byHref(d.side, '/escrow-disputes').inner).toMatch(/az-sidenav__count[^>]*>2</);
    expect(byHref(d.top, '/war-room').inner).toMatch(/az-topnav__count[^>]*>14</);
  });

  it('a queue this admin may not read is not counted as waiting', () => {
    const d = desk('/', { user: only('users.view'), counts: { withdrawals: 7 } });
    expect(d.bottom.find((l) => l.label === 'Money').inner).not.toContain('az-bar__count');
  });
});

describe('A page this admin may not read stays, switched off, with the reason, in every bar', () => {
  const NEEDS = /^Needs .+, which your admin role does not hold\.$/;

  it('top bar: a section whose every page is refused is switched off, naming the right', () => {
    const d = desk('/susu', { user: only('users.view') });
    const disputes = d.top.find((l) => l.label === 'Disputes');
    expect(disputes.disabled).toBe(true);
    expect(disputes.className).toMatch(/is-disabled/);
    expect(disputes.title).toBe('Needs disputes.view, which your admin role does not hold.');
    expect(disputes.current).toBe(null);
    const cp = d.top.find((l) => l.label === 'Control plane');
    expect(cp.disabled).toBe(true);
    expect(cp.title).toMatch(/staff\.view/);
    // Pages with no right of their own are open.
    expect(d.top.find((l) => l.label === 'Susu')).toMatchObject({ href: '/susu', disabled: false, current: 'true' });
    expect(d.top.find((l) => l.label === 'AI operations')).toMatchObject({ href: '/ai-ops', disabled: false });
  });

  it('side bar: a refused page stays listed, switched off, beside the open one', () => {
    const d = desk('/smart-escrow', { user: only('platform.settings') });
    const money = byHref(d.side, '/money-settings');
    expect(money.disabled).toBe(true);
    expect(money.title).toMatch(NEEDS);
    expect(money.title).toMatch(/money\.settings\.view or money\.settings\.write/);
    expect(byHref(d.side, '/smart-escrow').current).toBe('page');
    expect(byHref(d.side, '/smart-escrow').disabled).toBe(false);
  });

  it('bottom bar: a category with no page the admin may read is switched off, not hidden', () => {
    const d = desk('/', { user: only('users.view') });
    expect(labels(d.bottom)).toEqual(['Home', 'Operations', 'Compliance', 'Money', 'Merchants']);
    const money = d.bottom.find((l) => l.label === 'Money');
    expect(money.disabled).toBe(true);
    expect(money.title).toMatch(NEEDS);
    expect(d.bottom.find((l) => l.label === 'Compliance').disabled).toBe(false);
  });

  it('a refused page reached by its address is still where the admin is, in every bar', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const d = desk('/fee-lab', { user: only('users.view') });
    expect(byHref(d.side, '/fee-lab')).toMatchObject({ current: 'page', disabled: true });
    expect(d.top.find((l) => l.label === 'Fees')).toMatchObject({ current: 'true', disabled: true });
    expect(d.bottom.find((l) => l.label === 'Money')).toMatchObject({ current: 'true', disabled: true });
    expect(d.pane('/fee-lab')).toEqual({ active: true }); // the page itself says what the server refused
  });

  it('a switched-off entry goes nowhere when pressed', () => {
    const link = BarLink({ to: '/war-room', refusedBecause: 'Needs disputes.view.', className: 'az-topnav__link', children: 'Disputes' });
    const press = { preventDefault: vi.fn() };
    link.props.onClick(press);
    expect(press.preventDefault).toHaveBeenCalled();
    expect(link.props['aria-disabled']).toBe('true');
    expect(link.props.title).toBe('Needs disputes.view.');
    // An open one is an ordinary link.
    const open = BarLink({ to: '/susu', refusedBecause: null, current: 'page', className: 'az-topnav__link', children: 'Susu' });
    expect(open.props['aria-disabled']).toBeUndefined();
    expect(open.props['aria-current']).toBe('page');
  });

  it('while the rights are not known nothing is switched off: the server decides', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const d = desk('/fee-lab', { user: { ...FULL, rights: 'loading', permissions: null } });
    expect(d.side.every((l) => !l.disabled)).toBe(true);
    expect(d.bottom.every((l) => !l.disabled)).toBe(true);
  });
});

describe('Open pages are tabs', () => {
  it('home keeps its tab while another page is in use, and is out of sight', () => {
    const d = desk('/withdrawals');
    expect(d.pane('/')).toEqual({ active: false });
    expect(d.pane('/withdrawals')).toEqual({ active: true });
    const tabs = d.html.slice(d.html.indexOf('data-testid="open-tabs"'), d.html.indexOf('class="az-stack"'));
    expect(tabs).toContain('data-testid="tab-/"');
    expect(tabs).toMatch(/data-testid="tab-\/withdrawals"[^>]*aria-current="page"/);
    // Nothing of an open page stands beside the one in use: it cannot get narrower.
    expect(d.html).not.toContain('spine');
    expect(d.html).toMatch(/<section class="az-pane" data-active="false"[^>]*>(?:(?!<\/section>).)*inert/);
    // Home was not opened yet: its tab is there, its page is drawn only when it is.
    expect(d.html.match(/data-testid="page-slot"/g)).toHaveLength(1);
    // The page in use has a close; home never has one.
    expect(d.html).toContain('aria-label="Close Withdrawals"');
    expect(d.html).not.toContain('aria-label="Close Home"');
  });

  it('closing the page in use shows the tab before it; home cannot be closed', () => {
    const at = (pathname) => ({ pathname, search: '', hash: '', state: null, key: pathname });
    let s = initStack({ home: '/', key: '/', location: at('/') });
    s = visit(s, '/withdrawals', at('/withdrawals'));
    s = visit(s, '/war-room', at('/war-room'));
    expect(s.panes.map((p) => p.key)).toEqual(['/', '/withdrawals', '/war-room']);
    expect(s.activeKey).toBe('/war-room');
    s = close(s, '/war-room');
    expect(s.panes.map((p) => p.key)).toEqual(['/', '/withdrawals']);
    expect(close(s, '/')).toBe(s);
  });

  it('nothing of the old frame is left: no rail, no drawer, no woven band, no light under the mouse', () => {
    const { html } = desk('/withdrawals');
    for (const gone of ['az-rail', 'az-drawer', 'az-weave', 'data-glow', 'az-desk__backdrop', 'az-tools']) {
      expect(html, gone).not.toContain(gone);
    }
    expect(html).toContain('class="az-strip"');
  });
});
