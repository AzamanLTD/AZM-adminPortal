// src/lib/moneyConfirm.js
// =============================================================================
// What a money decision will do, said before it is made: who gets what, in
// which currency, the exact amounts, and that it cannot be undone. One place
// for the words of every confirmation that moves money (a payout approval, a
// batch of them, an escrow ruling, a trade ruling), and for reading what the
// server answered to an escrow ruling.
//
// Amounts are shown in the currency the server sent and never added across
// currencies. Pure functions only (tested in node).
// =============================================================================

import { readWithdrawalDecision, refusalOf } from './readers/finance';

/** @param {unknown} v */
const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/**
 * An amount as it is, not rounded to cents: at least two decimal places and
 * every further one that is not zero, up to `places`.
 *   exactMoney(85, 'USDC') → "$85.00"; exactMoney(28.333333, 'USDC') → "$28.333333"
 *   exactMoney(1500, 'GHS') → "GH₵ 1,500.00"
 * @param {unknown} value @param {string | null | undefined} currency @param {number} [places]
 * @returns {string | null}  null when there is no amount
 */
export function exactMoney(value, currency, places = 8) {
  const n = num(value);
  if (n == null) return null;
  const fixed = Math.abs(n).toFixed(places);
  const [whole, frac = ''] = fixed.split('.');
  const kept = frac.replace(/0+$/, '').padEnd(2, '0');
  const grouped = Number(whole).toLocaleString('en-US');
  const sign = n < 0 ? '−' : '';
  const c = String(currency || '').toUpperCase();
  if (c === 'GHS') return `${sign}GH₵ ${grouped}.${kept}`;
  if (c === 'USDC' || c === 'USD') return `${sign}$${grouped}.${kept}`;
  return `${sign}${grouped}.${kept}${c ? ` ${c}` : ''}`;
}

/** A person as the confirmation names them. @param {any} p @param {string} role */
export function named(p, role) {
  if (p && typeof p.username === 'string' && p.username) return `@${p.username}`;
  if (p && p.email) return String(p.email);
  if (p && p.id != null) return `${role} #${p.id}`;
  return `the ${role.toLowerCase()} (not named by the server)`;
}

const NO_UNDO = 'This cannot be undone from the portal.';

// ── Withdrawals ──────────────────────────────────────────────────────────────

/**
 * Approving one payout.
 * @param {{ id: unknown, amount: { value: number, currency: 'USDC' | 'GHS' } | null, user: any, method?: string | null, network?: string | null, destination?: string | null }} row
 * @returns {{ title: string, lines: string[], undo: string, ok: boolean }}
 */
export function withdrawalApprovalPlan(row) {
  const who = named(row?.user, 'User');
  const amount = row?.amount ? exactMoney(row.amount.value, row.amount.currency) : null;
  const how = [row?.method, row?.network].filter(Boolean).join(' · ') || 'the method on the request';
  if (!amount) {
    return {
      ok: false,
      title: `Approve withdrawal #${row?.id}?`,
      lines: [`The amount of this payout could not be read, so it is not approved from here. Check it in the queue first.`],
      undo: NO_UNDO,
    };
  }
  return {
    ok: true,
    title: `Pay ${amount} to ${who}?`,
    lines: [
      `${who} is paid ${amount} (${row.amount.currency === 'GHS' ? 'cedis' : 'USDC'}) by ${how}${row?.destination ? `, to ${row.destination}` : ''}.`,
      'Approving releases the payout to the payout worker.',
    ],
    undo: NO_UNDO,
  };
}

/**
 * Approving several payouts: each one, and the total per currency (never
 * added across currencies).
 * @param {Array<{ id: unknown, amount: { value: number, currency: string } | null, user: any }>} rows
 * @returns {{ items: Array<{ id: unknown, who: string, amount: string | null, currency: string | null }>,
 *   totals: Array<{ currency: string, amount: string }>, unreadable: number, undo: string }}
 */
export function batchApprovalPlan(rows) {
  /** @type {Map<string, number>} */
  const sums = new Map();
  let unreadable = 0;
  const items = (rows || []).map((r) => {
    const c = r?.amount?.currency || null;
    const v = r?.amount ? num(r.amount.value) : null;
    if (c && v != null) sums.set(c, (sums.get(c) || 0) + v); else unreadable += 1;
    return { id: r?.id, who: named(r?.user, 'User'), amount: c && v != null ? exactMoney(v, c) : null, currency: c };
  });
  const rank = (/** @type {string} */ c) => { const i = ['USDC', 'GHS'].indexOf(c); return i < 0 ? 99 : i; };
  const totals = [...sums.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([currency, total]) => ({ currency, amount: /** @type {string} */ (exactMoney(total, currency)) }));
  return { items, totals, unreadable, undo: NO_UNDO };
}

