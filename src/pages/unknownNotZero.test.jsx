// A figure the server did not send is drawn as a dash, never as 0. A real 0 the server
// sent stays 0.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BusinessDetail from './BusinessDetail';
import { reviewsText } from '@/components/UserDetailDrawer';
import { batchSummary } from './Config';
import { azamanKeeps, typedNumber } from './FeeEngine';

const ROW = { id: 'bp-1', bizId: 'BIZ-100000001', businessName: 'Ama Owusu Fabrics', kybStatus: 'VERIFIED', isSuspended: false, totalEscrows: 4, completedEscrows: 3, totalVolume: 320.75 };
const list = { success: true, businesses: [ROW], total: 1, page: 1, pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } };

function businessPage(profile) {
  const qc = new QueryClient();
  qc.setQueryData(['compliance', 'business', 'row', 'BIZ-100000001'], list);
  qc.setQueryData(['compliance', 'business', 'profile', 'bp-1'], { success: true, business: { ...ROW, user: null, locations: [], products: [], _count: {}, ...profile } });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/businesses/BIZ-100000001']}>
        <Routes><Route path="/businesses/:bizId" element={<BusinessDetail />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('business page: rating', () => {
  it('is a dash when there are reviews but the server sent no average', () => {
    const html = businessPage({ reviewCount: 3 });
    expect(html).toContain('>—<');
    expect(html).not.toContain('0.00 ★');
  });
  it('shows the average the server sent, and a real 0 average as 0.00', () => {
    expect(businessPage({ reviewCount: 3, averageRating: 4.5 })).toContain('4.50 ★');
    expect(businessPage({ reviewCount: 3, averageRating: 0 })).toContain('0.00 ★');
  });
});

describe('user drawer: reviews', () => {
  it('does not say "0 bad" when the server sent no count of bad reviews', () => {
    expect(reviewsText({ positiveReviews: 5 })).toBe('5 good · — bad');
  });
  it('says 0 bad when the server sent 0, and nothing when no review figures came', () => {
    expect(reviewsText({ positiveReviews: 5, negativeReviews: 0 })).toBe('5 good · 0 bad');
    expect(reviewsText({})).toBeNull();
  });
});

describe('payout batch: what it did', () => {
  it('shows a dash for a count the server did not send', () => {
    expect(batchSummary({ ran: true, processed: 4 })).toBe('4 paid, — flagged for review, — waiting on the provider.');
  });
  it('keeps real zeros', () => {
    expect(batchSummary({ ran: true, processed: 0, flagged: 0, unknownOutcome: 0 })).toBe('0 paid, 0 flagged for review, 0 waiting on the provider.');
  });
});

describe('fee engine: the split notes', () => {
  it('a blank or unreadable box has no split (a dash), never "keeps 100%"', () => {
    expect(typedNumber('')).toBeNull();
    expect(typedNumber(undefined)).toBeNull();
    expect(typedNumber('abc')).toBeNull();
    expect(azamanKeeps('')).toBe('—');
    expect(azamanKeeps('x')).toBe('—');
  });
  it('keeps a typed 0 as 0 (the vendor takes nothing off the fee, Azaman keeps all)', () => {
    expect(typedNumber('0')).toBe(0);
    expect(azamanKeeps('0')).toBe('100%');
    expect(azamanKeeps('60')).toBe('40%');
  });
});
