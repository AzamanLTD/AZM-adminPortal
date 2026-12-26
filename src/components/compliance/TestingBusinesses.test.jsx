// Azaman's own testing businesses: creating the five, the testing switch, the
// name, and taking one down.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readBusinessesPage, readTestingCreated, readTestingVerticals } from '@/lib/readers/compliance';
import Businesses from '@/pages/Businesses';
import BusinessDetail from '@/pages/BusinessDetail';
import { StepLine, TestingBusinesses, TestingCard, createEach, standingWords } from './TestingBusinesses';

const SUGGESTED = [['EAT', 'Azaman Eats'], ['SHOP', 'Azaman Shop'], ['STAY', 'Azaman Stay'], ['RIDE', 'Azaman Ride'], ['FUEL', 'Azaman Fuel']];
const vertical = ([v, suggestedName], more = {}) => ({ vertical: v, category: 'X', suggestedName, available: true, business: null, takenDown: null, ...more });
const EATS = { id: 'bp-1', bizId: 'BIZ-100000001', businessName: 'Azaman Eats' };
const answer = (first = {}) => ({ success: true, verticals: SUGGESTED.map((s, i) => vertical(s, i === 0 ? first : {})) });
const rights = (can = true) => ({ can: () => can, why: () => (can ? null : 'Your admin role does not hold business.manage.'), heard: vi.fn() });
const created = (business, starter = { made: ['branch', 'products', 'storefront'], missing: [] }) => ({ success: true, business: { ...business, isTesting: true }, starter });

const page = (node, data = {}, path = '/') => {
  const qc = new QueryClient();
  for (const [key, value] of Object.entries(data)) qc.setQueryData(JSON.parse(key), value);
  return renderToStaticMarkup(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}>{node}</MemoryRouter></QueryClientProvider>);
};
const TESTING = JSON.stringify(['compliance', 'testing']);

describe('reading the server', () => {
  it('reads the five verticals, and refuses a shape it does not know', () => {
    const read = readTestingVerticals(answer({ business: EATS }));
    expect(read?.map((v) => [v.vertical, v.suggestedName, v.business?.bizId ?? null])).toEqual(SUGGESTED.map(([v, n], i) => [v, n, i === 0 ? EATS.bizId : null]));
    expect(readTestingVerticals({ success: true })).toBeNull();
  });
  it('a creation counts only when the server says it is a testing business', () => {
    expect(readTestingCreated(created(EATS))).toMatchObject({ made: ['branch', 'products', 'storefront'], missing: [] });
    expect(readTestingCreated({ ...created(EATS), business: { ...EATS, isTesting: false } })).toBeNull();
    expect(readTestingCreated({ success: true })).toBeNull();
  });
  it('the mark is unknown, not "no", from a server that does not send it', () => {
    const list = (b) => readBusinessesPage({ businesses: [{ ...EATS, ...b }], total: 1 })?.rows[0].isTesting;
    expect([list({ isTesting: true }), list({ isTesting: false }), list({})]).toEqual([true, false, null]);
  });
});

describe('creating them', () => {
  it('goes one by one, and one failure does not stop the rest', async () => {
    const seen = [];
    const create = vi.fn(async ({ vertical: v }) => {
      if (v === 'SHOP') throw new Error('Already there.');
      return created({ ...EATS, bizId: `BIZ-${v}` }, { made: ['branch'], missing: v === 'STAY' ? ['rooms'] : [] });
    });
    const refused = vi.fn();
    await createEach({ wanted: ['EAT', 'SHOP', 'STAY'].map((v) => ({ vertical: v, businessName: `Mine ${v}` })), create, put: (v, s) => seen.push([v, s.state]), refused });
    expect(create.mock.calls.map(([b]) => b)).toEqual([{ vertical: 'EAT', businessName: 'Mine EAT' }, { vertical: 'SHOP', businessName: 'Mine SHOP' }, { vertical: 'STAY', businessName: 'Mine STAY' }]);
    expect(seen).toEqual([
      ['EAT', 'waiting'], ['SHOP', 'waiting'], ['STAY', 'waiting'],
      ['EAT', 'making'], ['EAT', 'made'], ['SHOP', 'making'], ['SHOP', 'failed'], ['STAY', 'making'], ['STAY', 'made'],
    ]);
    expect(refused).toHaveBeenCalledTimes(1);
  });
  it('an answer without the business is a failure, never "created"', async () => {
    const last = {};
    await createEach({ wanted: [{ vertical: 'EAT', businessName: 'A name' }], create: async () => ({ success: true }), put: (v, s) => { last[v] = s; } });
    expect(last.EAT.state).toBe('failed');
  });
  it('says what was added and what was not', () => {
    const html = renderToStaticMarkup(<StepLine step={{ state: 'made', made: ['branch', 'storefront'], missing: ['rooms'] }} />);
    expect(html).toContain('Created with a branch, a published storefront.');
    expect(html).toContain('Could not add rooms.');
    expect(renderToStaticMarkup(<StepLine step={{ state: 'failed', message: 'Already there.' }} />)).toContain('Not created. Already there.');
  });
});

