// The service performance section: hidden unless the server says it keeps a
// sample, asked for only on a press, and never a made-up 0.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ serviceTraces: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, admin: { ...real.admin, serviceTraces: h.serviceTraces } };
});

const { ServicePerformance, ServicePerformancePanel, baselineFor, compareSamples, remember } = await import('./ServicePerformance');
const { serviceTracesQuery } = await import('@/lib/readers/ops.hooks');
const { millis, readHealth, readServiceTraces } = await import('@/lib/readers/ops');

const SHOP = { Samples: 15, ClientErrors: 2, ServerErrors: 0, P95Millis: 131.5 };
const body = (areas = { shop: SHOP }, over = {}) => ({ success: true, data: { sampled: true, lookbackMinutes: 15, traceLimit: 100, areas, ...over } });
const read = (over = {}) => /** @type {any} */ ({ value: undefined, fetching: false, failed: false, error: null, fetchedAt: null, load: () => {}, ...over });
const panel = (over, history) => renderToStaticMarkup(<ServicePerformancePanel read={read(over)} history={history} />);
const section = (health) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}><ServicePerformance health={health} /></QueryClientProvider>,
);
const cells = (html) => [...html.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1]);

afterEach(() => { h.serviceTraces.mockReset(); });

describe('whether the section is shown', () => {
  const health = (extra) => readHealth({ data: { engine: {}, pools: {}, ...extra } });
  it('only when the health answer says exactly true', () => {
    expect(section({ value: health({ traceSummaryAvailable: true }) })).toContain('Service performance');
    for (const extra of [{}, { traceSummaryAvailable: false }, { traceSummaryAvailable: 'true' }, { traceSummaryAvailable: 1 }]) {
      expect(section({ value: health(extra) })).toBe('');
    }
  });
  it('not while health is loading, failed or refused', () => {
    expect(section({ value: undefined })).toBe('');
    expect(section({ failed: true, value: health({ traceSummaryAvailable: true }) })).toBe('');
  });
});

describe('when the sample is asked for', () => {
  it('not on mount or on invalidation, once per press', async () => {
    h.serviceTraces.mockResolvedValue(body());
    const qc = new QueryClient();
    const observer = new QueryObserver(qc, /** @type {any} */ (serviceTracesQuery));
    const stop = observer.subscribe(() => {});
    await qc.invalidateQueries();
    expect(h.serviceTraces).not.toHaveBeenCalled();
    const result = await observer.refetch();
    expect(h.serviceTraces).toHaveBeenCalledTimes(1);
    expect(result.data).toEqual(readServiceTraces(body()));
    stop();
  });
  it('fails on a shape it does not know, without asking again', async () => {
    h.serviceTraces.mockResolvedValue({ success: true, data: {} });
    const result = await new QueryObserver(new QueryClient(), /** @type {any} */ (serviceTracesQuery)).refetch();
    expect(result.isError).toBe(true);
    expect(h.serviceTraces).toHaveBeenCalledTimes(1);
  });
});

describe('reading the answer', () => {
  it('keeps known areas in a fixed order and drops everything else', () => {
    const v = readServiceTraces(body({ till: SHOP, shop: { ...SHOP, url: 'http://internal' }, secret: SHOP }, { traces: ['raw'] }));
    expect(v.rows.map((r) => r.key)).toEqual(['shop', 'till']);
    expect(JSON.stringify(v)).not.toMatch(/internal|secret|raw/);
  });
  it('leaves missing or impossible figures unknown', () => {
    expect(readServiceTraces(body({ shop: { Samples: -1, ClientErrors: '2', P95Millis: NaN } })).rows[0])
      .toMatchObject({ samples: null, clientErrors: null, serverErrors: null, p95Millis: null });
  });
  it('refuses an answer that is not labelled as a sample', () => {
    for (const bad of [null, {}, { ...body(), success: false }, body({}, { sampled: false }), body({}, { lookbackMinutes: undefined }), body({}, { traceLimit: null }), body([]), body({ other: SHOP })]) {
      expect(readServiceTraces(bad)).toBeNull();
    }
    expect(readServiceTraces(body({})).rows).toEqual([]);
  });
  it('writes a time without rounding a small one to 0', () => {
    expect([131.5, 1234.56, 0.04, 0, null].map(millis)).toEqual(['131.5 ms', '1,234.6 ms', '<0.1 ms', '0 ms', '—']);
  });
});

