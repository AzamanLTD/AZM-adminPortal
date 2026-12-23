// The live operations panel: shown only when the server offers it, polled only
// while in view, and never calm when the figures are old, missing or unknown.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider, QueryObserver, environmentManager, focusManager } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ serviceOperations: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, admin: { ...real.admin, serviceOperations: h.serviceOperations } };
});

const { LiveOperations, LiveOperationsPanel, STALE_MS, duration, total } = await import('./LiveOperations');
const { OPERATIONS_POLL_MS, serviceOperationsQuery } = await import('@/lib/readers/ops.hooks');
const { readHealth, readServiceOperations } = await import('@/lib/readers/ops');

const NOW = Date.parse('2026-01-05T12:00:30Z');
const EAT = { requests: 12, clientErrors: 1, serverErrors: 0, p95Millis: 250 };
const RUNTIME = { uptimeSeconds: 123, rssBytes: 209715200, heapUsedBytes: 104857600, cpuPercent: 0.2, eventLoopP95Millis: 1.2 };
const HISTORY = [
  { at: '2026-01-05T11:57:00Z', requests: 10, serverErrors: 0 },
  { at: '2026-01-05T11:58:00Z', requests: 20, serverErrors: 1 },
  { at: '2026-01-05T12:00:00Z', requests: 5, serverErrors: 0 },
];
const body = (over = {}) => ({ success: true, data: {
  generatedAt: '2026-01-05T12:00:30.000Z', windowSeconds: 300, areas: { eat: EAT }, runtime: RUNTIME, history: HISTORY, alerts: [], ...over,
} });
const parsed = (over = {}) => ({ ...readServiceOperations(body(over)), seenAt: NOW });
const panel = (over = {}, props = {}) => renderToStaticMarkup(
  <LiveOperationsPanel read={/** @type {any} */ ({ value: undefined, failed: false, error: null, fetching: false, offline: false, refetch: () => {}, ...over })} {...props} />,
);
const status = (html) => html.match(/<span role="status"[^>]*>(.*?)<\/span>/)[1];

beforeEach(() => { vi.useFakeTimers({ now: NOW }); });
afterEach(() => { vi.useRealTimers(); h.serviceOperations.mockReset(); focusManager.setFocused(undefined); });

describe('whether the panel is shown', () => {
  const health = (extra) => readHealth({ data: { engine: {}, pools: {}, ...extra } });
  const section = (read) => renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><LiveOperations health={read} /></QueryClientProvider>);
  it('only when the health answer says exactly true', () => {
    expect(section({ value: health({ operationsAvailable: true }) })).toContain('Live operations');
    for (const extra of [{}, { operationsAvailable: 'true' }, { operationsAvailable: 1 }, { traceSummaryAvailable: true }]) {
      expect(section({ value: health(extra) })).toBe('');
    }
    expect(section({ value: undefined })).toBe('');
  });
  it('stays through a failed health read, but not a refused one', () => {
    const value = health({ operationsAvailable: true });
    expect(section({ value, failed: true, error: { statusCode: 500 } })).toContain('Live operations');
    expect(section({ value, failed: true, error: { statusCode: 403 } })).toBe('');
  });
});

