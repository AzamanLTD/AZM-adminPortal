import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  approvalTier, bookedUsdc, coldStorageBody, corporatePurchaseBody, escrowPolicyChanges, feeProfileBody,
  formatMoney, fractionPct, holdsRight, isRefusal, readAuditLogs, readColdStorage, readCorporatePurchase,
  readFeeLab, readFeeLabHistory, readFeeLabPublish, readFeeProfileDeactivated, readFeeProfileSaved, readFeeProfiles,
  readMoneySettingSave, readPayoutSettings, readResolvedProfile, readRevenue, readSettings, readSettingsSave,
  readSystemHealth, readWithdrawalDecision, readWithdrawalQueue, refusalOf, reviewChecks, totalsByCurrency,
  withdrawalAmount,
} from './finance';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

// Each fixture is the backend's answer as it sends it (backend main,
// controllers named in finance.js), Decimals already numbers.

describe('formatMoney', () => {
  it('writes cedis as GH₵ and USDC as $', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    expect(formatMoney(1250, 'GHS')).toBe('GH₵ 1,250.00');
    expect(formatMoney(12.5, 'USDC')).toBe('$12.50');
    expect(formatMoney(-3, 'USDC')).toBe('−$3.00');
    expect(formatMoney(0.0034, 'USDC')).toBe('$0.0034');
  });
  it('shows a dash, not 0, for a value it cannot read', () => {
    expect(formatMoney(null, 'GHS')).toBe('—');
    expect(formatMoney('abc', 'USDC')).toBe('—');
  });
  it('writes a fraction as a percent', () => {
    expect(fractionPct(0.025)).toBe('2.5%');
    expect(fractionPct(null)).toBe('—');
  });
});

describe('holdsRight', () => {
  it('follows a permission list when there is one', () => {
    expect(holdsRight({ role: 'ADMIN', permissions: ['withdrawals.review'] }, 'withdrawals.approve')).toBe(false);
    expect(holdsRight({ role: 'ADMIN', permissions: ['withdrawals.approve'] }, 'withdrawals.approve')).toBe(true);
    expect(holdsRight({ role: 'ADMIN', permissions: ['*'] }, 'fees.manage')).toBe(true);
  });
  it('fails closed for a money right while the list is not known', () => {
    expect(holdsRight({ role: 'ADMIN' }, 'fees.manage')).toBe(false);
    expect(holdsRight({ role: 'ADMIN', permissions: [] }, 'withdrawals.approve')).toBe(false);
    expect(holdsRight({ role: 'ADMIN', rights: 'unknown' }, 'withdrawals.approve')).toBe(false);
    expect(holdsRight({ role: 'USER' }, 'fees.manage')).toBe(false);
    expect(holdsRight(null, 'fees.manage')).toBe(false);
    // A right that moves no money is still offered, and the server decides.
    expect(holdsRight({ role: 'ADMIN' }, 'withdrawals.review')).toBe(true);
    // The legacy full admin, as the server sends it.
    expect(holdsRight({ role: 'ADMIN', rights: 'known', permissions: ['*'] }, 'fees.manage')).toBe(true);
  });
  it('tells a refusal from an unconfirmed outcome', () => {
    const err = Object.assign(new Error('Admin permission required: fees.manage'), { statusCode: 403 });
    expect(refusalOf(err)).toEqual({ status: 403, code: null, message: 'Admin permission required: fees.manage' });
    expect(isRefusal(err)).toBe(true);
    expect(isRefusal(Object.assign(new Error('x'), { statusCode: 500 }))).toBe(false);
  });
});

describe('readRevenue (GET /api/admin/profit-breakdown)', () => {
  const body = {
    success: true,
    data: {
      sourceBreakdown: { P2P_MARGIN: { totalUsdc: 30, count: 4, grossUsdc: 30, reversedUsdc: 0, reversalCount: 0 } },
      dailyPnl: [{ date: '2026-11-29', profit: 30, volume: null, users: null, bySource: {} }],
      totalProfit: 30, totalTransactions: 4,
      reversals: { totalUsdc: 0, count: 0 }, excluded: { totalUsdc: 0, count: 0, items: [] },
      period: { key: '7d', from: '2026-11-23T00:00:00Z', to: '2026-11-30T00:00:00Z' },
    },
  };
  it('reads the envelope and the inner data alike', () => {
    expect(readRevenue(body)?.totalUsdc).toBe(30);
    expect(readRevenue(body.data)?.periodKey).toBe('7d');
  });
  it('answers null, not zeros, for a shape it does not know', () => {
    expect(readRevenue({ success: true, data: {} })).toBeNull();
    expect(readRevenue(null)).toBeNull();
    expect(readRevenue({ data: { sourceBreakdown: {}, dailyPnl: [], totalProfit: 'n/a' } })).toBeNull();
  });
});

