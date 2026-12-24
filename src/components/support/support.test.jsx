// The support pages, drawn on the server from the stand-in that has the
// backend's shapes (e2e/standin/support.js). Forge Buttons are recorded with
// their handlers and dialogs are drawn open, as in AzamanTeam.test.jsx.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { supportStandIn } from '../../../e2e/standin/support.js';

const h = vi.hoisted(() => ({ buttons: /** @type {any[]} */ ([]), request: /** @type {any} */ (null), asked: /** @type {string[]} */ ([]) }));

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
vi.mock('@/lib/theme', () => ({ useTheme: () => ({ theme: 'light', toggle: () => {}, comfort: {}, setComfort: () => {} }) }));

const { AuthContext } = await import('@/lib/AuthContext');
const { default: Support } = await import('@/pages/Support');
const { default: SupportPeople } = await import('@/pages/SupportPeople');
const { default: SupportShell } = await import('./SupportShell');
const { default: HandOver } = await import('./HandOver');
const { DESK_KEY, PEOPLE_KEY, SUPPORT_KEY, readDesk, readList, readPeople, readThread, supportApi } = await import('@/lib/support');
const { threadKey } = await import('@/lib/support.hooks');
const { clearDrafts, draftOf, typeDraft } = await import('@/lib/supportDrafts');

const SUPER = { id: 1, role: 'ADMIN', access: 'admin', rights: 'known', permissions: ['*'] };
const HELPER = { id: 1, role: 'USER', access: 'support', username: 'ama.owusu', rights: 'known', permissions: ['support.desk'] };

/** The stand-in behind the portal's own request function. @param {string} query @param {any} user @param {any} who */
function serve(query, user, who) {
  const { routes } = supportStandIn(new URLSearchParams(query), { permissions: user.permissions, userId: user.id, ...who });
  h.asked = [];
  h.request = async (/** @type {string} */ path, /** @type {any} */ { method = 'GET', body } = {}) => {
    h.asked.push(`${method} ${path}`);
    const on = (/** @type {any} */ r) => (r.full ? path : path.split('?')[0]);
    const route = routes.find((r) => r.verb === method && r.pattern.test(on(r)));
    const res = route ? /** @type {any} */ (route.answer)(route.pattern.exec(on(route)), body && JSON.parse(body), path) : { status: 404, body: { message: 'Not found' } };
    if (res.status >= 400) throw Object.assign(new Error(res.body.message), { statusCode: res.status, code: res.body.code });
    return res.body;
  };
}

/** Ask the server what the page asks, then draw it. */
async function draw(/** @type {string} */ address, { query = '', user = SUPER, who = {}, shell = false } = {}) {
  serve(query, user, who);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  const url = new URL(address, 'http://x');
  const read = async (/** @type {Promise<any>} */ answer, /** @type {(v: unknown) => any} */ reader) => { const v = reader(await answer); if (!v) throw new Error('unreadable'); return v; };
  const pages = (/** @type {any} */ queryKey, /** @type {() => Promise<any>} */ queryFn) => qc.prefetchInfiniteQuery({ queryKey, initialPageParam: '', queryFn, getNextPageParam: () => undefined });
  const view = url.searchParams.get('view') || 'mine';
  const q = url.searchParams.get('q') || '';
  const id = /^\/support\/(?!people)(.+)$/.exec(url.pathname)?.[1];
  const refill = () => Promise.all([
    qc.prefetchQuery({ queryKey: DESK_KEY, queryFn: () => read(supportApi.me(), readDesk) }),
    qc.prefetchQuery({ queryKey: PEOPLE_KEY, queryFn: () => read(supportApi.people(), readPeople) }),
    pages([...SUPPORT_KEY, 'list', view, q], () => read(supportApi.list({ view, q }), readList)),
    id && pages(threadKey(id), () => read(supportApi.read(id), readThread)),
  ]);
  const html = (/** @type {any} */ more) => {
    h.buttons = [];
    const routes = <Routes><Route path="/support/people" element={<SupportPeople />} /><Route path="/support/:id?" element={<Support />} /></Routes>;
    return renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={/** @type {any} */ ({ user })}>
          <MemoryRouter initialEntries={[address]}>{more || (shell ? <SupportShell user={user} onLogout={() => {}}>{routes}</SupportShell> : routes)}</MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    ).replace(/<!-- -->/g, '');
  };
  await refill();
  const words = (/** @type {string} */ s) => s.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
  const markup = html(null);
  return { qc, markup, text: words(markup), draw: (/** @type {any} */ more) => words(html(more)) };
}
const button = (/** @type {string} */ label) => h.buttons.find((b) => b.label === label);

