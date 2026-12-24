// Every page an admin can open, drawn as it stands before an answer comes,
// with the switch for USDC off: no page may speak of crypto on its own account.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/lib/AuthContext';
import { CryptoOnly } from '@/components/CryptoOnly';
import ExecutiveControlPlane from './ExecutiveControlPlane';

afterEach(() => vi.unstubAllEnvs());
const CRYPTO = /USDC|USDT|crypto|polygon|tatum|binance|on-?chain|stablecoin|\bgas fee|\$\d/i;
const ADMIN = { id: 1, fullName: 'Ama Owusu', role: 'SUPER_ADMIN', rights: 'known', permissions: ['*'] };
/** @param {any} node @param {(qc: QueryClient) => void} [seed] */
function draw(node, seed) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seed?.(qc);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={/** @type {any} */ ({ user: ADMIN, isAuthenticated: true })}><MemoryRouter>{node}</MemoryRouter></AuthContext.Provider>
    </QueryClientProvider>,
  );
}

const pages = import.meta.glob(['./*.jsx', '!./*.test.jsx', '!./FeeEngine.jsx', '!./FeeProfiles.jsx', '!./Login.jsx']);

describe('with the switch off', () => {
  it.each(Object.keys(pages))('%s says nothing of crypto', async (path) => {
    const { default: Page } = /** @type {any} */ (await pages[path]());
    const html = draw(<Page />);
    expect(html.length).toBeGreaterThan(50);
    expect(html.match(CRYPTO)?.[0] ?? null).toBeNull();
  }, 60_000);

  it('a page only about USDC says plainly that it is not in use, and points to the Fee lab', () => {
    const html = draw(<CryptoOnly title="Fee engine"><p>the old page</p></CryptoOnly>);
    expect(html).toContain('not in use while Azaman works in cedis only');
    expect(html).toContain('href="/fee-lab"');
    expect(html).not.toContain('the old page');
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    expect(draw(<CryptoOnly title="Fee engine"><p>the old page</p></CryptoOnly>)).toContain('the old page');
  });

  it('the Executive view leaves its USDC figures out instead of calling them cedis', () => {
    const html = draw(<ExecutiveControlPlane />, (qc) => qc.setQueryData(['control-plane', 'executive-summary'], {
      generatedAt: '2026-12-24T09:00:00.000Z', workforce: { totalStaff: 4, activeStaff: 3, onlineStaff: 1, activeAdmins: 2 }, disputes: { open: 1, byStatus: { PENDING: 1 } },
      treasury: { balanceUsdc: 1234, updatedAt: '2026-12-24T08:00:00.000Z' }, exceptions: { exceptionCount: 0, pendingCount: 0, failedCount: 0, frozenDisputeCount: 0 }, profit: { last24hUsdc: 25000, last7dUsdc: 90000 },
    }));
    expect(html).not.toMatch(/1,234|25,000|90,000/);
    expect(html).not.toMatch(CRYPTO);
  });
});
