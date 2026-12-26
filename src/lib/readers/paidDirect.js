// src/lib/readers/paidDirect.js
// =============================================================================
// Reads what businesses confirmed as received straight from their customers
// (GET /api/admin/outside-payments/{totals,rows,problems,:kind/:id/history},
// GET /api/admin/outside-refunds).
// None of this money passed through Azaman.
//
// Each returns null for an answer it does not recognise, so a page shows a
// failure and never an empty list or a 0 in its place. Amounts stay the exact
// strings the server sent.
// =============================================================================
import { toNumber } from './ops';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const when = (v) => (str(v) && !Number.isNaN(new Date(v).getTime()) ? v : null);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** How many payments, and how much. Null when either is missing. */
function sumOf(v) {
  if (!isObj(v) || !Number.isInteger(v.payments) || v.payments < 0 || !str(v.amountGhs) || toNumber(v.amountGhs) === null) return null;
  return { payments: v.payments, amountGhs: v.amountGhs };
}

/** Rows of a breakdown, or null when one of them cannot be read. */
function partsOf(rows, name, read = str) {
  if (!Array.isArray(rows)) return null;
  const parts = rows.map((r) => { const sum = sumOf(r); const key = read(r?.[name]); return sum && key ? { key, ...sum } : null; });
  return parts.every(Boolean) ? parts : null;
}

export function readPaidTotals(body) {
  if (!isObj(body) || body.currency !== 'GHS') return null;
  const confirmed = sumOf(body.confirmed);
  const byDay = partsOf(body.byDay, 'day', day);
  const byVertical = partsOf(body.byVertical, 'vertical');
  const byMethod = partsOf(body.byMethod, 'method');
  if (!confirmed || !day(body.from) || !day(body.to) || !byDay || !byVertical || !byMethod || !Array.isArray(body.byBusiness)) return null;
  const businesses = body.byBusiness.map((b) => { const sum = sumOf(b); return sum && str(b.bizId) ? { bizId: b.bizId, name: str(b.name), ...sum } : null; });
  if (!businesses.every(Boolean)) return null;
  return {
    from: body.from, to: body.to, confirmed, takenBack: sumOf(body.confirmed.takenBack),
    waiting: sumOf(body.unconfirmed), owed: sumOf(body.refundsOwed), problems: sumOf(body.problems),
    byDay, byVertical, byMethod, businesses, at: when(body.generatedAt),
  };
}

export function readPaidRows(body) {
  if (!isObj(body) || !Array.isArray(body.rows)) return null;
  const rows = body.rows.map((r) => (isObj(r) && str(r.billId) && str(r.kind) && toNumber(r.amountGhs) !== null ? {
    id: `${r.kind}-${r.billId}`, billId: r.billId, kind: r.kind, vertical: str(r.vertical), amountGhs: r.amountGhs, method: str(r.method),
    at: when(r.at), takenBack: r.takenBack === true, bizId: str(r.bizId), business: str(r.businessName),
  } : null));
  return rows.every(Boolean) ? { rows, more: body.more === true } : null;
}

export function readPaidRefunds(body) {
  if (!isObj(body) || !Array.isArray(body.refunds)) return null;
  const rows = body.refunds.map((r) => (isObj(r) && str(r.billId) && str(r.kind) && (r.state === 'OWED' || r.state === 'SENT') ? {
    id: `${r.kind}-${r.billId}`, kind: r.kind, reference: str(r.billReference), state: r.state, amountGhs: r.amount ?? null, owedAt: when(r.owedAt), sentAt: when(r.sentAt),
    long: r.long === true, bizId: str(r.business?.bizId), business: str(r.business?.name), customer: str(r.customer?.username),
  } : null));
  return rows.every(Boolean) ? { rows, more: body.more === true } : null;
}