describe('what the panel says', () => {
  it('shows no figure before a sample is loaded', () => {
    const html = panel();
    expect(html).toContain('Load sample');
    expect(html).toContain('Not loaded yet');
    expect(html).not.toContain('<table');
  });
  it('shows the figures, labelled as a sample, in a named table', () => {
    const html = panel({ value: readServiceTraces(body()), fetchedAt: new Date().toISOString() });
    expect(cells(html)).toEqual(['Shop', '15', '2', '0', '131.5 ms']);
    expect(html).toContain('up to 100 traces from the 15 minutes before loading');
    expect(html).toContain('not all traffic');
    expect(html).toContain('<caption');
    expect(html.match(/scope="col"/g)).toHaveLength(5);
  });
  it('shows a dash for a figure that was not sent', () => {
    expect(cells(panel({ value: readServiceTraces(body({ eat: { Samples: 3 } })) }))).toEqual(['Eat', '3', '—', '—', '—']);
  });
  it('compares timed areas without reordering the data table or inventing missing measurements', () => {
    const value = readServiceTraces(body({ shop: SHOP, stay: { ...SHOP, Samples: 1, P95Millis: 263 }, ride: { Samples: 5 } }));
    const html = panel({ value });
    const chart = html.split('</details>')[0];
    expect(chart).toContain('Compare response times');
    expect(chart.indexOf('Stay')).toBeLessThan(chart.indexOf('Shop'));
    expect(chart).toContain('1 request<');
    expect(chart).toContain('width:50%');
    expect(chart).not.toContain('Ride');
    expect(cells(html)[0]).toBe('Shop');
    expect(cells(html)).toContain('Ride');
  });
  it('requires a comparison and handles two zero durations', () => {
    const zero = { ...SHOP, P95Millis: 0 };
    expect(panel({ value: readServiceTraces(body()) })).not.toContain('<details');
    const html = panel({ value: readServiceTraces(body({ eat: zero, shop: zero })) });
    expect(html).toContain('width:0%');
    expect(html).not.toMatch(/NaN|Infinity/);
  });
  it('does not call an empty sample zero traffic', () => {
    const html = panel({ value: readServiceTraces(body({})) });
    expect(html).toContain('No requests in this sample');
    expect(html).not.toContain('<table');
  });
  it('says it is loading, and switches the button off', () => {
    const html = panel({ fetching: true });
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Loading the sample');
  });
  it('says a failure without old figures or an internal address', () => {
    const html = panel({ failed: true, error: new Error('connect http://127.0.0.1:9999'), value: readServiceTraces(body()) });
    expect(html).toContain('service-performance-failed');
    expect(html).toContain('Try again');
    expect(html).not.toMatch(/127\.0\.0\.1|<table/);
  });
  it('names a refusal', () => {
    expect(panel({ failed: true, error: Object.assign(new Error('Admin permission required: reports.view'), { statusCode: 403 }) })).toContain('You do not have access');
  });
});

