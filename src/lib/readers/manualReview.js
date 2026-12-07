// src/lib/readers/manualReview.js
// =============================================================================
// Payouts parked in NEEDS_MANUAL_REVIEW, and the one way out of the queue:
//
//   GET  /api/admin/payouts/needs-review?page=1&limit=100   (withdrawals.review)
//        → { success, withdrawals: [Withdrawal + user + manualReview],
//            count, pagination: { hasMore, total?, ... } }
//        manualReview: { reasons: [{ reason, phase, reference, firstSeenAt,
//            lastSeenAt, failedSteps?, recordedSteps?, decision? }],
//            resolutionOptions: string[], blockers: string[] }
//        resolutionOptions is what resolve would accept for that row when the
//        page was read (backend #445); blockers say why an action is missing.
//   POST /api/admin/withdrawals/:id/resolve-review          (withdrawals.approve)
//        { action: RESUME | REJECT | ESCALATE, reason: 3-500 chars }
//        200 RESUME   { success, message, data: { withdrawalId, status: 'PENDING', reason } }
//        200 ESCALATE { success, message, data: { withdrawalId, status: 'PROCESSING', reason } }
//        200 REJECT   { success, message, data: { withdrawalId, userId, amount, reason,
//                       refundedAmount, canonicalReference? } }
//        400 bad id / action / reason; 404 no such withdrawal
//        409 not parked any more, resolved concurrently, or refused because the
//            server cannot prove the provider never paid ({ data: { blockers } })
//            or RESUME is not available (code RESUME_NOT_AVAILABLE)
//        500 anything else, INCLUDING a failure after the decision committed
//            (the audit write comes after the money moved)
//   (AZM-backend controllers/adminController.js resolveManualReview.)
//
// The portal never decides which action is safe: the server proves it at
// resolve time and refuses with its reasons. This file only says what each
// action will do, reads the answer, and tells a refusal from an unknown.
// =============================================================================

import { readWithdrawalRow, formatMoney } from './finance';

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
/** @param {unknown} v */
const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
/** @param {unknown} v */
const when = (v) => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? v : null);
/** @param {unknown} v @returns {string[]} */
const strings = (v) => (Array.isArray(v) ? v.filter((s) => typeof s === 'string' && s.trim() !== '') : []);

/** @typedef {'RESUME' | 'REJECT' | 'ESCALATE'} ResolveAction */

/** @type {readonly ResolveAction[]} */
export const RESOLVE_ACTIONS = Object.freeze(['RESUME', 'REJECT', 'ESCALATE']);

export const REASON_MIN = 3;
export const REASON_MAX = 500;

/**
 * @typedef {{
 *   reason: string,
 *   phase: string | null,
 *   reference: string | null,
 *   firstSeenAt: string | null,
 *   lastSeenAt: string | null,
 *   failedSteps: string[],
 *   recordedSteps: string[],
 * }} ParkingEvidence
 *
 * @typedef {NonNullable<ReturnType<typeof readWithdrawalRow>> & {
 *   evidence: ParkingEvidence[],
 *   options: ResolveAction[],
 *   blockers: string[],
 * }} ManualReviewRow
 */

/** @param {unknown} e @returns {ParkingEvidence | null} */
function readEvidence(e) {
  if (!isObj(e) || !text(e.reason)) return null;
  return {
    reason: /** @type {string} */ (text(e.reason)),
    phase: text(e.phase),
    reference: text(e.reference),
    firstSeenAt: when(e.firstSeenAt),
    lastSeenAt: when(e.lastSeenAt),
    failedSteps: strings(e.failedSteps),
    recordedSteps: strings(e.recordedSteps),
  };
}

/**
 * One parked payout, or null when it cannot be read.
 * @param {unknown} w
 * @returns {ManualReviewRow | null}
 */
export function readManualReviewRow(w) {
  const row = readWithdrawalRow(w);
  if (!row || !isObj(w)) return null;
  const mr = isObj(w.manualReview) ? w.manualReview : {};
  const evidence = (Array.isArray(mr.reasons) ? mr.reasons : [])
    .map(readEvidence)
    .filter((x) => x !== null);
  const listed = strings(mr.resolutionOptions)
    .filter((o) => /** @type {readonly string[]} */ (RESOLVE_ACTIONS).includes(o));
  // Escalate moves no money and the server always accepts it, so a row whose
  // options are missing or unreadable offers Escalate alone (fail closed).
  const options = listed.length > 0 ? [...new Set(listed)] : ['ESCALATE'];
  return {
    ...row,
    evidence: /** @type {ParkingEvidence[]} */ (evidence),
    options: /** @type {ResolveAction[]} */ (options),
    blockers: [...new Set(strings(mr.blockers))],
  };
}

/**
 * The queue, or null when the answer is not the needs-review shape.
 * `more` is true when the server holds rows this page did not load.
 * @param {unknown} body
 * @returns {{ rows: ManualReviewRow[], total: number | null, more: boolean } | null}
 */
export function readManualReviewQueue(body) {
  if (!isObj(body) || !Array.isArray(body.withdrawals)) return null;
  const rows = body.withdrawals.map(readManualReviewRow).filter((r) => r !== null);
  const p = isObj(body.pagination) ? body.pagination : {};
  const total = typeof p.total === 'number' && Number.isFinite(p.total) ? p.total : null;
  return {
    rows: /** @type {ManualReviewRow[]} */ (rows),
    total,
    more: p.hasMore === true || (total !== null && total > rows.length),
  };
}

/**
 * The reason as the server will take it, or why it will not.
 * @param {string} reason
 * @returns {{ ok: true, reason: string } | { ok: false, error: string }}
 */
