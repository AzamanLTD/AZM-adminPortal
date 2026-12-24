import { describe, expect, it, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ExecutiveControlPlane from './ExecutiveControlPlane';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

const SUMMARY = {
  generatedAt: '2026-11-30T09:00:00.000Z',
  workforce: { totalStaff: 4, activeStaff: 3, onlineStaff: 1, activeAdmins: 2 },
  disputes: { open: 1, byStatus: { PENDING: 1 } },
  treasury: { balanceUsdc: 1200, updatedAt: '2026-11-30T08:00:00.000Z' },
  exceptions: { exceptionCount: 0, pendingCount: 0, failedCount: 0, frozenDisputeCount: 0 },
  // A raw sum of the profit log: withdrawal principal and liquidations included.
  profit: { last24hUsdc: 25000, last7dUsdc: 90000 },
};
const revenue = (key, total) => ({
  sourceBreakdown: { EXIT_FEE: { totalUsdc: total, count: 3 } }, dailyPnl: [{ date: '2026-11-30', profit: total }],
  totalProfit: total, totalTransactions: 3, period: { key },
});

function render(seed) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seed(qc);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter><ExecutiveControlPlane /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('the Executive view\'s revenue', () => {
  it('shows revenue as the Revenue page counts it, never the raw profit log', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const html = render((qc) => {
      qc.setQueryData(['control-plane', 'executive-summary'], SUMMARY);
      qc.setQueryData(['admin', 'profit', '24h'], revenue('24h', 42.5));
      qc.setQueryData(['admin', 'profit', '7d'], revenue('7d', 310));
    });
    expect(html).toContain('Revenue, last 24 hours');
    expect(html).toContain('$42.50');
    expect(html).toContain('$310.00 over 7 days');
    expect(html).not.toContain('Profit, last 24 hours');
    expect(html).not.toContain('25,000');
  });

  it('a revenue figure not yet read is loading, never the profit log\'s', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const html = render((qc) => { qc.setQueryData(['control-plane', 'executive-summary'], SUMMARY); });
    expect(html).not.toContain('25,000');
    expect(html).toContain('Revenue, last 24 hours');
  });
});
