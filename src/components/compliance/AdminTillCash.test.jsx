// The admin's per-business "Cash at the till" switch, drawn on the server:
// forge Buttons are recorded with their handlers and the dialog is drawn open.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  /** @type {Array<{ label: string, disabled?: boolean, onClick?: () => unknown }>} */
  buttons: [],
  setTill: /** @type {any} */ (null),
  toast: /** @type {any} */ (null),
}));

vi.mock('@/components/forge', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const text = (/** @type {any} */ c) => (Array.isArray(c) ? c.map(text).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
  const Pass = (/** @type {any} */ { children }) => children ?? null;
  return {
    ...real,
    Button: (/** @type {any} */ props) => { h.buttons.push({ label: text(props.children), disabled: props.disabled, onClick: props.onClick }); return null; },
    Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass,
  };
});
vi.mock('@/lib/api', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, businesses: { ...real.businesses, setTill: (/** @type {any[]} */ ...a) => h.setTill(...a) } };
});
vi.mock('sonner', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() });
  h.toast = toast;
  return { ...real, toast };
});

const { AdminTillCash, tillCashCopy, tillCashFailure } = await import('./AdminTillCash');
const settle = () => new Promise((r) => setTimeout(r, 0));

/** @param {Partial<import('react').ComponentProps<typeof AdminTillCash>>} props */
function draw(props = {}) {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AdminTillCash bizId="BIZ-100000001" name="Kofi Phones" cashAllowed={true} may why={null} {...props} />
    </QueryClientProvider>,
  );
  const labels = h.buttons.map((b) => b.label);
  /** The dialog's confirm button (the last of that label). @param {string} label */
  const confirm = (label) => {
    const all = h.buttons.filter((b) => b.label === label);
    if (!all.length) throw new Error(`No button "${label}" among: ${labels.join(' | ')}`);
    return all[all.length - 1].onClick?.();
  };
  return { html, labels, confirm };
}

beforeEach(() => {
  h.setTill = vi.fn(() => new Promise(() => {}));
  h.toast.success.mockClear();
});

describe('what the page shows', () => {
  it('allowed: says so and offers to stop cash', () => {
    const { html, labels } = draw();
    expect(html).toContain('Cash at the till');
    expect(html).toContain('Allowed');
    expect(labels).toContain('Stop cash');
  });

  it('stopped: says an admin stopped it and offers to allow it again', () => {
    const { html, labels } = draw({ cashAllowed: false });
    expect(html).toContain('Stopped by an admin');
    expect(labels).toContain('Allow cash');
  });

  it('not reported: offers nothing', () => {
    const { html, labels } = draw({ cashAllowed: null });
    expect(html).toContain('Not reported');
    expect(labels).not.toContain('Stop cash');
    expect(labels).not.toContain('Allow cash');
  });

  it('an admin without business.manage is told why and offered nothing', () => {
    const { html, labels } = draw({ may: false, why: 'Your admin role does not hold business.manage.' });
    expect(html).toContain('does not hold business.manage');
    expect(labels.filter((l) => l === 'Stop cash').length).toBe(1); // only the dialog's own button, never opened
  });
});

describe('saving', () => {
  it('stopping cash sends cashAllowed:false for this business, once', async () => {
    const { confirm } = draw();
    confirm('Stop cash');
    confirm('Stop cash');
    await settle();
    expect(h.setTill).toHaveBeenCalledTimes(1);
    expect(h.setTill).toHaveBeenCalledWith('BIZ-100000001', false);
  });

  it('allowing cash sends true and is confirmed by the server answer', async () => {
    h.setTill = vi.fn(async () => ({ success: true, business: { id: 'bp-1', adminTill: { cashAllowed: true } } }));
    draw({ cashAllowed: false }).confirm('Allow cash');
    await settle(); await settle();
    expect(h.setTill).toHaveBeenCalledWith('BIZ-100000001', true);
    expect(h.toast.success).toHaveBeenCalledWith('Cash at the till is allowed for this business.');
  });

  it('an answer that does not confirm the change is not called saved', async () => {
    h.setTill = vi.fn(async () => ({ success: true, business: { id: 'bp-1' } }));
    draw().confirm('Stop cash');
    await settle(); await settle();
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});

describe('copy', () => {
  it('names the business and what changes', () => {
    expect(tillCashCopy('Kofi Phones', false).title).toBe('Stop Kofi Phones taking cash at the till?');
    expect(tillCashCopy('Kofi Phones', false).body).toContain('Azaman pay QR');
    expect(tillCashCopy('Kofi Phones', true).confirm).toBe('Allow cash');
  });
  it('a server without the route says which backend it needs', () => {
    expect(tillCashFailure(Object.assign(new Error('Not found'), { statusCode: 404 }))).toContain('feat/shop-till-at-the-counter');
    expect(tillCashFailure(Object.assign(new Error('Admin permission required: business.manage'), { statusCode: 403 }))).toBe('The server refused: Admin permission required: business.manage');
  });
});