describe('the section on the Businesses page', () => {
  const section = (data, can = true) => page(<TestingBusinesses rights={rights(can)} onBringBack={() => {}} />, data);
  it('shows the one a vertical has, the one taken down, and the ones not made', () => {
    const html = section({ [TESTING]: { success: true, verticals: [vertical(SUGGESTED[0], { business: EATS }), vertical(SUGGESTED[1], { takenDown: { ...EATS, businessName: 'Old shop' } }), vertical(SUGGESTED[2])] } });
    expect(html).toContain('href="/businesses/BIZ-100000001"');
    expect(html).toMatch(/Old shop<\/a><span class="tb-tile__says">Taken down/);
    expect(html).toContain('Bring back');
    expect(html).toContain('Not created yet');
    expect(html).toContain('Create</');
  });
  it('offers no creation when all five are there', () => {
    expect(section({ [TESTING]: { success: true, verticals: SUGGESTED.map((s) => vertical(s, { business: EATS })) } })).not.toContain('Create</');
  });
  it('an admin without business.manage is told why', () => {
    const html = section({}, false);
    expect(html).toContain('does not hold business.manage');
    expect(html).not.toContain('Create</');
  });
});

describe('the switch on a business\'s page', () => {
  const card = (props) => page(<TestingCard bizId="BIZ-1" name="Azaman Eats" testing verified={false} rights={rights()} {...props} />);
  it('a testing one can be renamed and unmarked', () => {
    const html = card({});
    expect(html).toContain('Change name');
    expect(html).toContain('Remove mark');
  });
  it('a verified one cannot be marked, and only a testing one is renamed', () => {
    const html = card({ testing: false, verified: true });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Mark as testing/);
    expect(html).not.toContain('Change name');
  });
  it('is not drawn when the server did not say', () => { expect(card({ testing: null })).toBe(''); });
});

describe('taking down', () => {
  it('a testing business is taken down and brought back; any other is suspended, with a reason', () => {
    expect(standingWords({ isTesting: true, businessName: 'Azaman Eats' })).toMatchObject({ suspend: 'Take down', back: 'Bring back', reason: 'optional' });
    expect(standingWords({ isTesting: false, businessName: 'Makola Fabrics' })).toMatchObject({ suspend: 'Suspend', back: 'Reinstate', reason: 'required' });
  });
  it('both pages carry the tag, and a testing business has no featured card', () => {
    const list = { success: true, businesses: [{ ...EATS, isTesting: true, kybStatus: 'UNVERIFIED', isSuspended: false }], total: 1, page: 1, pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } };
    const all = page(<Businesses />, { [JSON.stringify(['compliance', 'businesses', 1, { limit: '20' }])]: list });
    expect(all).toMatch(/Azaman Eats<\/a><span class="f-tag f-tag--info[^>]*>.*?Testing/);
    const one = page(<Routes><Route path="/businesses/:bizId" element={<BusinessDetail />} /></Routes>, {
      [JSON.stringify(['compliance', 'business', 'row', EATS.bizId])]: list,
      [JSON.stringify(['compliance', 'business', 'profile', EATS.id])]: { success: true, business: { ...EATS, user: null, locations: [], products: [], _count: {}, isFeatured: false } },
    }, `/businesses/${EATS.bizId}`);
    expect(one).toContain('data-testid="testing"');
    expect(one).not.toContain('data-testid="featured"');
  });
});
