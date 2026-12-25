/**
 * Holds and limits: how long unpaid orders, stays and seats are kept, how many
 * unpaid seats one passenger may keep (AzamanLTD/AZM-backend#571), and how many
 * stories a shop may sell from in one day.
 *
 * GET /api/admin/expiry-windows?businessProfileId=   (platform.settings)
 *   { success, businessProfileId, windows: [{ key, default, min, max, unit:
 *   'minutes' | 'count', platformOnly?, minutes }] }. `minutes` is the number
 *   in force: the business's own, else the platform's, else the default. The
 *   server does not say which of the three it is.
 * PUT /api/admin/expiry-windows/:key { minutes, businessProfileId? }
 *   { success, key, businessProfileId, minutes }; refusals carry a code and a
 *   sentence (OUT_OF_BOUNDS, PLATFORM_ONLY, NOT_WHOLE_MINUTES, UNKNOWN_WINDOW,
 *   BUSINESS_NOT_FOUND). Audited as UPDATE_EXPIRY_WINDOW.
 * A server without the route answers 404 with no code.
 *
 * What each limit does is read from the server's own services
 * (orderExpiryService, bookingExpiryService, transitReservationService,
 * itemHold, storyDailyLimit). A key
 * this page has no words for is still listed, under its own name.
 */

export const EXPIRY_RIGHT = 'platform.settings';

/**
 * @typedef {{ key: string, minutes: number | null, min: number | null, max: number | null, default: number | null, unit: 'minutes' | 'count', platformOnly: boolean }} ExpiryWindow
 * @typedef {{ label: string, hint: string, one?: string, many?: string, unused?: boolean }} WindowWords
 */

/** @type {ReadonlyArray<{ id: string, title: string, lede: string, keys: Record<string, WindowWords> }>} */
export const EXPIRY_GROUPS = Object.freeze([
  {
    id: 'ride', title: 'Coach seats', lede: 'Seats kept for a passenger who has not paid yet.',
    keys: {
      'ride.reserveHoldMinutes': { label: 'Reserved seats are kept for', hint: 'For a passenger who pays the operator directly. After this the seats go back on sale, unless the operator confirms them.' },
      'ride.reserveCutoffMinutes': { label: 'Reserved seats are released before departure by', hint: 'An unpaid seat is never kept closer to departure than this, so the operator can still sell it.' },
      'ride.reserveSeatsPerTrip': { label: 'Unpaid seats one passenger may keep on one trip', hint: 'Stops one person from blocking a coach.', one: 'seat', many: 'seats' },
      'ride.reserveOpenTrips': { label: 'Trips one passenger may keep unpaid seats on', hint: 'At the same time, across all operators.', one: 'trip', many: 'trips' },
      'ride.seatHoldMinutes': { label: 'Seats are held while paying in the app for', hint: 'From choosing the seats to the payment.' },
    },
  },
  {
    id: 'shop', title: 'Shop orders', lede: 'Orders from a store that are not paid yet.',
    keys: {
      'shop.payNowMinutes': { label: 'An unpaid order is cancelled after', hint: 'For orders paid in the app.' },
      'shop.payAtPickupHoldMinutes': { label: 'An order paid to the store directly is kept for', hint: 'For orders of every store, food included, that are paid at the store or on delivery. Without proof of payment by then, the order is cancelled.' },
      'shop.itemHoldMinutes': { label: 'The last of an item is kept while somebody pays for', hint: 'Nobody else can buy it in that time.' },
    },
  },
  {
    id: 'stories', title: 'Stories', lede: 'What shops may post for sale on their stories.',
    keys: {
      'story.productsPerDay': {
        label: 'Stories one shop may sell from in a day', one: 'story', many: 'stories',
        hint: 'Stories with products, rooms or trips on them. Other stories never count. One that was deleted still does. The day ends at midnight in Accra.',
      },
    },
  },
  {
    id: 'eat', title: 'Food orders', lede: 'Orders from a restaurant that are not paid yet.',
    keys: {
      'eat.payNowMinutes': { label: 'An unpaid food order is cancelled after', hint: 'For orders paid in the app.' },
      'eat.merchantAcceptMinutes': { label: 'A restaurant has this long to accept an order', hint: 'The server keeps this number, but nothing acts on it yet.', unused: true },
    },
  },
  {
    id: 'stay', title: 'Stays', lede: 'Rooms asked for and not settled yet.',
    keys: {
      'stay.unpaidHoldMinutes': { label: 'An unpaid room is kept for', hint: 'After this the booking is cancelled and the room is free again.' },
      'stay.merchantAcceptMinutes': { label: 'The host has this long to accept a request', hint: 'After this the request is cancelled, and a guest who paid is refunded.' },
    },
  },
  {
    id: 'fuel', title: 'Fuel', lede: 'Requests made at the pump.',
    keys: {
      'fuel.pumpRequestMinutes': { label: 'An unpaid fuel order is cancelled after', hint: 'For fuel orders paid in the app.' },
    },
  },
  {
    id: 'payments', title: 'Payments and requests', lede: 'Limits that are not of one kind of order.',
    keys: {
      'momo.promptMinutes': { label: 'Extra time for a mobile money approval', hint: 'Added to every limit on paying in the app, so an approval still on its way is not cut off.' },
      'request.friendMinutes': { label: 'A request to a friend stays open for', hint: 'The server keeps this number, but nothing acts on it yet.', unused: true },
    },
  },
]);

