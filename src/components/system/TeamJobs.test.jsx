// Administrators and their jobs, against the stand-in that has the backend's
// shapes (e2e/standin/system.js), drawn on the server as in AzamanTeam.test.jsx.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { systemStandIn } from '../../../e2e/standin/system.js';

const h = vi.hoisted(() => ({ request: /** @type {any} */ (null) }));
vi.mock('@/components/forge', async (importOriginal) => {
  const Pass = (/** @type {any} */ { children }) => children ?? null;
  return { .../** @type {any} */ (await importOriginal()), Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass };
});
vi.mock('@/lib/api', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), apiRequest: (/** @type {string} */ path, /** @type {any} */ options) => h.request(path, options),
}));

const { AuthContext } = await import('@/lib/AuthContext');
const { default: TeamJobs, JobChange, JobPicker } = await import('./TeamJobs');
const { factorOf, stepAfter } = await import('./SecondStep');
const { JOBS_KEY, JOB_LIST_KEY, jobsApi, readAdmins, readJobs, refusedList } = await import('@/lib/azamanJobs');

const sent = /** @type {any[]} */ ([]);
function serve(query = '') {
  const { routes } = systemStandIn(new URLSearchParams(query), { isAdmin: true, permissions: ['*'], userId: 1 });
  sent.length = 0;
  h.request = async (/** @type {string} */ path, /** @type {any} */ options = {}) => {
    sent.push({ path, ...options });
    const verb = options.method || 'GET';
    const route = routes.find((r) => r.verb === verb && r.pattern.test(path));
    const res = /** @type {any} */ (route?.answer)(route?.pattern.exec(path), options.body && JSON.parse(options.body), path);
    if (res.status >= 400) throw Object.assign(new Error(res.body.message), { statusCode: res.status, code: res.body.code, teamHasLeader: res.body.teamHasLeader });
    return res.body;
  };
}
async function page(query = '') {
  serve(query);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  await qc.prefetchQuery({ queryKey: JOB_LIST_KEY, queryFn: async () => readJobs(await jobsApi.jobs()) ?? false });
  await qc.prefetchQuery({ queryKey: JOBS_KEY, queryFn: async () => readAdmins(await jobsApi.list()) });
  return draw(<TeamJobs />, qc);
}
const draw = (/** @type {any} */ what, qc = new QueryClient()) => renderToStaticMarkup(
  <QueryClientProvider client={qc}><AuthContext.Provider value={/** @type {any} */ ({ user: { id: 1, role: 'ADMIN' } })}>{what}</AuthContext.Provider></QueryClientProvider>,
);
const refusal = (/** @type {Promise<any>} */ p) => p.then(() => null, (e) => e);

describe('the list of administrators', () => {
  beforeEach(() => serve());
  it('names each job, says who has none, and offers nothing on your own row', async () => {
    const html = await page();
    expect(html).toContain('Support');
    expect(html).toContain('No job chosen, so nothing is held back');
    expect(html.match(/>Change</g)).toHaveLength(2);
    expect(html).toContain('>You<');
  });
  it('before there is a leader it says so, and never shows an empty list', async () => {
    const html = await page('team=noleader');
    expect(html).toContain('Nobody leads the team yet');
    expect(html).not.toContain('Add an administrator');
  });
  it('is not drawn on a server without it', async () => {
    expect(await page('noroutes=jobs')).toBe('');
  });
});

describe('a change', () => {
  const jobs = [{ role: 'SUPPORT_ADMIN', job: 'Support', can: ['Answer people'], cannot: ['Change fees'] }, { role: 'DEVELOPER_ADMIN', job: 'Developer', can: ['See errors'], cannot: [] }];
  it('the chosen job alone opens, with what it allows and what it does not', () => {
    const html = draw(<JobPicker jobs={jobs} role="SUPPORT_ADMIN" now="SUPPORT_ADMIN" onPick={() => {}} />);
    expect(html).toContain('Answer people');
    expect(html).toContain('Not: ');
    expect(html).not.toContain('See errors');
  });
  it('asks for the person first, and for nothing else before that', () => {
    const html = draw(<JobChange kind="add" jobs={jobs} onClose={() => {}} />);
    expect(html).toContain('Email or Azaman ID');
    expect(html).not.toContain('Kept in the audit log');
  });
  it('asks for a password straight away when there is no two-step sign-in', () => {
    const admin = { person: { id: 2, azamanId: null, name: 'Ama', username: 'ama', picture: null, joinedAt: null }, role: 'SUPPORT_ADMIN', everything: false, givenBy: null, givenAt: null, twoStep: true, stopped: false };
    expect(draw(<JobChange kind="remove" admin={admin} jobs={jobs} twoStep={false} onClose={() => {}} />)).toContain('Your password');
  });
  it('carries the second step once, and says it is one so it is never sent again by itself', async () => {
    serve();
    await jobsApi.add(5, 'DEVELOPER_ADMIN', 'Joins the servers team', { password: 'right' });
    expect(sent[0]).toMatchObject({ method: 'POST', factorBearing: true });
    expect(JSON.parse(sent[0].body)).toEqual({ userId: 5, role: 'DEVELOPER_ADMIN', reason: 'Joins the servers team', password: 'right' });
    expect((await refusal(jobsApi.add(5, 'DEVELOPER_ADMIN', 'Joins again', { password: 'right' })))?.code).toBe('ALREADY_ADMIN');
    await jobsApi.remove(5, 'Left the company', { password: 'right' });
    expect(readAdmins(await jobsApi.list())?.some((a) => a.person.id === 5)).toBe(false);
  });
  it('a code has six digits; a refusal clears it and asks for the kind the server wants', () => {
    expect(factorOf({ mode: 'totp', text: '123 456' })).toEqual({ totpToken: '123456' });
    expect(factorOf({ mode: 'totp', text: '12345' })).toBeNull();
    expect(factorOf({ mode: 'password', text: '' })).toBeNull();
    expect(stepAfter({ mode: 'totp', text: '123456' }, { code: 'PASSWORD_REQUIRED' })).toEqual({ mode: 'password', text: '' });
    expect(stepAfter({ mode: 'password', text: 'x' }, new Error('Invalid password.'))).toEqual({ mode: 'password', text: '' });
  });
});

describe('reading', () => {
  it('a shape it does not know is a failure to read, an old server has no jobs', () => {
    expect(readAdmins({ admins: [{}] })).toBeNull();
    expect(readAdmins({})).toBeNull();
    expect(readJobs({ roles: { SUPPORT_ADMIN: { name: 'Support Admin', permissions: [] } } })).toBeNull();
    expect(refusedList({ statusCode: 500 })).toBeNull();
    expect(refusedList({ statusCode: 403 })).toEqual({ hasLeader: null });
  });
});
