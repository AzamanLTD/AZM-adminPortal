// The Overview, drawn on the server with every read replaced by a chosen state:
// what an admin sees while the server is down, slow or refusing.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

const q = (over = {}) => ({ data: undefined, error: null, isPending: true, isError: false, isFetching: false, refetch: () => {}, ...over });
const h = vi.hoisted(() => ({ mode: 'down' }));

const down = () => ({ failed: true, loading: false, error: new Error('Network down'), value: undefined, refetch: () => {} });
const waitingRead = (value) => ({ failed: false, loading: false, error: null, value, refetch: () => {} });
const pick = (value) => (h.mode === 'down' ? down() : waitingRead(value));

vi.mock('@/lib/useAdminData', () => ({
  useStats: () => q(h.mode === 'down' ? { isPending: false, isError: true, error: new Error('Network down') }
    : { isPending: false, data: { totalUsers: 1200, activeDisputes: 2, totalFiatVolume: 90000, fiatVolume24h: 5400.5, cryptoVolume24h: 300, currencies: { fiat: 'GHS', crypto: 'USDC' } } }),
  useSystemHealth: () => q(h.mode === 'down' ? { isPending: false, isError: true, error: new Error('Network down') } : { isPending: true }),
  useProfitBreakdown: () => q(h.mode === 'down' ? { isPending: false, isError: true, error: new Error('Network down') } : { isPending: true }),
  usePaidToday: () => q(h.mode === 'down' ? { isPending: false, isError: true, error: new Error('Network down') }
    : { isPending: false, data: { confirmed: { payments: 12, amountGhs: '1840.50' }, waiting: { payments: 3, amountGhs: '96.00' }, byVertical: [{ key: 'EAT', payments: 12, amountGhs: '1840.50' }] } }),
  useDineInOverview: () => q(h.mode === 'down' ? { isPending: false, isError: true, error: new Error('Network down') } : { isPending: true }),
}));
vi.mock('@/lib/readers/ops.hooks', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return {
    ...real,
    useDisputeQueue: () => pick({ items: [], total: 0, hasMore: false }),
    useOpenDisputeCount: () => pick(2),
    useEscrowStatusCounts: () => pick({ PENDING: 1, ASSIGNED: 0, UNDER_REVIEW: 0, RESOLVED: 5 }),
    usePendingWithdrawalCount: () => pick(0),
    useNeedsReviewCount: () => pick(0),
    usePendingKycCount: () => pick(7),
    useKybWaiting: () => pick({ count: 3, more: false }),
    useAuditPage: () => pick({ rows: [{ id: '1', at: null, who: 'Ama', action: 'APPROVE_KYC', targetType: 'USER', targetId: '9' }] }),
  };
});
// Sixty days, the last one with 7 people, 2 businesses and 12 payments.
const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 9, 28 + i)).toISOString().slice(0, 10));
const line = (last) => days.map((_, i) => (i === days.length - 1 ? last : 1));
vi.mock('@/lib/readers/board.hooks', () => ({
  BOARD_DAYS: 60,
  usePlatformDays: () => pick({
    days, people: { total: 1200, seenToday: 41, seenThisWeek: 300, joined: line(7) }, businesses: { total: 88, verified: 30, joined: line(2) },
    orders: { byDay: line(9), byVertical: { eat: line(9), shop: line(0), stay: line(0), ride: line(0) } },
  }),
  usePaidDays: () => pick({ byDay: [{ key: days[59], payments: 12, amountGhs: '1840.50' }], byVertical: [{ key: 'EAT', payments: 12, amountGhs: '1840.50' }], confirmed: { payments: 12, amountGhs: '1840.50' }, waiting: { payments: 3, amountGhs: '96.00' } }),
  usePaidSpan: () => pick({ byDay: [], byVertical: [{ key: 'EAT', payments: 12, amountGhs: '1840.50' }], confirmed: { payments: 12, amountGhs: '1840.50' }, waiting: { payments: 3, amountGhs: '96.00' } }),
}));
vi.mock('@/lib/adminSocket', () => ({ getAdminSocket: () => null }));

const { default: Overview } = await import('./Overview');
const draw = () => renderToStaticMarkup(<MemoryRouter><Overview /></MemoryRouter>);

describe('Overview with the server unreachable', () => {
  h.mode = 'down';
  const out = draw();
  it('shows every section and every one of the five verticals', () => {
    for (const id of ['ov-needs', 'ov-money', 'ov-platform', 'ov-verification', 'ov-disputes', 'ov-verticals', 'ov-audit']) expect(out).toContain(`data-testid="${id}"`);
    for (const v of ['eat', 'shop', 'stay', 'ride', 'fuel']) expect(out).toContain(`data-testid="ov-vt-${v}"`);
    expect(out).not.toMatch(/real estate/i);
  });
  it('says nothing is waiting never, and counts no queue as empty', () => {
    expect(out).not.toContain('Nothing is waiting');
    expect(out).toContain('not checked');
  });
  it('draws no figure as 0 or as an empty list', () => {
    expect(out).not.toMatch(/GH₵ 0\.00|\$0\.00/);
    expect(out).not.toContain('No trade is in dispute');
    expect(out).not.toContain('No audit events yet');
    expect(out).toContain('ov-health-failed');
    expect(out).toContain('The server did not answer');
  });
});

describe('Overview with answers', () => {
  h.mode = 'up';
  const out = draw();
  it('lists what waits, biggest first, with the server counts', () => {
    expect(out).toContain('data-state="waiting"');
    const kycAt = out.indexOf('ov-chip-kyc');
    const kybAt = out.indexOf('ov-chip-kyb');
    expect(kycAt).toBeGreaterThan(-1);
    expect(kycAt).toBeLessThan(kybAt);
  });
  it('shows the cedi volume in cedis as sent, and the unread ones as dashes', () => {
    expect(out).toContain('GH₵ 5,400.50');
    expect(out).toContain('Eat');
    expect(out).toContain('Orders are not reported for this vertical yet.');
    expect(out).toContain('GH₵ 1,840.50');
    expect(out).toContain('12 confirmed. 3 more wait for the business to answer.');
  });
  it('shows the newest audit event', () => {
    expect(out).toContain('Ama');
  });
});
