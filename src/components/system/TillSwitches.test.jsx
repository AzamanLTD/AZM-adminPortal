// The counter till switches on System config, drawn on the server (no browser
// here): every forge Button is recorded with its handler and dialogs are
// drawn open (see components/system/MoneySwitches pattern), so a press is the
// handler the page gave it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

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
const { default: TillSwitches, ConfirmTillChange, TILL_SWITCHES_KEY, tillConfirmCopy, tillFailureText } = await import('./TillSwitches');

const SETTINGS_ADMIN = { role: 'ADMIN', rights: 'known', permissions: ['platform.settings'] };
const READER = { role: 'ADMIN', rights: 'known', permissions: ['audit.view'] };
const settle = () => new Promise((r) => setTimeout(r, 0));
const never = () => new Promise(() => {});

/** @param {any} data @param {any} user */
function drawSection(data, user = SETTINGS_ADMIN) {
  h.buttons = [];
  const qc = new QueryClient();
  qc.setQueryData(TILL_SWITCHES_KEY, data);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={/** @type {any} */ ({ user })}><TillSwitches /></AuthContext.Provider>
    </QueryClientProvider>,
  );
}

/** @param {any} change @param {{ blocked?: string | null, onClose?: any, onFailed?: any }} [opts] */
function drawConfirm(change, opts = {}) {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ConfirmTillChange change={change} blocked={opts.blocked ?? null}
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

beforeEach(() => {
  h.update = vi.fn(never);
  h.toast.success.mockClear();
  h.toast.error.mockClear();
});

describe('the section shows what the server sent', () => {
  it('both switches, their state, and what on and off do', () => {
    const html = drawSection({ switches: { posCashTillEnabled: false, tillQrPayEnabled: true } });
    expect(html).toContain('Counter till');
    expect(html).toContain('Cash at the till');
    expect(html).toContain('Azaman pay QR at the till');
    expect(html).toMatch(/data-switch="posCashTillEnabled".*?Off/);
    expect(html).toMatch(/data-switch="tillQrPayEnabled".*?On/);
    expect(html).toContain('pays from their cedi wallet');
    expect(html).not.toMatch(/usdc/i);
    expect(h.buttons.map((b) => b.label)).toEqual(['Turn on', 'Turn off']);
  });

  it('a switch an older server does not report offers nothing and says why', () => {
    const html = drawSection({ switches: { posCashTillEnabled: null, tillQrPayEnabled: null } });
    expect(html.match(/Not reported/g)?.length).toBe(2);
    expect(html).toContain('feat/shop-till-at-the-counter');
    expect(h.buttons).toEqual([]);
  });

  it('an admin without platform.settings gets no controls, and is told why', () => {
    const html = drawSection({ switches: { posCashTillEnabled: false, tillQrPayEnabled: false } }, READER);
    expect(h.buttons).toEqual([]);
    expect(html).toContain('does not hold platform.settings');
  });
});

describe('confirming a change', () => {
  it('turning the QR on says what it does, and is sent once as a real boolean', async () => {
    const { html, press } = drawConfirm({ key: 'tillQrPayEnabled', on: true });
    expect(html).toContain('Turn on Azaman pay QR at the till?');
    expect(tillConfirmCopy({ key: 'posCashTillEnabled', on: false }).title).toBe('Turn off cash at the till?');
    press('Turn it on');
    press('Turn it on');
    await settle();
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.update).toHaveBeenCalledWith({ tillQrPayEnabled: true });
  });

  it('turning cash off is sent as false', async () => {
    drawConfirm({ key: 'posCashTillEnabled', on: false }).press('Turn it off');
    await settle();
    expect(h.update).toHaveBeenCalledWith({ posCashTillEnabled: false });
  });

  it('a refused right sends nothing', async () => {
    drawConfirm({ key: 'posCashTillEnabled', on: true }, { blocked: 'Your admin role does not hold platform.settings.' }).press('Turn it on');
    await settle();
    expect(h.update).not.toHaveBeenCalled();
  });

  it('a server that does not know the switch: its words, and the backend it needs', async () => {
    h.update = vi.fn(() => Promise.reject(Object.assign(new Error('No valid fields to update.'), { statusCode: 400 })));
    const onFailed = vi.fn();
    const onClose = vi.fn();
    drawConfirm({ key: 'posCashTillEnabled', on: true }, { onFailed, onClose }).press('Turn it on');
    await settle(); await settle();
    expect(onClose).toHaveBeenCalled();
    expect(onFailed.mock.calls[0][0]).toContain('Not saved: No valid fields to update.');
    expect(onFailed.mock.calls[0][0]).toContain('feat/shop-till-at-the-counter');
    expect(h.toast.error).toHaveBeenCalledWith(onFailed.mock.calls[0][0]);
  });

  it('a save the server confirms says so', async () => {
    h.update = vi.fn(async () => ({ success: true, message: 'Settings updated.', settings: { posCashTillEnabled: true } }));
    const onFailed = vi.fn();
    drawConfirm({ key: 'posCashTillEnabled', on: true }, { onFailed }).press('Turn it on');
    await settle(); await settle();
    expect(onFailed).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith('Saved: on.');
  });

  it('a save the server answers without the field is not called saved', async () => {
    h.update = vi.fn(async () => ({ success: true, message: 'Settings updated.', settings: { liveUsdToGhs: 12 } }));
    const onFailed = vi.fn();
    drawConfirm({ key: 'tillQrPayEnabled', on: true }, { onFailed }).press('Turn it on');
    await settle(); await settle();
    expect(onFailed).toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});

describe('copy', () => {
  it('turning a till switch on is the danger action', () => {
    expect(tillConfirmCopy({ key: 'tillQrPayEnabled', on: true }).danger).toBe(true);
    expect(tillConfirmCopy({ key: 'posCashTillEnabled', on: false }).danger).toBe(false);
  });
  it('a 403 is said as a refusal', () => {
    expect(tillFailureText(Object.assign(new Error('Forbidden'), { statusCode: 403 }))).toBe('The server refused: Forbidden');
  });
});
