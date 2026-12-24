// What the portal says and offers while USDC is out of it (lib/cryptoScope),
// which is how it launches. The switch is off here unless a test turns it on.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usdcOn, isCrypto, hidesCurrency, NOT_IN_CEDIS } from './cryptoScope';
import { resolveNav, locate } from './nav';
import { sayCode } from './codeWords';
import { jobWords } from './systemView';
import { sourceLabel } from './revenueBreakdown';
import { cediCatalog } from './feeLabModel';
import { buildMoneySettingsModel } from './moneySettingsContract';
import { escrowRulingPlan } from './moneyConfirm';
import { buildFeed, escrowHeld, money, moneyHeld, readDisputeQueue } from './readers/ops';
import { formatHeld, formatMoney } from './readers/finance';
import { price } from './readers/compliance';
import { money as systemMoney } from './readers/system';

afterEach(() => vi.unstubAllEnvs());
const on = () => vi.stubEnv('VITE_ADMIN_USDC', 'on');
const CRYPTO = /USDC|USDT|crypto|polygon|on-?chain|\bgas\b|AZM/i;
const addresses = (counts) => resolveNav({ counts }).flatMap((c) => c.groups.flatMap((g) => g.items.map((i) => i.to)));

describe('the switch', () => {
  it('is off unless the build says exactly on', () => {
    expect(usdcOn()).toBe(false);
    for (const value of ['', 'true', '1', 'ON', undefined]) expect(usdcOn({ env: { VITE_ADMIN_USDC: value } })).toBe(false);
    expect(usdcOn({ env: { VITE_ADMIN_USDC: 'on' } })).toBe(true);
  });
  it('knows a crypto currency from a cedi one, however it is written', () => {
    expect(['usdc', ' USDT ', 'MATIC'].every(isCrypto)).toBe(true);
    expect([null, undefined, '', 'GHS', 'USD'].some(isCrypto)).toBe(false);
    expect(hidesCurrency('USDC')).toBe(true);
    on();
    expect(hidesCurrency('USDC')).toBe(false);
  });
});

describe('the menu and the jump palette', () => {
  it('leave out the pages that are only about USDC, and bring them back with the switch', () => {
    for (const to of ['/war-room', '/fee-engine', '/fee-profiles']) expect(addresses()).not.toContain(to);
    expect(addresses()).toContain('/escrow-disputes');
    expect(addresses()).toContain('/fee-lab');
    expect(resolveNav().every((c) => c.groups.every((g) => g.items.length > 0))).toBe(true);
    on();
    for (const to of ['/war-room', '/fee-engine', '/fee-profiles']) expect(addresses()).toContain(to);
  });
  it('bring the war room back while a trade dispute waits, and only the war room', () => {
    for (const waiting of [1, '50+']) {
      expect(addresses({ disputes: waiting })).toContain('/war-room');
      expect(addresses({ disputes: waiting })).not.toContain('/fee-engine');
    }
    for (const none of [0, undefined, null, '']) expect(addresses({ disputes: none })).not.toContain('/war-room');
    expect(locate(resolveNav({ counts: { disputes: 2 } }), '/war-room')?.item.to).toBe('/war-room');
  });
});

describe('amounts', () => {
  it('never turn a USDC amount into cedis or dollars, and keep unknown a dash', () => {
    expect(money(12.5, 'USDC')).toBe(NOT_IN_CEDIS);
    expect(formatMoney(12.5, 'USDC')).toBe(NOT_IN_CEDIS);
    expect(systemMoney(12.5, 'USDC')).toBe(NOT_IN_CEDIS);
    expect(money(12.5, 'GHS')).toBe('GH₵ 12.50');
    expect(formatMoney(12.5, 'GHS')).toBe('GH₵ 12.50');
    expect(money(null, 'USDC')).toBe('—');
    expect(formatMoney(null, 'USDC')).toBe('—');
    expect(systemMoney(null, 'USDC')).toBe('—');
  });
  it('state the real amount and currency where an admin decides on that money', () => {
    expect(moneyHeld(12.5, 'USDC')).toBe('12.50 USDC');
    expect(formatHeld(12.5, 'USDC')).toBe('12.50 USDC');
    expect(formatHeld(12.5, 'GHS')).toBe('GH₵ 12.50');
  });
  it('use the cedi price whenever the server sent one', () => {
    expect(price(120, 8)).toBe('GH₵ 120.00');
    expect(price(null, 8)).toBe(NOT_IN_CEDIS);
    expect(price(null, null)).toBeNull();
  });
});