/** Paid, the customer says, and the business says it did not come or came short. */
export function readPaidProblems(body) {
  if (!isObj(body) || !Array.isArray(body.problems)) return null;
  const rows = body.problems.map((r) => (isObj(r) && str(r.billId) && str(r.kind) && toNumber(r.amountGhs) !== null ? {
    id: `${r.kind}-${r.billId}`, kind: r.kind, billId: r.billId, reference: str(r.reference), settled: r.settled === true,
    amountGhs: r.amountGhs, receivedGhs: r.receivedGhs ?? null, method: str(r.method), proofs: Number.isInteger(r.proofs) ? r.proofs : null, picture: r.proofHasPicture === true,
    sentAt: when(r.sentAt), reason: str(r.answer?.reason), note: str(r.answer?.note), answeredAt: when(r.answer?.at),
    bizId: str(r.business?.bizId), business: str(r.business?.name), customer: str(r.customer?.username),
  } : null));
  return rows.every(Boolean) ? { rows, more: body.more === true } : null;
}

/** Everything that happened to one bill, oldest first. `intact` false: a row was changed after it was written. */
export function readPaidHistory(body) {
  if (!isObj(body) || !Array.isArray(body.history) || typeof body.intact !== 'boolean') return null;
  return {
    reference: str(body.reference), intact: body.intact,
    steps: body.history.filter(isObj).map((h, i) => ({ id: str(h.hash) || String(i), who: str(h.username), action: str(h.action) || '—', amountGhs: h.amount ?? null, reason: str(h.reason), at: when(h.at) })),
  };
}

const ANSWER_WORDS = { NOT_RECEIVED: 'It did not come', LESS: 'Less came', MORE: 'More came', OTHER: 'Something else' };
const STEP_WORDS = {
  ISSUED: 'Bill made', DETAILS_SHOWN: 'Customer saw how to pay', PROOF_SENT: 'Customer sent proof', LATE_PROOF_SENT: 'Customer sent proof after the bill was closed',
  NUDGED: 'Business reminded', CONFIRMED: 'Business said it came', PROBLEM: 'Business said there is a problem', RELEASED: 'Bill closed by Azaman',
  REFUND_OWED: 'Money to be given back', REFUND_SENT: 'Business sent it back', REFUND_RECEIVED: 'Customer got it back', REFUND_MISSING: 'Customer says it did not come back',
};
const VERTICAL_WORDS = { EAT: 'Eat', SHOP: 'Shop', STAY: 'Stay', RIDE: 'Ride', FUEL: 'Fuel' };
const KIND_WORDS = { INVOICE: 'Invoice', TABLE: 'Table bill', TABLE_SHARE: 'Part of a table bill', ORDER: 'Order', STAY: 'Stay', SEAT: 'Seat' };
const METHOD_WORDS = { MOMO: 'Mobile money', BANK: 'Bank', CASH: 'Cash', UNKNOWN: 'Not said' };
const plain = (words) => (v) => words[v] || (v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : '—');
export const verticalWord = plain(VERTICAL_WORDS);
export const kindWord = plain(KIND_WORDS);
export const methodWord = plain(METHOD_WORDS);
export const answerWord = plain(ANSWER_WORDS);
/** The word beside a step: the answer given, how it was paid, or what kind of proof. */
export const becauseWord = plain({ ...METHOD_WORDS, ...ANSWER_WORDS, PICTURE: 'With a picture', DETAILS: 'Without a picture' });
export const stepWord = plain(STEP_WORDS);

/** The days of a period that ends today. Ghana's days are UTC days. */
export function periodDays(days, now = Date.now()) {
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(now - (days - 1) * 86400000), to: iso(now) };
}

/** Every day of the period, the quiet ones as 0: the server names only days with a payment. */
export function everyDay({ from, to, byDay }) {
  const known = new Map(byDay.map((d) => [d.key, d]));
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) {
    const key = new Date(t).toISOString().slice(0, 10);
    const d = known.get(key);
    out.push({ day: key, amount: d ? Number(d.amountGhs) : 0, payments: d ? d.payments : 0 });
  }
  return out;
}
