// Badges in the apps, drawn on the server from the answers of the stand-in that
// has the backend's shapes (e2e/standin/system.js). Every forge Button is
// recorded with its handler and dialogs are drawn open, as in
// MoneySwitches.test.jsx. react-query is real, so what is asked of the server is
// what the page would ask.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { systemStandIn } from '../../../e2e/standin/system.js';

const h = vi.hoisted(() => ({ buttons: /** @type {Array<{ label: string, name?: string, disabled: boolean, onClick?: () => unknown }>} */ ([]), request: /** @type {any} */ (null) }));

vi.mock('@/components/forge', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const text = (/** @type {any} */ c) => (Array.isArray(c) ? c.map(text).join('') : typeof c === 'string' ? c : '');
  const Pass = (/** @type {any} */ { children }) => children ?? null;
  return {
    ...real,
    Button: (/** @type {any} */ p) => { h.buttons.push({ label: text(p.children), name: p['aria-label'], disabled: Boolean(p.disabled || p.loading), onClick: p.onClick }); return null; },
    Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass,
  };
});
vi.mock('@/lib/api', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), apiRequest: (/** @type {string} */ path, /** @type {any} */ options) => h.request(path, options),
}));

const { AuthContext } = await import('@/lib/AuthContext');
const { default: DevBadges, GiveDevBadge } = await import('./DevBadges');
const { DEV_BADGES_KEY, devBadgesApi, lookupFrom, notOnThisServer, readDevBadges, readFound } = await import('@/lib/devBadges');

const SUPER = { role: 'ADMIN', rights: 'known', permissions: ['*'] };
const SUPPORT = { role: 'ADMIN', rights: 'known', permissions: ['users.view', 'staff.view'] };

/** The stand-in behind the portal's own request function. */
function serve(query = '', user = SUPER) {
  const { routes } = systemStandIn(new URLSearchParams(query), { isAdmin: true, permissions: user.permissions, userId: 1 });
  h.request = async (/** @type {string} */ path, /** @type {any} */ { method = 'GET', body } = {}) => {
    const route = routes.find((r) => r.verb === method && r.pattern.test(path));
    const m = route?.pattern.exec(path);
    const res = /** @type {any} */ (route?.answer)(m, body && JSON.parse(body), path);
    if (res.status >= 400) throw Object.assign(new Error(res.body.message), { statusCode: res.status, code: res.body.code, requiredPermissions: res.body.requiredPermissions });
    return res.body;
  };
}

/** Ask the server as the page does, then draw what it answered. */
async function page(query = '', user = SUPER) {
  serve(query, user);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  const html = () => {
    h.buttons = [];
    return renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={/** @type {any} */ ({ user })}><DevBadges /></AuthContext.Provider>
      </QueryClientProvider>,
    );
  };
  const before = html();
  await qc.prefetchQuery({ queryKey: DEV_BADGES_KEY, queryFn: async () => {
    const read = readDevBadges(await devBadgesApi.list());
    if (!read) throw new Error('unreadable');
    return read;
  } });
  return { before, after: html().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') };
}

describe('the section', () => {
  beforeEach(() => { h.buttons = []; });

  it('is not drawn before the server answers, nor on a server without the routes', async () => {
    const { before, after } = await page('noroutes=dev-badges');
    expect([before, after]).toEqual(['', '']);
  });

  it('lists developers with who gave the badge and what shows, and admins as automatic', async () => {
    const { after } = await page();
    expect(after).toContain('Badges in the apps');
    expect(after).toContain('AZM-100000004');
    expect(after.match(/Shows Dev/g)).toHaveLength(1);
    expect(after.match(/Not showing/g)).toHaveLength(1);
    expect(after).toContain('A badge does not show while its account is suspended or closed.');
    expect(after.match(/Automatic/g)).toHaveLength(2);
    expect(h.buttons.filter((b) => b.label === 'Remove')).toHaveLength(2);
    expect(h.buttons.every((b) => !b.disabled)).toBe(true);
    expect(after).not.toContain('@azaman.example');
  });

  it('a refusal names the right it needs and offers nothing', async () => {
    const { after } = await page('', SUPPORT);
    expect(after).toContain('needs users.role_change');
    expect(h.buttons).toEqual([]);
  });

  it('a failed load is a failure, never an empty list', async () => {
    serve();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
    await qc.prefetchQuery({ queryKey: DEV_BADGES_KEY, queryFn: async () => { throw Object.assign(new Error('Internal error'), { statusCode: 500 }); } });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}><AuthContext.Provider value={/** @type {any} */ ({ user: SUPER })}><DevBadges /></AuthContext.Provider></QueryClientProvider>,
    );
    expect(html).toContain('The badges could not be loaded.');
    expect(html).not.toContain('Nobody has a Dev badge');
  });
});

describe('giving and removing, as the server answers', () => {
  it('nothing can be given until the person was found', () => {
    serve();
    h.buttons = [];
    renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><GiveDevBadge onClose={() => {}} /></QueryClientProvider>);
    expect(h.buttons.find((b) => b.label === 'Find the person')?.disabled).toBe(true);
    expect(h.buttons.find((b) => b.label === 'Give the Dev badge')?.disabled).toBe(true);
  });

  it('find, give, give again, remove, remove again', async () => {
    serve();
    const by = { azamanId: 'AZM-100000005' };
    expect(readFound(await devBadgesApi.find(by))).toMatchObject({ hasDevBadge: false, person: { id: 5, azamanId: by.azamanId } });
    expect((await devBadgesApi.give(by)).given).toBe(true);
    expect((await devBadgesApi.give(by)).given).toBe(false);
    expect(readDevBadges(await devBadgesApi.list())?.devs.map((d) => d.person.id)).toContain(5);
    expect((await devBadgesApi.remove(5)).removed).toBe(true);
    expect((await devBadgesApi.remove(5)).removed).toBe(false);
  });

  it('someone who has not joined is refused in plain words, and that is not an older server', async () => {
    serve();
    const error = await devBadgesApi.find({ email: 'nobody@example.test' }).catch((/** @type {any} */ e) => e);
    expect(error.message).toBe('Nobody on Azaman uses this email. The person must join Azaman first.');
    serve('noroutes=dev-badges');
    expect(notOnThisServer(await devBadgesApi.list().catch((/** @type {any} */ e) => e))).toBe(true);
  });
});

describe('reading', () => {
  it('takes an email, or an Azaman ID with or without AZM-', () => {
    expect(lookupFrom(' ama@example.test ')).toEqual({ email: 'ama@example.test' });
    for (const typed of ['AZM-123456789', 'azm123456789', '123456789']) expect(lookupFrom(typed)).toEqual({ azamanId: 'AZM-123456789' });
    for (const typed of ['', 'ama', 'AZM-12', 'ama@', '1234567890']) expect(lookupFrom(typed)).toBeNull();
  });
  it('an unknown shape is a failure to read; an unknown badge shows as none', () => {
    expect(readDevBadges({ devs: [] })).toBeNull();
    expect(readDevBadges({ devs: [{ user: {} }], admins: [] })).toBeNull();
    expect(readFound({ person: { id: 1 } })).toBeNull();
    const read = readDevBadges({ devs: [{ user: { id: 3, username: 'esi' }, givenBy: null, givenAt: 'x', teamBadge: 'OWNER' }], admins: [] });
    expect(read?.devs[0]).toMatchObject({ shows: null, givenBy: null, givenAt: null, person: { name: 'esi', azamanId: null } });
  });
});
