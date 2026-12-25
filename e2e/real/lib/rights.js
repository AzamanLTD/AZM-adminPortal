// e2e/real/lib/rights.js
// The permission each backend route a portal page reads is guarded by
// (routes/adminRoutes.js and friends: requireEffectivePermission), so a test
// can tell a refusal the role earned from one it did not. Test infrastructure only.

/** @type {Array<[RegExp, string]>} first match wins; paths without the query */
const ROUTES = [
  [/^\/api\/admin\/stats$/, 'reports.view'],
  [/^\/api\/admin\/system-health(\/(traces|operations))?$/, 'reports.view'],
  [/^\/api\/admin\/profit-breakdown$/, 'fees.manage'],
  [/^\/api\/admin\/trades\/live$/, 'trades.view'],
  [/^\/api\/admin\/disputes(\/resolutions)?$/, 'disputes.view'],
  [/^\/api\/admin\/escrow-disputes$/, 'disputes.view'],
  [/^\/api\/admin\/users$/, 'users.view'],
  [/^\/api\/admin\/users\/\d+\/detail$/, 'users.view'],
  [/^\/api\/admin\/kyc\/pending$/, 'users.view'],
  [/^\/api\/admin\/business-kyb$/, 'users.view'],
  [/^\/api\/admin\/withdrawals\/pending$/, 'withdrawals.review'],
  [/^\/api\/admin\/payouts\/(needs-review|settings)$/, 'withdrawals.review'],
  [/^\/api\/admin\/fee-lab(\/history)?$/, 'fees.manage'],
  [/^\/api\/admin\/fee-profiles$/, 'fees.manage'],
  [/^\/api\/admin\/money-settings(\/[^/]+\/history)?$/, 'money.settings.view'],
  [/^\/api\/admin\/settings$/, 'platform.settings'],
  [/^\/api\/admin\/version-gate$/, 'platform.settings'],
  [/^\/api\/admin\/audit-log(\/general)?$/, 'audit.view'],
  [/^\/api\/admin\/trade-accounts\/pending$/, 'trades.view'],
  [/^\/api\/admin\/reconciliation\//, 'reconciliation.view'],
  [/^\/api\/admin\/outside-payments\/(totals|rows)$/, 'reports.view'],
  [/^\/api\/admin\/outside-refunds$/, 'disputes.view'],
];

/** The permission a route needs, or null when the suite does not know one. @param {string} url */
export function rightFor(url) {
  const p = new URL(url).pathname;
  const hit = ROUTES.find(([re]) => re.test(p));
  return hit ? hit[1] : null;
}

/** @param {string[]} perms @param {string|null} right */
export const holds = (perms, right) => right == null || perms.includes('*') || perms.includes(right);
