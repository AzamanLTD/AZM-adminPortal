// Store rewards page, drawn on the server from the answers of a stand-in that
// has the shapes of backend PR 491 (lib/storeRewards.standin.js). The portal has
// no DOM library, so a state that needs a click (a dialog open) is tested
// through the pure functions in lib/storeRewards.js; this checks what the page
// draws from what the server said, and that actions follow the admin's rights.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ buttons: /** @type {Array<{ label: string, disabled: boolean }>} */ ([]) }));

vi.mock('@/components/forge', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const text = (/** @type {any} */ c) => (Array.isArray(c) ? c.map(text).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
  const Pass = (/** @type {any} */ { children }) => children ?? null;
  return {
    ...real,
    Button: (/** @type {any} */ p) => { h.buttons.push({ label: text(p.children), disabled: Boolean(p.disabled || p.loading) }); return <button disabled={p.disabled}>{p.children}</button>; },
    Dialog: (/** @type {any} */ { open, children }) => (open ? children : null),
    DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass, DialogDescription: Pass, DialogFooter: Pass,
  };
});

const { AuthContext } = await import('@/lib/AuthContext');
const { default: StoreRewards, LIMITS_KEY, DRAWS_KEY } = await import('./StoreRewards');
const { readLimits, readDraws } = await import('@/lib/storeRewards');
const { makeDraw, storeRewardsStandIn } = await import('@/lib/storeRewards.standin');

const SUPER = { role: 'ADMIN', rights: 'known', permissions: ['*'] };
const SUPPORT = { role: 'ADMIN', rights: 'known', permissions: ['users.view'] };

/** The limits and draws exactly as the stand-in's routes answer them. */
const answers = (opts = {}) => {
  const s = storeRewardsStandIn({ draws: [makeDraw()], ...opts });
  return { limits: readLimits(s.handle('GET', '/api/store-rewards/admin/limits').body), draws: readDraws(s.handle('GET', '/api/store-rewards/admin/draws').body), s };
};

/** @param {{ limits?: any, draws?: any, limitsError?: any, drawsError?: any, user?: any }} o */
function draw({ limits, draws, limitsError, drawsError, user = SUPER }) {
  h.buttons = [];
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  const fail = (key, error) => qc.getQueryCache().build(qc, { queryKey: key }).setState({ data: undefined, error, status: 'error', fetchStatus: 'idle', dataUpdateCount: 0, dataUpdatedAt: 0, errorUpdateCount: 1, errorUpdatedAt: Date.now(), fetchFailureCount: 1, fetchFailureReason: error, fetchMeta: null, isInvalidated: false });
  if (limits) qc.setQueryData(LIMITS_KEY, limits);
  if (draws) qc.setQueryData(DRAWS_KEY, draws);
  if (limitsError) fail(LIMITS_KEY, limitsError);
  if (drawsError) fail(DRAWS_KEY, drawsError);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={/** @type {any} */ ({ user })}><StoreRewards /></AuthContext.Provider>
    </QueryClientProvider>,
  );
}
const err = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra });
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('limits the server holds', () => {
  it('draws every limit with the server\'s value, the switch state and where the limits came from', () => {
    const html = text(draw(answers()));
    expect(html).toContain('Store rewards');
    expect(html).toContain('Server holds: GH₵ 200.00.');
    expect(html).toContain('Server holds: 30.00%.');
    expect(html).toContain('Server holds: 2 vouchers.');
    expect(html).toContain('Server holds: 7 days.');
    expect(html).toContain('Platform defaults');
    expect(html).toContain('Store rewards are on.');
    expect(html).toContain('Switch off for everyone');
    expect(html).not.toMatch(/usdc|\$/i);
  });

  it('shows the switch as off, with the way back, when the server says it is off', () => {
    const a = answers();
    const html = text(draw({ ...a, limits: { ...a.limits, killSwitch: true } }));
    expect(html).toContain('Store rewards are switched off for everyone.');
    expect(html).toContain('Off for everyone');
    expect(html).toContain('Switch back on');
    expect(html).not.toContain('Switch off for everyone Switch');
  });

  it('a limit the server did not send is a dash and an empty field, never 0', () => {
    const limits = readLimits({ success: true, limits: { killSwitch: false } });
    const html = draw({ limits, draws: [] });
    expect(text(html)).toContain('Server holds: —.');
    expect(text(html)).not.toMatch(/Server holds: (GH₵ )?0/);
    expect(text(html)).toContain('Store rewards are on.');
    expect(html).toContain('placeholder="—"');
    expect(html).not.toContain('value="0"');
    const unknownSwitch = text(draw({ limits: readLimits({ success: true, limits: {} }), draws: [] }));
    expect(unknownSwitch).toContain('The server did not say whether store rewards are on.');
    expect(unknownSwitch).not.toContain('Switch off for everyone');
  });
});