describe('polling', () => {
  // The query client runs no interval on a server, which is what node looks like to it.
  let stop = () => {};
  beforeEach(() => { environmentManager.setIsServer(() => false); focusManager.setFocused(true); });
  afterEach(() => { stop(); environmentManager.setIsServer(() => typeof window === 'undefined'); });
  const watch = () => {
    const client = new QueryClient();
    client.mount();
    const observer = new QueryObserver(client, /** @type {any} */ (serviceOperationsQuery));
    const leave = observer.subscribe(() => {});
    stop = () => { leave(); client.unmount(); };
    return observer;
  };
  it('asks every 20 seconds, holds while the tab is hidden, and asks at once when shown', async () => {
    h.serviceOperations.mockImplementation(async () => body());
    watch();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.serviceOperations).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(h.serviceOperations).toHaveBeenCalledTimes(2);
    focusManager.setFocused(false);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(h.serviceOperations).toHaveBeenCalledTimes(2);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.serviceOperations).toHaveBeenCalledTimes(3);
  });
  it('keeps the last figures through a failure and recovers', async () => {
    h.serviceOperations.mockResolvedValueOnce(body())
      .mockRejectedValueOnce(Object.assign(new Error('x'), { statusCode: 503 }))
      .mockResolvedValue(body({ windowSeconds: 60 }));
    const observer = watch();
    await vi.advanceTimersByTimeAsync(OPERATIONS_POLL_MS + 1000);
    expect(observer.getCurrentResult()).toMatchObject({ isError: true, data: { windowSeconds: 300 } });
    await vi.advanceTimersByTimeAsync(OPERATIONS_POLL_MS);
    expect(observer.getCurrentResult()).toMatchObject({ isError: false, data: { windowSeconds: 60 } });
  });
  it('stops after a refusal', async () => {
    h.serviceOperations.mockRejectedValue(Object.assign(new Error('no'), { statusCode: 403 }));
    watch();
    await vi.advanceTimersByTimeAsync(4 * OPERATIONS_POLL_MS);
    expect(h.serviceOperations).toHaveBeenCalledTimes(1);
  });
  it('does not take the same measurement sent again for a new one', async () => {
    h.serviceOperations.mockImplementation(async () => body());
    const observer = watch();
    await vi.advanceTimersByTimeAsync(2 * OPERATIONS_POLL_MS + 1000);
    expect(h.serviceOperations).toHaveBeenCalledTimes(3);
    expect(observer.getCurrentResult().data).toMatchObject({ seenAt: NOW });
    h.serviceOperations.mockImplementation(async () => body({ generatedAt: '2026-01-05T12:01:30Z' }));
    await vi.advanceTimersByTimeAsync(OPERATIONS_POLL_MS);
    expect(/** @type {any} */ (observer.getCurrentResult().data).seenAt).toBeGreaterThan(NOW + 2 * OPERATIONS_POLL_MS);
  });
});

describe('reading the answer', () => {
  it('reads payments, assistant and other beside the trace areas, and nothing else', () => {
    const v = readServiceOperations(body({ areas: { other: EAT, secret: EAT, assistant: EAT, payments: EAT, eat: { ...EAT, url: 'internal' } } }));
    expect(v.rows.map((r) => r.key)).toEqual(['eat', 'payments', 'assistant', 'other']);
    expect(JSON.stringify(v)).not.toMatch(/internal|secret/);
  });
  it('refuses an answer without its time, window, areas, history or alert list', () => {
    for (const bad of [null, {}, { ...body(), success: false }, body({ generatedAt: 'soon' }), body({ windowSeconds: 0 }),
      body({ areas: [] }), body({ history: null }), body({ alerts: undefined }), body({ areas: { secret: EAT } })]) {
      expect(readServiceOperations(bad)).toBeNull();
    }
  });
  it('leaves runtime figures unknown when null or impossible', () => {
    expect(readServiceOperations(body({ runtime: { cpuPercent: null, rssBytes: -1, uptimeSeconds: '5' } })).runtime)
      .toEqual({ uptimeSeconds: null, rssBytes: null, heapUsedBytes: null, cpuPercent: null, eventLoopP95Millis: null });
    expect(readServiceOperations(body({ runtime: null })).runtime.cpuPercent).toBeNull();
  });
  it('makes a missing minute a gap, not a zero, and bounds the history', () => {
    expect(readServiceOperations(body()).history.map((p) => p.requests)).toEqual([10, 20, null, 5]);
    const far = readServiceOperations(body({ history: [{ at: '1970-01-01T00:00:00Z', requests: 1, serverErrors: 0 }, ...HISTORY] })).history;
    expect(far).toHaveLength(60);
    expect(far[59].requests).toBe(5);
  });
  it('puts errors before latency, once each, and counts what it cannot name', () => {
    const v = readServiceOperations(body({ alerts: [
      { area: 'eat', reason: 'latency' }, { area: 'eat', reason: 'errors' }, { area: 'eat', reason: 'errors' }, { area: 'eat', reason: 'disk' }, null,
    ] }));
    expect(v.alerts.map((a) => a.reason)).toEqual(['errors', 'latency']);
    expect(v.unreadAlerts).toBe(2);
  });
});

