// Fee Profiles: creating and activating go out once, pressed twice in a row.
// Drawn on the server; each forge Button is recorded with its handler and
// dialogs are drawn open (see WarRoom.test.jsx).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  /** @type {Array<{ label: string, onClick?: () => unknown }>} */
  buttons: [],
  create: null,
  update: null,
  remove: null,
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
  const feeProfiles = {
    list: async () => ({ profiles: [] }),
    create: (...a) => h.create(...a),
    update: (...a) => h.update(...a),
    delete: (...a) => h.remove(...a),
    resolve: async () => ({}),
  };
  return { ...real, default: { ...real.default, feeProfiles }, feeProfiles };
});
// A filled-in form: the page's own check of it is tested in lib/readers.
vi.mock('@/lib/readers/finance', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, feeProfileBody: () => ({ ok: true, body: { name: 'Holiday promo', targetScope: 'ALL' } }) };
});

const { AuthContext } = await import('@/lib/AuthContext');
const { default: FeeProfiles } = await import('./FeeProfiles');

const PROFILE = {
  id: 'fp-2', name: 'Holiday promo', targetScope: 'HOLIDAY', targetValue: null, platformFeePct: 0.01, adminSplitPct: 0.5,
  vendorSplitPct: 0.5, exitFeePct: 0.02, priority: 5, isActive: false, validFrom: null, validUntil: null,
};
const settle = () => new Promise((r) => setTimeout(r, 0));
const never = () => new Promise(() => {});

function draw() {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  qc.setQueryData(['admin', 'fee-profiles', 'read', 'active'], [PROFILE]);
  const auth = /** @type {any} */ ({ user: { role: 'ADMIN', rights: 'known', permissions: ['fees.manage'] } });
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={auth}><MemoryRouter><FeeProfiles /></MemoryRouter></AuthContext.Provider>
    </QueryClientProvider>,
  );
  return (/** @type {string} */ label) => {
    const b = h.buttons.find((x) => x.label === label);
    if (!b) throw new Error(`No button "${label}" among: ${h.buttons.map((x) => x.label).join(' | ')}`);
    return b.onClick?.();
  };
}

beforeEach(() => {
  h.create = vi.fn(never);
  h.update = vi.fn(never);
  h.remove = vi.fn(never);
});

describe('fee profile writes pressed twice', () => {
  it('Activate goes out once', async () => {
    const press = draw();
    press('Activate');
    press('Activate');
    await settle();
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.update).toHaveBeenCalledWith('fp-2', { isActive: true });
  });

  it('Create goes out once', async () => {
    const press = draw();
    press('Create');
    press('Create');
    await settle();
    expect(h.create).toHaveBeenCalledTimes(1);
  });

  it('a create on its way does not hold back an activation', async () => {
    const press = draw();
    press('Create');
    press('Activate');
    await settle();
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.update).toHaveBeenCalledTimes(1);
  });
});
