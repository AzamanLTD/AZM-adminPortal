import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOCUS_GAP, RETRY_DELAYS, createRightsKeeper, readMyPermissions } from './rightsKeeper';

const fail = (statusCode, message = 'down') => Object.assign(new Error(message), statusCode == null ? {} : { statusCode });

describe('keeping the admin\'s rights read', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('reads the server\'s answer', () => {
    expect(readMyPermissions({ success: true, role: 'FINANCE_ADMIN', permissions: ['fees.manage'] })).toEqual({ role: 'FINANCE_ADMIN', permissions: ['fees.manage'] });
    expect(readMyPermissions({ success: true })).toBeNull();
    expect(readMyPermissions({ permissions: [1] })).toBeNull();
  });

  it('a failed read is said, and tried again until it succeeds', async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(fail(undefined, 'Failed to fetch'))
      .mockRejectedValueOnce(fail(503, 'Authorization check unavailable.'))
      .mockResolvedValue({ success: true, role: 'ADMIN', permissions: ['*'] });
    const seen = [];
    const keeper = createRightsKeeper({ load, onChange: (r) => seen.push(r) });
    await keeper.start();
    expect(keeper.snapshot).toEqual({ state: 'unknown', role: null, permissions: null, error: 'Failed to fetch' });
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS[0]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(keeper.snapshot.state).toBe('unknown');
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS[1]);
    expect(load).toHaveBeenCalledTimes(3);
    expect(keeper.snapshot).toEqual({ state: 'known', role: 'ADMIN', permissions: ['*'], error: null });
    expect(seen.map((r) => r.state)).toEqual(['loading', 'unknown', 'unknown', 'known']);
    // Known: no more retries.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('a refusal is an answer: the admin holds nothing', async () => {
    const load = vi.fn().mockRejectedValue(fail(403, 'Your admin role could not be verified'));
    const keeper = createRightsKeeper({ load, onChange: () => {} });
    await keeper.start();
    expect(keeper.snapshot.state).toBe('known');
    expect(keeper.snapshot.permissions).toEqual([]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reads again when the window comes back, at most every 30 seconds', async () => {
    let now = 1_000_000;
    const load = vi.fn().mockResolvedValueOnce({ permissions: ['users.view'] }).mockResolvedValue({ permissions: ['users.view', 'fees.manage'] });
    const keeper = createRightsKeeper({ load, onChange: () => {}, now: () => now });
    await keeper.start();
    await keeper.focus();
    expect(load).toHaveBeenCalledTimes(1);
    now += FOCUS_GAP;
    await keeper.focus();
    expect(load).toHaveBeenCalledTimes(2);
    expect(keeper.snapshot.permissions).toEqual(['users.view', 'fees.manage']);
  });

  it('a re-read that fails keeps the rights it had', async () => {
    let now = 0;
    const load = vi.fn().mockResolvedValueOnce({ permissions: ['*'] }).mockRejectedValue(fail(undefined, 'offline'));
    const keeper = createRightsKeeper({ load, onChange: () => {}, now: () => now });
    await keeper.start();
    now += FOCUS_GAP;
    await keeper.focus();
    expect(keeper.snapshot).toEqual({ state: 'known', role: null, permissions: ['*'], error: 'offline' });
  });

  it('a session restored reads again; one signed out ignores an answer still on its way', async () => {
    let answer;
    const load = vi.fn(() => new Promise((r) => { answer = r; }));
    const seen = [];
    const keeper = createRightsKeeper({ load, onChange: (r) => seen.push(r.state) });
    const first = keeper.start();
    keeper.stop();
    answer({ permissions: ['*'] });
    await first;
    expect(seen).toEqual(['loading']);
    const again = keeper.start();
    answer({ permissions: ['users.view'] });
    await again;
    expect(keeper.snapshot.permissions).toEqual(['users.view']);
  });
});
