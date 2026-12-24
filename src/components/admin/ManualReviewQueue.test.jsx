// The manual-review queue, pressed as an admin would press it. Drawn on the
// server (no browser here): every forge Button is recorded with its handler,
// and dialogs are drawn open, so a press is the handler the page gave it.
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

const h = vi.hoisted(() => ({
  /** @type {Array<{ label: string, onClick?: () => unknown, disabled?: boolean }>} */
  buttons: [],
  resolveReview: /** @type {any} */ (null),
  toast: /** @type {any} */ (null),
}));

vi.mock('@/components/forge', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const text = (/** @type {any} */ c) => (Array.isArray(c) ? c.map(text).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
  const Pass = (/** @type {any} */ { children }) => children ?? null;
  return {
    ...real,
    Button: (/** @type {any} */ props) => {
      h.buttons.push({ label: text(props.children) || props['aria-label'] || '', onClick: props.onClick, disabled: Boolean(props.disabled || props.loading) });
      return null;
    },
    Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass,
  };
});
vi.mock('@/lib/financialApi', () => ({
  financialApi: { withdrawals: { resolveReview: (/** @type {any[]} */ ...a) => h.resolveReview(...a) } },
}));
vi.mock('sonner', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() });
  h.toast = toast;
  return { ...real, toast };
});

const { default: ManualReviewQueue, ResolveDialog } = await import('./ManualReviewQueue');
const { readManualReviewRow } = await import('@/lib/readers/manualReview');

const ROW = /** @type {any} */ (readManualReviewRow({
  id: 77, amount: '120.5', payoutMethod: 'MOBILE_MONEY', network: 'MTN_MOMO', destination: '0244000000',
  status: 'NEEDS_MANUAL_REVIEW', createdAt: '2026-12-01T10:00:00.000Z',
  user: { id: 5, username: 'kofi' },
  manualReview: { reasons: [{ reason: 'PARK_PROVIDER_UNREACHABLE', phase: 'PRE_DISPATCH' }], resolutionOptions: ['ESCALATE'] },
}));
// A row the server proved never dispatched: resolve accepts all three.
const ROW_ALL = /** @type {any} */ (readManualReviewRow({
  id: 78, amount: '40', payoutMethod: 'MOBILE_MONEY', network: 'MTN_MOMO', destination: '0244000001',
  status: 'NEEDS_MANUAL_REVIEW', createdAt: '2026-12-01T11:00:00.000Z',
  user: { id: 6, username: 'ama' },
  manualReview: { reasons: [{ reason: 'PARK_PROVIDER_UNREACHABLE', phase: 'PRE_DISPATCH' }], resolutionOptions: ['RESUME', 'REJECT', 'ESCALATE'], blockers: [] },
}));
const settle = () => new Promise((r) => setTimeout(r, 0));
const never = () => new Promise(() => {});

/** @param {boolean} may */
const rightsOf = (may) => ({ can: () => may, why: () => (may ? null : 'Needs withdrawals.approve.'), heard: vi.fn(() => true) });

/** @param {any} node */
function draw(node) {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const html = renderToStaticMarkup(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
  const press = (/** @type {string} */ label) => {
    const b = h.buttons.find((x) => x.label === label);
    if (!b) throw new Error(`No button "${label}" among: ${h.buttons.map((x) => x.label).join(' | ')}`);
    return b.onClick?.();
  };
  return { html, press, labels: h.buttons.map((b) => b.label), button: (/** @type {string} */ l) => h.buttons.find((x) => x.label === l) };
}

const queue = (/** @type {any} */ over = {}) => ({
  value: { rows: [ROW], total: 1, more: false }, loading: false, failed: false, error: null, refetch: vi.fn(), ...over,
});

beforeEach(() => {
  h.resolveReview = vi.fn(never);
  h.toast?.success.mockClear(); h.toast?.error.mockClear(); h.toast?.warning.mockClear();
});

describe('the queue', () => {
  it('shows the parked payout with its evidence and the three actions when the server offers them', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const { html, labels } = draw(<ManualReviewQueue queue={queue({ value: { rows: [ROW, ROW_ALL], total: 2, more: false } })} rights={rightsOf(true)} />);
    expect(html).toContain('#77');
    expect(html).toContain('kofi');
    expect(html).toContain('$120.50');
    expect(html).toMatch(/phase .*dispatch/i);
    expect(labels).toEqual(expect.arrayContaining(['Resume', 'Escalate', 'Reject and refund']));
  });

  it('a row offers only the actions the server says resolve accepts', () => {
    const { labels } = draw(<ManualReviewQueue queue={queue()} rights={rightsOf(true)} />);
    expect(labels).toEqual(['Escalate']);
    const all = draw(<ManualReviewQueue queue={queue({ value: { rows: [ROW_ALL], total: 1, more: false } })} rights={rightsOf(true)} />);
    expect(all.labels).toEqual(['Resume', 'Escalate', 'Reject and refund']);
  });

  it("a missing action is explained with the server's blockers", () => {
    const row = readManualReviewRow({
      id: 79, amount: '10', status: 'NEEDS_MANUAL_REVIEW', createdAt: '2026-12-01T12:00:00.000Z', user: { id: 7 },
      manualReview: { reasons: [], resolutionOptions: ['REJECT', 'ESCALATE'], blockers: ['The accepted destination changed.'] },
    });
    const { html, labels } = draw(<ManualReviewQueue queue={queue({ value: { rows: [row], total: 1, more: false } })} rights={rightsOf(true)} />);
    expect(labels).toEqual(['Escalate', 'Reject and refund']);
    expect(html).toContain('Not offered: Resume');
    expect(html).toContain('The accepted destination changed.');
  });

  it('pressing an action only asks: nothing is sent', async () => {
    const { press } = draw(<ManualReviewQueue queue={queue({ value: { rows: [ROW_ALL], total: 1, more: false } })} rights={rightsOf(true)} />);
    press('Reject and refund');
    await settle();
    expect(h.resolveReview).not.toHaveBeenCalled();
  });

  it('without withdrawals.approve the actions are not offered, and the page says why', () => {
    const { html, labels } = draw(<ManualReviewQueue queue={queue()} rights={rightsOf(false)} />);
    expect(labels).not.toContain('Resume');
    expect(labels).not.toContain('Reject and refund');
    expect(html).toContain('Needs withdrawals.approve.');
  });

  it('a queue that could not be read is a failure, never an empty queue', () => {
    const { html } = draw(<ManualReviewQueue queue={queue({ value: undefined, failed: true, error: Object.assign(new Error('boom'), { statusCode: 500 }) })} rights={rightsOf(true)} />);
    expect(html).toContain('could not be loaded');
    expect(html).not.toContain('No payout is parked');
  });

  it('a longer backlog is named, not hidden', () => {
    const { html } = draw(<ManualReviewQueue queue={queue({ value: { rows: [ROW], total: 140, more: true } })} rights={rightsOf(true)} />);
    expect(html).toContain('the server holds more than this page loads');
  });
});