const whole = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

/**
 * The limits as the server sent them, or null when the answer is not a list of
 * them. A number it left out is null: never 0 and never the default.
 * @param {any} body
 * @returns {ExpiryWindow[] | null}
 */
export function readWindows(body) {
  if (!body || body.success !== true || !Array.isArray(body.windows)) return null;
  /** @type {ExpiryWindow[]} */
  const rows = [];
  for (const w of body.windows) {
    if (!w || typeof w.key !== 'string' || !w.key) return null;
    rows.push({
      key: w.key, minutes: whole(w.minutes), min: whole(w.min), max: whole(w.max), default: whole(w.default),
      unit: w.unit === 'count' ? 'count' : 'minutes', platformOnly: w.platformOnly === true,
    });
  }
  return rows;
}

/**
 * The limits under their kind of order, in this page's order; a key with no
 * words here comes last, under its own name.
 * @param {ExpiryWindow[]} rows
 */
export function groupWindows(rows) {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const groups = EXPIRY_GROUPS.map((g) => ({
    id: g.id, title: g.title, lede: g.lede,
    rows: Object.keys(g.keys).flatMap((key) => { const r = byKey.get(key); byKey.delete(key); return r ? [r] : []; }),
  }));
  if (byKey.size > 0) groups.push({ id: 'other', title: 'Other limits', lede: 'Sent by the server under names this page does not know yet.', rows: [...byKey.values()] });
  return groups.filter((g) => g.rows.length > 0);
}

/** @param {string} key @returns {WindowWords} */
export const wordsOf = (key) => EXPIRY_GROUPS.map((g) => g.keys[key]).find(Boolean) || { label: key, hint: '' };

