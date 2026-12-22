import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readServiceOperations } from '@/lib/readers/ops';
import { LiveOperationsPanel } from './LiveOperations';

const client = { reports: 2, frames: 100, slowFrames: 5, assistantOpened: 6, assistantSuggested: 3, assistantAccepted: 4, assistantFailed: 1 };
function read(c) {
  return readServiceOperations({ success: true, data: {
    generatedAt: new Date().toISOString(), windowSeconds: 300, areas: {}, history: [], alerts: [], client: c,
  } });
}
function render(value) {
  return renderToStaticMarkup(<LiveOperationsPanel read={/** @type {any} */ ({ value: { ...value, seenAt: Date.now() } })} />);
}
describe('participating app reports', () => {
  it('keeps taps distinct from matches and excludes arbitrary extra fields', () => {
    const data = read({ ...client, prompt: 'never-render-me' });
    expect(data.client).toEqual({ reports: 2, frames: 100, slowFrames: 5, opened: 6, suggested: 3, accepted: 4, failed: 1 });
    const html = render(data);
    expect(html).toContain('App and assistant activity');
    expect(html).toContain('Destinations opened');
    expect(html).not.toContain('never-render-me');
  });
  it('shows no totals when no app has reported', () => {
    for (const c of [null, {}, { reports: 0 }, undefined]) expect(render(read(c))).not.toContain('App and assistant activity');
  });
  it('keeps missing and contradictory values distinct from zero', () => {
    expect(read({ ...client, slowFrames: 101, assistantFailed: -1, assistantOpened: 0 }).client)
      .toMatchObject({ slowFrames: null, failed: null, opened: 0 });
  });
});

it('distinguishes interrupted responses from HTTP failures and explains the latency estimate', () => {
  const value = readServiceOperations({ success: true, data: {
    generatedAt: new Date().toISOString(), windowSeconds: 300, history: [], alerts: [],
    areas: { shop: { requests: 40, clientErrors: 1, serverErrors: 0, aborted: 3, p95Millis: 500 } },
  } });
  expect(value.rows[0].aborted).toBe(3);
  const html = render(value);
  expect(html).toContain('Interrupted');
  expect(html).toContain('upper bound');
  expect(html).toContain('at least 20 requests');
});
