import { describe, expect, it } from 'vitest';
import { readRevenueBreakdown, sourceLabel } from './revenueBreakdown';
import { projectFeeEngineRevenue } from './feeEngineProjection';
import { readSettingsChange } from './feeChangeHistory';

// The backend's GET /api/admin/profit-breakdown `data`, as it sends it.
const RESPONSE = {
  pools: { profitFees: 12.5 },
  sourceBreakdown: {
    EXIT_FEE: { totalUsdc: 10, count: 1, grossUsdc: 10, reversedUsdc: 0, reversalCount: 0 },
    P2P_MARGIN: { totalUsdc: 30, count: 4, grossUsdc: 30, reversedUsdc: 0, reversalCount: 0 },
    SMART_ESCROW_FEE: { totalUsdc: 0, count: 1, grossUsdc: 2, reversedUsdc: 2, reversalCount: 1 },
  },
  dailyPnl: [
    { date: '2026-11-20', profit: 25, volume: 1500, users: 7, bySource: { P2P_MARGIN: 25 } },
    { date: '2026-11-21', profit: 15, volume: null, users: null, bySource: {} },
  ],
  totalProfit: 40,
  totalTransactions: 6,
  reversals: { totalUsdc: 2, count: 1 },
  excluded: {
    totalUsdc: 1010,
    count: 2,
    items: [
      { key: 'WITHDRAWAL_PRINCIPAL', source: 'ARBITRAGE_SPREAD', label: 'Cash-out principal', reason: 'Paid out.', totalUsdc: 1000, count: 1 },
      { key: 'REFERRER_PAYOUT', source: 'EXIT_FEE', label: "Referrer's half of the exit fee", reason: 'Paid to the referrer.', totalUsdc: 10, count: 1 },
    ],
  },
  period: { key: '7d', from: '2026-11-14T10:00:00.000Z', to: '2026-11-21T10:00:00.000Z' },
};

describe('readRevenueBreakdown', () => {
  it('reads the fields the backend sends', () => {
    const r = readRevenueBreakdown(RESPONSE);
    expect(r.periodKey).toBe('7d');
    expect(r.periodDays).toBe(7);
    expect(r.totalUsdc).toBe(40);
    expect(r.transactions).toBe(6);
    expect(r.avgDailyUsdc).toBeCloseTo(40 / 7, 9);
    expect(r.sources.map((s) => s.source)).toEqual(['P2P_MARGIN', 'EXIT_FEE', 'SMART_ESCROW_FEE']);
    expect(r.sources[2]).toEqual({
      source: 'SMART_ESCROW_FEE', label: 'Escrow and booking fee', totalUsdc: 0, count: 1, grossUsdc: 2, reversedUsdc: 2, reversalCount: 1,
    });
    expect(r.daily).toEqual([
      { date: '2026-11-20', profitUsdc: 25, volumeUsdc: 1500, users: 7 },
      { date: '2026-11-21', profitUsdc: 15, volumeUsdc: null, users: null },
    ]);
    expect(r.excluded.totalUsdc).toBe(1010);
    expect(r.excluded.items[0]).toMatchObject({ key: 'WITHDRAWAL_PRINCIPAL', label: 'Cash-out principal', totalUsdc: 1000 });
    expect(r.reversals).toEqual({ totalUsdc: 2, count: 1 });
  });

  it('accepts the whole response too', () => {
    expect(readRevenueBreakdown({ success: true, data: RESPONSE }).totalUsdc).toBe(40);
  });

  it('never reads the old field names (totalProfit30d, dailyPnL, bySource[])', () => {
    const r = readRevenueBreakdown({ totalProfit30d: 999, dailyPnL: [{ usd: 1 }], bySource: [{ source: 'X', usd: 5 }] });
    expect(r.totalUsdc).toBe(0);
    expect(r.daily).toEqual([]);
    expect(r.sources).toEqual([]);
  });

  it('an empty or missing answer is zeros, not a crash', () => {
    const r = readRevenueBreakdown(undefined, '24h');
    expect(r).toMatchObject({ periodKey: '24h', periodDays: 1, totalUsdc: 0, transactions: 0, sources: [], daily: [] });
    expect(r.excluded).toEqual({ totalUsdc: 0, count: 0, items: [] });
  });

  it('labels a source it does not know from its name', () => {
    expect(sourceLabel('NEW_THING_FEE')).toBe('New thing fee');
  });
});