describe('the desk', () => {
  beforeEach(clearDrafts);

  it('says on or off in Ghana time, and what is mine', async () => {
    const { text, markup } = await draw('/support');
    expect(text).toContain('You are on');
    expect(text).toContain('On shift until');
    expect(text).toContain('My conversations, 1 to answer');
    expect(text).toContain('Waiting for someone, 1');
    expect(text).toContain('S-1001 · Problem · An order');
    expect(text).not.toContain('S-1002');
    expect(markup).toContain('href="/support/c1"');
    expect(button('Go off').disabled).toBe(false);
  });

  it('shows no switch to an admin without the support right', async () => {
    const { text } = await draw('/support', { who: { agent: false } });
    expect(text).not.toContain('You are o');
    expect(button('Go on')).toBeUndefined();
  });

  it('keeps the view and the search in the address', async () => {
    const { text, markup } = await draw('/support?view=waiting&q=akosua');
    expect(text).toContain('S-1002');
    expect(text).toContain('with nobody');
    expect(markup).toContain('href="/support/c2?view=waiting&amp;q=akosua"');
    expect((await draw('/support?view=all&q=zzz')).text).toContain('Nothing found');
  });

  it('says an older server, a refusal and a failure as what they are', async () => {
    expect((await draw('/support', { query: 'noroutes=support' })).text).toContain('Support is not on this server yet');
    expect((await draw('/support', { user: { ...SUPER, permissions: ['users.view'] }, who: { agent: false } })).text).toContain('This is not open to you');
    const failed = await draw('/support/nope');
    expect(failed.text).toContain('This conversation is not here');
  });
});

describe('a conversation', () => {
  beforeEach(clearDrafts);

  it('shows the person, what they linked, what was said and what was seen', async () => {
    const { text } = await draw('/support/c1');
    for (const words of ['Yaw Darko', 'AZM-100000007', 'ORD-4471', 'Auntie Muni', 'Out for delivery', 'GHS 85.00', 'Still nothing.', '· Seen', 'note for staff', 'The rider is not answering.']) expect(text).toContain(words);
    expect(text).toContain('Answer to Yaw Darko');
    expect(button('Mark solved').disabled).toBe(false);
    expect(button('Send').disabled).toBe(true);
  });

  it('never opens a picture with an unsafe address', async () => {
    const { markup, text } = await draw('/support/c2');
    expect(markup).not.toContain('javascript:');
    expect(text).toContain('cannot be opened safely');
  });

  it('held by someone else: a note or taking it over, no answer', async () => {
    const { text } = await draw('/support/c3');
    expect(text).toContain('With Kofi Boateng');
    expect(text).not.toContain('Answer to');
    expect(button('Take it over')).toBeTruthy();
    expect(button('Mark solved')).toBeUndefined();
    expect(button('Save the note')).toBeTruthy();
  });

  it('keeps what was typed, and trying again never answers twice', async () => {
    typeDraft('c1:answer', 'It is on the way.');
    const page = await draw('/support/c1');
    expect(page.text).toContain('It is on the way.');
    expect(button('Send').disabled).toBe(false);
    const sent = draftOf('c1:answer');
    const body = /** @type {any} */ ({ text: sent.text, sendOnceId: sent.sendOnceId, status: 'WAITING' });
    expect((await supportApi.answer('c1', body)).created).toBe(true);
    expect((await supportApi.answer('c1', body)).created).toBe(false);
  });

  it('offers a hand-over to others only, and says who is off', async () => {
    const page = await draw('/support/c1');
    const conversation = readThread(await supportApi.read('c1')).conversation;
    const text = page.draw(<HandOver conversation={conversation} onClose={() => {}} />);
    expect(text).toContain('Kofi Boateng, off');
    expect(text).not.toContain('Ama Owusu');
    expect(button('Hand over').disabled).toBe(true);
  });
});

describe('support people', () => {
  it('shows shifts and says plainly when nobody is on', async () => {
    const { text } = await draw('/support/people');
    expect(text).toContain('Sunday Nobody all day');
    expect(text).toContain('Monday 08:00 to 17:00 · Ama Owusu Nobody 00:00 to 08:00, 17:00 to 24:00');
    expect(text).toContain('Saturday 00:00 to 06:00 · Kofi Boateng');
    expect(h.buttons.map((b) => b.name)).toContain('Remove the shift Fri 22:00 to Sat 06:00 from Kofi Boateng');
    expect((await draw('/support/people', { query: 'gaps=none' })).text).toContain('Monday 00:00 to 06:00 · Kofi Boateng 06:00 to 22:00 · Ama Owusu 22:00 to 24:00 · Kofi Boateng Covered all day');
  });

  it('is read only without the right to change roles', async () => {
    const { text } = await draw('/support/people', { user: { ...SUPER, permissions: ['support.desk'] } });
    expect(text).toContain('does not hold users.role_change');
    expect(button('Add a support person').disabled).toBe(true);
    expect(button('Remove')).toBeUndefined();
  });
});

describe('someone with the support right who is not an admin', () => {
  it('sees the support desk only, and nothing asks an admin route', async () => {
    const { text, markup } = await draw('/support', { user: HELPER, shell: true });
    expect(text).toContain('Azaman Support');
    expect(text).toContain('S-1001');
    const links = [...markup.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(links.every((to) => to === '#az-content' || to.startsWith('/support'))).toBe(true);
    expect(markup).not.toContain('aria-label="Search"');
    expect(h.asked.length).toBeGreaterThan(0);
    expect(h.asked.every((r) => r.includes(' /api/support-desk/'))).toBe(true);
  });

  it('reads the timetable without any admin control', async () => {
    const { text } = await draw('/support/people', { user: HELPER, shell: true });
    expect(text).toContain('The week');
    expect(h.buttons).toEqual([]);
  });
});
