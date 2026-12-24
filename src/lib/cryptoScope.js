// src/lib/cryptoScope.js
// =============================================================================
// The one switch for USDC and crypto in the admin portal. Azaman launches in
// cedis only, so it is off: no page, filter, setting or help text speaks of
// USDC, a network or a wallet provider. Nothing behind it was removed.
//
// To bring it back, build with VITE_ADMIN_USDC=on. Nothing else turns it on:
// it is read from the build, not from a browser.
//
// Two rules hold while it is off:
//   A figure the server sends only in USDC is never relabelled as cedis. It is
//   left out, or said to be "Not in cedis" on a row that has to be shown.
//   Money an admin must decide on never vanishes. A payout, a dispute or an
//   escrow that is not in cedis stays in its queue, and the confirmation that
//   moves it still states the real amount and its real currency.
// =============================================================================

/** What stands in place of an amount that is held in something other than cedis. */
export const NOT_IN_CEDIS = 'Not in cedis';

/** @param {{ env?: Record<string, unknown> }} [opts] */
export function usdcOn({ env = import.meta.env } = {}) {
  return env?.VITE_ADMIN_USDC === 'on';
}

const CRYPTO = new Set(['USDC', 'USDT', 'BTC', 'ETH', 'BNB', 'SOL', 'TRX', 'MATIC', 'POL', 'AZM']);

/** Whether a currency code is a crypto one. @param {unknown} currency */
export const isCrypto = (currency) => CRYPTO.has(String(currency ?? '').trim().toUpperCase());

/** Whether an amount in this currency is kept off the page. @param {unknown} currency */
export const hidesCurrency = (currency) => !usdcOn() && isCrypto(currency);
