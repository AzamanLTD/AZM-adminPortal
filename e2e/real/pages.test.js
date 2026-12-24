// e2e/real/pages.test.js
// =============================================================================
// Every page in the menu against the real backend, as the super admin; and the
// pages whose content depends on the admin's role, as a finance, compliance,
// support and read-only admin. For each page:
//   - every request it makes is answered: no 404, no 5xx, no network failure,
//     and a 403 only where the role lacks the route's permission;
//   - it does not crash, and with the right it shows the server's own figures
//     (computed here from the server's answers, not from the portal's code);
//   - without the right it says so by name, and draws no figure in its place
//     (no 0, no $0.00, no "None").
// Also: the menu's queue badges, and signing in through the login page.
// Skipped unless REAL_API_URL is set (see lib/env.js).
// =============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOMAINS } from '../../src/lib/nav.js';
import { enabled } from './lib/env.js';
import { provisionAdmins } from './lib/backend.js';
import { adminTab, startStack } from './lib/portal.js';
import { holds, rightFor } from './lib/rights.js';

const MENU = DOMAINS.flatMap((d) => d.groups.flatMap((g) => g.items.map((i) => ({ to: i.to, label: i.label, area: d.label }))));

/** GH₵ 1,807.50 / $250.00, as an operator reads them. @param {unknown} v @param {string} currency */
function money(v, currency) {
  const n = Number(v);
  const a = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === 'GHS' ? `GH₵ ${a}` : `$${a}`;
}

const REFUSAL = /refus|permission|not available to this account|not shown to you|needs the|not allowed|Admin permission required/i;

/**
 * What each role-sensitive page must show, by the permission its parts need.
 * `figures` are computed from the super admin's reading of the server.
 * @typedef {{ right: string, figures: string[] }} Part
 */