/**
 * Why one payout of a batch was not approved: refused by the server (it did
 * nothing), or not known (no answer came back: it may have been approved).
 * @param {any} err
 * @returns {'refused' | 'unknown'}
 */
export function approvalFailureKind(err) {
  const s = err?.statusCode;
  return typeof s === 'number' && s >= 400 && s < 500 ? 'refused' : 'unknown';
}

/**
 * Approve payouts one after another. Each ends approved (the server said so),
 * refused (it said no and did nothing) or unknown (no answer, or an answer
 * without the decision in it: it may have been approved).
 * @param {Array<string | number>} ids
 * @param {(id: string | number) => Promise<unknown>} send
 * @param {(message: string) => void} onRightRefused
 * @returns {Promise<Array<{ id: string | number, outcome: 'approved' | 'refused' | 'unknown', message?: string }>>}
 */
export async function approveEach(ids, send, onRightRefused) {
  /** @type {Array<{ id: string | number, outcome: 'approved' | 'refused' | 'unknown', message?: string }>} */
  const results = [];
  for (const id of ids) {
    try {
      const res = await send(id);
      // A success status without the decision in it is not a confirmation.
      results.push(readWithdrawalDecision(res) ? { id, outcome: 'approved' } : { id, outcome: 'unknown', message: 'the server did not confirm it' });
    } catch (e) {
      const r = refusalOf(e);
      results.push({ id, outcome: approvalFailureKind(e), message: r.message });
      // A refusal of the right itself will refuse every other one too.
      if (r.status === 403 && !r.code) { onRightRefused(r.message); break; }
    }
  }
  return results;
}

// ── Escrow rulings: POST /api/admin/escrow-disputes/:id/resolve ──────────────
// The server (services/escrowService.resolveDispute) moves the escrow's
// principal, amountUsdc: FULL_RELEASE all of it to the payee, FULL_REFUND all
// of it back to the payer (and the escrow fee too when its refund policy says
// so), SPLIT the payer's share rounded to 6 places and the rest to the payee.

const round6 = (/** @type {number} */ n) => parseFloat(Number(n).toFixed(6));

/**
 * @param {{ ruling: string, payerPct?: number, amountUsdc: number | null, feeUsdc?: number | null, payer: any, payee: any }} input
 * @returns {{ ok: boolean, title: string, lines: string[], undo: string, payerUsdc: number | null, payeeUsdc: number | null }}
 */
export function escrowRulingPlan({ ruling, payerPct = 0, amountUsdc, feeUsdc = null, payer, payee }) {
  const payerName = named(payer, 'Payer');
  const payeeName = named(payee, 'Payee');
  const amount = num(amountUsdc);
  if (amount == null) {
    return {
      ok: false, title: 'The amount held is not known', payerUsdc: null, payeeUsdc: null, undo: NO_UNDO,
      lines: ['The server did not send how much this escrow holds, so the ruling is not issued from here.'],
    };
  }
  let payerUsdc = 0;
  let payeeUsdc = 0;
  if (ruling === 'FULL_RELEASE') payeeUsdc = amount;
  else if (ruling === 'FULL_REFUND') payerUsdc = amount;
  else if (ruling === 'SPLIT') {
    payerUsdc = round6(amount * (Number(payerPct) / 100));
    payeeUsdc = round6(amount - payerUsdc);
  } else {
    return { ok: false, title: 'Choose a ruling', lines: [], undo: NO_UNDO, payerUsdc: null, payeeUsdc: null };
  }
  const usd = (/** @type {number} */ v) => /** @type {string} */ (exactMoney(v, 'USDC', 6));
  const lines = [
    `${payerName} (payer) gets ${usd(payerUsdc)} USDC.`,
    `${payeeName} (payee) gets ${usd(payeeUsdc)} USDC.`,
    `Of ${usd(amount)} USDC held in escrow.`,
  ];
  const fee = num(feeUsdc);
  if (ruling === 'FULL_REFUND' && fee != null && fee > 0) {
    lines.push(`Whether the ${usd(fee)} escrow fee also goes back to ${payerName} is decided by the server's fee refund policy.`);
  }
  const title = ruling === 'FULL_RELEASE' ? `Release ${usd(amount)} to ${payeeName}?`
    : ruling === 'FULL_REFUND' ? `Refund ${usd(amount)} to ${payerName}?`
      : `Split ${usd(amount)}: ${Number(payerPct)}% to ${payerName}, ${100 - Number(payerPct)}% to ${payeeName}?`;
  return { ok: true, title, lines, undo: NO_UNDO, payerUsdc, payeeUsdc };
}

