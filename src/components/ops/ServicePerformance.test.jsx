// The service performance section: hidden unless the server says it keeps a
// sample, asked for only on a press, and never a made-up 0.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ serviceTraces: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, admin: { ...real.admin, serviceTraces: h.serviceTraces } };
});

const { ServicePerformance, ServicePerformancePanel } = await import('./ServicePerformance');
const { serviceTracesQuery } = await import('@/lib/readers/ops.hooks');
const { millis, readHealth, readServiceTraces } = await import('@/lib/readers/ops');

const SHOP = { Samples: 15, ClientErrors: 2, ServerErrors: 0, P95Millis: 131.5 };
const body = (areas = { shop: SHOP }, over = {}) => ({ success: true, data: { sampled: true, lookbackMinutes: 15, traceLimit: 100, areas, ...over } });
const read = (over = {}) => /** @type {any} */ ({ value: undefined, fetching: false, failed: false, error: null, fetchedAt: null, load: () => {}, ...over });
const panel = (over) => renderToStaticMarkup(<ServicePerformancePanel read={read(over)} />);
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