describe('an escrow dispute', () => {
  const payer = { username: 'ama' };
  const payee = { username: 'kofi' };
  const held = (amount, fee = null) => ({ amount, fee, currency: /** @type {const} */ ('GHS') });

  it('reads the cedi columns of a cedi escrow, and a missing one as unknown', () => {
    expect(escrowHeld({ currency: 'GHS', amountGhs: '250.50', feeGhs: '5.01', amountUsdc: null })).toEqual({ amount: 250.5, fee: 5.01, currency: 'GHS' });
    expect(escrowHeld({ currency: 'GHS', amountGhs: null, amountUsdc: '20' })).toEqual({ amount: null, fee: null, currency: 'GHS' });
    expect(escrowHeld({ amountUsdc: '20', feeUsdc: '1' })).toEqual({ amount: 20, fee: 1, currency: 'USDC' });
  });
  it('is ruled in cedis: the split adds up to the pesewa', () => {
    const plan = escrowRulingPlan({ ruling: 'SPLIT', payerPct: 50, held: held(100.01), payer, payee });
    expect(plan).toMatchObject({ ok: true, payerGhs: 50.01, payeeGhs: 50, payerUsdc: null, payeeUsdc: null });
    expect(plan.title).toContain('GH₵ 100.01');
    expect(plan.lines.join(' ')).not.toMatch(/USDC|\$/);
    for (const [amount, pct] of [[0.01, 50], [33.33, 33.33], [1234.56, 12.5], [99999.99, 66.67]]) {
      const p = escrowRulingPlan({ ruling: 'SPLIT', payerPct: pct, held: held(amount), payer, payee });
      expect(Math.round((p.payerGhs + p.payeeGhs) * 100)).toBe(Math.round(amount * 100));
    }
  });
  it('says who decides the fee on a refund, and sends a release whole', () => {
    expect(escrowRulingPlan({ ruling: 'FULL_REFUND', held: held(80, 2), payer, payee }).lines.join(' ')).toContain('GH₵ 2.00');
    expect(escrowRulingPlan({ ruling: 'FULL_RELEASE', held: held(80, 2), payer, payee })).toMatchObject({ payerGhs: 0, payeeGhs: 80 });
  });
  it('is not ruled when the amount held is not known', () => {
    expect(escrowRulingPlan({ ruling: 'FULL_RELEASE', held: held(null), payer, payee }).ok).toBe(false);
  });
  it('still states a USDC escrow in USDC', () => {
    const plan = escrowRulingPlan({ ruling: 'FULL_REFUND', held: { amount: 20, fee: null, currency: 'USDC' }, payer, payee });
    expect(plan.ok).toBe(true);
    expect(plan.lines.join(' ')).toContain('USDC');
  });
});

describe('words', () => {
  it('for movements, jobs and revenue sources say nothing of crypto', () => {
    for (const text of [sayCode('DEPOSIT_CRYPTO'), sayCode('WITHDRAWAL_CRYPTO'), jobWords('azm-auction'), jobWords('onchain-sweep'), jobWords('custody-recovery'), sourceLabel('GAS_FEE_REVENUE')]) {
      expect(text).toBeTruthy();
      expect(text).not.toMatch(CRYPTO);
    }
  });
});

describe('the Fee lab', () => {
  const point = (id, over = {}) => ({
    id, flow: 'STORE', status: 'CHARGED', name: id, summary: 'Taken from the seller.', when: 'At payment.', payer: 'Seller', refunds: [], caveats: [],
    params: [{ key: 'pct', unit: 'bps', label: 'Percentage' }], ...over,
  });
  it('keeps the fees charged in cedis, without their USDC parts or crypto in their help', () => {
    const list = cediCatalog([
      point('store.sale', {
        summary: 'Taken from the seller (in USDC or cedis). Shown at checkout.', caveats: ['Rounded to the pesewa.', 'Gas is not included.'],
        params: [{ key: 'pct', unit: 'bps', label: 'Percentage' }, { key: 'flat', unit: 'usdc', label: 'Flat fee' }],
      }),
      point('withdraw.crypto'), point('trade', { flow: 'P2P' }), point('swap', { flow: 'EXCHANGE' }), point('idea', { status: 'MODELED' }),
    ]);
    expect(list.map((p) => p.id)).toEqual(['store.sale']);
    expect(list[0].params.map((p) => p.key)).toEqual(['pct']);
    expect(list[0].summary).toBe('Taken from the seller. Shown at checkout.');
    expect(list[0].caveats).toEqual(['Rounded to the pesewa.']);
  });
  it('drops a point left with nothing to set', () => {
    expect(cediCatalog([point('flat.only', { params: [{ key: 'flat', unit: 'usdc', label: 'Flat fee' }] })])).toEqual([]);
  });
});

describe('Money settings', () => {
  const snapshot = {
    settings: ['quoteTtl.payment_topup', 'quoteTtl.bucket_convert', 'balanceHeadlineMode'].map((key) => ({ key, value: key.startsWith('quote') ? 45 : 'NATIVE_ONLY', history: [] })),
  };
  const admin = { role: 'FINANCE_ADMIN', permissions: ['money.settings.view', 'money.settings.write'] };
  const keys = () => buildMoneySettingsModel(/** @type {any} */ ({ admin, snapshot, mode: 'live' })).settings.map((/** @type {any} */ s) => s.key);
  it('leave out the settings about converting to USDC', () => {
    expect(keys()).toEqual(['quoteTtl.payment_topup', 'balanceHeadlineMode']);
    const model = buildMoneySettingsModel(/** @type {any} */ ({ admin, snapshot, mode: 'live' }));
    expect(JSON.stringify(model.settings.map((/** @type {any} */ s) => [s.label, s.description, s.explanation]))).not.toMatch(CRYPTO);
    on();
    expect(keys()).toContain('quoteTtl.bucket_convert');
  });
});

describe('the notifications feed', () => {
  it('keeps waiting money in the list, without its crypto amount', () => {
    const trade = /** @type {any} */ (readDisputeQueue({
      success: true, pagination: { total: 1 },
      disputes: [{ id: 9, crypto: 'USDT', amountCrypto: '40', status: 'DISPUTED', createdAt: '2026-12-24T09:00:00.000Z', buyer: { username: 'ama' }, vendor: { username: 'kofi' } }],
    })).items[0];
    const feed = buildFeed(/** @type {any} */ ({ disputes: { items: [trade] }, withdrawals: { items: [{ id: 3, amount: '12.5', status: 'PENDING', payoutMethod: 'MOBILE_MONEY', createdAt: '2026-12-24T09:00:00.000Z' }] } }));
    expect(feed).toHaveLength(2);
    expect(JSON.stringify(feed)).not.toMatch(CRYPTO);
    expect(JSON.stringify(feed)).not.toMatch(/\$/);
  });
});
