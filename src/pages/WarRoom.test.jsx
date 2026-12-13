// The War Room's guards, pressed as an admin would press them. The page is
// drawn on the server (no browser here); every forge Button it draws is
// recorded with its handler, and dialogs are drawn open, so a press is the
// handler the page gave that button.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  /** @type {Array<{ label: string, onClick?: () => unknown }>} */
  buttons: [],
  api: { resolve: null, forceRelease: null, forceCancel: null, injectMessage: null },
  toast: null,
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
vi.mock('@/lib/financialApi', () => ({
  financialApi: {
    disputes: {
      resolve: (...a) => h.api.resolve(...a),
      forceRelease: (...a) => h.api.forceRelease(...a),
      forceCancel: (...a) => h.api.forceCancel(...a),
      injectMessage: (...a) => h.api.injectMessage(...a),
    },
  },
}));
vi.mock('sonner', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() });
  h.toast = toast;
  return { ...real, toast };
});

const { DisputeCard } = await import('./WarRoom');

const TRADE = {
  id: 412, status: 'DISPUTED', type: 'SELL', crypto: 'USDT', amountCrypto: 120.5, currency: 'GHS', amountFiat: 1807.5,
  buyer: { id: 5, username: 'kofi' }, vendor: { id: 9, username: 'esi' }, messages: [], createdAt: null, frozenAmountUsdc: '7.50000000',
};
const settle = () => new Promise((r) => setTimeout(r, 0));
const never = () => new Promise(() => {});

/** Draw one dispute card open; returns a press(label) for its buttons. */
function draw(props) {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <DisputeCard trade={TRADE} all={[TRADE]} now={Date.now()} resolveOff={null} startOpen {...props} />
    </QueryClientProvider>,
  );
  const press = (/** @type {string} */ label) => {
    const b = h.buttons.find((x) => x.label === label);
    if (!b) throw new Error(`No button "${label}" among: ${h.buttons.map((x) => x.label).join(' | ')}`);
    return b.onClick?.();
  };
  return { html, press };
}

beforeEach(() => {
  h.api.resolve = vi.fn(never);
  h.api.forceRelease = vi.fn(never);
  h.api.forceCancel = vi.fn(never);
  h.api.injectMessage = vi.fn(never);
  h.toast.info.mockClear();
});

describe('a ruling and a message in the War Room', () => {
  it('a message on its way never swallows a ruling', async () => {
    const { press } = draw({ mayResolve: false, mayInject: true });
    press('Send to the trade chat');
    await settle();
    expect(h.api.injectMessage).toHaveBeenCalledTimes(1);
    press('Confirm the ruling');
    await settle();
    expect(h.api.resolve).toHaveBeenCalledTimes(1);
    expect(h.toast.info).not.toHaveBeenCalled();
  });

  it('a second decision while one is on its way sends nothing, and says why', async () => {
    const { press } = draw({ mayResolve: false, mayInject: true });
    press('Confirm the ruling');
    press('Confirm the ruling');
    press('Cancel the trade');
    await settle();
    expect(h.api.resolve).toHaveBeenCalledTimes(1);
    expect(h.api.forceCancel).not.toHaveBeenCalled();
    expect(h.toast.info).toHaveBeenCalledTimes(2);
    expect(h.toast.info.mock.calls[0][0]).toMatch(/The ruling was not sent: a decision on trade #412 is already on its way/);
    expect(h.toast.info.mock.calls[1][0]).toMatch(/The cancellation was not sent/);
  });

  it('a message pressed twice goes out once, and says so', async () => {
    const { press } = draw({ mayResolve: false, mayInject: true });
    press('Send to the trade chat');
    press('Send to the trade chat');
    await settle();
    expect(h.api.injectMessage).toHaveBeenCalledTimes(1);
    expect(h.toast.info).toHaveBeenCalledWith(expect.stringMatching(/still on its way/));
  });
});

describe('the frozen amount on the rule tab', () => {
  it('states the exact USDC a ruling settles', () => {
    const { html } = draw({ mayResolve: true, mayInject: false });
    expect(html).toContain('Frozen for this dispute: $7.50 USDC.');
  });
  it('a zero freeze is refused by the server, so no ruling is offered', () => {
    const { html } = draw({ mayResolve: true, mayInject: false, trade: { ...TRADE, frozenAmountUsdc: '0.00000000' } });
    expect(html).toContain('Nothing is frozen for this dispute');
    expect(html).not.toContain('$0.00');
  });
  it('an older server that sends no amount: not known, never $0', () => {
    const { frozenAmountUsdc: _gone, ...older } = TRADE;
    const { html } = draw({ mayResolve: true, mayInject: false, trade: older });
    expect(html).toContain('The frozen amount is not known');
    expect(html).not.toMatch(/\$0\.00/);
  });
  it('an unknown frozen amount is a quiet note, not an amber alarm; a zero freeze stays red', () => {
    const { frozenAmountUsdc: _gone, ...older } = TRADE;
    const unknown = draw({ mayResolve: true, mayInject: false, trade: older }).html;
    expect(unknown).toMatch(/i-banner--cool[^>]*>(?:(?!<\/div><\/div>).)*The frozen amount is not known/s);
    expect(unknown).not.toContain('i-banner--hold');
    const zero = draw({ mayResolve: true, mayInject: false, trade: { ...TRADE, frozenAmountUsdc: '0.00000000' } }).html;
    expect(zero).toMatch(/i-banner--stop[^>]*>(?:(?!<\/div><\/div>).)*Nothing is frozen/s);
  });
});
