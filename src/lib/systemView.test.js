// The System page's readers, its one line, and what it falls back to on a
// server that does not have its routes yet.
import { describe, expect, it, vi } from 'vitest';
import { attentionBody, overviewBody } from '../../e2e/standin/control.js';
import { fromOlderServer, OLDER_SERVER, readAttention, readSystemOverview } from './readers/systemView';
import { fetchAttention, fetchOverview } from './readers/systemView.hooks';
import { DOMAINS } from './nav';
import { QUEUE_PAGE, bytes, everyWords, jobWords, percent, queueLines, systemNodes, systemProblems, verdict } from './systemView';

const overview = (change) => { const body = overviewBody({ calm: true }); change?.(body.data); return readSystemOverview(body); };
const queues = (change) => { const body = attentionBody({ calm: true }); change?.(body.data.items); return queueLines(readAttention(body)); };
const say = (more = {}) => {
  const o = 'overview' in more ? more.overview : overview();
  return verdict({ loading: false, reach: null, overview: o, overviewRefused: false, problems: systemProblems(o), queues: queues(), ...more });
};
const refusal = (statusCode) => Object.assign(new Error('no'), { statusCode });

describe('reading the overview', () => {
  it('an unknown figure is null with the server’s reason, never 0', () => {
    const o = overview((d) => {
      d.requests = { value: null, reason: 'Request timing is switched off on this server.' };
      d.activity.value.items[0] = { key: 'orders', label: 'Orders', today: null, reason: 'Took too long.' };
      d.server.memory.limitBytes = null;
    });
    expect(o.requests).toEqual({ value: null, reason: 'Request timing is switched off on this server.' });
    expect(o.activity.value.items[0]).toMatchObject({ today: null, reason: 'Took too long.' });
    expect(o.server.memory.limitBytes).toBe(null);
  });
  it('a figure sent as text or below zero is unknown', () => {
    const o = overview((d) => { d.database.pingMillis = '12'; d.connected.value.admins = -1; });
    expect(o.database.pingMillis).toBe(null);
    expect(o.connected.value.admins).toBe(null);
  });
  it('an answer of another shape is not an overview', () => {
    [null, {}, { success: true }, { success: true, data: { server: {} } }, { success: false, data: overviewBody().data }].forEach((b) => expect(readSystemOverview(b)).toBe(null));
    expect(readAttention({ success: true, data: {} })).toBe(null);
  });
});

describe('the one line', () => {
  it('says everything is working only when every part and queue was read', () => {
    expect(say()).toMatchObject({ kind: 'ok', text: 'Everything is working' });
    expect(say({ overview: overview((d) => { d.jobs = { value: null, reason: 'x' }; }) })).toMatchObject({ kind: 'partial', detail: 'Could not check: background jobs.' });
    expect(say({ queues: queues((q) => { q[0].count = null; q[0].reason = 'x'; }) }).kind).toBe('partial');
    expect(say({ queues: null }).kind).toBe('partial');
    expect(say({ late: ['the system just now'] })).toMatchObject({ kind: 'partial', detail: 'Could not check: the system just now.' });
  });
  it('counts one queue as one thing, however many wait in it', () => {
    expect(say({ queues: queues((q) => { q[0].count = 14; }) }).text).toBe('1 thing needs you');
    expect(say({ queues: queues((q) => { q[0].count = 14; q[2].count = 1; }) }).text).toBe('2 things need you');
  });
  it('names what the role cannot see, and does not claim the whole', () => {
    const line = say({ queues: queues((q) => { Object.assign(q[0], { allowed: false, count: null }); }) });
    expect(line).toMatchObject({ kind: 'ok', text: 'Everything you can see is working', detail: '1 part your admin role cannot see.' });
  });
  it('a queue the server does not have yet is not a failure', () => {
    expect(say({ queues: queues((q) => { Object.assign(q[5], { available: false, count: null }); }) }).text).toBe('Everything is working');
  });
  it('timing that is switched off is not a failure', () => {
    expect(say({ overview: overview((d) => { d.requests = { value: null, reason: 'off' }; }) }).text).toBe('Everything is working');
  });
  it('tells a server that is down from a database that is', () => {
    expect(say({ overview: null, reach: { answered: false, database: null } }).text).toBe('The server is not answering');
    expect(say({ overview: null, reach: { answered: true, database: false } }).text).toBe('The server answers, but its database does not');
    expect(say({ overview: null, reach: { answered: true, database: true } }).kind).toBe('partial');
  });
});