describe('what the panel says', () => {
  it('shows the figures and the trend, with a text form of the chart', () => {
    const html = panel({ value: parsed() });
    expect(status(html)).toBe('No operations alerts');
    expect(html).toContain('0.2%');
    expect(html).toContain('200 MB');
    expect(html).toContain('The busiest minute had 20 requests. HTTP 5xx in 1 of 3 reported minutes.');
    expect(html).toContain('not reported');
    expect(html).toContain('Pause updates');
    expect(html.match(/<caption/g)).toHaveLength(2);
  });
  it('gives each alert its evidence and guidance, and announces it', () => {
    const areas = { payments: { ...EAT, serverErrors: 3 }, ride: { ...EAT, p95Millis: 2310 } };
    const value = parsed({ areas, alerts: [{ area: 'ride', reason: 'latency' }, { area: 'payments', reason: 'errors' }, { area: 'fuel', reason: 'errors' }] });
    const html = panel({ value }, { sampleAvailable: true });
    expect(html).toContain('3 of 12 requests answered HTTP 5xx in the last 5 minutes.');
    expect(html).toContain('before anyone retries it');
    expect(html).toContain('P95 time was 2,310 ms over 12 requests in the last 5 minutes.');
    expect(html).toContain('without its error figures');
    expect(html).toContain('Load a sample in Service performance');
    expect(panel({ value })).not.toContain('Load a sample');
    expect(status(html)).toBe('Operations alerts: Payments: server errors; Fuel: server errors; Ride: slow responses');
  });
  it('never calls unnamed alerts no alerts', () => {
    const html = panel({ value: parsed({ alerts: [{ area: 'moon', reason: 'errors' }] }) });
    expect(html).toContain('1 alert this page cannot name');
    expect(html).not.toMatch(/raised no alerts|No operations alerts/);
  });
  it('writes unknown figures as a dash', () => {
    const html = panel({ value: parsed({ runtime: null }) });
    for (const key of ['cpu', 'memory', 'loop', 'uptime']) {
      expect(html.split(`ov-fig-ops-${key}`)[1].split('</div>')[0]).toContain('data-unknown="">—<');
    }
    expect(total(parsed({ areas: { eat: EAT, shop: {} } }).rows, 'serverErrors')).toBeNull();
    expect([null, 5, 123, 7260, 274320].map(duration)).toEqual(['—', '5 s', '2 min', '2 h 1 min', '3 d 4 h']);
  });
  it('does not read an empty window as health', () => {
    const html = panel({ value: parsed({ areas: {}, history: [] }) });
    expect(html).toContain('nothing to raise an alert from');
    expect(html).toContain('Not enough minutes');
  });
  it('marks a failed update and keeps the figures', () => {
    const html = panel({ value: parsed(), failed: true, error: new Error('connect 127.0.0.1') });
    expect(html).toContain('The last update failed');
    expect(html).toContain('live-operations-eat');
    expect(html).not.toContain('127.0.0.1');
  });
  it('withdraws calm from the first missed update, and says so aloud', () => {
    for (const over of [{ failed: true, error: new Error('x') }, { offline: true }]) {
      const calm = panel({ value: parsed(), ...over });
      expect(status(calm)).toBe('Live operations updates are interrupted');
      expect(calm).not.toMatch(/raised no alerts|No operations alerts/);
      expect(calm).toContain('These figures are from');
      const alert = panel({ value: parsed({ alerts: [{ area: 'eat', reason: 'errors' }] }), ...over });
      expect(status(alert)).toBe('Live operations updates are interrupted. Last known operations alerts: Eat: server errors');
      expect(alert).toContain('Eat: server errors');
    }
    const offline = panel({ value: parsed(), offline: true });
    expect(offline).toContain('No connection');
    expect(offline).toContain('This browser is offline');
    expect(offline).not.toContain('The last update failed');
  });
  it('withdraws calm and guidance once the figures are old', () => {
    const old = (over) => ({ ...parsed(over), seenAt: NOW - STALE_MS });
    const calm = panel({ value: old() });
    expect(status(calm)).toBe('Live operations figures are out of date');
    expect(calm).not.toContain('raised no alerts');
    const alert = panel({ value: old({ alerts: [{ area: 'eat', reason: 'errors' }] }) });
    expect(alert).toContain('Eat: server errors');
    expect(alert).not.toContain('Check the server logs');
    expect(panel({ value: old() }, { paused: true })).toContain('Updates are paused');
    expect(panel({ value: { ...parsed(), seenAt: NOW - STALE_MS + 1 } })).not.toContain('out of date');
  });
  it('says a first failure plainly, and shows no figures after a refusal', () => {
    const first = panel({ failed: true, error: new Error('connect 127.0.0.1') });
    expect(first).toContain('live-operations-failed');
    expect(first).not.toContain('127.0.0.1');
    const refused = panel({ value: parsed(), failed: true, error: Object.assign(new Error('Admin permission required: reports.view'), { statusCode: 403 }) });
    expect(refused).toContain('You do not have access');
    expect(refused).not.toContain('<table');
  });
  it('says it is loading or offline before the first answer', () => {
    expect(panel()).toContain('Loading the live operations figures');
    expect(panel({ offline: true })).toContain('Waiting for a connection');
  });
});