describe('withdrawals (GET /api/admin/withdrawals/pending, drained)', () => {
  const usdc = {
    id: 41, amount: 250, amountGhs: null, settlementCurrency: null, payoutMethod: 'BINANCE_ID', network: null,
    destination: '387221904', status: 'PENDING', userId: 7, createdAt: '2026-11-29T10:00:00.000Z',
    user: { id: 7, username: 'ama', email: 'ama@example.com', kycStatus: 'VERIFIED', banStatus: 'ACTIVE', strikeCount: 0, tradesCompleted: 40 },
  };
  const ghs = {
    ...usdc, id: 42, amount: 0, amountGhs: 1250, settlementCurrency: 'GHS_NATIVE', payoutMethod: 'MOMO',
    user: { ...usdc.user, id: 8, username: 'kofi', kycStatus: 'PENDING', tradesCompleted: 1 },
  };

  it('reads a native-GHS payout in cedis, not as $0', () => {
    expect(withdrawalAmount(ghs)).toEqual({ value: 1250, currency: 'GHS' });
    expect(withdrawalAmount(usdc)).toEqual({ value: 250, currency: 'USDC' });
    expect(withdrawalAmount({ amount: 'x' })).toBeNull();
  });

  it('reads the cached queue with its frozen rows and keeps currencies apart', () => {
    const cached = Object.assign([usdc, ghs], {
      frozen: [{ id: 'tx-1', type: 'WITHDRAWAL_FIAT', amountUsdc: 0, amountGhs: 80, settlementCurrency: 'GHS_NATIVE', status: 'FROZEN_DISPUTE', createdAt: '2026-11-28T09:00:00.000Z', user: { id: 9, username: 'efua' } }],
      counts: { pending: 2, frozen: 1 }, pagination: { nextCursor: null, hasMore: false, limit: 100, page: 1, total: 2 }, truncated: false,
    });
    const q = readWithdrawalQueue(cached);
    expect(q?.rows).toHaveLength(2);
    expect(q?.frozen[0].amount).toEqual({ value: 80, currency: 'GHS' });
    expect(q?.total).toBe(2);
    expect(totalsByCurrency(q?.rows || [])).toEqual({ USDC: 250, GHS: 1250, unknown: 0 });
    expect(readWithdrawalQueue(undefined)).toBeNull();
    expect(readWithdrawalQueue({ pending: [] })).toBeNull();
  });

  it('names the approvals the server will ask for, and none for a cedi payout', () => {
    expect(approvalTier({ value: 500, currency: 'USDC' })).toEqual({ approvals: 1, financeOrCompliance: false });
    expect(approvalTier({ value: 10000, currency: 'USDC' })?.approvals).toBe(2);
    expect(approvalTier({ value: 60000, currency: 'USDC' })).toEqual({ approvals: 3, financeOrCompliance: true });
    expect(approvalTier({ value: 900000, currency: 'GHS' })).toBeNull();
  });

  it('weighs the record into checks without inventing an amount check for cedis', () => {
    const now = new Date('2026-11-30T10:00:00.000Z').getTime();
    const clear = reviewChecks(/** @type {any} */ (readWithdrawalQueue([usdc])?.rows[0]), now);
    expect(clear.level).toBe('clear');
    const care = reviewChecks(/** @type {any} */ (readWithdrawalQueue([ghs])?.rows[0]), now);
    expect(care.level).toBe('care');
    expect(care.checks.map((c) => c.label)).toContain('Identity not verified (PENDING)');
    expect(care.checks.some((c) => /amount/i.test(c.label))).toBe(false);
  });

  it('confirms a decision only from a success reply', () => {
    expect(readWithdrawalDecision({ success: true, message: 'Withdrawal #41 approved.', data: { withdrawalId: 41, userId: 7, amount: 250 } }))
      .toEqual({ id: 41, message: 'Withdrawal #41 approved.' });
    expect(readWithdrawalDecision({ success: false, message: 'No' })).toBeNull();
    expect(readWithdrawalDecision({})).toBeNull();
  });
});