describe('what the system needs a person for', () => {
  const found = (change) => systemProblems(overview(change)).map((p) => p.key);
  it('nothing, when all is well', () => expect(found()).toEqual([]));
  it('each kind of trouble, what is broken first', () => {
    expect(found((d) => { d.cache.state = 'disconnected'; d.database.reachable = false; })).toEqual(['database', 'cache']);
    expect(found((d) => { d.database.details.value.connections = 105; })).toEqual(['connections']);
    expect(found((d) => { d.server.memory.rssBytes = d.server.memory.limitBytes * 0.95; })).toEqual(['memory']);
    expect(found((d) => { d.jobs.value.scheduling = false; d.jobs.value.jobs[0].state = 'late'; })).toEqual(['jobs-off']);
    expect(found((d) => { d.queue.value.failedLastDay = 2; })).toEqual(['webhooks']);
  });
  it('Redis that was never set up is a choice, not a fault', () => expect(found((d) => { d.cache.state = 'not_configured'; })).toEqual([]));
  it('missing business message delivery counts prevent an all-clear', () => {
    for (const value of [null, { waiting: 0, failedLastDay: null }]) {
      const data = overview((d) => { d.queue.value = value; });
      expect(say({ overview: data })).toMatchObject({ kind: 'partial', detail: 'Could not check: business message delivery.' });
    }
  });
  it('unavailable payout health prevents an all-clear', () => {
    const data = overview((d) => { d.providers.value.items[1].state = 'unknown'; });
    expect(systemProblems(data).map((p) => p.label)).toContain('Money out: health unavailable');
  });
  it('one line for all the services not set up, and one for each that fails', () => {
    const list = systemProblems(overview((d) => { const p = d.providers.value.items; p[1].state = 'failing'; p[1].lastError = 'Refused.'; p[2].state = 'not_set_up'; p[3].state = 'not_set_up'; }));
    expect(list.map((p) => p.label)).toEqual(['Money out: the last try failed', 'Not set up: SMS and Email']);
    expect(list[0].detail).toBe('Refused.');
  });
});

describe('where each queue is handled', () => {
  it('is a page of the portal, for every queue the server sends', () => {
    const pages = DOMAINS.flatMap((d) => d.groups.flatMap((g) => g.items.map((i) => i.to)));
    readAttention(attentionBody()).forEach((q) => expect(pages, q.key).toContain(QUEUE_PAGE[q.key]?.split('?')[0]));
  });
});

describe('the strip', () => {
  it('a part that was not read is not known, never fine', () => {
    const states = (o, more) => Object.fromEntries(systemNodes({ loading: false, overview: o, problems: systemProblems(o), queues: null, ...more }).map((n) => [n.key, n.state]));
    expect(states(null)).toEqual({ server: 'unknown', database: 'unknown', jobs: 'unknown', services: 'unknown', queues: 'unknown' });
    expect(states(null, { down: true }).server).toBe('bad');
    expect(states(readSystemOverview(overviewBody()))).toMatchObject({ server: 'warn', database: 'ok', jobs: 'bad', services: 'bad' });
  });
});

describe('words', () => {
  it('sizes, shares and times', () => {
    expect([bytes(null), bytes(500), bytes(73 * 1048576), bytes(1.5 * 1073741824)]).toEqual([null, '1 KB', '73 MB', '1.5 GB']);
    expect([percent(null), percent(0), percent(0.0004), percent(0.0123)]).toEqual([null, '0%', '<0.1%', '1.2%']);
    expect([everyWords(null), everyWords(30_000), everyWords(60_000), everyWords(1_800_000), everyWords(86_400_000)]).toEqual([null, 'every 30 s', 'every minute', 'every 30 minutes', 'every day']);
    expect([jobWords('payout-batch'), jobWords('some-new-job')]).toEqual(['Send payouts in batches', 'Some new job']);
  });
});

