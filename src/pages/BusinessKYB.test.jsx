// Business KYB: approving a document is a decision, so it is confirmed first
// and goes out once. Drawn on the server; each forge Button is recorded with
// its handler and dialogs are drawn open (see WarRoom.test.jsx).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  /** @type {Array<{ label: string, onClick?: () => unknown }>} */
  buttons: [],
  reviewDoc: null,
  approve: null,
}));

vi.mock('@/components/forge', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const text = (/** @type {any} */ c) => (Array.isArray(c) ? c.map(text).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
  const Pass = (/** @type {any} */ { children }) => children ?? null;
  return {
    ...real,
    Button: (/** @type {any} */ props) => { h.buttons.push({ label: text(props.children) || props['aria-label'] || '', onClick: props.onClick }); return null; },
    Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass,
  };
});
vi.mock('@/lib/api', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, businessKyb: { ...real.businessKyb, reviewDoc: (...a) => h.reviewDoc(...a), approve: (...a) => h.approve(...a) } };
});

const { DocumentCard, ReviewPanel } = await import('./BusinessKYB');

const DOC = { id: 'doc-1', label: 'Business registration certificate', status: 'PENDING', documentUrl: 'https://res.cloudinary.com/azaman/cert.pdf', reviewedAt: null, reviewNotes: null };
const RIGHTS = { can: () => true, why: () => null, heard: () => false };
const settle = () => new Promise((r) => setTimeout(r, 0));

function draw() {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}><DocumentCard doc={DOC} open rights={RIGHTS} /></QueryClientProvider>,
  );
  const press = (/** @type {string} */ label) => {
    const b = h.buttons.find((x) => x.label === label);
    if (!b) throw new Error(`No button "${label}" among: ${h.buttons.map((x) => x.label).join(' | ')}`);
    return b.onClick?.();
  };
  return { html, press };
}

beforeEach(() => { h.reviewDoc = vi.fn(() => new Promise(() => {})); });

describe('approving a KYB document', () => {
  it('the card\'s Approve asks first and sends nothing', async () => {
    const { html, press } = draw();
    press('Approve');
    await settle();
    expect(h.reviewDoc).not.toHaveBeenCalled();
    expect(html).toContain('Approve business registration certificate');
  });

  it('the confirmation, pressed twice, sends one approval', async () => {
    const { press } = draw();
    press('Approve document');
    press('Approve document');
    await settle();
    expect(h.reviewDoc).toHaveBeenCalledTimes(1);
    expect(h.reviewDoc).toHaveBeenCalledWith('doc-1', 'APPROVED', undefined);
  });
});

describe('the decision on a business', () => {
  const panel = (/** @type {any} */ biz) => {
    h.buttons = [];
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}><MemoryRouter>
        <ReviewPanel biz={{ bizId: 'BIZ-1', businessName: 'Osu Kitchen', owner: null, documents: [], ...biz }} rights={RIGHTS} onDone={() => {}} />
      </MemoryRouter></QueryClientProvider>,
    );
    return { html, labels: h.buttons.map((b) => b.label) };
  };
  it('one without papers can pass, and a reason is asked for', () => {
    const { html, labels } = panel({ kybStatus: 'UNVERIFIED' });
    expect(labels).toContain('Verify without papers');
    // Drawn open, the dialog has its own: none is on the panel itself.
    expect(labels.filter((l) => l === 'Reject business')).toHaveLength(1);
    expect(html).toContain('Why it can be verified without papers');
  });
  it('one with papers is asked for no reason', () => {
    expect(panel({ kybStatus: 'PENDING', documents: [{ ...DOC, status: 'APPROVED' }] }).html).not.toContain('without papers');
  });
  it('a verified one can only have it taken back', () => {
    const { labels } = panel({ kybStatus: 'VERIFIED', documents: [{ ...DOC, status: 'APPROVED' }] });
    expect(labels).toContain('Take back verification');
    expect(labels.filter((l) => /^Verify/.test(l))).toEqual(['Verify business']);
  });
});