describe('pools (GET /api/admin/system-health, /payouts/settings, war room)', () => {
  const health = {
    success: true,
    data: {
      pools: {
        masterCrypto: 52000.5, hotWallet: 8100, fiatPool: 310000, fiatPoolUnit: 'GHS', fiatPoolRegime: 'GHS_AUTHORITY',
        profitFees: 4200.25, totalSystemValue: 64300.75, totalSystemValueUnit: 'USDC', fiatPoolExcludedFromUsdcTotal: true,
      },
      oracle: { liveUsdToGhs: 12.5, liveRetailRate: 15.4, liveCorporateRate: 0, rateSource: 'KOTANI_PAY', lastExternalSync: '2026-11-30T08:00:00.000Z' },
      engine: { status: 'ONLINE', lastTradeCompleted: null, lastDeposit: '2026-11-30T07:00:00.000Z', uptime: '3d 4h' },
      timestamp: '2026-11-30T09:00:00.000Z',
    },
  };
  it('reads the pools as numbers with the fiat pool in its own unit', () => {
    const h = readSystemHealth(health);
    expect(h?.masterCryptoUsdc).toBe(52000.5);
    expect(h?.fiatPool).toEqual({ value: 310000, unit: 'GHS', regime: 'GHS_AUTHORITY' });
    expect(h?.totalUsdc).toBe(64300.75);
    expect(h?.fiatExcluded).toBe(true);
    expect(h?.oracle.retail).toBe(15.4);
    expect(h?.oracle.corporate).toBeNull();
  });
  it('does not read the old { balance, status } objects as zeros', () => {
    const h = readSystemHealth({ success: true, data: { pools: { masterCrypto: { balance: 5 } } } });
    expect(h?.masterCryptoUsdc).toBeNull();
    expect(readSystemHealth({ success: true })).toBeNull();
  });
  it('reads the payout settings and the floor only in the pool unit', () => {
    const p = readPayoutSettings({
      success: true,
      settings: { autoPayoutEnabled: true, autoPayoutThresholdUsdc: 100, autoPayoutMaxAmountUsdc: 1000, autoPayoutIntervalMs: 60000 },
      pool: { balance: 310000, currency: 'GHS', alertThreshold: 77000, alertThresholdUsdc: 5000, alertThresholdCurrency: 'GHS' },
    });
    expect(p?.pool).toEqual({ balance: 310000, currency: 'GHS', alertThreshold: 77000 });
    expect(readPayoutSettings({ success: true, settings: {} })).toBeNull();
  });
  it('builds the war-room bodies the server reads', () => {
    expect(corporatePurchaseBody({ usdcAmount: '5000', fiatSentTotal: '76500', discountRate: '15.30', actualMarketRate: '15.45' }))
      .toEqual({ ok: true, body: { usdcAmount: '5000', fiatSentTotal: '76500', discountRate: '15.30', actualMarketRate: '15.45', purchaseMethod: 'MANUAL' } });
    expect(corporatePurchaseBody({ usdcAmount: '1e3', fiatSentTotal: '1', discountRate: '1', actualMarketRate: '1' }).ok).toBe(false);
    expect(corporatePurchaseBody({ usdcAmount: '0', fiatSentTotal: '1', discountRate: '1', actualMarketRate: '1' }).ok).toBe(false);
    expect(coldStorageBody({ amountUsdc: '10000', direction: 'TO_COLD', notes: ' rotation ' }))
      .toEqual({ ok: true, body: { amountUsdc: '10000', direction: 'TO_COLD', notes: 'rotation' } });
    expect(coldStorageBody({ amountUsdc: '10', direction: 'HOT_TO_COLD' }).ok).toBe(false);
  });
  it('confirms a war-room entry only from the success reply', () => {
    expect(readCorporatePurchase({ success: true, data: { purchaseLog: { id: 'cp-1' }, systemMasterCrypto: 57000.5 } }))
      .toEqual({ logId: 'cp-1', masterCryptoUsdc: 57000.5 });
    expect(readCorporatePurchase({ success: false, code: 'IDEMPOTENCY_KEY_REQUIRED' })).toBeNull();
    expect(readColdStorage({ success: true, message: 'Cold storage movement logged: TO_COLD.', data: { log: { id: 'cs-1' } } })?.logId).toBe('cs-1');
    expect(readColdStorage({ success: true, data: {} })).toBeNull();
  });
});