describe('a server without the System routes', () => {
  const health = { success: true, data: { engine: { status: 'ONLINE', uptime: '3d 4h', memoryUsage: '180.2 MB', nodeVersion: 'v20' }, pools: {}, oracle: {}, timestamp: new Date().toISOString() } };
  const api = (more = {}) => ({
    admin: { systemOverview: vi.fn().mockRejectedValue(refusal(404)), systemHealth: vi.fn().mockResolvedValue(health), serviceOperations: vi.fn(), ...more },
    paymentHealth: { get: vi.fn().mockResolvedValue({ success: true, data: { moolre: { healthy: false, lastSuccessAt: '2026-12-01T00:00:00Z', lastFailureAt: '2026-12-02T00:00:00Z' } } }) },
  });
  it('is read through the routes it has, and the rest says why it is missing', async () => {
    const a = api();
    const o = await fetchOverview(a);
    expect(o).toMatchObject({ older: true, server: { uptimeWords: '3d 4h', commit: null }, jobs: { value: null, reason: OLDER_SERVER }, activity: { value: null, reason: OLDER_SERVER } });
    expect(o.providers.value.items[0].state).toBe('failing');
    expect(a.admin.serviceOperations).not.toHaveBeenCalled();
  });
  it('any other failure is a failure, and the older routes are not asked', async () => {
    const a = api({ systemOverview: vi.fn().mockRejectedValue(refusal(403)) });
    await expect(fetchOverview(a)).rejects.toMatchObject({ statusCode: 403 });
    expect(a.admin.systemHealth).not.toHaveBeenCalled();
  });
  it('its queues are counted one by one; a refused one is named and a failed one is unknown', async () => {
    const total = (n) => vi.fn().mockResolvedValue({ success: true, pagination: { total: n } });
    const items = await fetchAttention({
      admin: { systemAttention: vi.fn().mockRejectedValue(refusal(404)) },
      opsReads: { pendingWithdrawals: total(3), needsReview: vi.fn().mockRejectedValue(refusal(403)), disputes: total(0), escrowDisputes: total(2), pendingKyc: vi.fn().mockRejectedValue(refusal(500)), businessKyb: vi.fn().mockRejectedValue(refusal(500)) },
      reconciliation: { summary: vi.fn().mockResolvedValue({ success: true, summary: { openExceptions: 1, stuckPendingDeposits: 4, oldestOpenCaseAt: null } }) },
    });
    const by = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(by.withdrawals.count).toBe(3);
    expect(by.escrowDisputes.count).toBe(6);
    expect(by.payoutReview).toMatchObject({ allowed: false, count: null });
    expect(by.identity).toMatchObject({ allowed: true, count: null, reason: 'This queue could not be counted.' });
    expect(by.reconciliation).toMatchObject({ count: 1, stuckDeposits: 4 });
  });
});

it('an unrelated success cannot recover a payout service on an older server', () => {
  const status = (first) => fromOlderServer({
    health: { data: { engine: {} } },
    payouts: { data: { first, second: { healthy: true, lastSuccessAt: '2026-12-02T00:00:00Z' } } },
  }).providers.value.items[0];
  expect(status({ healthy: false })).toMatchObject({ state: 'failing', lastSuccessAt: null });
  const failed = { healthy: true, lastFailureAt: '2026-12-01T00:00:00Z' };
  expect(status(failed).state).toBe('failing');
  expect(status({ ...failed, lastSuccessAt: '2026-12-01T00:30:00+01:00' }).state).toBe('failing');
  expect(status({ ...failed, lastSuccessAt: '2026-12-03T00:00:00Z' }).state).toBe('working');
});

it('malformed legacy payout evidence cannot support a working status', () => {
  const result = fromOlderServer({
    health: { data: { engine: {} } },
    payouts: { data: { first: { healthy: true, lastFailureAt: 'unknown' } } },
  });
  expect(result.providers.value).toBeNull();
});
