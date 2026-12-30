// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/lib/AuthContext';
import Users from './Users';
import Notifications from './Notifications';

const vendors = { applications: [{ id: 'v1', legalName: 'Legacy Applicant' }], pagination: { total: 31 } };
const accounts = { accounts: [{ id: 'a1', methodType: 'BANK_TRANSFER' }] };
const users = '/api/admin/users';
const kyc = '/api/admin/kyc/pending';
const applications = '/api/vendor/applications';
const tradeAccounts = '/api/admin/trade-accounts/pending';
const attention = '/api/admin/system-health/attention';
const replies = {
  [users]: { data: { users: [{ id: 4, username: 'ama', role: 'USER' }], pagination: { totalCount: 1 } } },
  [kyc]: { applications: [{ id: 4, username: 'ama', legalName: 'Ama Mensah' }], pagination: { total: 1 } },
  [applications]: vendors,
  [tradeAccounts]: accounts,
  [attention]: { data: { items: [
    { key: 'vendors', label: 'Vendor applications', count: 31 },
    { key: 'businesses', label: 'Business approvals', count: 2 },
    { key: 'tradeDisputes', label: 'Disputes to resolve', count: 1 },
  ] } },
  '/api/admin/disputes': { disputes: [] },
  '/api/admin/disputes/resolutions': { data: [] },
  '/api/admin/escrow-disputes': { disputes: [], pagination: {} },
  '/api/admin/withdrawals/pending': { data: { pending: [] } },
  '/api/admin/payouts/needs-review': { withdrawals: [] },
  '/api/admin/war-room/alerts': { data: { alerts: [] } },
  '/api/admin/proof-of-residency/queue': { data: { queue: [] } },
};
const requests = vi.fn(async (url) => {
  const path = new URL(url, window.location.href).pathname;
  if (!replies[path]) throw new Error(`Unexpected request to ${path}`);
  return new Response(JSON.stringify({ success: true, ...replies[path] }), { headers: { 'Content-Type': 'application/json' } });
});
const visits = (path) => requests.mock.calls.filter(([url]) => new URL(url, window.location.href).pathname === path).length;
const admin = { id: 1, role: 'SUPER_ADMIN', rights: 'known', permissions: ['*'] };
let client;

beforeEach(() => {
  vi.stubEnv('VITE_ADMIN_USDC', '');
  vi.stubGlobal('fetch', requests);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  client.clear();
  requests.mockClear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function openPage(path) {
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={/** @type {any} */ ({ user: admin, isAuthenticated: true })}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/users" element={<Users />} />
            <Route path="/notifications" element={<Notifications />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe('P2P onboarding queues in a cedi-only build', () => {
  it.each(['vendors', 'trade-accounts'])('opens People for an old %s link and only refreshes active queues', async (tab) => {
    client.setQueryData(['compliance', 'vendor-apps'], vendors);
    client.setQueryData(['compliance', 'trade-accounts'], accounts);
    openPage(`/users?tab=${tab}`);
    await screen.findByTestId('users-table');
    expect(screen.getByRole('tab', { selected: true }).textContent).toContain('People');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByTestId('page-head').textContent).not.toMatch(/vendor|trade account|31/i);
    fireEvent.click(screen.getByRole('tab', { name: /IDs to check/ }));
    const queue = await screen.findByTestId('kyc-queue');
    expect(queue.textContent).toContain('Ama Mensah');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(visits(kyc)).toBe(2));
    expect(visits(users)).toBe(2);
    expect(visits(applications)).toBe(0);
    expect(visits(tradeAccounts)).toBe(0);
    expect(screen.queryByTestId('vendor-queue')).toBeNull();
    expect(screen.queryByTestId('trade-account-queue')).toBeNull();
  });

  it('preserves the KYC deep link without promising a vendor role', async () => {
    openPage('/users?tab=kyc');
    const queue = await screen.findByTestId('kyc-queue');
    fireEvent.click(within(queue).getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('signed out everywhere');
    expect(dialog.textContent).not.toMatch(/vendor|new role/i);
    expect(visits(applications)).toBe(0);
    expect(visits(tradeAccounts)).toBe(0);
  });

  it('ignores stale vendor notifications but keeps marketplace approvals and dispute links', async () => {
    client.setQueryData(['ops', 'vendor-applications'], { items: vendors.applications, total: 31 });
    openPage('/notifications');
    expect((await screen.findByTestId('system-queue-businesses')).getAttribute('href')).toBe('/business-kyb');
    expect(screen.getByTestId('system-queue-tradeDisputes').getAttribute('href')).toBe('/war-room');
    await screen.findByTestId('note-kyc:4');
    expect(screen.queryByTestId('system-queue-vendors')).toBeNull();
    expect(screen.queryByTestId('note-vendor:v1')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Vendors' })).toBeNull();
    expect(screen.queryByTestId('notes-failed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(visits(attention)).toBe(2));
    expect(visits(kyc)).toBe(2);
    expect(visits(applications)).toBe(0);
  });

  it('can still follow a vendor notification and refresh both queues in an explicitly enabled build', async () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    openPage('/notifications');
    const note = await screen.findByTestId('note-vendor:v1');
    expect((await screen.findByTestId('system-queue-vendors')).getAttribute('href')).toBe('/users?tab=vendors');
    fireEvent.click(within(note).getByRole('button', { name: /Legacy Applicant/ }));
    fireEvent.click(within(note).getByRole('button', { name: 'Open users and KYC' }));
    expect((await screen.findByTestId('vendor-queue')).textContent).toContain('Legacy Applicant');
    expect(screen.getByTestId('page-head').textContent).toContain('31 asking to be vendors');
    fireEvent.click(screen.getByRole('tab', { name: /Trade accounts/ }));
    expect((await screen.findByTestId('trade-account-queue')).textContent).toContain('Bank transfer');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(visits(tradeAccounts)).toBe(2));
    expect(visits(applications)).toBe(3);
  });
});
