// The System page as it is drawn, from the server's own shapes.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { attentionBody, overviewBody } from '../../e2e/standin/control.js';
import { readAttention, readSystemOverview } from '@/lib/readers/systemView';
import { SystemView } from './System';

const NOW = Date.now();
const read = (data, more = {}) => ({ data, isError: false, error: null, dataUpdatedAt: NOW, refetch: () => {}, ...more });
const failed = (statusCode, data) => read(data, { isError: true, error: Object.assign(new Error('Admin permission required: reports.view'), { statusCode }) });
const draw = (props = {}) => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <SystemView tier="still" now={NOW} reach={null}
        overview={read(readSystemOverview(overviewBody()))} attention={read(readAttention(attentionBody()))} {...props} />
    </MemoryRouter>
  </QueryClientProvider>,
).replace(/<!-- -->/g, '');
const part = (html, id) => html.slice(html.indexOf(`data-testid="${id}"`));

describe('System', () => {
  it('opens with one plain line, and says when it was read', () => {
    const html = draw();
    expect(html).toMatch(/system-verdict">12 things need you</);
    expect(html).toMatch(/system-updated">Updated \d\d:\d\d:\d\d</);
    expect(draw({ overview: read(readSystemOverview(overviewBody({ calm: true }))), attention: read(readAttention(attentionBody({ calm: true }))) })).toContain('Everything is working');
  });

  it('each queue waiting is a link to its page', () => {
    const html = draw();
    expect(html).toMatch(/<a [^>]*data-testid="system-queue-withdrawals"[^>]*href="\/withdrawals"/);
    expect(html).toMatch(/<a [^>]*data-testid="system-queue-reconciliation"[^>]*href="\/money-checks"/);
    expect(html).toMatch(/<a [^>]*data-testid="system-queue-reports"[^>]*href="\/reports"/);
  });

  it('an unknown count is a dash with the reason, never 0', () => {
    const fig = part(draw(), 'ov-fig-sys-signUps').slice(0, 500);
    expect(fig).toContain('data-unknown="">—<');
    expect(fig).toContain('This count took too long, so it was left out.');
  });

  it('a refused overview still shows the queues, and names what the role cannot see', () => {
    const html = draw({ overview: failed(403), attention: read(readAttention(attentionBody({ holds: (p) => p === 'users.view' }))) });
    expect(html).toContain('system-failed');
    expect(html).toContain('system-queue-businesses');
    expect(part(html, 'system-refused')).toContain('Withdrawals waiting for approval');
    expect(html).not.toContain('Everything is working');
  });

  it('distinguishes a temporary rate limit from a server outage on first load and refresh', () => {
    const calm = readSystemOverview(overviewBody({ calm: true }));
    for (const data of [undefined, calm]) {
      const html = draw({ overview: failed(429, data), attention: failed(429) });
      expect(html).toContain('Updates are paused for a moment.');
      expect(html).toContain(data ? 'system-stale' : 'system-failed');
      expect(html).not.toContain('Admin permission required');
      expect(html).not.toContain('The server is not answering');
      expect(html).not.toContain('Everything is working');
    }
  });

  it('a failed update keeps the last figures, marked, and never says all is well', () => {
    const calm = readSystemOverview(overviewBody({ calm: true }));
    const html = draw({ overview: failed(500, calm), attention: read(readAttention(attentionBody({ calm: true }))) });
    expect(html).toContain('The last update failed');
    expect(html).toContain('128');
    expect(html).not.toContain('Everything is working');
  });

  it('figures that stopped arriving are said to be out of date', () => {
    const html = draw({ overview: read(readSystemOverview(overviewBody({ calm: true })), { dataUpdatedAt: NOW - 60_000 }) });
    expect(html).toContain('These figures are out of date');
  });

  it('says plainly when the server is down', () => {
    const html = draw({ overview: failed(502), attention: failed(502), reach: { answered: false, database: null } });
    expect(html).toContain('The server is not answering');
    expect(part(html, 'system-node-database')).toContain('Not known');
  });

  it('opened, a part shows its specifics', () => {
    const shut = draw();
    const open = draw({ startOpen: ['jobs', 'services', 'activity'] });
    expect(shut).not.toContain('system-jobs-table');
    expect(part(open, 'system-jobs-table')).toContain('every 30 minutes');
    expect(part(open, 'system-provider-payouts')).toContain('insufficient float');
    expect(open).toContain('What was said is never read.');
  });

  it('the mark moves only for a fresh answer, and rests in Still', () => {
    expect(draw({ tier: 'full' })).toMatch(/sys-strip__line" aria-hidden="true"><i>/);
    expect(draw({ tier: 'full', overview: failed(500, readSystemOverview(overviewBody())) })).not.toMatch(/sys-strip__line" aria-hidden="true"><i>/);
    expect(draw()).toMatch(/class="sys-head" data-kind="needs" data-tier="still"/);
  });

  it('makes no request of its own while closed', () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no'));
    draw();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

it('keeps running and disabled jobs separate from successful runs', () => {
  const body = overviewBody({ calm: true });
  const jobs = body.data.jobs.value;
  jobs.jobs = ['ok', 'running', 'off'].map((state, i) => ({
    ...jobs.jobs[i], state, name: ['savings', 'hotel-room-repair', 'sms-code-cleanup'][i],
  }));
  const html = draw({ overview: read(readSystemOverview(body)), startOpen: ['jobs'] });
  expect(html).toContain('1 on time, 1 running');
  const panel = part(html, 'system-jobs');
  for (const label of ['1 running', '1 off', 'Last success', 'Savings reminders',
    'Correct stuck room availability', 'Remove expired verification codes']) {
    expect(panel).toContain(label);
  }
  expect(panel).not.toContain('2 on time');
});
