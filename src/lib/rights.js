// src/lib/rights.js
// =============================================================================
// What the portal knows of the signed-in admin's rights, in one place.
//
// The server says which permissions the admin holds (GET /api/admin/me/
// permissions, read by lib/AuthContext). Until that answer is in, or when it
// could not be read, the portal does not know, and says so:
//
//   user.rights === 'known'    user.permissions is the server's list ('*' = all)
//   user.rights === 'loading'  being read
//   user.rights === 'unknown'  the read failed (it is retried)
//
// A user object without `rights` (a harness, an older caller) counts as known
// only when it carries a non-empty permission list.
//
// What follows from not knowing:
//   - reading a page is the server's to refuse, so it is offered;
//   - an action that moves money or cannot be undone is NOT offered until the
//     rights are known (fail closed): MONEY_OR_FINAL below;
//   - any other action is offered, and the server's refusal is shown.
// =============================================================================

/**
 * Rights whose actions move money or cannot be undone from the portal.
 * While the admin's rights are not known, these are switched off.
 */
export const MONEY_OR_FINAL = Object.freeze(new Set([
  'withdrawals.approve',     // approve / refuse a payout, batch payouts, payout settings
  'disputes.resolve',        // trade rulings, force release / cancel, escrow rulings
  'fees.manage',             // fee lab publish, fee profiles, credits, treasury entries
  'money.settings.write',    // money settings
  'platform.settings',       // fee rates, payment methods, the fallback rate
  'susu.approve_payout',     // susu refunds and payouts
  'users.kyc_approve',       // identity and business verification
  'users.kyc_reject',
  'trades.account_approve',  // payment accounts used for trades
]));

/**
 * @param {any} user
 * @returns {{ state: 'known' | 'loading' | 'unknown', list: string[] | null }}
 */
export function rightsOf(user) {
  if (!user) return { state: 'unknown', list: null };
  const list = Array.isArray(user.permissions) && user.permissions.every((p) => typeof p === 'string') ? user.permissions : null;
  if (user.rights === 'known') return list ? { state: 'known', list } : { state: 'unknown', list: null };
  if (user.rights === 'loading') return { state: 'loading', list: null };
  if (user.rights === 'unknown') return { state: 'unknown', list: null };
  // No `rights` said: a non-empty list is taken as the server's.
  return list && list.length > 0 ? { state: 'known', list } : { state: 'unknown', list: null };
}

/**
 * Whether the admin holds a permission: true or false when known, null when
 * the portal cannot tell.
 * @param {any} user @param {string | string[]} permission  any one of them
 * @returns {boolean | null}
 */
export function holds(user, permission) {
  const { state, list } = rightsOf(user);
  if (state !== 'known' || !list) return null;
  const wanted = Array.isArray(permission) ? permission : [permission];
  return list.includes('*') || wanted.some((p) => list.includes(p));
}

/**
 * Whether to offer an action guarded by `permission`. A known list decides.
 * Unknown rights: an action that moves money or cannot be undone is not
 * offered; any other is, and the server decides.
 * @param {any} user @param {string} permission
 */
export function mayOffer(user, permission) {
  if (!user) return false;
  const h = holds(user, permission);
  if (h !== null) return h;
  return !MONEY_OR_FINAL.has(permission);
}

/**
 * Why an action is not offered, in words for the admin; null when it is.
 * @param {any} user @param {string} permission
 */
export function whyNot(user, permission) {
  if (mayOffer(user, permission)) return null;
  const { state } = rightsOf(user);
  if (state === 'loading') return `Your admin rights are still being read; this needs ${permission}.`;
  if (state !== 'known') return `Your admin rights could not be read, so actions that need ${permission} are off until they are.`;
  return `Your admin role does not hold ${permission}.`;
}

/**
 * The right each page of the menu needs to be read (the route behind it).
 * A page not listed here reads several routes, or none that is guarded.
 * @type {Record<string, string | string[]>}
 */
export const PAGE_READ_RIGHT = Object.freeze({
  '/war-room': 'disputes.view',
  '/escrow-disputes': 'disputes.view',
  '/business-kyb': 'users.view',
  '/users': 'users.view',
  '/account-deletions': 'users.view',
  '/reports': 'messages.view',
  '/profits': 'fees.manage',
  '/withdrawals': 'withdrawals.review',
  '/money-checks': 'reconciliation.view',
  '/paid-direct': 'reports.view',
  '/pools': 'reports.view',
  '/fee-lab': 'fees.manage',
  '/fee-engine': 'platform.settings',
  '/fee-profiles': 'fees.manage',
  '/money-settings': ['money.settings.view', 'money.settings.write'],
  '/smart-escrow': 'platform.settings',
  '/store-rewards': 'platform.settings',
  '/ride-timings': 'platform.settings',
  '/expiry-windows': 'platform.settings',
  '/audit-log': 'audit.view',
  '/launch': 'platform.settings',
  '/control-plane': 'staff.view',
  '/control-plane/executive': 'staff.view',
  '/control-plane/workforce': 'staff.view',
});

/**
 * Why a page in the menu cannot be opened by this admin, or null. Only a
 * known list switches a page off: while the rights are not known, the
 * server decides and its refusal is shown on the page.
 * @param {any} user @param {string} to
 */
export function pageRefusal(user, to) {
  const right = PAGE_READ_RIGHT[to];
  if (!right) return null;
  const h = holds(user, right);
  if (h !== false) return null;
  const words = Array.isArray(right) ? right.join(' or ') : right;
  return `Needs ${words}, which your admin role does not hold.`;
}
