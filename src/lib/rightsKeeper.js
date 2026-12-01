// src/lib/rightsKeeper.js
// =============================================================================
// Keeps the signed-in admin's rights read from the server
// (GET /api/admin/me/permissions), for lib/AuthContext.
//
//   - read once when the session starts or is restored;
//   - a read that fails is tried again, waiting longer each time, for as long
//     as the session lasts: the portal never settles for "not known";
//   - read again when the window comes back into use (at most every 30 s),
//     so a role changed by someone else reaches the page;
//   - a refusal (403: the server could not verify an admin role) is an answer:
//     the admin holds nothing;
//   - after the rights were known, a failed re-read keeps the last answer and
//     tries again quietly.
//
// Pure logic with the timers handed in, so it is tested in node.
// =============================================================================

/** Waits before each retry of a failed read; the last one repeats. */
export const RETRY_DELAYS = Object.freeze([2_000, 5_000, 15_000, 30_000, 60_000]);
/** The least time between two reads caused by the window coming back. */
export const FOCUS_GAP = 30_000;

/**
 * GET /api/admin/me/permissions → { success, role, permissions: string[] }.
 * @param {unknown} body
 * @returns {{ role: string | null, permissions: string[] } | null}
 */
export function readMyPermissions(body) {
  const b = /** @type {any} */ (body);
  if (!b || typeof b !== 'object' || !Array.isArray(b.permissions) || !b.permissions.every((p) => typeof p === 'string')) return null;
  return { role: typeof b.role === 'string' ? b.role : null, permissions: b.permissions };
}

/**
 * @typedef {{ state: 'loading' | 'known' | 'unknown', role: string | null, permissions: string[] | null, error: string | null }} RightsSnapshot
 */

/**
 * @param {{
 *   load: () => Promise<unknown>,
 *   onChange: (r: RightsSnapshot) => void,
 *   setTimer?: (fn: () => void, ms: number) => any,
 *   clearTimer?: (t: any) => void,
 *   now?: () => number,
 * }} deps
 */
export function createRightsKeeper({ load, onChange, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now }) {
  /** @type {RightsSnapshot} */
  let snap = { state: 'loading', role: null, permissions: null, error: null };
  let generation = 0;
  let attempts = 0;
  let timer = null;
  let lastRead = -Infinity;
  /** @type {Promise<RightsSnapshot> | null} */
  let inFlight = null;
  let running = false;

  const emit = (/** @type {RightsSnapshot} */ next) => { snap = next; onChange(next); };
  const cancelRetry = () => { if (timer != null) { clearTimer(timer); timer = null; } };

  const scheduleRetry = () => {
    cancelRetry();
    const wait = RETRY_DELAYS[Math.min(attempts, RETRY_DELAYS.length - 1)];
    attempts += 1;
    timer = setTimer(() => { timer = null; read(); }, wait);
  };

  /** @returns {Promise<RightsSnapshot>} */
  function read() {
    if (!running) return Promise.resolve(snap);
    if (inFlight) return inFlight;
    const mine = generation;
    lastRead = now();
    inFlight = (async () => {
      /** @type {RightsSnapshot} */
      let next;
      let answered = false;
      try {
        const got = readMyPermissions(await load());
        if (!got) throw new Error('The server answered in a shape this page does not read.');
        next = { state: 'known', role: got.role, permissions: got.permissions, error: null };
        answered = true;
      } catch (err) {
        const e = /** @type {any} */ (err);
        if (e && e.statusCode === 403) {
          // An answer, not a failure: no verified admin role, so nothing is held.
          next = { state: 'known', role: null, permissions: [], error: e.message || null };
          answered = true;
        } else {
          const message = (e && typeof e.message === 'string' && e.message) || 'The request failed.';
          next = snap.state === 'known'
            ? { ...snap, error: message }
            : { state: 'unknown', role: null, permissions: null, error: message };
        }
      }
      if (mine !== generation) return snap;
      if (answered) { attempts = 0; cancelRetry(); } else scheduleRetry();
      emit(next);
      return next;
    })().finally(() => { if (mine === generation) inFlight = null; });
    return inFlight;
  }

  return {
    get snapshot() { return snap; },
    /** A new session (sign-in or a restored one): read now. */
    start() {
      generation += 1;
      running = true;
      attempts = 0;
      inFlight = null;
      cancelRetry();
      emit({ state: 'loading', role: null, permissions: null, error: null });
      return read();
    },
    /** Read again now (the admin asked, or the session was renewed). */
    refresh() { cancelRetry(); return read(); },
    /** The window is in use again: read when the last read is old enough, or failed. */
    focus() {
      if (!running) return Promise.resolve(snap);
      if (snap.state !== 'known' || now() - lastRead >= FOCUS_GAP) { cancelRetry(); return read(); }
      return Promise.resolve(snap);
    },
    /** Signed out: forget everything; an answer still on its way is ignored. */
    stop() {
      generation += 1;
      running = false;
      inFlight = null;
      cancelRetry();
      snap = { state: 'loading', role: null, permissions: null, error: null };
    },
  };
}