describe.skipIf(!enabled)('pages against the real backend', () => {
  /** @type {any} */ let stack;
  /** @type {Record<string, any>} */ let admins;
  /** @type {Record<string, Part[]>} */ let parts = {};
  /** @type {Record<string, string[]>} */ const perms = {};

  beforeAll(async () => {
    admins = await provisionAdmins();
    for (const [key, a] of Object.entries(admins)) perms[key] = (await a.get('/api/admin/me/permissions')).permissions;
    const su = admins.super;
    const disputes = (await su.get('/api/admin/disputes?page=1&limit=100')).disputes;
    const escrows = (await su.get('/api/admin/escrow-disputes?page=1&limit=25')).disputes;
    const kyb = (await su.get('/api/admin/business-kyb?status=PENDING&limit=50')).businesses;
    const users = (await su.get('/api/admin/users?page=1&search=')).data.users;
    const kyc = (await su.get('/api/admin/kyc/pending')).applications || [];
    const wd = (await su.get('/api/admin/withdrawals/pending')).data.pending;
    const fee = (await su.get('/api/admin/fee-lab?period=30d')).data;
    const ms = (await su.get('/api/admin/money-settings')).data.settings;
    const stats = (await su.get('/api/admin/stats')).stats;
    expect(disputes.length, 'seed: trade disputes (e2e/real/seed-db.cjs)').toBeGreaterThan(0);
    expect(escrows.length, 'seed: escrow disputes').toBeGreaterThan(0);
    expect(kyb.length, 'seed: a business awaiting KYB').toBeGreaterThan(0);
    expect(wd.some((w) => w.settlementCurrency === 'GHS_NATIVE') && wd.some((w) => w.settlementCurrency !== 'GHS_NATIVE'), 'seed: a USDC and a native GHS withdrawal').toBe(true);

    const escrowFee = fee.catalog.flatMap((p) => p.params).find((x) => x.key === 'fee.escrow.pct');
    const ttl = ms.find((s) => s.key === 'quoteTtl.payment_topup');
    const disputeAmounts = disputes.map((d) => money(d.amountFiat, d.currency));
    parts = {
      '/': [
        { right: 'reports.view', figures: [String(stats.totalUsers)], tiles: [] },
        { right: 'disputes.view', figures: disputeAmounts.slice(0, 2), tiles: [] },
      ],
      '/war-room': [
        { right: 'disputes.view', figures: disputeAmounts.concat([`#${disputes[0].id}`]), tiles: ['In dispute', 'Began over', 'Crypto in these disputes'] },
        { right: 'trades.view', figures: disputeAmounts, tiles: ['Trades not finished'] },
      ],
      '/escrow-disputes': [
        { right: 'disputes.view', figures: escrows.map((e) => money(e.escrow.amountUsdc, 'USDC')), tiles: ['Waiting', 'Assigned', 'Under review', 'Resolved'] },
      ],
      '/business-kyb': [
        // The tiles count GET /api/admin/businesses, which the server lets every admin read.
        { right: 'users.view', figures: kyb.map((b) => b.businessName).concat(kyb.map((b) => b.bizId)), tiles: [] },
      ],
      '/users': [
        { right: 'users.view', figures: users.slice(0, 3).map((u) => `@${u.username}`).concat([`KYC waiting (${kyc.length})`]), tiles: ['People', 'KYC waiting'] },
        { right: 'trades.view', figures: [], tiles: ['Trade accounts waiting'] },
      ],
      '/withdrawals': [
        { right: 'withdrawals.review', figures: wd.map((w) => (w.settlementCurrency === 'GHS_NATIVE' ? money(w.amountGhs, 'GHS') : money(w.amount, 'USDC'))), tiles: ['Waiting', 'In USDC', 'In cedis', 'Needs care'] },
      ],
      '/pools': [
        { right: 'reports.view', figures: [], tiles: [] },
        { right: 'withdrawals.review', figures: [], tiles: [] },
      ],
      '/fee-lab': [
        { right: 'fees.manage', figures: [`Live: ${Number(escrowFee.live) / 100}%`, 'Escrow and booking fee'], tiles: ['Booked', "Today's settings", 'This scenario', 'Change'] },
      ],
      '/money-settings': [
        { right: 'money.settings.view', figures: [`${ttl.value} seconds`], tiles: ['Settings', 'Set by an admin'] },
      ],
    };
  });
  afterAll(async () => { await stack?.close(); });

  /**
   * Open a page as one admin and check it.
   * @param {any} t the admin's tab @param {string} who @param {string} to
   */
  async function checkPage(t, who, to) {
    const seen = await t.open(to);
    const facts = await t.facts(to);
    const mine = perms[who];
    const where = `${to} as ${who}`;

    expect(facts, `${where}: the sheet`).not.toBeNull();
    expect(facts.crashed, `${where}: crashed: ${facts.text.slice(0, 300)}`).toBe(false);
    expect(t.tab.errors, `${where}: exceptions in the page`).toEqual([]);

    // Every request answered, and refused only where the role lacks the right.
    for (const r of seen) {
      const label = `${where}: ${r.method} ${new URL(r.url).pathname}${new URL(r.url).search}`;
      expect(r.failed, `${label} failed in the browser`).toBeNull();
      expect(r.status, `${label} unanswered`).not.toBeNull();
      expect(r.status, `${label} answered ${r.status}`).not.toBe(404);
      expect(r.status, `${label} answered ${r.status}`).toBeLessThan(500);
      expect(r.status, `${label} rate-limited`).not.toBe(429);
      if (r.status === 403) {
        const right = rightFor(r.url);
        expect(right == null || !holds(mine, right), `${label}: refused although the role holds ${right}`).toBe(true);
      } else if (r.status >= 200 && r.status < 300) {
        const right = rightFor(r.url);
        expect(holds(mine, right), `${label}: the server answered a role without ${right}`).toBe(true);
      }
    }

    const pageParts = parts[to] || [];
    const allowed = pageParts.filter((p) => holds(mine, p.right));
    const refused = pageParts.filter((p) => !holds(mine, p.right));
    for (const p of allowed) {
      for (const fig of p.figures) expect(facts.text, `${where}: the server's "${fig}" (${p.right})`).toContain(fig);
    }
    // No request failed, so no tile may say it failed: a refused figure is
    // named as refused, and a tile whose answer the page could not read is a
    // reader that does not match the server.
    expect(facts.stats.filter((s) => s.state === 'failed').map((s) => s.label), `${where}: tiles drawn as failed`).toEqual([]);
    // Notices of a failure to load, as opposed to warnings drawn from the data.
    const loadFailures = facts.failures.filter((f) => /could not|unavailable|failed|went wrong|try again/i.test(f));
    if (refused.length === 0) {
      expect(loadFailures, `${where}: failure notices`).toEqual([]);
    } else {
      expect(facts.text, `${where}: names the refusal (${refused.map((p) => p.right).join(', ')})`).toMatch(REFUSAL);
      for (const f of loadFailures) expect(f, `${where}: a failure notice that is not a refusal`).toMatch(REFUSAL);
      // A refused figure is never drawn as a number.
      const lower = (/** @type {string} */ x) => x.toLowerCase();
      const refusedTiles = refused.flatMap((p) => p.tiles).map(lower);
      const drawn = facts.stats.filter((s) => s.state === 'ready' && refusedTiles.some((l) => lower(s.label).startsWith(l)));
      expect(drawn.map((s) => `${s.label}=${s.value}`), `${where}: a refused figure drawn`).toEqual([]);
      if (allowed.length === 0) {
        const own = new Set(pageParts.flatMap((p) => p.figures).filter((f) => !/^[A-Z][a-z]/.test(f)));
        for (const fig of own) expect(facts.text, `${where}: "${fig}" shown without the right`).not.toContain(fig);
      }
    }
    return { seen, facts };
  }

  describe('as the super admin', () => {
    /** @type {any} */ let t;
    beforeAll(async () => {
      stack = await startStack();
      t = await adminTab(stack);
      const r = await t.signInWithForm(admins.super.email, admins.super.password);
      expect(r, 'the super admin signs in through the login page').toEqual({ signedIn: true, message: '' });
    });
    afterAll(async () => { await t?.close(); });

    for (const item of MENU) {
      it(`${item.label} (${item.to})`, async () => {
        const { facts } = await checkPage(t, 'super', item.to);
        // A super admin is refused nothing.
        expect(facts.failures.filter((f) => REFUSAL.test(f) || /could not|unavailable|failed|went wrong/i.test(f)), `${item.to}: refusal or failure notices`).toEqual([]);
      });
    }

    it('the menu badges are the server\'s queue counts', async () => {
      await t.open('/');
      const su = admins.super;
      // Keyed by each page's name in the bars (src/lib/nav.js).
      const want = {
        'War room': (await su.get('/api/admin/disputes?page=1&limit=1')).pagination.total,
        'Business verification': (await su.get('/api/admin/business-kyb?status=PENDING&limit=50')).businesses.length,
        'Users and KYC': (await su.get('/api/admin/kyc/pending?page=1&limit=1')).pagination.total,
        Withdrawals: (await su.get('/api/admin/withdrawals/pending?page=1&limit=1')).data.pagination.total,
        'Escrow disputes': (await su.get('/api/admin/escrow-disputes?page=1&limit=100')).disputes.filter((d) => ['PENDING', 'ASSIGNED', 'UNDER_REVIEW'].includes(d.status)).length,
      };
      const got = { ...(await t.badges('Operations')), ...(await t.badges('Compliance')), ...(await t.badges('Money')) };
      for (const [label, n] of Object.entries(want)) expect(got[label], `badge of ${label}`).toBe(n > 0 ? String(n) : null);
    });
  });

  for (const who of ['financeTotp', 'compliance', 'support', 'readonly']) {
    describe(`as the ${who} admin`, () => {
      /** @type {any} */ let t;
      beforeAll(async () => {
        if (!stack) stack = await startStack();
        t = await adminTab(stack);
        // The portal's own login refuses every admin but the seeded one (a
        // server fault, asserted below); the session is started from a refresh
        // token the general login route issues, and restored by the portal
        // through POST /api/auth/admin-session as on any reload.
        const { refreshToken } = await admins[who].generalLogin();
        await t.signInWithRefreshToken(refreshToken);
      });
      afterAll(async () => { await t?.close(); });

      it('signs in through the portal\'s login page', async () => {
        const probe = await adminTab(stack);
        try {
          const r = await probe.signInWithForm(admins[who].email, admins[who].password, () => admins[who].code());
          expect(r, `the login page says: "${r.message}"`).toEqual({ signedIn: true, message: '' });
        } finally {
          await probe.close();
        }
      });

      for (const to of ['/war-room', '/escrow-disputes', '/business-kyb', '/users', '/withdrawals', '/pools', '/fee-lab', '/money-settings']) {
        it(to, async () => { await checkPage(t, who, to); });
      }

      it('the menu shows no badge for a queue it is refused', async () => {
        await t.open('/');
        const got = { ...(await t.badges('Operations')), ...(await t.badges('Compliance')), ...(await t.badges('Money')) };
        const refusedBadges = [
          ['War room', 'disputes.view'], ['Escrow disputes', 'disputes.view'], ['Business verification', 'users.view'],
          ['Users and KYC', 'users.view'], ['Withdrawals', 'withdrawals.review'],
        ].filter(([, right]) => !holds(perms[who], right));
        for (const [label] of refusedBadges) expect(got[label], `badge of ${label}`).toBeNull();
      });
    });
  }
});
