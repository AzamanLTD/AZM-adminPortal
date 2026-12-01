import { describe, expect, it, vi } from 'vitest';
import {
  approvalFailureKind, approveEach, batchApprovalPlan, batchToSend, escrowRulingPlan, exactMoney, forceTradePlan, readEscrowRulingOutcome,
  readFrozenUsdc, rulingShares, tradeRulingPlan, usdcUnits, withdrawalApprovalPlan,
} from './moneyConfirm';

const err = (statusCode, message = 'x', code) => Object.assign(new Error(message), statusCode == null ? {} : { statusCode }, code ? { code } : {});

describe('amounts as they are', () => {
  it('keeps every decimal the amount has, in its own currency', () => {
    expect(exactMoney(85, 'USDC')).toBe('$85.00');
    expect(exactMoney(28.333333, 'USDC')).toBe('$28.333333');
    expect(exactMoney(1500, 'GHS')).toBe('GH₵ 1,500.00');
    expect(exactMoney(120.5, 'USDT')).toBe('120.50 USDT');
    expect(exactMoney(null, 'USDC')).toBeNull();
  });
});

describe('approving a payout', () => {
  it('names who is paid, how much, in which currency, and that it cannot be undone', () => {
    const p = withdrawalApprovalPlan({ id: 7, amount: { value: 1500, currency: 'GHS' }, user: { username: 'ama' }, method: 'BANK', destination: '****4521' });
    expect(p.ok).toBe(true);
    expect(p.title).toBe('Pay GH₵ 1,500.00 to @ama?');
    expect(p.lines[0]).toContain('@ama is paid GH₵ 1,500.00 (cedis) by BANK, to ****4521');
    expect(p.undo).toMatch(/cannot be undone/);
  });
  it('does not offer a payout whose amount could not be read', () => {
    expect(withdrawalApprovalPlan({ id: 9, amount: null, user: null }).ok).toBe(false);
  });
  it('lists each payout of a batch and totals each currency apart', () => {
    const plan = batchApprovalPlan([
      { id: 1, amount: { value: 250, currency: 'USDC' }, user: { username: 'kofi' } },
      { id: 2, amount: { value: 1500, currency: 'GHS' }, user: { username: 'ama' } },
      { id: 3, amount: { value: 10.125, currency: 'USDC' }, user: { email: 'e@x.test' } },
    ]);
    expect(plan.items).toEqual([
      { id: 1, who: '@kofi', amount: '$250.00', currency: 'USDC' },
      { id: 2, who: '@ama', amount: 'GH₵ 1,500.00', currency: 'GHS' },
      { id: 3, who: 'e@x.test', amount: '$10.125', currency: 'USDC' },
    ]);
    expect(plan.totals).toEqual([{ currency: 'USDC', amount: '$260.125' }, { currency: 'GHS', amount: 'GH₵ 1,500.00' }]);
    expect(plan.unreadable).toBe(0);
  });
});

describe('what a batch approval sends', () => {
  const rows = [
    { id: 1, status: 'PENDING', amount: { value: 250, currency: 'USDC' }, user: { username: 'kofi' } },
    { id: 3, status: 'approved', amount: { value: 40, currency: 'USDC' }, user: { username: 'yaa' } },
    { id: 4, status: 'PENDING', amount: { value: 1500, currency: 'GHS' }, user: { username: 'ama' } },
  ];
  it('exactly the selected payouts the confirmation lists; the rest are named, not sent', () => {
    // #2 left the list on a refresh; #3 is being approved on its own.
    const s = batchToSend([4, 2, 1, 3], rows);
    expect(s.ids).toEqual([1, 4]);
    expect(s.rows.map((r) => r.id)).toEqual([1, 4]);
    expect(s.dropped).toEqual([2, 3]);
    expect(batchApprovalPlan(s.rows).items.map((i) => i.id)).toEqual(s.ids);
  });
  it('sends nothing when nothing selected is still waiting', () => {
    expect(batchToSend([9], rows)).toEqual({ rows: [], ids: [], dropped: [9] });
  });
});