describe('fee lab (GET /api/admin/fee-lab, /history, POST /publish)', () => {
  it('reads the overview and refuses a partial one', () => {
    const d = { period: '30d', periodDays: 30, flows: [{ id: 'P2P', label: 'P2P trading' }], catalog: [], actuals: { P2P_MARGIN: { revenueUsdc: 30, count: 4 } }, volumes: {} };
    expect(readFeeLab({ success: true, data: d })?.volumeErrors).toEqual({});
    expect(bookedUsdc(d.actuals)).toBe(30);
    expect(readFeeLab({ success: true, data: { ...d, catalog: undefined } })).toBeNull();
    expect(readFeeLab({ success: true, data: { ...d, periodDays: 0 } })).toBeNull();
  });
  it('reads the history', () => {
    const h = readFeeLabHistory({ success: true, data: [{ id: 'p1', at: '2026-11-29T10:00:00.000Z', adminId: 3, adminName: null, reason: 'Match market', items: [{ key: 'fee.p2p.default', old: 200, new: 150 }] }] });
    expect(h?.[0]).toMatchObject({ id: 'p1', who: 'Admin 3', reason: 'Match market' });
    expect(readFeeLabHistory({ success: true, data: {} })).toBeNull();
  });
  it('confirms a publish only with its id and what was published', () => {
    expect(readFeeLabPublish({ success: true, data: { publishId: 'u-1', published: [{ key: 'fee.p2p.default', from: 200, to: 150 }], catalog: [] } }))
      .toEqual({ publishId: 'u-1', published: [{ key: 'fee.p2p.default', from: 200, to: 150 }] });
    expect(readFeeLabPublish({ success: true, data: {} })).toBeNull();
    expect(readFeeLabPublish({ success: true })).toBeNull();
  });
});

describe('global settings (GET/PUT /api/admin/settings, audit log)', () => {
  const body = {
    success: true,
    settings: {
      p2pFeePct: 0.02, bankMargin: 0.03, thirdPartyMargin: 0.02, vendorShareUnder1k: 0.4, vendorShareOver1k: 0.5,
      tierThreshold: 1000, vendorMinCollateral: 500, baseExitFeePct: 0.02, fiatWithdrawalFeePct: 0.02,
      cryptoWithdrawalFeePct: 0.01, cryptoPlatformFeePct: 0, susuProfitPct: 0.03,
      smartEscrowFeePct: 0.005, escrowDraftExpiryHours: 24, escrowFundedExpiryDays: 30,
      withdrawalFeeByRiskTier: { STANDARD: 0.02, TRUSTED: 0.005, HIGH_RISK: 0.05 },
      feeByPaymentMethod: '{"ZELLE":0.02,"PAYPAL":0.04}',
      supportedPaymentMethods: [{ key: 'ZELLE', label: 'Zelle', riskLevel: 'LOW', requiredFields: [{ name: 'email', label: 'Zelle Email', type: 'email', placeholder: 'you@email.com' }] }],
    },
  };
  it('reads numbers, JSON maps and the payment-method objects the server stores', () => {
    const s = readSettings(body);
    expect(s?.p2pFeePct).toBe(0.02);
    expect(s?.feeByPaymentMethod).toEqual({ ZELLE: 0.02, PAYPAL: 0.04 });
    expect(s?.supportedPaymentMethods?.[0]).toMatchObject({ key: 'ZELLE', label: 'Zelle', riskLevel: 'LOW' });
  });
  it('answers null for an answer with none of the fields', () => {
    expect(readSettings({ success: true, settings: {} })).toBeNull();
    expect(readSettings({ success: true })).toBeNull();
  });
  it('confirms a save only from the success reply', () => {
    expect(readSettingsSave({ success: true, message: 'Settings updated.', settings: { escrowDraftExpiryHours: 48 } }))
      .toEqual({ fields: ['escrowDraftExpiryHours'], message: 'Settings updated.' });
    expect(readSettingsSave({ success: false, code: 'FEE_MANAGED_IN_FEE_LAB' })).toBeNull();
  });
  it('finds escrow policy changes from this page and from the Fee Lab', () => {
    const logs = readAuditLogs({
      success: true,
      logs: [
        { id: 3, adminName: 'Ama', targetType: 'FEE_LAB', createdAt: '2026-11-29T10:00:00.000Z', changes: { reason: 'x', items: [{ key: 'fee.escrow.pct', old: 50, new: 75 }, { key: 'fee.p2p.default', old: 200, new: 150 }] } },
        { id: 2, adminName: 'Kofi', targetType: 'GLOBAL_SETTINGS', createdAt: '2026-11-28T10:00:00.000Z', changes: { escrowDraftExpiryHours: { old: 24, new: 48 } } },
        { id: 1, adminName: 'Yaw', targetType: 'GLOBAL_SETTINGS', createdAt: '2026-11-27T10:00:00.000Z', changes: { bankMargin: { old: 0.03, new: 0.025 } } },
      ],
    });
    const found = escrowPolicyChanges(logs || []);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ origin: 'Fee Lab', items: [{ label: 'Escrow fee', from: '0.5%', to: '0.75%' }] });
    expect(found[1].items).toEqual([{ label: 'Draft expiry', from: '24 hours', to: '48 hours' }]);
    expect(readAuditLogs({ success: true })).toBeNull();
  });
});