/** @type {Record<string, string>} */
export const ESCROW_RULING_WORDS = { FULL_RELEASE: 'released to the payee', FULL_REFUND: 'refunded to the payer', SPLIT: 'split' };

/**
 * What the server's answer to an escrow ruling says happened. Two admins can
 * rule on the same dispute at once; the server then gives the second the
 * first one's result with a 200, so an answer is this admin's ruling only
 * when it carries exactly what this admin sent.
 * @param {unknown} body   the answer: { success, escrow, dispute: { status, ruling, rulingNotes, payerPct, payeePct } }
 * @param {{ ruling: string, rulingNotes: string, payerPct: number }} sent
 * @returns {{ kind: 'ours' | 'already' | 'unconfirmed', message: string }}
 */
export function readEscrowRulingOutcome(body, sent) {
  const b = /** @type {any} */ (body);
  const d = b && typeof b === 'object' ? b.dispute : null;
  if (!b || b.success !== true || !d || typeof d !== 'object' || d.status !== 'RESOLVED') {
    return { kind: 'unconfirmed', message: 'The server answered without confirming the ruling. The queue was refreshed: read where the dispute stands before ruling again.' };
  }
  const same = d.ruling === sent.ruling
    && String(d.rulingNotes ?? '').trim() === String(sent.rulingNotes ?? '').trim()
    && (sent.ruling !== 'SPLIT' || num(d.payerPct) === Number(sent.payerPct));
  if (same) return { kind: 'ours', message: 'Ruling issued; the funds have moved.' };
  const what = ESCROW_RULING_WORDS[d.ruling] || String(d.ruling || 'ruled');
  const split = d.ruling === 'SPLIT' && num(d.payerPct) != null ? ` (payer ${num(d.payerPct)}%, payee ${num(d.payeePct) ?? 100 - /** @type {number} */ (num(d.payerPct))}%)` : '';
  return {
    kind: 'already',
    message: `This dispute had already been ruled by someone else: ${what}${split}. Your ruling was not applied and moved nothing.`,
  };
}

// ── Trade rulings: POST /api/admin/disputes/:tradeId/resolve ────────────────
// The server (services/disputeResolutionService) settles the amount it froze
// for this trade's dispute, in USDC: BUYER_WINS all of it to the buyer,
// VENDOR_WINS all of it to the vendor, SPLIT the buyer's percent (rounded
// down to 8 places) and the rest to the vendor. The dispute list does not
// carry that frozen amount, so the confirmation names the shares and says so.

/**
 * @param {{ ruling: string, buyerPct?: number, trade: any }} input
 * @returns {{ ok: boolean, title: string, lines: string[], undo: string }}
 */
export function tradeRulingPlan({ ruling, buyerPct = 50, trade }) {
  const buyer = named(trade?.buyer, 'Buyer');
  const vendor = named(trade?.vendor, 'Vendor');
  const id = trade?.id;
  let shares;
  if (ruling === 'BUYER_WINS') shares = [`${buyer} (buyer) gets all of it.`, `${vendor} (vendor) gets none of it.`];
  else if (ruling === 'VENDOR_WINS') shares = [`${vendor} (vendor) gets all of it.`, `${buyer} (buyer) gets none of it.`];
  else if (ruling === 'SPLIT') shares = [`${buyer} (buyer) gets ${Number(buyerPct)}%.`, `${vendor} (vendor) gets ${100 - Number(buyerPct)}% (and any indivisible remainder).`];
  else return { ok: false, title: 'Choose a ruling', lines: [], undo: NO_UNDO };
  const traded = [exactMoney(trade?.amountCrypto, trade?.crypto), exactMoney(trade?.amountFiat, trade?.currency)].filter(Boolean).join(' for ');
  return {
    ok: true,
    title: ruling === 'SPLIT' ? `Split trade #${id}: ${Number(buyerPct)}% to ${buyer}?` : `Rule trade #${id} for ${ruling === 'BUYER_WINS' ? buyer : vendor}?`,
    lines: [
      'The server settles the amount it froze for this dispute, in USDC:',
      ...shares,
      `That frozen amount is not sent to this page, so it cannot be shown here.${traded ? ` The trade itself was ${traded}.` : ''}`,
    ],
    undo: NO_UNDO,
  };
}