describe('a batch approval', () => {
  it('reports a timed-out payout as outcome unknown, never as not approved', async () => {
    expect(approvalFailureKind(err(undefined, 'The operation was aborted.'))).toBe('unknown');
    expect(approvalFailureKind(err(502))).toBe('unknown');
    expect(approvalFailureKind(err(409))).toBe('refused');
    const send = vi.fn(async (id) => {
      if (id === 1) return { success: true, message: 'ok', data: { withdrawalId: 1 } };
      if (id === 2) throw Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
      if (id === 3) throw err(400, 'Needs 2 approvals');
      return { success: true }; // no decision in it
    });
    const r = await approveEach([1, 2, 3, 4], send, () => {});
    expect(r.map((x) => [x.id, x.outcome])).toEqual([[1, 'approved'], [2, 'unknown'], [3, 'refused'], [4, 'unknown']]);
  });
  it('stops at a refusal of the right itself', async () => {
    const onRight = vi.fn();
    const r = await approveEach([1, 2], async () => { throw err(403, 'Admin permission required: withdrawals.approve'); }, onRight);
    expect(r).toHaveLength(1);
    expect(onRight).toHaveBeenCalledWith('Admin permission required: withdrawals.approve');
  });
});

describe('an escrow ruling', () => {
  const people = { payer: { id: 5, username: 'yaa' }, payee: { id: 9, username: 'kente' } };
  it('a release names the payee and the whole amount', () => {
    const p = escrowRulingPlan({ ruling: 'FULL_RELEASE', amountUsdc: 85, ...people });
    expect(p.ok).toBe(true);
    expect(p.title).toBe('Release $85.00 to @kente?');
    expect(p.lines).toEqual(['@yaa (payer) gets $0.00 USDC.', '@kente (payee) gets $85.00 USDC.', 'Of $85.00 USDC held in escrow.']);
    expect(p.undo).toMatch(/cannot be undone/);
  });
  it('a refund names the payer, and says the fee is the server\'s to return', () => {
    const p = escrowRulingPlan({ ruling: 'FULL_REFUND', amountUsdc: 85, feeUsdc: 1.7, ...people });
    expect(p.payerUsdc).toBe(85);
    expect(p.payeeUsdc).toBe(0);
    expect(p.lines.join(' ')).toContain('$1.70 escrow fee');
  });
  it('a split shows the exact amounts the server will move', () => {
    const p = escrowRulingPlan({ ruling: 'SPLIT', payerPct: 33, amountUsdc: 85, ...people });
    expect(p.payerUsdc).toBe(28.05);
    expect(p.payeeUsdc).toBe(56.95);
    const third = escrowRulingPlan({ ruling: 'SPLIT', payerPct: 1, amountUsdc: 0.333333, ...people });
    expect(third.payerUsdc + third.payeeUsdc).toBeCloseTo(0.333333, 9);
    expect(third.lines[0]).toBe('@yaa (payer) gets $0.003333 USDC.');
  });
  it('is not offered without the amount held', () => {
    expect(escrowRulingPlan({ ruling: 'FULL_RELEASE', amountUsdc: null, ...people }).ok).toBe(false);
  });
});

describe('two admins ruling on one escrow dispute', () => {
  const sent = { ruling: 'SPLIT', rulingNotes: 'Half each', payerPct: 50 };
  it('my own ruling, as the server stored it', () => {
    const o = readEscrowRulingOutcome({ success: true, dispute: { status: 'RESOLVED', ruling: 'SPLIT', rulingNotes: 'Half each', payerPct: 50, payeePct: 50 } }, sent);
    expect(o.kind).toBe('ours');
  });
  it('the one who loses is told it was already ruled, never that theirs went through', () => {
    const o = readEscrowRulingOutcome({ success: true, dispute: { status: 'RESOLVED', ruling: 'FULL_REFUND', rulingNotes: 'Never delivered', payerPct: null } }, sent);
    expect(o.kind).toBe('already');
    expect(o.message).toMatch(/already been ruled by someone else: refunded to the payer/);
    expect(o.message).toMatch(/Your ruling was not applied/);
    const same = readEscrowRulingOutcome({ success: true, dispute: { status: 'RESOLVED', ruling: 'SPLIT', rulingNotes: 'Other notes', payerPct: 50 } }, sent);
    expect(same.kind).toBe('already');
  });
  it('an answer without the stored ruling is not a confirmation', () => {
    expect(readEscrowRulingOutcome({ success: true }, sent).kind).toBe('unconfirmed');
  });
});