describe('fee profiles (/api/admin/fee-profiles)', () => {
  it('reads every scope the server allows', () => {
    const list = readFeeProfiles({
      success: true,
      profiles: [{ id: 'b1', name: 'Gold vendors', targetScope: 'VENDOR_TIER', targetValue: 'GOLD', platformFeePct: 0.015, adminSplitPct: 0.6, vendorSplitPct: 0.4, exitFeePct: 0.015, priority: 5, isActive: true, validFrom: null, validUntil: null }],
    });
    expect(list?.[0]).toMatchObject({ id: 'b1', targetScope: 'VENDOR_TIER', platformFeePct: 0.015 });
    expect(readFeeProfiles({ success: true })).toBeNull();
  });
  it('builds a body the server accepts and refuses what it would refuse', () => {
    const ok = feeProfileBody({ name: 'Christmas', targetScope: 'HOLIDAY', platformFeePct: '1.5', adminSplitPct: '60', exitFeePct: '2', priority: '3', validFrom: '2026-12-20', validUntil: '2026-12-31' });
    expect(ok).toEqual({ ok: true, body: { name: 'Christmas', targetScope: 'HOLIDAY', targetValue: null, platformFeePct: 0.015, adminSplitPct: 0.6, vendorSplitPct: 0.4, exitFeePct: 0.02, priority: 3, validFrom: '2026-12-20', validUntil: '2026-12-31' } });
    expect(feeProfileBody({ name: 'x', targetScope: 'CUSTOM', targetValue: '', platformFeePct: '1', adminSplitPct: '50', exitFeePct: '1' }).ok).toBe(false);
    expect(feeProfileBody({ name: 'x', targetScope: 'ALL', platformFeePct: '101', adminSplitPct: '50', exitFeePct: '1' }).ok).toBe(false);
    expect(feeProfileBody({ name: 'x', targetScope: 'GOLD', platformFeePct: '1', adminSplitPct: '50', exitFeePct: '1' }).ok).toBe(false);
  });
  it('confirms writes only from success replies', () => {
    expect(readFeeProfileSaved({ success: true, message: 'Fee profile created.', profile: { id: 'n1', name: 'New', targetScope: 'ALL', priority: 0, isActive: true } })?.id).toBe('n1');
    expect(readFeeProfileSaved({ success: true })).toBeNull();
    expect(readFeeProfileDeactivated({ success: true, message: 'Fee profile deactivated.' })).toBe('Fee profile deactivated.');
    expect(readFeeProfileDeactivated({ success: false })).toBeNull();
    expect(readResolvedProfile({ success: true, resolvedProfile: { matchedProfile: false, platformFeePct: 0, adminSplitPct: 0, vendorSplitPct: 0, exitFeePct: 0, profileId: 'no-profile-matched', profileName: 'No Profile (using GlobalSettings)' } })?.matched).toBe(false);
    expect(readResolvedProfile({ success: true })).toBeNull();
  });
});

describe('money settings (PUT /api/admin/money-settings/:key)', () => {
  it('confirms a change only with the stored revision', () => {
    expect(readMoneySettingSave({
      success: true,
      data: { revision: { key: 'quoteTtl.payment_topup', value: 60, effectiveFrom: '2026-12-01T00:00:00.000Z' }, current: { value: 45 }, scheduled: true },
      key: 'quoteTtl.payment_topup', value: 45, scheduled: true,
    })).toEqual({ key: 'quoteTtl.payment_topup', value: 60, effectiveFrom: '2026-12-01T00:00:00.000Z', scheduled: true });
    expect(readMoneySettingSave({ success: true, key: 'x' })).toBeNull();
  });
});
