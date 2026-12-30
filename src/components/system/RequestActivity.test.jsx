// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { SystemView } from '@/pages/System';
import { AuthContext } from '@/lib/AuthContext';
import { admin } from '@/lib/api';
import { PaneActiveContext } from '@/lib/paneActive';
import { RequestActivity } from './RequestActivity';

const leader = { id: 4, rights: 'known', adminRole: 'SUPER_ADMIN', permissions: ['system.view'] };
const first = {
  id: 'a', method: 'POST', area: 'Accounts', at: '2026-12-30T10:02:01.000Z',
  durationMs: 14, signal: 'interrupted', status: null,
};
const events = [first, { ...first, id: 'b', area: 'Orders', signal: 'ok', status: 200 }];
const list = (rows) => ({ success: true, data: { windowSeconds: 900, events: rows } });
const ip = (address) => ({ success: true, data: { address } });
let client;
const page = (user = leader, active = true) => (
  <AuthContext.Provider value={{ user, isAuthenticated: !!user }}>
    <QueryClientProvider client={client}>
      <PaneActiveContext.Provider value={active}><RequestActivity /></PaneActiveContext.Provider>
    </QueryClientProvider>
  </AuthContext.Provider>
);
const open = () => fireEvent.click(screen.getByRole('button', { name: /Show details/ }));
const show = (row = 0) => fireEvent.click(screen.getAllByText('Show IP')[row]);