const plural = (/** @type {number} */ n, /** @type {string} */ one, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/**
 * Minutes as people say them: "45 minutes", "4 hours", "1 day 6 hours".
 * @param {number | null} minutes
 */
export function durationWords(minutes) {
  if (minutes === null) return '—';
  if (minutes === 0) return '0 minutes';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  return [days && plural(days, 'day'), hours && plural(hours, 'hour'), mins && plural(mins, 'minute')].filter(Boolean).join(' ');
}

/** One of the row's numbers in its own unit: a duration, or a count of things; "—" when unknown. @param {ExpiryWindow} row @param {number | null} n */
export function valueWords(row, n) {
  if (row.unit !== 'count') return durationWords(n);
  if (n === null) return '—';
  const w = wordsOf(row.key);
  return w.one ? plural(n, w.one, w.many) : n.toLocaleString('en-GB');
}

/** The range the server takes, or null when it did not send one. @param {ExpiryWindow} row */
export const boundsWords = (row) => (row.min === null || row.max === null ? null : `${valueWords(row, row.min)} to ${valueWords(row, row.max)}`);

/** Whether the row is typed as hours and minutes (a count, or a limit under an hour, is one number). @param {ExpiryWindow} row */
export const hasHours = (row) => row.unit !== 'count' && (row.max === null || row.max >= 60);

/** @typedef {{ hours: string, rest: string }} WindowForm */

/** The row's number as its boxes hold it; empty when the server sent none. @param {ExpiryWindow} row @returns {WindowForm} */
export function formOf(row) {
  if (row.minutes === null) return { hours: '', rest: '' };
  if (!hasHours(row)) return { hours: '', rest: String(row.minutes) };
  return { hours: String(Math.floor(row.minutes / 60)), rest: String(row.minutes % 60) };
}

/**
 * What was typed, checked against the server's range. An empty box beside a
 * filled one is 0; both empty is nothing typed.
 * @param {ExpiryWindow} row @param {WindowForm} form
 * @returns {{ ok: true, value: number, changed: boolean } | { ok: false, error: string }}
 */
export function checkWindow(row, form) {
  const [hours, rest] = [form.hours.trim(), form.rest.trim()];
  const digits = (/** @type {string} */ s) => s === '' || /^\d{1,6}$/.test(s);
  if ((!hours && !rest) || !digits(hours) || !digits(rest)) {
    return { ok: false, error: row.unit === 'count' ? 'Type a whole number.' : 'Type whole hours and minutes.' };
  }
  const value = Number(hours || 0) * 60 + Number(rest || 0);
  const bounds = boundsWords(row);
  if ((row.min !== null && value < row.min) || (row.max !== null && value > row.max)) {
    return { ok: false, error: `It must be from ${bounds}.` };
  }
  return { ok: true, value, changed: value !== row.minutes };
}

/**
 * What the admin reads before the change is sent.
 * @param {ExpiryWindow} row @param {number} value @param {string | null} businessName  null for the whole platform
 */
export function savePlan(row, value, businessName) {
  const w = wordsOf(row.key);
  return {
    ok: true,
    title: 'Change this limit?',
    lines: [
      `${w.label}: ${valueWords(row, value)}.`,
      `In force now: ${valueWords(row, row.minutes)}.`,
      businessName ? `For ${businessName} only. It then keeps its own number, whatever the platform's becomes.`
        : row.platformOnly ? 'For the whole platform.' : 'For every business without its own number.',
    ],
    undo: '',
  };
}

/**
 * Whether the server's answer says this limit now holds this number, for this business (or the platform).
 * @param {any} body @param {{ key: string, value: number, businessProfileId: string | null }} sent
 */
export const readSavedWindow = (body, { key, value, businessProfileId }) => body?.success === true && body.key === key
  && body.minutes === value && (body.businessProfileId ?? null) === businessProfileId;

/**
 * A failed request in words, and whether anything can have been saved.
 * @param {any} err   an ApiRequestError (lib/api.js)
 * @returns {{ kind: 'unavailable' | 'refused' | 'rejected' | 'unconfirmed', title: string, body: string | null }}
 */
export function failureOf(err) {
  const status = typeof err?.statusCode === 'number' ? err.statusCode : null;
  const message = typeof err?.message === 'string' && err.message ? err.message : '';
  if (status === 404 && !err?.code) {
    return { kind: 'unavailable', title: 'These limits cannot be changed here yet.', body: 'The server this portal talks to does not offer them. Its limits still apply as they are.' };
  }
  if (status === 403) return { kind: 'refused', title: `The server refused: these limits need the ${EXPIRY_RIGHT} permission.`, body: message || null };
  if (status !== null && [400, 401, 404, 409, 422, 429].includes(status)) return { kind: 'rejected', title: message || 'The server did not accept it, so nothing was changed.', body: null };
  return { kind: 'unconfirmed', title: 'The server did not confirm it.', body: `${message ? `${message} ` : ''}Read the limits again to see what is in force before trying again.` };
}
