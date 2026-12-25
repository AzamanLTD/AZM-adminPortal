// Special Azaman numbers on the stand-in that has the backend's shapes
// (e2e/standin/system.js), drawn the way AzamanTeam.test.jsx draws the team.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { systemStandIn } from '../../../e2e/standin/system.js';

const h = vi.hoisted(() => ({ request: /** @type {any} */ (null) }));
vi.mock('@/lib/api', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), apiRequest: (/** @type {string} */ path, /** @type {any} */ options) => h.request(path, options),
}));

const { AuthContext } = await import('@/lib/AuthContext');
const { default: SpecialNumbers } = await import('./SpecialNumbers');
const { NUMBERS_KEY, numberFrom, readNumberGiven, readNumbers, teamApi } = await import('@/lib/azamanTeam');

const SUPER = { role: 'ADMIN', rights: 'known', permissions: ['*'] };
const SUPPORT = { role: 'ADMIN', rights: 'known', permissions: ['users.view', 'staff.view'] };

function serve(query = '', user = SUPER) {
  const { routes } = systemStandIn(new URLSearchParams(query), { isAdmin: true, permissions: user.permissions, userId: 1 });
  h.request = async (/** @type {string} */ path, /** @type {any} */ { method = 'GET', body } = {}) => {
    const route = routes.find((r) => r.verb === method && r.pattern.test(path));
    const res = /** @type {any} */ (route?.answer)(route?.pattern.exec(path), body && JSON.parse(body), path);
    if (res.status >= 400) throw Object.assign(new Error(res.body.message), { statusCode: res.status, code: res.body.code, requiredPermissions: res.body.requiredPermissions });
    return res.body;
  };
}

/** @param {() => Promise<unknown>} [ask] */
async function page(query = '', user = SUPER, ask = () => teamApi.numbers()) {
  serve(query, user);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  await qc.prefetchQuery({ queryKey: NUMBERS_KEY, queryFn: async () => readNumbers(await ask()) });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={/** @type {any} */ ({ user })}><SpecialNumbers /></AuthContext.Provider>
    </QueryClientProvider>,
  ).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

const refusal = (/** @type {Promise<unknown>} */ p) => p.then(() => null, (e) => e);

describe('the section', () => {
  it('is not drawn on a server without the route', async () => {
    expect(await page('noroutes=team')).toBe('');
  });

  it('lists who has one and the lowest free number', async () => {
    const text = await page();
    expect(text).toContain('Special numbers');
    expect(text).toContain('AZM-000000001');
    expect(text).toContain('The lowest free number is AZM-000000002.');
    expect(text).toContain('Give a number');
  });

  it('a refusal names the right it needs and offers nothing', async () => {
    const text = await page('', SUPPORT);
    expect(text).toContain('needs users.role_change');
    expect(text).not.toContain('Give a number');
  });

  it('a failed load is a failure, never an empty list', async () => {
    const text = await page('', SUPER, async () => { throw Object.assign(new Error('Internal error'), { statusCode: 500 }); });
    expect(text).toContain('The numbers could not be loaded.');
    expect(text).not.toContain('Nobody has one yet');
  });
});

describe('giving one, as the server answers', () => {
  beforeEach(() => serve());
  const by = { azamanId: 'AZM-100000005' };

  it('changes the number, and the list and the next free one follow', async () => {
    const sent = readNumberGiven(await teamApi.giveNumber(by, 'AZM-000000002'));
    expect(sent).toMatchObject({ given: true, person: { id: 5, azamanId: 'AZM-000000002' } });
    const list = readNumbers(await teamApi.numbers());
    expect(list?.people.map((p) => p.azamanId)).toEqual(['AZM-000000001', 'AZM-000000002']);
    expect(list?.next).toBe('AZM-000000004');
    expect(readNumberGiven(await teamApi.giveNumber({ azamanId: 'AZM-000000002' }, 'AZM-000000002'))?.given).toBe(false);
  });

  it('refuses an ordinary number, one that is taken and one somebody had before', async () => {
    expect((await refusal(teamApi.giveNumber(by, 'AZM-000010001')))?.code).toBe('NOT_A_SPECIAL_NUMBER');
    await teamApi.giveNumber({ azamanId: 'AZM-100000006' }, 'AZM-000000009');
    expect((await refusal(teamApi.giveNumber(by, 'AZM-000000009')))?.statusCode).toBe(409);
    expect((await refusal(teamApi.giveNumber(by, 'AZM-000000003')))?.message).toBe('Somebody had this number before. Choose another.');
  });
});

describe('reading', () => {
  it('takes a number however it is written', () => {
    for (const typed of ['7', ' 0007 ', '000000007', 'AZM-000000007', 'azm7']) expect(numberFrom(typed)).toBe('AZM-000000007');
    expect(numberFrom('1,234')).toBe('AZM-000001234');
    for (const typed of ['', 'seven', '1234567890', 'AZM-', '7.5']) expect(numberFrom(typed)).toBeNull();
  });
  it('an unknown shape is a failure to read; no free number is not a number', () => {
    expect(readNumbers({ people: [{}] })).toBeNull();
    expect(readNumbers({ next: 'AZM-000000002' })).toBeNull();
    expect(readNumbers({ people: [], next: null })).toEqual({ people: [], next: null });
    expect(readNumberGiven({ person: { id: 5, azamanId: 'AZM-000000002' } })).toBeNull();
    expect(readNumberGiven({ person: { id: 5 }, given: true })).toBeNull();
  });
});