describe('what changed since an earlier sample', () => {
  const NOW = Date.parse('2026-01-05T12:00:00Z');
  const minutesAgo = (m) => new Date(NOW - m * 60_000).toISOString();
  const loaded = (areas, m, over) => ({ sample: readServiceTraces(body(areas, over)), at: minutesAgo(m) });
  const row = (Samples, ServerErrors, P95Millis) => ({ Samples, ClientErrors: 0, ServerErrors, P95Millis });
  const show = (current, history, over) => panel({ value: current.sample, fetchedAt: current.at, ...over }, history);
  const status = (html) => html.match(/<span role="status"[^>]*>(.*?)<\/span>/)[1];
  beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('compares only samples loaded a full window apart, with the same settings', () => {
    const current = loaded({ shop: SHOP }, 0);
    const near = loaded({ shop: SHOP }, 14);
    const edge = loaded({ shop: SHOP }, 15);
    const far = loaded({ shop: SHOP }, 40);
    expect(baselineFor([far, edge, near, current], current)).toBe(edge);
    expect(baselineFor([near, current], current)).toBeNull();
    expect(baselineFor([loaded({ shop: SHOP }, 20, { traceLimit: 50 }), loaded({ shop: SHOP }, 20, { lookbackMinutes: 5 })], current)).toBeNull();
    expect(show(current, [near, current])).toContain('No earlier sample to compare with');
  });
  it('keeps the baseline through quick refreshes and drops what can no longer be one', () => {
    const [a, b, c, d] = [40, 20, 10, 0].map((m) => loaded({ shop: SHOP }, m));
    const kept = [a, b, c, d].reduce(remember, []);
    expect(kept).toEqual([b, c, d]);
    expect(remember(kept, d)).toBe(kept);
    expect(remember(kept, loaded({}, 0))).toBe(kept);
  });
  it('announces a rise in 4xx share without treating refusals as outages', () => {
    const before = loaded({ eat: { ...row(20, 0, 100), ClientErrors: 2 } }, 20);
    const now = loaded({ eat: { ...row(10, 0, 100), ClientErrors: 2 } }, 0);
    const html = show(now, [before]);
    expect(status(html)).toContain('Eat: larger share of HTTP 4xx');
    expect(html).toContain('HTTP 4xx went from 2 of 20 sampled requests to 2 of 10 sampled requests.');
    expect(html).toContain('expected refusals');
    for (const ClientErrors of [1, null, 11]) {
      const other = loaded({ eat: { ...row(10, 0, 100), ClientErrors } }, 0);
      expect(compareSamples(before.sample.rows, other.sample.rows).rises).toEqual([]);
    }
  });
  it('puts a rise in the share of 5xx before a rise in time, by share and not by count', () => {
    const before = loaded({ eat: row(10, 0, 100), shop: row(50, 5, 100), ride: row(10, 0, 100) }, 20);
    const now = loaded({ eat: row(10, 2, 100), shop: row(80, 8, 100), ride: row(10, 0, 900) }, 0);
    const { rises, partial } = compareSamples(before.sample.rows, now.sample.rows);
    expect(rises.map((r) => [r.label, r.kind])).toEqual([['Eat', 'failures'], ['Ride', 'time']]);
    expect(partial).toEqual([]);
  });
  it('names the first area with its evidence, in words', () => {
    const before = loaded({ eat: row(18, 0, 100), shop: row(1, 0, 100) }, 20);
    const now = loaded({ eat: row(20, 5, 100), shop: row(12, 0, 250) }, 0);
    const html = show(now, [before, now]);
    expect(html).toContain('HTTP 5xx went from 0 of 18 sampled requests to 5 of 20 sampled requests. Look at Eat first.');
    expect(html).toContain('Also rose: Shop: slower P95 time.');
    expect(html).toContain('20m ago');
    expect(html).toContain('Small samples can differ by chance');
    expect(status(html)).toBe('Sample loaded. Eat: larger share of HTTP 5xx');
    expect(show(loaded({ shop: row(12, 0, 250) }, 0), [before])).toContain('P95 time went from 100 ms (1 sampled request) to 250 ms (12 sampled requests).');
  });
  it('does not read a missing area or figure as a rise or as 0', () => {
    const before = loaded({ eat: row(5, 1, 100), shop: { Samples: 5, P95Millis: 100 }, stay: row(5, 0, 100) }, 20);
    const now = loaded({ shop: row(5, 5, 100), stay: row(5, 0, 100), ride: row(5, 5, 900) }, 0);
    const result = compareSamples(before.sample.rows, now.sample.rows);
    expect(result).toEqual({ rises: [], partial: ['Eat', 'Shop', 'Ride'], compared: 2 });
    const html = show(now, [before]);
    expect(html).toContain('Not fully compared, because a figure is missing from one sample or both: Eat, Shop, Ride.');
    expect(html).toContain('does not prove the service is healthy');
    expect(show(loaded({ ride: SHOP }, 0), [before])).toContain('no figures in common');
  });
  it('ignores impossible counts and a rise too small to be written', () => {
    const rises = (a, b) => compareSamples(loaded({ shop: a }, 20).sample.rows, loaded({ shop: b }, 0).sample.rows).rises;
    expect(rises(row(5, 0, 100), row(5, 9, 100))).toEqual([]);
    expect(rises(row(5, 0, 100.01), row(5, 0, 100.04))).toEqual([]);
    expect(rises(row(0, 0, 0), row(5, 5, 100))).toEqual([]);
  });
  it('says when a sample is out of date and stops recommending from it', () => {
    const before = loaded({ eat: row(18, 0, 100) }, 40);
    const fresh = loaded({ eat: row(20, 5, 100) }, 14);
    const old = loaded({ eat: row(20, 5, 100) }, 15);
    expect(show(fresh, [before])).not.toContain('out of date');
    const html = show(old, [before]);
    expect(html).toContain('It holds nothing from the last 15 minutes. Refresh it before acting on it.');
    expect(html).toContain('to 5 of 20 sampled requests');
    expect(html).not.toContain('Look at Eat first');
    expect(status(html)).toBe('This sample is out of date');
  });
  it('shows no comparison after a failed refresh or for an empty sample', () => {
    const before = loaded({ eat: row(18, 0, 100) }, 20);
    const now = loaded({ eat: row(20, 5, 100) }, 0);
    expect(show(now, [before], { failed: true, error: new Error('x') })).not.toContain('Eat');
    expect(show(loaded({}, 0), [before])).not.toMatch(/service-performance-(change|no-baseline)/);
  });
});
