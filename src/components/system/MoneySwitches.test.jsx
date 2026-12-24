// Money switches on System config, drawn on the server (no browser here):
// every forge Button is recorded with its handler and dialogs are drawn open
// (see pages/WarRoom.test.jsx), so a press is the handler the page gave it.
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

const h = vi.hoisted(() => ({
  /** @type {Array<{ label: string, disabled?: boolean, onClick?: () => unknown }>} */
  buttons: [],
  update: /** @type {any} */ (null),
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
vi.mock('@/lib/financialApi', () => ({
  financialApi: { settings: { update: (/** @type {any} */ body) => h.update(body) } },
}));
vi.mock('sonner', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() });
  h.toast = toast;
  return { ...real, toast };
});

const { AuthContext } = await import('@/lib/AuthContext');
const { default: MoneySwitches, ConfirmMoneyChange, MONEY_SWITCHES_KEY, confirmCopy, failureText } = await import('./MoneySwitches');

const SETTINGS_ADMIN = { role: 'ADMIN', rights: 'known', permissions: ['platform.settings'] };
const READER = { role: 'ADMIN', rights: 'known', permissions: ['audit.view'] };
const settle = () => new Promise((r) => setTimeout(r, 0));
const never = () => new Promise(() => {});

/** @param {any} data @param {any} user */
function drawSection(data, user = SETTINGS_ADMIN) {
  h.buttons = [];
  const qc = new QueryClient();
  qc.setQueryData(MONEY_SWITCHES_KEY, data);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={/** @type {any} */ ({ user })}><MoneySwitches /></AuthContext.Provider>
    </QueryClientProvider>,
  );
}

/** @param {any} change @param {{ blocked?: string | null, onClose?: any, onFailed?: any }} [opts] */
function drawConfirm(change, opts = {}) {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ConfirmMoneyChange change={change} usdcFee={0.02} blocked={opts.blocked ?? null}
        onClose={opts.onClose ?? (() => {})} onFailed={opts.onFailed ?? (() => {})} />
    </QueryClientProvider>,
  );
  const press = (/** @type {string} */ label) => {
    const b = h.buttons.find((x) => x.label === label);
    if (!b) throw new Error(`No button "${label}" among: ${h.buttons.map((x) => x.label).join(' | ')}`);
    return b.onClick?.();
  };
  return { html, press };
}

const STATE = {
  switches: { sharedBillsEnabled: false, nativeGhsPurchaseEnabled: true, stayFolioEnabled: false },
  escrowFeePct: 0.02, escrowFeePctGhs: null, ghsFeeReported: true,
};

beforeEach(() => {
  h.update = vi.fn(never);
  h.toast.success.mockClear();
  h.toast.error.mockClear();
});

describe('the section shows what the server sent', () => {
  it('each switch with its state and what on and off do', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const html = drawSection(STATE);
    expect(html).toContain('Shared bills and &quot;pay for me&quot;');
    expect(html).toContain('Cedi store purchases');
    expect(html).toMatch(/data-switch="sharedBillsEnabled".*?Off/);
    expect(html).toMatch(/data-switch="nativeGhsPurchaseEnabled".*?On/);
    expect(html).toContain('Room bills for hotel stays');
    expect(html).toMatch(/data-switch="stayFolioEnabled".*?Off/);
    expect(html).toContain('Same as the USDC escrow fee (2%)');
    expect(h.buttons.map((b) => b.label)).toEqual(['Turn on', 'Turn off', 'Turn on', 'Save the cedi escrow fee']);
  });

  it('a switch an older server does not report offers nothing and says why', () => {
    const html = drawSection({ ...STATE, switches: { sharedBillsEnabled: null, nativeGhsPurchaseEnabled: false } });
    expect(html).toContain('Not reported');
    expect(html).toContain('AZM-backend#460');
    expect(h.buttons.map((b) => b.label)).toEqual(['Turn on', 'Save the cedi escrow fee']);
  });

  it('an admin without platform.settings gets no controls, and is told why', () => {
    const html = drawSection(STATE, READER);
    expect(h.buttons).toEqual([]);
    expect(html).toContain('does not hold platform.settings');
  });

  it('nothing to save while the cedi fee field matches the server', () => {
    drawSection({ ...STATE, escrowFeePctGhs: 0.015 });
    expect(h.buttons.find((b) => b.label === 'Save the cedi escrow fee')?.disabled).toBe(true);
  });
});