export function checkReason(reason) {
  const r = String(reason ?? '').trim();
  if (r.length < REASON_MIN) return { ok: false, error: `Write a reason of at least ${REASON_MIN} characters; it is kept with the decision.` };
  if (r.length > REASON_MAX) return { ok: false, error: `Keep the reason to ${REASON_MAX} characters (it is ${r.length}).` };
  return { ok: true, reason: r };
}

/** @param {ManualReviewRow} row */
const whoOf = (row) => row.user?.username || row.user?.email || (row.user?.id != null ? `User #${row.user.id}` : 'the customer');
/** @param {ManualReviewRow} row */
const amountOf = (row) => (row.amount ? formatMoney(row.amount.value, row.amount.currency) : 'the amount (not readable here)');

/**
 * Exactly what pressing the confirmation will do, in the server's terms.
 * @param {ManualReviewRow} row
 * @param {ResolveAction} action
 * @returns {{ title: string, confirmLabel: string, danger: boolean, steps: string[], reasonGoesTo: string }}
 */
export function resolvePlan(row, action) {
  const id = `#${row.id}`;
  if (action === 'RESUME') {
    return {
      title: `Resume withdrawal ${id}?`,
      confirmLabel: 'Resume the payout',
      danger: false,
      steps: [
        `Withdrawal ${id} (${amountOf(row)} to ${whoOf(row)}) goes back to the payout queue as Pending.`,
        'The payout worker checks it again on its next run and pays it out, or parks it here again with new evidence if a check still fails.',
        `${whoOf(row)} is told the withdrawal cleared review.`,
        'The server refuses unless it can prove the provider never sent this payout. It also refuses for native-GHS payouts and changed bank destinations, which cannot be resumed.',
      ],
      reasonGoesTo: 'Kept in the audit log with your name.',
    };
  }
  if (action === 'REJECT') {
    return {
      title: `Reject withdrawal ${id} and refund it?`,
      confirmLabel: 'Reject and refund',
      danger: true,
      steps: [
        `Withdrawal ${id} is cancelled and ${amountOf(row)} is returned to ${whoOf(row)}'s balance through the reversal ledger.`,
        `${whoOf(row)} is told it was rejected, with your reason.`,
        'This cannot be undone from the portal.',
        'The server refuses unless it can prove the provider never sent this payout; a refusal refunds nothing and the payout stays here.',
      ],
      reasonGoesTo: 'Sent to the customer and kept in the audit log.',
    };
  }
  return {
    title: `Escalate withdrawal ${id} to reconciliation?`,
    confirmLabel: 'Escalate',
    danger: false,
    steps: [
      `Withdrawal ${id} leaves this queue and is handed to the reconciliation worker (status Processing).`,
      'The worker settles it from the provider\'s own record, or parks it again if the outcome cannot be known.',
      'No money moves now.',
      `${whoOf(row)} is told the withdrawal is in final verification.`,
    ],
    reasonGoesTo: 'Kept with the reconciliation record and in the audit log.',
  };
}

const EXPECTED_STATUS = /** @type {Record<ResolveAction, string | null>} */ ({ RESUME: 'PENDING', ESCALATE: 'PROCESSING', REJECT: null });

/**
 * A 200 that confirms THIS decision on THIS payout, or null when the answer
 * does not (it is then told as unconfirmed, never as done).
 * @param {unknown} body
 * @param {string | number} id
 * @param {ResolveAction} action
 * @returns {{ message: string } | null}
 */
export function readResolveOutcome(body, id, action) {
  if (!isObj(body) || body.success !== true || !isObj(body.data)) return null;
  const d = body.data;
  if (d.withdrawalId == null || String(d.withdrawalId) !== String(id)) return null;
  const expected = EXPECTED_STATUS[action];
  if (expected !== null && d.status !== expected) return null;
  if (action === 'REJECT' && d.refundedAmount == null) return null;
  return { message: text(body.message) || 'Done.' };
}

/**
 * @typedef {{
 *   kind: 'refused' | 'conflict' | 'right' | 'unknown',
 *   message: string,
 *   blockers: string[],
 * }} ResolveFailure
 */

/**
 * A failed resolve, told truthfully:
 *   refused  the server said no before changing anything (400, 404, a 409
 *            with its reasons or RESUME_NOT_AVAILABLE);
 *   conflict the payout was decided by someone else, or is no longer parked
 *            (a plain 409): refresh to see where it stands;
 *   right    this admin may not resolve (403);
 *   unknown  no answer, or a server error: the decision may have been made.
 * @param {any} err
 * @returns {ResolveFailure}
 */
export function resolveFailure(err) {
  const status = typeof err?.statusCode === 'number' ? err.statusCode : null;
  const message = typeof err?.message === 'string' && err.message ? err.message : '';
  const data = isObj(err?.data) ? err.data : {};
  const blockers = strings(data.blockers);
  if (status === 403) {
    return { kind: 'right', message: message || 'The server refused: this needs withdrawals.approve.', blockers: [] };
  }
  if (status === 409) {
    if (blockers.length > 0 || err?.code === 'RESUME_NOT_AVAILABLE' || data.canonicalStatus !== undefined) {
      return { kind: 'refused', message: message || 'The server refused this resolution.', blockers };
    }
    return {
      kind: 'conflict',
      message: `${message || 'This payout changed while you were deciding.'} The queue is being refreshed.`,
      blockers: [],
    };
  }
  if (status === 400 || status === 404 || status === 422) {
    return { kind: 'refused', message: message || 'The server refused this resolution.', blockers };
  }
  return {
    kind: 'unknown',
    message: `No answer confirmed the decision${message ? ` (${message})` : ''}. It may or may not have been made: the queue is being refreshed, check it before deciding again.`,
    blockers: [],
  };
}
