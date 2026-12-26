/**
 * "Is it really you?" Before the gravest acts the server wants a fresh answer
 * from the person at the keyboard (403 ADMIN_PROOF_REQUIRED). The answer is good
 * for a quarter of an hour and is kept in memory only, so it is gone when the
 * page is closed.
 *
 * src/lib/api.js does the waiting: it asks here, then sends the same request
 * once more. One box (components/system/ProofBox) does the asking, for every
 * page, so no page has to know about it.
 *
 * @typedef {'code'|'password'|'google'|'apple'} Way how this account can answer
 */

/** @type {{ proof: string, until: number } | null} */
let held = null;
/** @type {((ways: Way[]) => Promise<boolean>) | null} */
let asker = null;
/** @type {Promise<boolean> | null} */
let asking = null;

/** The proof to send now, or null. */
export function proofNow(now = Date.now()) {
  if (held && held.until <= now) held = null;
  return held?.proof ?? null;
}

/** @param {{ proof?: string, until?: string } | null} answer */
export function keepProof(answer) {
  const until = Date.parse(answer?.until ?? '');
  held = answer?.proof && Number.isFinite(until) ? { proof: answer.proof, until } : null;
}

export const forgetProof = () => { held = null; };

/** The box that asks. @param {(ways: Way[]) => Promise<boolean>} fn @returns {() => void} */
export function whenAsked(fn) {
  asker = fn;
  return () => { if (asker === fn) asker = null; };
}

/**
 * Asks, once for however many requests wait. True when the person answered.
 * @param {Way[]} [ways]
 * @returns {Promise<boolean>}
 */
export function askForProof(ways = []) {
  if (!asker) return Promise.resolve(false);
  asking ??= Promise.resolve(asker(ways)).catch(() => false).finally(() => { asking = null; });
  return asking;
}
