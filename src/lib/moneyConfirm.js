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
 * What a batch approval sends: exactly the selected payouts still on the
 * list, the ones its confirmation shows. A selected payout that has left the
 * list (refreshed away, or decided on its own meanwhile) is not sent, and is
 * named so the confirmation can say so.
 * @template {{ id: string | number, status?: string | null }} R
 * @param {Iterable<string | number>} selectedIds
 * @param {R[]} rows   the payouts on the list now
 * @returns {{ rows: R[], ids: Array<string | number>, dropped: Array<string | number> }}
 */
export function batchToSend(selectedIds, rows) {
  const selected = new Set(selectedIds);
  // A payout this page is already approving or refusing on its own is no
  // longer waiting (its status is set while the server answers).
  const waiting = (rows || []).filter((r) => r && r.status !== 'approved' && r.status !== 'rejected');
  const picked = waiting.filter((r) => selected.has(r.id));
  const onList = new Set(picked.map((r) => r.id));
  return { rows: picked, ids: picked.map((r) => r.id), dropped: [...selected].filter((id) => !onList.has(id)) };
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
// principal, in the currency it is held in: FULL_RELEASE all of it to the payee, FULL_REFUND all
// of it back to the payer (and the escrow fee too when its refund policy says
// so), SPLIT the payer's share rounded and the rest to the payee: to 6 places
// in USDC, and half up to the pesewa in cedis (ghsEscrowPostings
// ghsSplitShares).

/**
 * The payer's share of a cedi escrow, half up to the pesewa, worked in whole
 * units so no floating point decides a pesewa.
 * @param {number} amount   cedis @param {number} pct   0 to 100, at most two decimals
 */
function ghsPayerShare(amount, pct) {
  const pesewas = BigInt(Math.round(amount * 100));
  const hundredths = BigInt(Math.round(pct * 100));
  return Number((pesewas * hundredths + 5000n) / 10000n) / 100;
}

const round6 = (/** @type {number} */ n) => parseFloat(Number(n).toFixed(6));

/**
 * `held` is the escrow's own amount, fee and currency (readers/ops
 * escrowHeld); amountUsdc and feeUsdc say the same of a USDC escrow.
 * @param {{ ruling: string, payerPct?: number, held?: { amount: number | null, fee: number | null, currency: 'GHS' | 'USDC' } | null, amountUsdc?: number | null, feeUsdc?: number | null, payer: any, payee: any }} input
 * @returns {{ ok: boolean, title: string, lines: string[], undo: string, payerUsdc: number | null, payeeUsdc: number | null, payerGhs?: number, payeeGhs?: number }}
 */
export function escrowRulingPlan({ ruling, payerPct = 0, held = null, amountUsdc = null, feeUsdc = null, payer, payee }) {
  if (held?.currency === 'GHS') return ghsEscrowRulingPlan({ ruling, payerPct, held, payer, payee });
  const payerName = named(payer, 'Payer');
  const payeeName = named(payee, 'Payee');
  const amount = num(held ? held.amount : amountUsdc);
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
  const fee = num(held ? held.fee : feeUsdc);
  if (ruling === 'FULL_REFUND' && fee != null && fee > 0) {
    lines.push(`Whether the ${usd(fee)} escrow fee also goes back to ${payerName} is decided by the server's fee refund policy.`);
  }
  const title = ruling === 'FULL_RELEASE' ? `Release ${usd(amount)} to ${payeeName}?`
    : ruling === 'FULL_REFUND' ? `Refund ${usd(amount)} to ${payerName}?`
      : `Split ${usd(amount)}: ${Number(payerPct)}% to ${payerName}, ${100 - Number(payerPct)}% to ${payeeName}?`;
  return { ok: true, title, lines, undo: NO_UNDO, payerUsdc, payeeUsdc };
}

/**
 * The same, for an escrow held in cedis.
 * @param {{ ruling: string, payerPct: number, held: { amount: number | null, fee: number | null }, payer: any, payee: any }} input
 */
function ghsEscrowRulingPlan({ ruling, payerPct, held, payer, payee }) {
  const no = (/** @type {string} */ title, /** @type {string[]} */ lines) => ({ ok: false, title, lines, undo: NO_UNDO, payerUsdc: null, payeeUsdc: null });
  const payerName = named(payer, 'Payer');
  const payeeName = named(payee, 'Payee');
  const amount = num(held.amount);
  if (amount == null) return no('The amount held is not known', ['The server did not send how much this escrow holds, so the ruling is not issued from here.']);
  let payerGhs = 0;
  if (ruling === 'FULL_REFUND') payerGhs = amount;
  else if (ruling === 'SPLIT') payerGhs = ghsPayerShare(amount, Number(payerPct));
  else if (ruling !== 'FULL_RELEASE') return no('Choose a ruling', []);
  const payeeGhs = Math.round((amount - payerGhs) * 100) / 100;
  const ghs = (/** @type {number} */ v) => /** @type {string} */ (exactMoney(v, 'GHS', 2));
  const fee = num(held.fee);
  const feeLine = ruling === 'FULL_REFUND' && fee != null && fee > 0
    ? [`Whether the ${ghs(fee)} escrow fee also goes back to ${payerName} is decided by the server's fee refund policy.`] : [];
  return {
    ok: true,
    title: ruling === 'FULL_RELEASE' ? `Release ${ghs(amount)} to ${payeeName}?`
      : ruling === 'FULL_REFUND' ? `Refund ${ghs(amount)} to ${payerName}?`
        : `Split ${ghs(amount)}: ${Number(payerPct)}% to ${payerName}, ${100 - Number(payerPct)}% to ${payeeName}?`,
    lines: [
      `${payerName} (payer) gets ${ghs(payerGhs)}.`,
      `${payeeName} (payee) gets ${ghs(payeeGhs)}.`,
      `Of ${ghs(amount)} held in escrow.`,
      ...feeLine,
    ],
    undo: NO_UNDO, payerUsdc: null, payeeUsdc: null, payerGhs, payeeGhs,
  };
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
// VENDOR_WINS all of it to the vendor, SPLIT the buyer's percent rounded
// down to 8 places and the rest to the vendor (rulingAmounts). Each row of
// GET /api/admin/disputes carries that amount as frozenAmountUsdc, an exact
// string already rounded down to 8 places ("7.50000000"); null when the
// trade has no freeze; absent from a server older than that. Nothing is
// frozen (0) and the server refuses the ruling.
//
// The amounts are worked in whole 0.00000001 USDC units (BigInt), never in
// floating point, so what the confirmation says is what the server moves.

const UNITS = 100000000n;
const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * The frozen amount a dispute row carries, read.
 *   known      a positive amount, in 0.00000001 USDC units
 *   nothing    0 (or less): the server refuses a ruling
 *   absent     not sent at all (a server from before it was sent)
 *   none       sent as null: the server sent no frozen amount
 *   unreadable sent, but not an amount
 * @param {unknown} value
 * @returns {{ kind: 'known', units: bigint } | { kind: 'nothing' | 'absent' | 'none' | 'unreadable' }}
 */
export function readFrozenUsdc(value) {
  if (value === undefined) return { kind: 'absent' };
  if (value === null) return { kind: 'none' };
  const text = typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  const m = DECIMAL.exec(text);
  if (!m) return { kind: 'unreadable' };
  // Rounded down to 8 places, as the server rounds it.
  const units = BigInt(m[2]) * UNITS + BigInt((m[3] || '').slice(0, 8).padEnd(8, '0'));
  if (m[1] === '-' || units <= 0n) return { kind: 'nothing' };
  return { kind: 'known', units };
}

/**
 * Units of 0.00000001 USDC as the confirmation writes them: "$1,234.5678".
 * @param {bigint} units
 */
export function usdcUnits(units) {
  const whole = (units / UNITS).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (units % UNITS).toString().padStart(8, '0').replace(/0+$/, '').padEnd(2, '0');
  return `$${whole}.${frac}`;
}

/**
 * What each party gets of a frozen amount, as the server works it out.
 * @param {bigint} units   the frozen amount
 * @param {string} ruling
 * @param {number} buyerPct   a whole percent, 0 to 100 (SPLIT only)
 * @returns {{ buyer: bigint, vendor: bigint } | null}   null for an unknown ruling or percent
 */
export function rulingShares(units, ruling, buyerPct) {
  if (ruling === 'BUYER_WINS') return { buyer: units, vendor: 0n };
  if (ruling === 'VENDOR_WINS') return { buyer: 0n, vendor: units };
  if (ruling !== 'SPLIT' || !Number.isInteger(buyerPct) || buyerPct < 0 || buyerPct > 100) return null;
  // Both are positive, so BigInt division rounds down, as the server does.
  const buyer = (units * BigInt(buyerPct)) / 100n;
  return { buyer, vendor: units - buyer };
}

/**
 * @param {{ ruling: string, buyerPct?: number, trade: any }} input
 * @returns {{ ok: boolean, title: string, lines: string[], undo: string }}
 */
export function tradeRulingPlan({ ruling, buyerPct = 50, trade }) {
  const buyer = named(trade?.buyer, 'Buyer');
  const vendor = named(trade?.vendor, 'Vendor');
  const id = trade?.id;
  const pct = Number(buyerPct);
  if (!['BUYER_WINS', 'VENDOR_WINS', 'SPLIT'].includes(ruling)) return { ok: false, title: 'Choose a ruling', lines: [], undo: NO_UNDO };
  const traded = [exactMoney(trade?.amountCrypto, trade?.crypto), exactMoney(trade?.amountFiat, trade?.currency)].filter(Boolean).join(' for ');
  const tradedLine = traded ? [`The trade itself was ${traded}.`] : [];
  const frozen = readFrozenUsdc(trade?.frozenAmountUsdc);

  if (frozen.kind === 'nothing') {
    return {
      ok: false,
      title: `The server will refuse a ruling on trade #${id}`,
      lines: [
        'Nothing is frozen for this dispute, and the server settles a ruling only from what it froze: it refuses this one ("No escrow funds found for this trade").',
        'The ruling is not offered from here.',
        ...tradedLine,
      ],
      undo: NO_UNDO,
    };
  }

  if (frozen.kind === 'known') {
    const shares = rulingShares(frozen.units, ruling, pct);
    if (!shares) return { ok: false, title: 'The buyer share must be a whole percent from 0 to 100', lines: [], undo: NO_UNDO };
    const total = usdcUnits(frozen.units);
    const b = usdcUnits(shares.buyer);
    const v = usdcUnits(shares.vendor);
    const title = ruling === 'BUYER_WINS' ? `Pay ${total} USDC to ${buyer} (buyer) on trade #${id}?`
      : ruling === 'VENDOR_WINS' ? `Pay ${total} USDC to ${vendor} (vendor) on trade #${id}?`
        : `Split ${total} USDC on trade #${id}: ${b} to ${buyer}, ${v} to ${vendor}?`;
    return {
      ok: true,
      title,
      lines: [
        `The server settles the ${total} USDC it froze for this dispute:`,
        `${buyer} (buyer) gets ${b} USDC.`,
        `${vendor} (vendor) gets ${v} USDC.`,
        ...(ruling === 'SPLIT' ? [`The buyer's ${pct}% is rounded down to 8 decimal places; the vendor gets the rest.`] : []),
        ...tradedLine,
      ],
      undo: NO_UNDO,
    };
  }

  // The amount is not known here: the shares are, and the words say so.
  let shares;
  if (ruling === 'BUYER_WINS') shares = [`${buyer} (buyer) gets all of it.`, `${vendor} (vendor) gets none of it.`];
  else if (ruling === 'VENDOR_WINS') shares = [`${vendor} (vendor) gets all of it.`, `${buyer} (buyer) gets none of it.`];
  else shares = [`${buyer} (buyer) gets ${pct}%.`, `${vendor} (vendor) gets ${100 - pct}% (and any indivisible remainder).`];
  const unknown = frozen.kind === 'none'
    ? 'The frozen amount is not known: the server sent none for this trade (it sends none when it holds no freeze for it, and may then refuse the ruling).'
    : frozen.kind === 'unreadable'
      ? 'The frozen amount is not known: what the server sent for it is not an amount.'
      : 'The frozen amount is not known: it is not sent to this page, so it cannot be shown here.';
  return {
    ok: true,
    title: ruling === 'SPLIT' ? `Split trade #${id}: ${pct}% to ${buyer}?` : `Rule trade #${id} for ${ruling === 'BUYER_WINS' ? buyer : vendor}?`,
    lines: [
      'The server settles the amount it froze for this dispute, in USDC:',
      ...shares,
      unknown,
      ...tradedLine,
    ],
    undo: NO_UNDO,
  };
}

// ── Forced actions: POST /api/admin/disputes/force-release | force-cancel ──
// (controllers/adminController.forceRelease / forceCancel) They move the
// trade's escrow, amountCrypto in the trade's own currency, not the dispute
// freeze a ruling settles.
//   release  SELL ad: the buyer gets the crypto, less the trade fee the server
//            works out at release; the vendor is taken as paid the fiat.
//            BUY ad: the vendor gets the crypto, less the trade fee; the buyer
//            is taken as paid the fiat.
//   cancel   SELL ad: the crypto goes back to the vendor's trading pool.
//            BUY ad: the crypto goes back to the buyer's available balance.
//            No fiat paid outside the platform comes back with it.

/**
 * @param {{ kind: 'release' | 'cancel' | null, trade: any }} input
 * @returns {{ ok: boolean, title: string, lines: string[], undo: string }}
 */
export function forceTradePlan({ kind, trade }) {
  const buyer = named(trade?.buyer, 'Buyer');
  const vendor = named(trade?.vendor, 'Vendor');
  const id = trade?.id;
  const release = kind === 'release';
  const what = release ? 'force release' : 'force cancel';
  if (kind !== 'release' && kind !== 'cancel') return { ok: false, title: 'Choose what to do', lines: [], undo: NO_UNDO };
  const crypto = exactMoney(trade?.amountCrypto, trade?.crypto);
  const fiat = exactMoney(trade?.amountFiat, trade?.currency);
  if (!crypto) {
    return {
      ok: false, title: `The escrow of trade #${id} is not known`, undo: NO_UNDO,
      lines: [`The server did not send how much crypto this trade holds in escrow, so the ${what} is not done from here.`],
    };
  }
  const type = trade?.type;
  if (type !== 'SELL' && type !== 'BUY') {
    return {
      ok: false, title: `Who gets the escrow of trade #${id} is not known`, undo: NO_UNDO,
      lines: [`The server did not say whether this is a buy or a sell ad, and that decides who gets the ${crypto} held in escrow, so the ${what} is not done from here.`],
    };
  }
  const sell = type === 'SELL';
  const paid = fiat ? `the ${fiat} payment` : 'the fiat payment (its amount was not sent)';
  if (release) {
    const [gets, getsRole, payee, payeeRole] = sell ? [buyer, 'buyer', vendor, 'vendor'] : [vendor, 'vendor', buyer, 'buyer'];
    return {
      ok: true,
      title: `Force release ${crypto} to ${gets} on trade #${id}?`,
      lines: [
        `${gets} (${getsRole}) gets the ${crypto} held in escrow, less the trade fee the server works out at release.`,
        `${payee} (${payeeRole}) is taken to have received ${paid}, and the trade is completed.`,
      ],
      undo: NO_UNDO,
    };
  }
  const [back, backRole, other, otherRole, where] = sell
    ? [vendor, 'vendor', buyer, 'buyer', 'their trading pool']
    : [buyer, 'buyer', vendor, 'vendor', 'their available balance'];
  return {
    ok: true,
    title: `Force cancel trade #${id}: ${crypto} back to ${back}?`,
    lines: [
      `${back} (${backRole}) gets the ${crypto} held in escrow back, into ${where}.`,
      `${other} (${otherRole}) gets nothing from escrow.`,
      fiat ? `Any of the ${fiat} already paid outside the platform is not returned by this.` : 'Any fiat already paid outside the platform is not returned by this (its amount was not sent).',
    ],
    undo: NO_UNDO,
  };
}
