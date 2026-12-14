// src/lib/tillSwitches.js
// =============================================================================
// The counter till: how a shop's walk-in customers may pay at the counter.
//
// Two platform switches in GlobalSettings, read from GET /api/admin/settings
// and saved through PUT /api/admin/settings (platform.settings, audited by the
// server as UPDATE_SETTINGS). Both default off on the server.
//
//   posCashTillEnabled   cash sales recorded at the counter till
//   tillQrPayEnabled     the customer pays at the counter by scanning a QR
//                        with the Azaman app, from their cedi wallet
//
// And one per-business switch the admin may set for a single business:
//   PATCH /api/admin/businesses/:bizId/till { cashAllowed }   (business.manage)
//   → { success, business: { id, adminTill: { cashAllowed } } }
// stored by the server in businessMeta.adminTill; absent means allowed.
//
// A business's own till settings (cash, QR) are its own, set in the business
// portal; the admin switches only say what it may turn on.
// =============================================================================

/**
 * @typedef {{
 *   key: 'posCashTillEnabled' | 'tillQrPayEnabled',
 *   label: string,
 *   whenOn: string,
 *   whenOff: string,
 * }} TillSwitch
 */

/** @type {ReadonlyArray<TillSwitch>} */
export const TILL_SWITCHES = Object.freeze([
  Object.freeze({
    key: /** @type {const} */ ('posCashTillEnabled'),
    label: 'Cash at the till',
    whenOn: 'Businesses can record cash sales at their counter till. The customer pays the cashier in cash; Azaman moves no money. The sale takes stock down and shows in the store\'s sales reports. A business can still turn cash off for itself, and you can turn it off for one business on its page.',
    whenOff: 'No business can record a cash sale at the till. Sales already recorded stay as they are.',
  }),
  Object.freeze({
    key: /** @type {const} */ ('tillQrPayEnabled'),
    label: 'Azaman pay QR at the till',
    whenOn: 'At the counter, the till shows a QR with the amount. The customer scans it with the Azaman app and pays from their cedi wallet, with their second factor. The store is paid in cedis the same way as a cedi store order, and stock goes down when the customer pays. A business can still turn the QR off for itself.',
    whenOff: 'No till can show a payment QR, and a QR already on a till cannot be paid. Payments already made are not affected.',
  }),
]);

/** The PUT fields this module may send, and nothing else. */
export const TILL_SWITCH_FIELDS = Object.freeze(TILL_SWITCHES.map((s) => s.key));

/** What the server must include before these switches can be read or saved. */
export const TILL_BACKEND_NEEDED = 'The server must include the backend change feat/shop-till-at-the-counter (AzamanLTD/AZM-backend) before this switch can be read or saved.';

/** @param {unknown} v */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Read the till switches from GET /api/admin/settings → { success, settings }.
 * A switch the server did not send is null ("not reported"), never false: an
 * older server says nothing about it, and the page must not claim it is off.
 * @param {unknown} body
 * @returns {{ switches: Record<string, boolean | null> } | null}
 */
export function readTillSwitches(body) {
  if (!isObj(body) || !isObj(/** @type {any} */ (body).settings)) return null;
  const s = /** @type {Record<string, unknown>} */ (/** @type {any} */ (body).settings);
  /** @type {Record<string, boolean | null>} */
  const switches = {};
  for (const sw of TILL_SWITCHES) switches[sw.key] = typeof s[sw.key] === 'boolean' ? /** @type {boolean} */ (s[sw.key]) : null;
  return { switches };
}

/**
 * The PUT body for one switch: a real boolean, never "true" or 1.
 * @param {string} key @param {boolean} on
 */
export function tillSwitchBody(key, on) {
  if (!TILL_SWITCH_FIELDS.includes(/** @type {any} */ (key))) throw new Error(`Not a till switch: ${key}`);
  return { [key]: on === true };
}

/**
 * Whether the admin lets this business take cash at its till, from the
 * business profile the admin page reads (GET /api/admin/marketplace-businesses/:id
 * sends every BusinessProfile column, businessMeta among them), or from the
 * answer to PATCH /api/admin/businesses/:bizId/till ({ adminTill }).
 *
 *   true   allowed (adminTill absent, or cashAllowed not false)
 *   false  the admin turned cash off for this business
 *   null   the server did not send businessMeta at all, so it is not known
 * @param {unknown} business
 * @returns {boolean | null}
 */
export function readAdminCashAllowed(business) {
  if (!isObj(business)) return null;
  const b = /** @type {Record<string, unknown>} */ (business);
  if (isObj(b.adminTill)) return /** @type {any} */ (b.adminTill).cashAllowed !== false;
  if (!('businessMeta' in b)) return null;
  const meta = b.businessMeta;
  if (!isObj(meta)) return true;
  const t = /** @type {any} */ (meta).adminTill;
  return !(isObj(t) && t.cashAllowed === false);
}

/**
 * Read the answer to PATCH /api/admin/businesses/:bizId/till.
 * @param {unknown} body
 * @returns {{ cashAllowed: boolean } | null}
 */
export function readTillSave(body) {
  if (!isObj(body) || /** @type {any} */ (body).success !== true) return null;
  const biz = /** @type {any} */ (body).business;
  if (!isObj(biz) || !isObj(biz.adminTill) || typeof biz.adminTill.cashAllowed !== 'boolean') return null;
  return { cashAllowed: biz.adminTill.cashAllowed };
}