describe('the frozen amount of a disputed trade', () => {
  it('reads the server\'s exact string, rounded down to 8 places as the server does', () => {
    expect(readFrozenUsdc('7.50000000')).toEqual({ kind: 'known', units: 750000000n });
    expect(readFrozenUsdc('0.123456789')).toEqual({ kind: 'known', units: 12345678n });
    expect(readFrozenUsdc('123456789.12345678')).toEqual({ kind: 'known', units: 12345678912345678n });
    expect(readFrozenUsdc('0.00000000')).toEqual({ kind: 'nothing' });
    expect(readFrozenUsdc('0.000000001')).toEqual({ kind: 'nothing' });
    expect(readFrozenUsdc('-1.00000000')).toEqual({ kind: 'nothing' });
    expect(readFrozenUsdc(null)).toEqual({ kind: 'none' });
    expect(readFrozenUsdc(undefined)).toEqual({ kind: 'absent' });
    expect(readFrozenUsdc('7.5 USDC')).toEqual({ kind: 'unreadable' });
    expect(readFrozenUsdc('1e3')).toEqual({ kind: 'unreadable' });
  });
  it('writes it exactly, every decimal it has, grouped', () => {
    expect(usdcUnits(750000000n)).toBe('$7.50');
    expect(usdcUnits(1n)).toBe('$0.00000001');
    expect(usdcUnits(12345678912345678n)).toBe('$123,456,789.12345678');
  });
  it('shares it as rulingAmounts does: the buyer rounded down, the vendor the rest', () => {
    expect(rulingShares(750000000n, 'BUYER_WINS', 50)).toEqual({ buyer: 750000000n, vendor: 0n });
    expect(rulingShares(750000000n, 'VENDOR_WINS', 50)).toEqual({ buyer: 0n, vendor: 750000000n });
    expect(rulingShares(750000000n, 'SPLIT', 33)).toEqual({ buyer: 247500000n, vendor: 502500000n });
    // 10.00000001 × 50% = 5.000000005: the buyer 5.00000000, the vendor 5.00000001.
    expect(rulingShares(1000000001n, 'SPLIT', 50)).toEqual({ buyer: 500000000n, vendor: 500000001n });
    expect(rulingShares(1n, 'SPLIT', 99)).toEqual({ buyer: 0n, vendor: 1n });
    expect(rulingShares(1n, 'SPLIT', 50.5)).toBeNull();
  });
});

describe('a trade ruling with the frozen amount', () => {
  const trade = { id: 412, buyer: { username: 'kofi' }, vendor: { username: 'esi' }, amountCrypto: 120.5, crypto: 'USDT', amountFiat: 1807.5, currency: 'GHS' };
  it('states the exact USDC each party gets', () => {
    const p = tradeRulingPlan({ ruling: 'SPLIT', buyerPct: 50, trade: { ...trade, frozenAmountUsdc: '10.00000001' } });
    expect(p.ok).toBe(true);
    expect(p.title).toBe('Split $10.00000001 USDC on trade #412: $5.00 to @kofi, $5.00000001 to @esi?');
    expect(p.lines).toContain('@kofi (buyer) gets $5.00 USDC.');
    expect(p.lines).toContain('@esi (vendor) gets $5.00000001 USDC.');
    expect(p.lines.join(' ')).toMatch(/rounded down to 8 decimal places; the vendor gets the rest/);
    expect(p.lines.join(' ')).not.toMatch(/not known|not sent/);
    const all = tradeRulingPlan({ ruling: 'VENDOR_WINS', trade: { ...trade, frozenAmountUsdc: '7.50000000' } });
    expect(all.title).toBe('Pay $7.50 USDC to @esi (vendor) on trade #412?');
    expect(all.lines).toContain('@kofi (buyer) gets $0.00 USDC.');
    expect(all.lines).toContain('@esi (vendor) gets $7.50 USDC.');
    expect(all.undo).toMatch(/cannot be undone/);
  });
  it('is not offered when nothing is frozen: the server refuses it', () => {
    const p = tradeRulingPlan({ ruling: 'BUYER_WINS', trade: { ...trade, frozenAmountUsdc: '0.00000000' } });
    expect(p.ok).toBe(false);
    expect(p.title).toMatch(/server will refuse/);
    expect(p.lines.join(' ')).not.toMatch(/\$0\.00/);
  });
  it('sent as null: not known, the shares kept, never $0', () => {
    const p = tradeRulingPlan({ ruling: 'SPLIT', buyerPct: 30, trade: { ...trade, frozenAmountUsdc: null } });
    expect(p.ok).toBe(true);
    expect(p.lines).toContain('@kofi (buyer) gets 30%.');
    expect(p.lines.join(' ')).toMatch(/frozen amount is not known/);
    expect(p.lines.join(' ')).not.toMatch(/\$0\.00/);
  });
});

