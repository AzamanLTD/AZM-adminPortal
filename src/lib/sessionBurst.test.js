import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiRequest, auth, clearAccessToken, getAccessToken, setAccessToken } from './api';

vi.mock('./adminSocket', () => ({
  connectAdminSocket: vi.fn(), updateAdminSocketToken: vi.fn(), disconnectAdminSocket: vi.fn(),
}));

const answer = (status, data = {}) => ({ status, ok: status === 200, json: async () => data });
function pending() {
  let finish;
  const promise = new Promise((resolve) => { finish = resolve; });
  return { promise, resolve: (value) => finish(value) };
}

beforeEach(() => setAccessToken('first'));
afterEach(() => { clearAccessToken(); vi.unstubAllGlobals(); });

it('uses one refresh when several reads return 401 on either side of token rotation', async () => {
  const late = pending();
  const fetch = vi.fn()
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(answer(401))
    .mockResolvedValueOnce(answer(200, { accessToken: 'renewed' }))
    .mockResolvedValueOnce(answer(200, { id: 1 }))
    .mockResolvedValueOnce(answer(200, { id: 2 }));
  vi.stubGlobal('fetch', fetch);
  const slow = apiRequest('/api/admin/stats');
  expect(await apiRequest('/api/admin/escrow-disputes')).toEqual({ id: 1 });
  late.resolve(answer(401));
  expect(await slow).toEqual({ id: 2 });
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/api/auth/admin-session'))).toHaveLength(1);
  expect(fetch.mock.calls[4][1].headers.get('Authorization')).toBe('Bearer renewed');
});

it('never replays a previous account request after a new login', async () => {
  const late = pending();
  const fetch = vi.fn().mockReturnValueOnce(late.promise);
  vi.stubGlobal('fetch', fetch);
  const old = apiRequest('/api/admin/action', { method: 'POST' });
  setAccessToken('next');
  late.resolve(answer(401));
  await expect(old).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(getAccessToken()).toBe('next');
});

it('discards a refresh that finishes after sign-out', async () => {
  const late = pending();
  vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(late.promise));
  const old = auth.restore();
  clearAccessToken();
  late.resolve(answer(200, { accessToken: 'stale' }));
  await expect(old).rejects.toThrow();
  expect(getAccessToken()).toBeNull();
});

it('preserves the session when a refresh is rate limited and never resends the write', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(429));
  vi.stubGlobal('fetch', fetch);
  await expect(apiRequest('/api/admin/action', { method: 'POST' })).rejects.toMatchObject({ statusCode: 429 });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(getAccessToken()).toBe('first');
});

it('ignores a successful old read after an account switch', async () => {
  const late = pending();
  vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(late.promise));
  const old = apiRequest('/api/admin/stats');
  setAccessToken('next');
  late.resolve(answer(200, { id: 'old' }));
  await expect(old).rejects.toThrow(/account changed/);
  expect(getAccessToken()).toBe('next');
});

it('keeps a new refresh in flight when the previous account finishes renewing', async () => {
  const old = pending();
  const current = pending();
  const fetch = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  vi.stubGlobal('fetch', fetch);
  const stale = auth.restore();
  setAccessToken('next');
  const fresh = auth.restore();
  old.resolve(answer(200, { accessToken: 'stale' }));
  await expect(stale).rejects.toThrow();
  const shared = auth.restore();
  current.resolve(answer(200, { accessToken: 'fresh' }));
  await Promise.all([fresh, shared]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(getAccessToken()).toBe('fresh');
});

it('drops local credentials immediately and leaves a later login alone when logout finishes', async () => {
  const late = pending();
  vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(late.promise));
  const logout = auth.logout();
  expect(getAccessToken()).toBeNull();
  setAccessToken('next');
  late.resolve(answer(200));
  await logout;
  expect(getAccessToken()).toBe('next');
});