describe('projectFeeEngineRevenue', () => {
  // 30 days of booked revenue: P2P 300, cash-out fees 100, other 50.
  const breakdown = {
    totalUsdc: 450,
    periodDays: 30,
    sources: [
      { source: 'P2P_MARGIN', totalUsdc: 300 },
      { source: 'EXIT_FEE', totalUsdc: 100 },
      { source: 'SUSU_FEE', totalUsdc: 50 },
    ],
  };
  const saved = {
    vendorShareUnder1k: 0.4,
    vendorShareOver1k: 0.5,
    tierThreshold: 1000,
    fiatWithdrawalFeePct: 0.02,
    baseExitFeePct: 0.02,
    cryptoWithdrawalFeePct: 0.01,
    cryptoPlatformFeePct: 0,
    bankMargin: 0.03,
    thirdPartyMargin: 0.02,
    vendorMinCollateral: 100,
    withdrawalFeeByRiskTier: { STANDARD: 0.02, TRUSTED: 0.005, HIGH_RISK: 0.05 },
  };

  it('no change: projected equals booked, nothing to explain', () => {
    const p = projectFeeEngineRevenue({ breakdown, saved, draft: { ...saved } });
    expect(p.currentMonthlyUsdc).toBe(450);
    expect(p.projectedLowUsdc).toBe(450);
    expect(p.projectedHighUsdc).toBe(450);
    expect(p.changed).toBe(false);
    expect(p.levers).toEqual([]);
  });

  it('moves when a value moves: the old page compared the draft with itself and never changed', () => {
    // Vendor share under the threshold 40% → 30%: Azaman 60% → 70% there.
    const p = projectFeeEngineRevenue({ breakdown, saved, draft: { ...saved, vendorShareUnder1k: 0.3 } });
    expect(p.changed).toBe(true);
    expect(p.levers).toHaveLength(1);
    const lever = p.levers[0];
    expect(lever.source).toBe('P2P_MARGIN');
    expect(lever.lowFactor).toBe(1);
    expect(lever.highFactor).toBeCloseTo(0.7 / 0.6, 9);
    expect(p.projectedLowUsdc).toBe(450);
    expect(p.projectedHighUsdc).toBeCloseTo(450 + 300 * (0.7 / 0.6 - 1), 9);
    expect(p.exact).toBe(false);
  });

  it('a lower share projects a loss', () => {
    const p = projectFeeEngineRevenue({ breakdown, saved, draft: { ...saved, vendorShareUnder1k: 0.7, vendorShareOver1k: 0.7 } });
    expect(p.deltaHighUsdc).toBe(0);
    expect(p.deltaLowUsdc).toBeCloseTo(300 * (0.3 / 0.6 - 1), 9);
  });

  it('scales booked revenue from a shorter period to a month', () => {
    const p = projectFeeEngineRevenue({ breakdown: { ...breakdown, periodDays: 7 }, saved, draft: saved });
    expect(p.currentMonthlyUsdc).toBeCloseTo(450 * 30 / 7, 9);
  });

  it('the fiat withdrawal fee is only a fallback: with every risk tier set it changes nothing', () => {
    const p = projectFeeEngineRevenue({ breakdown, saved, draft: { ...saved, fiatWithdrawalFeePct: 0.04 } });
    expect(p.levers[0]).toMatchObject({ source: 'EXIT_FEE', lowFactor: 1, highFactor: 1 });
    expect(p.deltaHighUsdc).toBe(0);
    expect(p.levers[0].note).toMatch(/Fee Lab/);
  });

  it('with a risk tier missing, the fallback moves cash-out revenue by a range', () => {
    const partial = { ...saved, withdrawalFeeByRiskTier: { TRUSTED: 0.005 } };
    const p = projectFeeEngineRevenue({ breakdown, saved: partial, draft: { ...partial, fiatWithdrawalFeePct: 0.03 } });
    expect(p.levers[0]).toMatchObject({ source: 'EXIT_FEE', lowFactor: 1 });
    expect(p.levers[0].highFactor).toBeCloseTo(1.5, 9);
    expect(p.deltaHighUsdc).toBeCloseTo(50, 9);
    expect(p.levers[0].note).toMatch(/STANDARD, HIGH_RISK/);
  });

  it('fields that do not move revenue are named with the reason', () => {
    const p = projectFeeEngineRevenue({ breakdown, saved, draft: { ...saved, cryptoWithdrawalFeePct: 0.02, bankMargin: 0.05 } });
    expect(p.levers).toEqual([]);
    expect(p.changed).toBe(true);
    expect(p.unaffected.map((u) => u.key)).toEqual(['bankMargin', 'cryptoWithdrawalFeePct']);
    expect(p.projectedHighUsdc).toBe(450);
  });

  it('a blank draft field counts as unchanged', () => {
    const p = projectFeeEngineRevenue({ breakdown, saved, draft: { ...saved, vendorShareUnder1k: '' , tierThreshold: NaN } });
    expect(p.changed).toBe(false);
  });
});

describe('readSettingsChange', () => {
  it('reads a Fee Engine save', () => {
    const c = readSettingsChange({
      id: 'a1', adminName: 'Owner', targetType: 'GLOBAL_SETTINGS', createdAt: '2026-11-20T10:00:00.000Z',
      changes: { vendorShareUnder1k: { old: 0.4, new: 0.3 }, tierThreshold: { old: 1000, new: 1500 } },
    });
    expect(c).toEqual({
      id: 'a1', at: '2026-11-20T10:00:00.000Z', who: 'Owner', origin: 'Fee Engine', reason: null,
      items: [
        { key: 'vendorShareUnder1k', old: 0.4, new: 0.3, direction: 'down' },
        { key: 'tierThreshold', old: 1000, new: 1500, direction: 'up' },
      ],
    });
  });

  it('reads a Fee Lab publish (its fields are in items, with the reason)', () => {
    const c = readSettingsChange({
      id: 'b2', adminName: 'Owner', targetType: 'FEE_LAB',
      changes: { reason: 'Match the market', items: [{ key: 'fee.escrow.pct', target: {}, old: 50, new: 75 }] },
    });
    expect(c.origin).toBe('Fee Lab');
    expect(c.reason).toBe('Match the market');
    expect(c.items).toEqual([{ key: 'fee.escrow.pct', old: 50, new: 75, direction: 'up' }]);
  });

  it('reads a money-settings change (no old value)', () => {
    const c = readSettingsChange({ id: 'c3', targetType: 'MONEY_SETTING', targetId: 'fx.spread', changes: { key: 'fx.spread', new: '150', reason: 'x' } });
    expect(c.origin).toBe('Money settings');
    expect(c.items).toEqual([{ key: 'fx.spread', old: undefined, new: '150', direction: null }]);
  });
});
