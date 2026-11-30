import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// useQuery (react-query v5 useBaseQuery) makes its observer once, with the
// client of the render it first appears in, and on every render after that
// hands it the options defaulted by the client of THAT render. These tests
// drive an observer the same way, without a DOM.
//
// react-query never polls where there is no window (it takes that for a
// server), so a window is stood in before it is loaded.
vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });

/** @type {typeof import('@tanstack/react-query')} */ let RQ;
/** @type {typeof import('./PaneScope')} */ let PS;
beforeAll(async () => {
  RQ = await import('@tanstack/react-query');
  PS = await import('./PaneScope');
});

describe('a page that first mounts while its sheet is folded', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('fetches once its sheet is opened, polls, and honours invalidation', async () => {
    const client = new RQ.QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
    const resting = PS.restingClient(client);
    let calls = 0;
    const options = { queryKey: ['page', 'figures'], queryFn: async () => { calls += 1; return calls; }, refetchInterval: 1_000 };

    // Folded: the observer is made with the resting client, and stays at rest.
    const observer = new RQ.QueryObserver(/** @type {any} */ (resting), resting.defaultQueryOptions(options));
    const stop = observer.subscribe(() => {});
    observer.setOptions(resting.defaultQueryOptions(options));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toBe(0);
    await client.invalidateQueries({ queryKey: ['page'] });
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toBe(0);

    // Opened: the same observer is handed options defaulted by the real client.
    observer.setOptions(client.defaultQueryOptions(options));
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toBe(1);
    expect(observer.getCurrentResult().data).toBe(1);

    // It polls.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toBe(2);

    // It honours invalidation.
    await client.invalidateQueries({ queryKey: ['page'] });
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toBe(3);

    stop();
    client.clear();
  });

  it('a folded sheet still puts a fresh query at rest', () => {
    const client = new RQ.QueryClient();
    const resting = PS.restingClient(client);
    const o = resting.defaultQueryOptions({ queryKey: ['x'], queryFn: async () => 1, refetchInterval: 500 });
    expect(o.enabled).toBe(false);
    expect(o.refetchInterval).toBe(false);
    expect(o._defaulted).toBe(true);
  });
});