it('does not refresh from the outgoing cookie while logout is pending', async () => {
  const late = pending();
  const fetch = vi.fn().mockReturnValueOnce(late.promise);
  vi.stubGlobal('fetch', fetch);
  const logout = auth.logout();
  await expect(auth.restore()).rejects.toThrow(/signed out/);
  expect(fetch).toHaveBeenCalledTimes(1);
  late.resolve(answer(200));
  await logout;
});

it('pauses badge and health reads across panes without delaying actions or the next operator', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    const fetch = vi.fn().mockResolvedValue(answer(200))
      .mockResolvedValueOnce({ ...answer(429), headers: new Headers({ 'retry-after': '32' }) });
    vi.stubGlobal('fetch', fetch);
    const path = '/api/admin/system-health/overview';
    await expect(apiRequest(path)).rejects.toMatchObject({ statusCode: 429 });
    clock.mockReturnValue(32000);
    for (const route of ['/api/admin/system-health/attention', '/api/admin/escrow-disputes?limit=1', path]) {
      await expect(apiRequest(route)).rejects.toMatchObject({ statusCode: 429 });
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    await apiRequest('/api/admin/stats');
    await apiRequest('/api/admin/escrow-disputes', { method: 'POST' });
    expect(fetch).toHaveBeenCalledTimes(3);
    clock.mockReturnValue(33000);
    await apiRequest(path);
    expect(fetch).toHaveBeenCalledTimes(4);
    fetch.mockResolvedValueOnce(answer(429));
    await expect(apiRequest(path)).rejects.toMatchObject({ statusCode: 429 });
    setAccessToken('different');
    await apiRequest(path);
    expect(fetch).toHaveBeenCalledTimes(6);
  } finally {
    clock.mockRestore();
  }
});

it('a late rate limit cannot pause a different operator', async () => {
  const old = pending();
  const path = '/api/admin/system-health/requests';
  const fetch = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue(answer(200));
  vi.stubGlobal('fetch', fetch);
  const first = apiRequest(path);
  setAccessToken('new');
  old.resolve(answer(429));
  await expect(first).rejects.toThrow(/account changed/);
  await apiRequest(path);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('wakes several panels with a single renewal before any out-of-date read', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(100000);
  try {
    const refresh = pending();
    setAccessToken('header.' + btoa(JSON.stringify({ exp: 160 })) + '.fixture');
    const fetch = vi.fn().mockReturnValueOnce(refresh.promise).mockResolvedValue(answer(200));
    vi.stubGlobal('fetch', fetch);
    now.mockReturnValue(161000);
    const reads = ['/api/admin/stats', '/api/admin/system-health', '/api/admin/users'].map(p => apiRequest(p));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toMatch(/admin-session$/);
    refresh.resolve(answer(200, { accessToken: 'fresh' }));
    await Promise.all(reads);
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const [, options] of fetch.mock.calls.slice(1)) {
      expect(options.headers.get('Authorization')).toBe('Bearer fresh');
    }
  } finally { now.mockRestore(); }
});

it('a panel waiting for renewal never switches to the next operator', async () => {
  const refresh = pending();
  const fetch = vi.fn().mockReturnValueOnce(refresh.promise);
  vi.stubGlobal('fetch', fetch);
  const pendingLogin = auth.restore();
  const panel = apiRequest('/api/admin/users');
  setAccessToken('new-operator');
  refresh.resolve(answer(200, { accessToken: 'previous' }));
  await expect(pendingLogin).rejects.toThrow(/account changed/);
  await expect(panel).rejects.toThrow(/account changed/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(getAccessToken()).toBe('new-operator');
});

it('a failed renewal cannot release the queued requests or clear a valid operator on 429', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(answer(429));
  vi.stubGlobal('fetch', fetch);
  const restart = auth.restore();
  const panel = apiRequest('/api/admin/users');
  await expect(restart).rejects.toMatchObject({ statusCode: 429 });
  await expect(panel).rejects.toMatchObject({ statusCode: 429 });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(getAccessToken()).toBe('first');
});