describe('the confirmation', () => {
  it('states what will happen before anything is sent', () => {
    const { html, button } = draw(<ResolveDialog row={ROW} action="REJECT" rights={rightsOf(true)} onClose={vi.fn()} />);
    expect(html).toContain('Reject withdrawal #77 and refund it?');
    expect(html).toContain('cannot be undone');
    expect(html).toContain('Sent to the customer');
    // No reason yet: the decision cannot be sent.
    expect(button('Reject and refund')?.disabled).toBe(true);
  });

  it('pressed twice, it sends one decision', async () => {
    const { press } = draw(<ResolveDialog row={ROW} action="REJECT" rights={rightsOf(true)} onClose={vi.fn()} initialReason="  Provider confirmed nothing was sent  " />);
    press('Reject and refund');
    press('Reject and refund');
    await settle();
    expect(h.resolveReview).toHaveBeenCalledTimes(1);
    expect(h.resolveReview).toHaveBeenCalledWith(77, 'REJECT', 'Provider confirmed nothing was sent');
  });

  it('a refusal keeps the dialog open and claims no success', async () => {
    h.resolveReview = vi.fn(() => Promise.reject(Object.assign(new Error('Resolution is refused.'), {
      statusCode: 409, data: { blockers: ['Provider dispatch evidence exists for this payout.'] },
    })));
    const onClose = vi.fn();
    const { press } = draw(<ResolveDialog row={ROW} action="RESUME" rights={rightsOf(true)} onClose={onClose} initialReason="checked with provider" />);
    press('Resume the payout');
    await settle(); await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it('no answer is told as unknown, never as done', async () => {
    h.resolveReview = vi.fn(() => Promise.reject(new Error('Failed to fetch')));
    const onClose = vi.fn();
    const { press } = draw(<ResolveDialog row={ROW} action="ESCALATE" rights={rightsOf(true)} onClose={onClose} initialReason="needs provider truth" />);
    press('Escalate');
    await settle(); await settle();
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.toast.warning).toHaveBeenCalledWith(expect.stringContaining('may or may not have been made'), expect.anything());
    expect(onClose).toHaveBeenCalled();
  });

  it('a 403 is remembered as a missing right', async () => {
    const e = Object.assign(new Error('Admin permission required: withdrawals.approve'), { statusCode: 403 });
    h.resolveReview = vi.fn(() => Promise.reject(e));
    const rights = rightsOf(true);
    const { press } = draw(<ResolveDialog row={ROW} action="ESCALATE" rights={rights} onClose={vi.fn()} initialReason="needs provider truth" />);
    press('Escalate');
    await settle(); await settle();
    expect(rights.heard).toHaveBeenCalledWith('withdrawals.approve', e);
  });

  it('a confirmed answer is a success; an unconfirming 200 is not', async () => {
    h.resolveReview = vi.fn(() => Promise.resolve({ success: true, message: 'Withdrawal #77 escalated to the reconciliation authority.', data: { withdrawalId: 77, status: 'PROCESSING', reason: 'r' } }));
    let d = draw(<ResolveDialog row={ROW} action="ESCALATE" rights={rightsOf(true)} onClose={vi.fn()} initialReason="needs provider truth" />);
    d.press('Escalate');
    await settle(); await settle();
    expect(h.toast.success).toHaveBeenCalledWith('Withdrawal #77 escalated to the reconciliation authority.');

    h.toast.success.mockClear();
    h.resolveReview = vi.fn(() => Promise.resolve({ success: true }));
    d = draw(<ResolveDialog row={ROW} action="ESCALATE" rights={rightsOf(true)} onClose={vi.fn()} initialReason="needs provider truth" />);
    d.press('Escalate');
    await settle(); await settle();
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.toast.warning).toHaveBeenCalledWith(expect.stringContaining('without confirming'), expect.anything());
  });
});
