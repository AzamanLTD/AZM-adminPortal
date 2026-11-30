// src/lib/creditFlow.js
// =============================================================================
// Crediting a person's balance (POST /api/admin/users/:id/credit, fees.manage,
// under the server's idempotency authority: middleware/idempotency.js).
//
//   - The amount is sent as the exact decimal string typed, and shown as typed
//     (never rounded to cents).
//   - One idempotency key per credit, kept until the credit's outcome is known,
//     across the dialog and the drawer closing and opening again: a credit
//     whose answer was lost is resent with the same key (and the same amount
//     and reason), so the server can never pay it twice.
//   - The server's 409s mean the first credit is being, or was, processed:
//     they are said as such, never as a failure.
// =============================================================================

const EXACT = /^\d+(\.\d{1,8})?$/;

/**
 * The amount as it will be sent: the trimmed text, when it is a plain
 * positive amount with at most 8 decimal places; otherwise null.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function creditAmount(raw) {
  const t = String(raw ?? '').trim();
  if (!EXACT.test(t) || !/[1-9]/.test(t)) return null;
  return t;
}

/**
 * "$1,250.123456" for "1250.123456": the typed digits, grouped, with at least
 * two decimal places and none dropped.
 * @param {string} text   an amount creditAmount accepted
 */
export function creditLabel(text) {
  const [whole, frac = ''] = text.split('.');
  const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$${grouped}.${frac.padEnd(2, '0')}`;
}

/** @typedef {{ key: string, amount: string, reason: string }} CreditAttempt */

/** Credits sent whose outcome is not known yet, by the person credited. */
const pending = new Map();

/** The credit to this person still waiting for its outcome, or null. @param {string | number} userId @returns {CreditAttempt | null} */
export function pendingCredit(userId) {
  return pending.get(String(userId)) || null;
}

/**
 * The credit to send: the one still waiting for its outcome (same key, same
 * amount, same reason), or a new one.
 * @param {string | number} userId @param {string} amount @param {string} reason @param {() => string} newKey
 * @returns {CreditAttempt}
 */
export function beginCredit(userId, amount, reason, newKey) {
  const open = pending.get(String(userId));
  if (open) return open;
  const attempt = { key: newKey(), amount, reason };
  pending.set(String(userId), attempt);
  return attempt;
}

/** The credit's outcome is known: the next credit is a new one. @param {string | number} userId */
export function settleCredit(userId) {
  pending.delete(String(userId));
}

/**
 * What an answer to a credit means.
 *   done        credited, as the server confirmed
 *   processing  the first send is still being processed: not sent twice
 *   processed   the key was already used and its credit processed: nothing more was credited
 *   refused     the server said no and credited nothing
 *   unknown     no answer (or no confirmation): it may have been credited
 * `settled` says whether the outcome is known (the key may be dropped).
 * @param {{ body?: unknown, error?: any }} answer
 * @returns {{ kind: 'done' | 'processing' | 'processed' | 'refused' | 'unknown', settled: boolean, message: string }}
 */
export function creditOutcome({ body, error }) {
  if (!error) {
    const b = /** @type {any} */ (body);
    if (b && b.success === true) return { kind: 'done', settled: true, message: (typeof b.message === 'string' && b.message) || 'Credited.' };
    return { kind: 'unknown', settled: false, message: 'The server answered without confirming the credit. It may have gone through: check their balance. Sending it again uses the same key, so it cannot be credited twice.' };
  }
  const code = error?.code;
  const status = error?.statusCode;
  if (code === 'IDEMPOTENCY_IN_PROGRESS') {
    return { kind: 'processing', settled: false, message: 'This credit is already being processed; it was not sent twice. Send it again in a moment to read its result: it carries the same key.' };
  }
  if (code === 'IDEMPOTENCY_PAYLOAD_CONFLICT') {
    return { kind: 'processed', settled: true, message: 'A credit with this key was already processed; nothing more was credited. Check their balance and history before crediting again.' };
  }
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return { kind: 'refused', settled: true, message: `${error?.message || 'The server refused.'} Nothing was credited.` };
  }
  if (status === 500 || code === 'IDEMPOTENCY_UNAVAILABLE') {
    // The route's own failure: it releases its claim because its transaction
    // rolled back, or it never claimed one. Nothing was credited.
    return { kind: 'refused', settled: true, message: `${error?.message || 'The server failed.'} Nothing was credited.` };
  }
  // Anything else (no answer, a gateway's 502/504): the server may still have done it.
  return { kind: 'unknown', settled: false, message: 'No answer came back: this credit may have gone through. Check their balance. Sending it again uses the same key, so it cannot be credited twice.' };
}
