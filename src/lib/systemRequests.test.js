import { afterEach, expect, it, vi } from 'vitest';
import { admin } from './api';
import { verdict } from './systemView';

afterEach(() => vi.unstubAllGlobals());

it.each([
  [200, { status: 'ready' }, { answered: true, ready: true, database: null }, 'partial'],
  [503, { status: 'not_ready' }, { answered: true, ready: false, database: null }, 'down'],
  [503, { checks: { database: 'unavailable' } }, { answered: true, database: false }, 'down'],
  [200, { checks: { database: 'connected' } }, { answered: true, database: true }, 'partial'],
  [502, {}, { answered: false, database: null }, 'down'],
])('recognises readiness responses without guessing the cause (%i, %o)', async (status, body, expected, kind) => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status })));
  const reach = await admin.readiness();
  expect(reach).toEqual(expected);
  const line = verdict({ loading: false, reach, overview: null, overviewRefused: false, problems: [], queues: [] });
  expect(line.kind).toBe(kind);
  if (body.status === 'not_ready') expect(line.text).toBe('The server is not ready');
});

it('uses the protected paths without browser caching and encodes the selected event ID', async () => {
  const fetch = vi.fn(async () => Response.json({ success: true, data: {} }));
  vi.stubGlobal('fetch', fetch);
  await admin.recentRequests();
  await admin.requestAddress('a/b');
  const options = expect.objectContaining({ cache: 'no-store', credentials: 'include' });
  expect(fetch).toHaveBeenNthCalledWith(1, expect.stringMatching(/\/api\/admin\/system-health\/requests$/), options);
  expect(fetch).toHaveBeenNthCalledWith(2, expect.stringMatching(/\/api\/admin\/system-health\/requests\/a%2Fb\/address$/), options);
});
