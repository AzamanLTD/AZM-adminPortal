// Holds and time limits, drawn on the server from answers in the shape of
// AzamanLTD/AZM-backend#571. The portal has no DOM library: what needs a click
// is tested through the pure functions in lib/expiryWindows.test.js.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/lib/AuthContext';
import { readWindows } from '@/lib/expiryWindows';
import ExpiryWindows, { windowsKey } from './ExpiryWindows';

const SUPER = { role: 'ADMIN', rights: 'known', permissions: ['*'] };
const SUPPORT = { role: 'ADMIN', rights: 'known', permissions: ['users.view'] };
const WINDOWS = readWindows({
  success: true, businessProfileId: null, windows: [
    { key: 'ride.reserveHoldMinutes', default: 240, min: 30, max: 2880, unit: 'minutes', minutes: 270 },
    { key: 'ride.reserveOpenTrips', default: 3, min: 1, max: 10, platformOnly: true, unit: 'count', minutes: 3 },
    { key: 'eat.payNowMinutes', default: 15, min: 5, max: 60, unit: 'minutes' },
    { key: 'story.productsPerDay', default: 5, min: 1, max: 50, unit: 'count', minutes: 5 },
    { key: 'boat.newRule', default: 1, min: 1, max: 9, unit: 'count', minutes: 2 },
  ],
});

/** @param {{ data?: any, error?: any, user?: any }} o */
function draw({ data, error, user = SUPER }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  if (data) qc.setQueryData(windowsKey(null), data);
  if (error) qc.getQueryCache().build(qc, { queryKey: windowsKey(null) }).setState({ data: undefined, error, status: 'error', fetchStatus: 'idle', dataUpdateCount: 0, dataUpdatedAt: 0, errorUpdateCount: 1, errorUpdatedAt: Date.now(), fetchFailureCount: 1, fetchFailureReason: error, fetchMeta: null, isInvalidated: false });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={/** @type {any} */ ({ user })}><ExpiryWindows /></AuthContext.Provider>
    </QueryClientProvider>,
  );
}
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const err = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });

describe('the holds and time limits page', () => {
  it('shows each limit in plain words with its range: a duration as time, a count as a number', () => {
    const html = draw({ data: WINDOWS });
    expect(text(html)).toContain('Coach seats');
    expect(text(html)).toContain('4 hours 30 minutes');
    expect(text(html)).toContain('From 30 minutes to 2 days.');
    expect(text(html)).toContain('3 trips');
    expect(text(html)).toContain('One number for everyone');
    expect(text(html)).toContain('boat.newRule');
    expect(html).toContain('aria-label="Reserved seats are kept for: hours"');
    expect(text(html)).toContain('5 stories');
    expect(text(html)).toContain('From 1 story to 50 stories. Default: 5 stories.');
    expect(html).toContain('aria-label="Stories one shop may sell from in a day: number"');
  });

  it('a limit the server gave no number for is a dash, never 0 or the default', () => {
    const row = draw({ data: WINDOWS }).split('data-testid="window-eat.payNowMinutes"')[1];
    expect(text(row)).toMatch(/An unpaid food order is cancelled after\s+—/);
    expect(row).toContain('placeholder="—"');
  });

  it('a server without the route: not available yet, with no number and nothing to change', () => {
    const html = draw({ error: err(404, 'Endpoint not found') });
    expect(html).toContain('data-testid="expiry-unavailable"');
    expect(html).not.toContain('data-testid="window-');
    expect(html).not.toContain('Set a limit for one business');
  });

  it('a failed read is said as one, in the server\'s words', () => {
    const html = text(draw({ error: err(500, 'Could not load or save this setting.') }));
    expect(html).toContain('The limits could not be loaded just now.');
    expect(html).toContain('Could not load or save this setting.');
  });

  it('an admin without the right may change nothing, and is told why', () => {
    const html = draw({ data: WINDOWS, user: SUPPORT });
    expect(text(html)).toContain('Your admin role does not hold platform.settings.');
    const row = html.split('data-testid="window-ride.reserveHoldMinutes"')[1].split('data-testid="window-')[0];
    expect(row.match(/<input[^>]*disabled/g)).toHaveLength(2);
  });
});