describe('a forced release or cancel', () => {
  const trade = { id: 412, type: 'SELL', buyer: { username: 'kofi' }, vendor: { username: 'esi' }, amountCrypto: 120.5, crypto: 'USDT', amountFiat: 1807.5, currency: 'GHS' };
  it('a release names both parties, both amounts, and that it cannot be undone', () => {
    const sell = forceTradePlan({ kind: 'release', trade });
    expect(sell.ok).toBe(true);
    expect(sell.title).toBe('Force release 120.50 USDT to @kofi on trade #412?');
    expect(sell.lines[0]).toBe('@kofi (buyer) gets the 120.50 USDT held in escrow, less the trade fee the server works out at release.');
    expect(sell.lines[1]).toBe('@esi (vendor) is taken to have received the GH₵ 1,807.50 payment, and the trade is completed.');
    expect(sell.undo).toMatch(/cannot be undone/);
    const buy = forceTradePlan({ kind: 'release', trade: { ...trade, type: 'BUY' } });
    expect(buy.lines[0]).toMatch(/^@esi \(vendor\) gets the 120\.50 USDT/);
    expect(buy.lines[1]).toMatch(/^@kofi \(buyer\) is taken to have received the GH₵ 1,807\.50 payment/);
  });
  it('a cancel names who gets the escrow back and who gets nothing', () => {
    const sell = forceTradePlan({ kind: 'cancel', trade });
    expect(sell.title).toBe('Force cancel trade #412: 120.50 USDT back to @esi?');
    expect(sell.lines).toEqual([
      '@esi (vendor) gets the 120.50 USDT held in escrow back, into their trading pool.',
      '@kofi (buyer) gets nothing from escrow.',
      'Any of the GH₵ 1,807.50 already paid outside the platform is not returned by this.',
    ]);
    expect(forceTradePlan({ kind: 'cancel', trade: { ...trade, type: 'BUY' } }).lines[0]).toBe('@kofi (buyer) gets the 120.50 USDT held in escrow back, into their available balance.');
  });
  it('is not done from here without the escrowed amount or the ad type', () => {
    expect(forceTradePlan({ kind: 'release', trade: { ...trade, amountCrypto: null } }).ok).toBe(false);
    const noType = forceTradePlan({ kind: 'cancel', trade: { ...trade, type: null } });
    expect(noType.ok).toBe(false);
    expect(noType.lines[0]).toMatch(/not done from here/);
  });
});

describe('a trade ruling', () => {
  const trade = { id: 412, buyer: { username: 'kofi' }, vendor: { username: 'esi' }, amountCrypto: 120.5, crypto: 'USDT', amountFiat: 1807.5, currency: 'GHS' };
  it('names who gets what, and says the frozen amount is not sent to the page', () => {
    const buyer = tradeRulingPlan({ ruling: 'BUYER_WINS', trade });
    expect(buyer.title).toBe('Rule trade #412 for @kofi?');
    expect(buyer.lines).toContain('@kofi (buyer) gets all of it.');
    expect(buyer.lines).toContain('@esi (vendor) gets none of it.');
    expect(buyer.lines.join(' ')).toMatch(/not sent to this page/);
    expect(buyer.lines.join(' ')).toContain('120.50 USDT for GH₵ 1,807.50');
    const split = tradeRulingPlan({ ruling: 'SPLIT', buyerPct: 30, trade });
    expect(split.lines).toContain('@kofi (buyer) gets 30%.');
    expect(tradeRulingPlan({ ruling: '', trade }).ok).toBe(false);
  });
});