beforeEach(() => {
  client = new QueryClient();
  vi.spyOn(admin, 'recentRequests').mockResolvedValue(list(events));
  vi.spyOn(admin, 'requestAddress').mockResolvedValue(ip('192.0.2.12'));
});
afterEach(() => {
  cleanup();
  client.clear();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('recent requests', () => {
  it('requires known effective rights, even for an account with the wildcard', () => {
    const view = render(page(null));
    for (const change of [{ rights: 'unknown' }, { permissions: [] }, { adminRole: 'ADMIN', permissions: ['*'] }]) {
      view.rerender(page({ ...leader, ...change }));
      expect(screen.queryByText('Recent requests')).toBeNull();
    }
    view.rerender(page({ ...leader, permissions: ['*'] }));
    expect(screen.getByText('Recent requests')).toBeTruthy();
    expect(admin.recentRequests).not.toHaveBeenCalled();
  });

  it('reads only when open and visible, and never caches an address', async () => {
    admin.recentRequests.mockResolvedValue(list([{ ...first, address: '192.0.2.90' }]));
    const view = render(page(leader, false));
    open();
    expect(admin.recentRequests).not.toHaveBeenCalled();
    view.rerender(page());
    await screen.findByText('Interrupted');
    expect(screen.getByText('— No response')).toBeTruthy();
    expect(screen.getByText('10:02:01 UTC')).toBeTruthy();
    expect(admin.requestAddress).not.toHaveBeenCalled();
    show();
    await screen.findByText('192.0.2.12');
    expect(JSON.stringify(client.getQueriesData({}))).not.toContain('192.0.2.');
    act(() => focusManager.setFocused(false));
    expect(screen.queryByText('192.0.2.12')).toBeNull();
    act(() => focusManager.setFocused(true));
    await screen.findByText('Interrupted');
    expect(admin.requestAddress).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('192.0.2.12')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show less/ }));
    await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));
  });

  it('refreshes the visible sample once, preserves the filter and never renews an IP reveal', async () => {
    const overview = { refetch: vi.fn() };
    const attention = { refetch: vi.fn() };
    const view = active => (
      <AuthContext.Provider value={{ user: leader, isAuthenticated: true }}>
        <QueryClientProvider client={client}>
          <PaneActiveContext.Provider value={active}>
            <MemoryRouter>
              <SystemView tier="still" now={Date.now()} reach={null} overview={overview} attention={attention} />
            </MemoryRouter>
          </PaneActiveContext.Provider>
        </QueryClientProvider>
      </AuthContext.Provider>
    );
    const screenView = render(view(true));
    const refresh = () => fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    refresh();
    expect(admin.recentRequests).not.toHaveBeenCalled();
    open();
    await screen.findByText('Orders');
    expect(screen.getByText(/Sample received at/)).toBeTruthy();
    fireEvent.click(screen.getByText('Show issues only'));
    show();
    await screen.findByText('192.0.2.12');
    let finish;
    admin.recentRequests.mockReturnValueOnce(new Promise(done => { finish = done; }));
    refresh();
    refresh();
    await screen.findByText(/Refreshing sample/);
    expect(admin.recentRequests).toHaveBeenCalledTimes(2);
    await act(async () => finish(list([{ ...first, id: 'c', area: 'Stock' }, events[1]])));
    await screen.findByText('Stock');
    expect(screen.queryByText('Orders')).toBeNull();
    expect(screen.queryByText('192.0.2.12')).toBeNull();
    expect(admin.requestAddress).toHaveBeenCalledTimes(1);
    admin.recentRequests.mockRejectedValueOnce({ statusCode: 403 });
    refresh();
    await screen.findByText(/do not have access/i);
    refresh();
    expect(admin.recentRequests).toHaveBeenCalledTimes(3);
    expect(screen.queryByText('Stock')).toBeNull();
    screenView.rerender(view(false));
    refresh();
    expect(admin.recentRequests).toHaveBeenCalledTimes(3);
    expect(overview.refetch).toHaveBeenCalledTimes(6);
    expect(attention.refetch).toHaveBeenCalledTimes(6);
  });

  it('drops a late address when another event is selected and expires the disclosure', async () => {
    let resolve;
    admin.requestAddress.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    render(page());
    open();
    await screen.findByText('Orders');
    vi.useFakeTimers();
    show();
    show();
    await act(async () => resolve(ip('192.0.2.50')));
    expect(screen.queryByText('192.0.2.50')).toBeNull();
    expect(screen.getByText('192.0.2.12')).toBeTruthy();
    act(() => vi.advanceTimersByTime(15_000));
    expect(screen.queryByText('192.0.2.12')).toBeNull();
    expect(admin.requestAddress.mock.calls).toEqual([['a'], ['b']]);
  });

  it('removes private rows when a refresh fails or the role or account changes', async () => {
    const view = render(page());
    open();
    await screen.findByText('Orders');
    show();
    await screen.findByText('192.0.2.12');
    admin.recentRequests.mockRejectedValueOnce({ statusCode: 403 });
    await act(async () => { await client.invalidateQueries(); });
    await screen.findByText(/do not have access/i);
    expect(screen.queryByText('192.0.2.12')).toBeNull();
    expect(screen.queryByText('Orders')).toBeNull();
    expect(JSON.stringify(client.getQueriesData({}))).not.toContain('Orders');
    view.rerender(page({ ...leader, permissions: [] }));
    expect(screen.queryByText('Recent requests')).toBeNull();
    view.rerender(page());
    expect(screen.queryByText('Orders')).toBeNull();
    open();
    await screen.findByText('Orders');
    show();
    await screen.findByText('192.0.2.12');
    view.rerender(page(null));
    expect(screen.queryByText('192.0.2.12')).toBeNull();
  });

  it('distinguishes an expired request from a missing address and handles a refusal', async () => {
    admin.requestAddress.mockRejectedValueOnce({ statusCode: 404 }).mockResolvedValueOnce(ip(null)).mockRejectedValueOnce({ statusCode: 403 });
    render(page());
    open();
    await screen.findByText('Orders');
    show();
    await screen.findByText('— Request expired');
    show();
    await screen.findByText('— Not recorded');
    show();
    await screen.findByText(/do not have access/i);
    expect(screen.queryByText('Orders')).toBeNull();
  });

  it('separates process totals from sampled rows and closes a disclosure on filter change', async () => {
    const body = list(events);
    body.data.summary = {
      since: '2026-12-30T09:48:00.000Z', until: '2026-12-30T10:03:00.000Z',
      counts: { ok: 300, server_error: 93, denied: 70, interrupted: 1, rate_limited: 3,
        invalid_json: 1, slow: 4, rejected: 7, address: '192.0.2.50' },
    };
    admin.recentRequests.mockResolvedValue(body);
    render(page());
    open();
    await screen.findByText(/479 requests on this server/);
    expect(screen.getByText('Server error · 93')).toBeTruthy();
    expect(screen.getByText('Rate limited · 3')).toBeTruthy();
    expect(JSON.stringify(client.getQueriesData({}))).not.toContain('192.0.2.50');
    show();
    await screen.findByText('192.0.2.12');
    fireEvent.click(screen.getByText('Show issues only'));
    expect(screen.queryByText('Orders')).toBeNull();
    expect(screen.getByText('Accounts')).toBeTruthy();
    expect(screen.queryByText('192.0.2.12')).toBeNull();
    fireEvent.click(screen.getByText('Show all sampled requests'));
    expect(screen.getByText('Orders')).toBeTruthy();
    expect(screen.queryByText('192.0.2.12')).toBeNull();
    expect(admin.recentRequests).toHaveBeenCalledOnce();
  });

  it('keeps the sample without inventing totals from an incomplete summary', async () => {
    const body = list(events);
    body.data.summary = { counts: { ok: 30 } };
    admin.recentRequests.mockResolvedValue(body);
    render(page());
    open();
    await screen.findByText('Orders');
    expect(screen.getByText(/Full counts unavailable/)).toBeTruthy();
    expect(screen.queryByText(/requests on this server/)).toBeNull();
  });
});