describe('draws', () => {
  it('lists each draw with its counts and status, with the audit closed', () => {
    const html = text(draw(answers()));
    expect(html).toContain('Week of 2026-12-07');
    expect(html).toContain('2 customers · 14 entries · 1 winners');
    expect(html).toContain('Drawn');
    expect(html).not.toContain('ab12cd34ef56');
  });

  it('says so when there is no draw, rather than showing a zero', () => {
    const html = text(draw({ ...answers(), draws: [] }));
    expect(html).toContain('No draw has run yet.');
  });

  it('a draw whose entries the server did not send shows dashes', () => {
    const draws = readDraws({ success: true, draws: [{ id: 'd1', weekKey: '2026-12-07', status: 'DONE' }] });
    const html = text(draw({ ...answers(), draws }));
    expect(html).toContain('— customers · — entries · — winners');
  });
});

describe('when the server cannot answer', () => {
  it('503 says store rewards are not available yet, and offers no limits form', () => {
    const e = err(503, 'Store rewards are not available yet.', { code: 'NOT_INSTALLED' });
    const html = draw({ limitsError: e, drawsError: e });
    expect(text(html)).toContain('Store rewards are not available yet.');
    expect(html).toContain('data-testid="rewards-unavailable"');
    expect(html).not.toContain('data-testid="limit-maxPercentOff"');
    expect(h.buttons.map((b) => b.label)).not.toContain('Run the draw');
  });

  it('403 is a named refusal, with no figure drawn in the tiles', () => {
    const e = err(403, 'Permission required: platform.settings', { requiredPermissions: ['platform.settings'] });
    const html = text(draw({ limitsError: e, drawsError: e }));
    expect(html).toContain('The server refused: store rewards need the platform.settings permission');
    expect(html).toContain('Refused: needs platform.settings.');
    expect(html).not.toContain('Store rewards are not available yet.');
  });

  it('a server fault is a failure to load, not an empty page', () => {
    const html = text(draw({ limitsError: err(500, 'Something went wrong.'), drawsError: err(500, 'Something went wrong.') }));
    expect(html).toContain('Not confirmed');
    expect(html).not.toContain('No draw has run yet.');
  });
});

describe('rights', () => {
  it('an admin without platform.settings has every action switched off, with the reason', () => {
    const html = draw({ ...answers(), user: SUPPORT });
    expect(text(html)).toContain('Your admin role does not hold platform.settings.');
    const by = (label) => h.buttons.find((b) => b.label === label);
    expect(by('Switch off for everyone').disabled).toBe(true);
    expect(by('Run the draw').disabled).toBe(true);
    expect(by('Cancel this voucher').disabled).toBe(true);
  });

  it('while the rights are not known, the actions that move limits are off (fail closed)', () => {
    draw({ ...answers(), user: { role: 'ADMIN', rights: 'unknown' } });
    expect(h.buttons.find((b) => b.label === 'Switch off for everyone').disabled).toBe(true);
  });

  it('a super admin may use them', () => {
    draw(answers());
    expect(h.buttons.find((b) => b.label === 'Switch off for everyone').disabled).toBe(false);
    expect(h.buttons.find((b) => b.label === 'Run the draw').disabled).toBe(false);
    expect(h.buttons.find((b) => b.label === 'Cancel this voucher').disabled).toBe(false);
  });
});
