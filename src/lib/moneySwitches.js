// src/lib/moneySwitches.js
// =============================================================================
// Money switches: on/off settings in GlobalSettings that open or close a way
// money moves, and the cedi escrow fee that goes with cedi store purchases.
//
// Read from GET /api/admin/settings and saved through PUT /api/admin/settings
// (platform.settings, audited by the server as UPDATE_SETTINGS). Only fields
// that PUT route accepts are listed here: a switch the server keeps but no
// route writes (posCashTillEnabled and the settlement rollout flags) is not
// offered, because a control the server ignores would lie about what was saved.
// =============================================================================

import { usdcOn } from './cryptoScope';

/**
 * @typedef {{
 *   key: 'sharedBillsEnabled' | 'nativeGhsPurchaseEnabled' | 'stayFolioEnabled',
 *   label: string,
 *   whenOn: string,
 *   whenOff: string,
 *   needs: string | null,
 * }} MoneySwitch
 */

/** @type {ReadonlyArray<MoneySwitch>} */
export const MONEY_SWITCHES = Object.freeze([
  Object.freeze({
    key: /** @type {const} */ ('sharedBillsEnabled'),
    label: 'Shared bills and "pay for me"',
    whenOn: 'Friends who scan the same restaurant table join one bill. The host can split it by item, evenly or by amount, and each person pays their part from their cedi wallet. A part can be sent to a friend in chat to pay ("pay for me"). Each part is its own payment, with its own receipt.',
    whenOff: 'A table bill is paid whole by one customer. No bill can be split and no part can be sent to a friend to pay.',
    needs: 'The server must include backend change AzamanLTD/AZM-backend#460 before this switch can be read or saved.',
  }),
  Object.freeze({
    key: /** @type {const} */ ('nativeGhsPurchaseEnabled'),
    label: 'Cedi store purchases',
    whenOn: 'Customers can pay for store orders from their cedi wallet. The cedis are held in a cedi escrow until the order is released, refunded or disputed, and the store is paid in cedis.',
    whenOff: 'No new cedi escrow can be created or funded. Cedi escrows already funded can still be released, refunded or disputed, so no held cedis are stranded.',
    needs: null,
  }),
  Object.freeze({
    key: /** @type {const} */ ('stayFolioEnabled'),
    label: 'Room bills for hotel stays',
    whenOn: 'A checked-in hotel stay runs one bill in cedis. The hotel adds charges to it, a restaurant table can be charged to the room, and the guest orders room service on it from the app. At checkout the guests pay it in the app, together or split, or in cash at the desk. Checkout waits until it is paid.',
    whenOff: 'No new room bill is opened and nothing can be charged to a room. A room bill opened while the switch was on still has to be paid before checkout, so nothing a guest owes is written off.',
    needs: 'The server must include backend change AzamanLTD/AZM-backend#474 before this switch can be read or saved.',
  }),
]);

/** The PUT fields this module may send, and nothing else. */
export const MONEY_SWITCH_FIELDS = Object.freeze([...MONEY_SWITCHES.map((s) => s.key), 'smartEscrowFeePctGhs']);

/**
 * Switches the server keeps in GlobalSettings that no admin route writes.
 * Not offered on the page; listed so the gap is visible in one place.
 */
export const SWITCHES_WITHOUT_A_WRITER = Object.freeze([
  'posCashTillEnabled',
  'nativeGhsSettlementEnabled',
  'nativeGhsWithdrawalEnabled',
  'fiatLiquidityAuthorityEnabled',
  'modelBSettlementEnabled',
]);

/**
 * What this portal calls the fee an empty cedi fee follows: the server's own
 * escrow fee, which is the USDC one.
 */
export const standardFeeName = () => (usdcOn() ? 'the USDC escrow fee' : 'the standard escrow fee');

/** @param {unknown} v */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {number | null} */
const finite = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * @typedef {{
 *   switches: Record<string, boolean | null>,
 *   escrowFeePct: number | null,
 *   escrowFeePctGhs: number | null,
 *   ghsFeeReported: boolean,
 * }} MoneySwitchState
 */

/**
 * Read the switches from GET /api/admin/settings → { success, settings: {…} }.
 * A switch the server did not send is null ("not reported"), never false:
 * an older server says nothing about it, and the page must not claim it is off.
 * @param {unknown} body
 * @returns {MoneySwitchState | null}
 */
export function readMoneySwitches(body) {
  if (!isObj(body)) return null;
  const s = /** @type {any} */ (body).settings;
  if (!isObj(s)) return null;
  /** @type {Record<string, boolean | null>} */
  const switches = {};
  for (const sw of MONEY_SWITCHES) {
    switches[sw.key] = typeof s[sw.key] === 'boolean' ? s[sw.key] : null;
  }
  return {
    switches,
    escrowFeePct: finite(s.smartEscrowFeePct),
    escrowFeePctGhs: finite(s.smartEscrowFeePctGhs),
    // null is a real answer ("follows the USDC fee"); absent means an older server.
    ghsFeeReported: Object.prototype.hasOwnProperty.call(s, 'smartEscrowFeePctGhs'),
  };
}

/**
 * The PUT body that turns one switch on or off. A real boolean only: the
 * server refuses "true" or 1.
 * @param {string} key @param {boolean} on
 */
export function switchBody(key, on) {
  if (!MONEY_SWITCHES.some((s) => s.key === key)) throw new Error(`${key} is not a money switch.`);
  if (typeof on !== 'boolean') throw new Error('A switch is on or off.');
  return { [key]: on };
}

/** A fraction as a percent for people, at most four decimals: 0.015 → 1.5%. @param {number | null} f */
export function pctText(f) {
  if (f == null) return '—';
  return `${Number((f * 100).toFixed(4))}%`;
}

/**
 * The cedi escrow fee field, typed as a percent. Empty means "follow the USDC
 * escrow fee" and is sent as null. The server keeps four decimals of the
 * fraction (Decimal(6,4)), so at most two decimals of a percent.
 * @param {string} text
 * @returns {{ ok: true, value: number | null } | { ok: false, error: string }}
 */
export function parseGhsFee(text) {
  const t = String(text ?? '').trim();
  if (t === '') return { ok: true, value: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return { ok: false, error: 'A percent from 0 to 100, at most two decimals, like 1.5.' };
  const pct = Number(t);
  if (pct > 100) return { ok: false, error: 'At most 100%.' };
  // Exact in hundredths of a percent, so 1.15 is sent as 0.0115, not 0.011499….
  const hundredths = Math.round(pct * 100);
  return { ok: true, value: hundredths / 10000 };
}

/** The field's starting text for a stored fraction. @param {number | null} f */
export function ghsFeeText(f) {
  return f == null ? '' : String(Number((f * 100).toFixed(2)));
}

/** Whether two stored fee values are the same (null = follows the USDC fee). @param {number | null} a @param {number | null} b */
export function sameFee(a, b) {
  if (a == null || b == null) return a == null && b == null;
  return Math.abs(a - b) < 1e-9;
}

/**
 * What the cedi escrow fee is in force, for people.
 * @param {MoneySwitchState} st
 */
export function ghsFeeInForce(st) {
  if (!st.ghsFeeReported) return 'Not reported by this server';
  if (st.escrowFeePctGhs == null) return `Same as ${standardFeeName()} (${pctText(st.escrowFeePct)})`;
  return pctText(st.escrowFeePctGhs);
}
