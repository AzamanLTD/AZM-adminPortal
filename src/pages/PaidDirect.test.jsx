// The page of money paid straight to businesses: what it reads, and what it
// says when a figure is missing. Drawn on the server with the read replaced.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { answerWord, becauseWord, everyDay, kindWord, methodWord, periodDays, readPaidHistory, readPaidProblems, readPaidRefunds, readPaidRows, readPaidTotals } from '@/lib/readers/paidDirect';
import { verticalFigures } from '@/lib/overview';

const sum = (payments, amountGhs) => ({ payments, amountGhs });
const TOTALS = {
  success: true, source: 'OUTSIDE', currency: 'GHS', from: '2026-12-23', to: '2026-12-25',
  confirmed: { ...sum(3, '410.50'), takenBack: sum(1, '20.00') },
  byDay: [{ day: '2026-12-23', ...sum(1, '10.50') }, { day: '2026-12-25', ...sum(2, '400.00') }],
  byVertical: [{ vertical: 'EAT', ...sum(2, '400.00') }, { vertical: 'RIDE', ...sum(1, '10.50') }],
  byMethod: [{ method: 'MOMO', ...sum(3, '410.50') }],
  byBusiness: [{ id: 1, bizId: 'BIZ-1', name: 'Osu Kitchen', ...sum(3, '410.50') }],
  unconfirmed: sum(2, '75.00'), refundsOwed: sum(0, '0.00'), generatedAt: '2026-12-25T06:00:00.000Z',
};

const h = vi.hoisted(() => ({ query: {} }));
vi.mock('@/components/forge', async (importOriginal) => {
  const Pass = (/** @type {any} */ { children }) => children ?? null;
  return { .../** @type {any} */ (await importOriginal()), Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass };
});
vi.mock('@tanstack/react-query', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), useQuery: () => h.query }));
const { default: PaidDirect, BillHistory } = await import('./PaidDirect');
const draw = (query) => { h.query = { data: undefined, error: null, isPending: false, isError: false, isFetching: false, refetch: () => {}, ...query }; return renderToStaticMarkup(<MemoryRouter><PaidDirect /></MemoryRouter>); };

describe('reading the answers', () => {
  it('keeps the exact amounts', () => {
    const t = readPaidTotals(TOTALS);
    expect(t.confirmed).toEqual({ payments: 3, amountGhs: '410.50' });
    expect(t.takenBack.amountGhs).toBe('20.00');
    expect(t.businesses).toEqual([{ bizId: 'BIZ-1', name: 'Osu Kitchen', payments: 3, amountGhs: '410.50' }]);
  });
  it('is not a page of zeros when the answer is not understood', () => {
    expect(readPaidTotals({ success: true })).toBe(null);
    expect(readPaidTotals({ ...TOTALS, currency: 'USDC' })).toBe(null);
    expect(readPaidTotals({ ...TOTALS, confirmed: { payments: 3 } })).toBe(null);
    expect(readPaidTotals({ ...TOTALS, byDay: [{ day: 'Monday', ...sum(1, '1.00') }] })).toBe(null);
    expect(readPaidRows({ rows: [{ billId: 'a' }] })).toBe(null);
    expect(readPaidRefunds({ refunds: [{ billId: 'a', kind: 'ORDER', state: 'DONE' }] })).toBe(null);
  });
  it('a missing side figure is unknown, and the rest still shows', () => {
    const t = readPaidTotals({ ...TOTALS, unconfirmed: undefined });
    expect(t.waiting).toBe(null);
    expect(t.confirmed.payments).toBe(3);
  });
  it('shows a quiet day between two others', () => {
    expect(everyDay(readPaidTotals(TOTALS)).map((d) => [d.day, d.amount])).toEqual([['2026-12-23', 10.5], ['2026-12-24', 0], ['2026-12-25', 400]]);
    expect(periodDays(7, Date.parse('2026-12-25T23:59:00Z'))).toEqual({ from: '2026-12-19', to: '2026-12-25' });
  });
  it('says the server’s codes in words', () => {
    expect([kindWord('TABLE_SHARE'), methodWord('MOMO'), methodWord('UNKNOWN'), kindWord('NEW_KIND')]).toEqual(['Part of a table bill', 'Mobile money', 'Not said', 'New kind']);
  });
});

