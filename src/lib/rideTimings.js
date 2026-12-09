/**
 * Ride: when an arrived coach trip pays out (AzamanLTD/AZM-backend#475).
 *
 * GET /api/admin/settings sends both as whole minutes (null, or absent, on a
 * server without them). PUT /api/admin/settings takes each as a real integer
 * within its range and refuses anything else with 400; the change is audited
 * as UPDATE_SETTINGS.
 *   - rideArrivalMinMinutes (0..240, server default 10): a coach cannot be
 *     marked arrived sooner than this after it left.
 *   - rideSettleDelayMinutes (0..1440, server default 60): a conductor's
 *     Arrived pays nobody; the trip settles this long after the arrival,
 *     unless someone who manages trips settles it sooner.
 */

/**
 * @typedef {'rideArrivalMinMinutes' | 'rideSettleDelayMinutes'} RideTimingKey
 * @typedef {{ key: RideTimingKey, label: string, max: number, serverDefault: number, hint: string }} RideTiming
 */

/** @type {readonly RideTiming[]} */
export const RIDE_TIMINGS = Object.freeze([
  Object.freeze({
    key: /** @type {const} */ ('rideArrivalMinMinutes'),
    label: 'Earliest arrival after leaving',
    max: 240,
    serverDefault: 10,
    hint: 'A coach cannot be marked arrived sooner than this many minutes after it left, so a tap in the yard cannot pay the trip out.',
  }),
  Object.freeze({
    key: /** @type {const} */ ('rideSettleDelayMinutes'),
    label: 'Wait before a conductor’s arrival settles',
    max: 1440,
    serverDefault: 60,
    hint: 'A conductor’s Arrived pays nobody. The trip settles this many minutes after the arrival, unless a manager settles it sooner.',
  }),
]);

/** @typedef {Record<RideTimingKey, number | null>} RideTimingValues */

/**
 * The two timings as the server sent them. A timing the server did not send,
 * or sent as anything but a whole number, is null: not reported, never a
 * default.
 * @param {unknown} body
 * @returns {RideTimingValues | null}
 */
export function readRideTimings(body) {
  const s = body && typeof body === 'object' ? /** @type {any} */ (body).settings : null;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  /** @type {any} */
  const out = {};
  for (const t of RIDE_TIMINGS) {
    const v = s[t.key];
    out[t.key] = Number.isInteger(v) && v >= 0 ? v : null;
  }
  return /** @type {RideTimingValues} */ (out);
}

/**
 * Checks the form against what the server holds. Only a timing the server
 * reports is ever sent, and only when it changed.
 * @param {Record<RideTimingKey, string>} form
 * @param {RideTimingValues} current
 * @returns {{ ok: true, body: Partial<Record<RideTimingKey, number>> } | { ok: false, error: string }}
 */
export function checkRideTimings(form, current) {
  /** @type {Partial<Record<RideTimingKey, number>>} */
  const body = {};
  for (const t of RIDE_TIMINGS) {
    if (current[t.key] == null) continue;
    const raw = String(form[t.key] ?? '').trim();
    if (!/^\d+$/.test(raw) || Number(raw) > t.max) {
      return { ok: false, error: `${t.label} is a whole number of minutes from 0 to ${t.max}.` };
    }
    const n = Number(raw);
    if (n !== current[t.key]) body[t.key] = n;
  }
  return { ok: true, body };
}

/** The form's starting text from the server's values. @param {RideTimingValues} v */
export const rideTimingsForm = (v) => /** @type {Record<RideTimingKey, string>} */ (Object.fromEntries(
  RIDE_TIMINGS.map((t) => [t.key, v[t.key] == null ? '' : String(v[t.key])]),
));

/**
 * Station counter tickets by SMS (AzamanLTD/AZM-backend#479).
 * rideCounterSmsEnabled: GET sends a boolean (absent on an older server);
 * PUT takes a real boolean and refuses anything else with 400. Off by
 * default. When on, a counter sale may queue the ticket as an SMS through
 * the operator's own connected SMS sender; nothing is sent while it is off.
 * @param {unknown} body
 * @returns {boolean | null} null when the server does not report it.
 */
export function readCounterSms(body) {
  const s = body && typeof body === 'object' ? /** @type {any} */ (body).settings : null;
  const v = s && typeof s === 'object' ? s.rideCounterSmsEnabled : undefined;
  return typeof v === 'boolean' ? v : null;
}