describe('confirming a change', () => {
  it('turning shared bills on says what it does, and is sent once as a real boolean', async () => {
    const { html, press } = drawConfirm({ kind: 'switch', key: 'sharedBillsEnabled', on: true });
    expect(html).toContain('Turn on shared bills and &quot;pay for me&quot;?');
    expect(html).toContain('pays their part from their cedi wallet');
    press('Turn it on');
    press('Turn it on');
    await settle();
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.update).toHaveBeenCalledWith({ sharedBillsEnabled: true });
  });

  it('turning cedi purchases off is sent as false', async () => {
    const { press } = drawConfirm({ kind: 'switch', key: 'nativeGhsPurchaseEnabled', on: false });
    press('Turn it off');
    await settle();
    expect(h.update).toHaveBeenCalledWith({ nativeGhsPurchaseEnabled: false });
  });

  it('the cedi fee is sent as a fraction, or null to follow the USDC fee', async () => {
    drawConfirm({ kind: 'fee', value: 0.015 }).press('Save the fee');
    await settle();
    expect(h.update).toHaveBeenLastCalledWith({ smartEscrowFeePctGhs: 0.015 });
    drawConfirm({ kind: 'fee', value: null }).press('Save the fee');
    await settle();
    expect(h.update).toHaveBeenLastCalledWith({ smartEscrowFeePctGhs: null });
  });

  it('a refused right sends nothing', async () => {
    const { press } = drawConfirm({ kind: 'switch', key: 'sharedBillsEnabled', on: true }, { blocked: 'Your admin role does not hold platform.settings.' });
    press('Turn it on');
    await settle();
    expect(h.update).not.toHaveBeenCalled();
  });

  it('the server refusal is shown in its own words, with the backend it needs', async () => {
    const err = Object.assign(new Error('No valid fields to update.'), { statusCode: 400 });
    h.update = vi.fn(() => Promise.reject(err));
    const onFailed = vi.fn();
    const onClose = vi.fn();
    drawConfirm({ kind: 'switch', key: 'sharedBillsEnabled', on: true }, { onFailed, onClose }).press('Turn it on');
    await settle();
    await settle();
    expect(onClose).toHaveBeenCalled();
    expect(onFailed.mock.calls[0][0]).toBe('Not saved: No valid fields to update. The server must include backend change AzamanLTD/AZM-backend#460 before this switch can be read or saved.');
    expect(h.toast.error).toHaveBeenCalledWith(onFailed.mock.calls[0][0]);
  });

  it('a save the server confirms closes the dialog and says so', async () => {
    h.update = vi.fn(async () => ({ success: true, message: 'Settings updated.', settings: { nativeGhsPurchaseEnabled: true } }));
    const onClose = vi.fn();
    const onFailed = vi.fn();
    drawConfirm({ kind: 'switch', key: 'nativeGhsPurchaseEnabled', on: true }, { onClose, onFailed }).press('Turn it on');
    await settle();
    await settle();
    expect(onClose).toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith('Saved: on.');
  });
});

describe('copy', () => {
  it('turning a money switch on is the danger action', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    expect(confirmCopy({ kind: 'switch', key: 'nativeGhsPurchaseEnabled', on: true }, 0.02).danger).toBe(true);
    expect(confirmCopy({ kind: 'switch', key: 'nativeGhsPurchaseEnabled', on: false }, 0.02).danger).toBe(false);
    expect(confirmCopy({ kind: 'fee', value: null }, 0.02).body).toContain('same escrow fee as USDC sales (2%');
  });

  it('a 403 is said as a refusal', () => {
    const err = Object.assign(new Error('Forbidden'), { statusCode: 403 });
    expect(failureText({ kind: 'fee', value: 0.01 }, err)).toBe('The server refused: Forbidden');
  });
});