describe('the page', () => {
  beforeEach(() => { h.query = {}; });
  it('shows what was confirmed and keeps what waits apart', () => {
    const out = draw({ data: readPaidTotals(TOTALS) });
    expect(out).toContain('GH₵ 410.50');
    expect(out).toContain('GH₵ 75.00');
    expect(out).toContain('Not counted as confirmed.');
    expect(out).toContain('href="/businesses/BIZ-1"');
    expect(out).not.toMatch(/USDC|\$/);
  });
  it('a failure is a failure, never a 0', () => {
    const out = draw({ isError: true, error: new Error('Network down') });
    expect(out).toContain('paid-failed');
    expect(out).not.toMatch(/GH₵ 0\.00/);
    expect(out).not.toContain('No payment was confirmed');
  });
  it('a refusal names itself', () => {
    const out = draw({ isError: true, error: Object.assign(new Error('Not permitted'), { status: 403 }) });
    expect(out).toContain('data-state="refused"');
  });
  it('a period without a payment says so', () => {
    const none = { ...TOTALS, confirmed: { ...sum(0, '0.00'), takenBack: sum(0, '0.00') }, byDay: [], byVertical: [], byMethod: [], byBusiness: [] };
    expect(draw({ data: readPaidTotals(none) })).toContain('No payment was confirmed in this period');
  });
});

describe('the five verticals on the Overview', () => {
  it('a vertical the answer leaves out had none; an unread answer is unknown', () => {
    const f = verticalFigures(undefined, { value: readPaidTotals(TOTALS) });
    expect(f.eat.paid).toEqual({ payments: 2, amountGhs: '400.00' });
    expect(f.fuel.paid).toEqual({ payments: 0, amountGhs: '0.00' });
    expect(verticalFigures(undefined, { failed: true }).eat.paid).toBe(null);
    expect(verticalFigures(undefined).shop.paid).toBe(null);
  });
});

describe('a payment the business says did not come', () => {
  const PROBLEM = { kind: 'ORDER', billId: 'o-9', reference: 'AZM-1', settled: false, amountGhs: '250.00', receivedGhs: '40.00', method: 'MOMO', proofs: 2, answer: { reason: 'LESS', note: 'Only 40', at: '2026-12-24T10:00:00.000Z' }, business: { bizId: 'BIZ-1', name: 'Osu Kitchen' }, customer: { username: 'efua' } };
  it('keeps what each side said, and an unknown shape is not an empty list', () => {
    expect(readPaidProblems({ problems: [PROBLEM], more: false }).rows[0]).toMatchObject({ amountGhs: '250.00', receivedGhs: '40.00', reason: 'LESS', note: 'Only 40', customer: 'efua' });
    expect(answerWord('LESS')).toBe('Less came');
    expect(becauseWord('MOMO')).toBe('Mobile money');
    expect(readPaidProblems({ problems: [{ billId: 'a' }] })).toBe(null);
    expect(readPaidProblems({})).toBe(null);
  });
  it('a server that does not count them shows no card for them, never a 0', () => {
    expect(draw({ data: readPaidTotals(TOTALS) })).not.toContain('paid-problems');
    expect(draw({ data: readPaidTotals({ ...TOTALS, problems: { payments: 2, amountGhs: '310.00' } }) })).toContain('310.00');
  });
  it('the record says when a step of it was changed later', () => {
    const steps = [{ hash: 'a', username: 'efua', action: 'PROOF_SENT', amount: '250.00', reason: 'PICTURE', at: '2026-12-24T09:00:00.000Z' }];
    const story = (intact) => { h.query = { data: readPaidHistory({ reference: 'AZM-1', intact, history: steps }), isPending: false, isError: false, error: null, refetch: () => {} }; return renderToStaticMarkup(<MemoryRouter><BillHistory kind="ORDER" billId="o-9" title="AZM-1" onClose={() => {}} /></MemoryRouter>); };
    expect(story(true)).toContain('Customer sent proof');
    expect(story(true)).not.toContain('was changed after');
    expect(story(false)).toContain('was changed after it was written');
    expect(readPaidHistory({ history: steps })).toBe(null);
  });
});
