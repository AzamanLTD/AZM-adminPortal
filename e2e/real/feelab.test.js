// e2e/real/feelab.test.js
// =============================================================================
// The Fee Lab chain against the real backend, through the page (src/pages/
// FeeLab.jsx) and, to check what the page cannot show, the server's routes:
//   1. the permission: an admin without fees.manage is refused by name and is
//      offered no publish;
//   2. the second factor: a wrong code publishes nothing, the right code
//      publishes, the password path works for an admin without an
//      authenticator, and the same code is not accepted twice;
//   3. two admins publishing conflicting changes to one charge point;
//   4. the audit history (who, what, from, to, when);
//   5. bounds (the server's message) and effective dates;
//   6. a publish the server commits but whose answer never reaches the portal.
// The live values it changes are put back at the end.
// Skipped unless REAL_API_URL is set (see lib/env.js).
// =============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enabled } from './lib/env.js';
import { provisionAdmins } from './lib/backend.js';
import { adminTab, startStack } from './lib/portal.js';
import { feeLabPage, pct } from './lib/feeLabPage.js';
import { stepAt, wrongCode } from './lib/totp.js';

const KEY = 'fee.invoice.pct';
const POINT = 'Invoice and dine-in tab fee';
const PUBLISH = /^\/api\/admin\/fee-lab\/publish$/;

describe.skipIf(!enabled)('Fee Lab chain against the real backend', () => {
  /** @type {any} */ let stack;
  /** @type {Record<string, any>} */ let admins;
  /** @type {Record<string, any>} */ const tabs = {};
  /** @type {number} */ let original;
  /** @type {string} */ let codeUsedOnPage = '';

  /** The live value of a parameter, from the server. @param {string} key */
  const live = async (key = KEY) => {
    const d = (await admins.super.get('/api/admin/fee-lab?period=30d')).data;
    return d.catalog.flatMap((/** @type {any} */ p) => p.params).find((/** @type {any} */ x) => x.key === key).live;
  };
  const history = async () => (await admins.super.get('/api/admin/fee-lab/history?limit=100')).data;
  const auditRows = async () => {
    const r = await admins.super.get('/api/admin/audit-log/general?page=1&limit=100');
    return (r.auditLog || r.logs || []).filter((/** @type {any} */ x) => x.targetType === 'FEE_LAB' || x.action === 'PUBLISH_FEES');
  };
  /** Publish through the API, as an admin. */
  const publishApi = (/** @type {any} */ who, /** @type {object} */ body) => who.call('POST', '/api/admin/fee-lab/publish', body);
  /** A value within bounds that differs from `from`. @param {number} from */
  const another = (from, step = 5) => (from + step <= 1000 ? from + step : from - step);

  /** Open the Fee Lab as one admin. @param {string} who */
  async function lab(who) {
    await tabs[who].open('/fee-lab');
    await tabs[who].see('[data-testid="pane-/fee-lab"]', 'Publish to the live app');
    const page = feeLabPage(tabs[who]);
    /** @type {any} */ (tabs[who]).relayUrl = stack.relay.url;
    return page;
  }

  beforeAll(async () => {
    admins = await provisionAdmins();
    stack = await startStack();
    for (const who of ['financeTotp', 'financePwd', 'support', 'readonly']) {
      tabs[who] = await adminTab(stack);
      /** @type {any} */ (tabs[who]).relayUrl = stack.relay.url;
      const { refreshToken } = await admins[who].generalLogin();
      await tabs[who].signInWithRefreshToken(refreshToken);
    }
    original = Number(await live());
  });

  afterAll(async () => {
    // Put the value back (the super admin has no authenticator: password).
    try {
      const now = Number(await live());
      if (now !== original) {
        await publishApi(admins.super, { changes: [{ key: KEY, from: now, to: original }], reason: 'Real-backend suite: restore', password: admins.super.password });
      }
    } finally {
      for (const t of Object.values(tabs)) await t.close();
      await stack?.close();
    }
  });

  // ── 1. permission ──────────────────────────────────────────────────────────
  for (const who of ['support', 'readonly']) {
    it(`1. ${who}: without fees.manage the page names the refusal and offers no publish`, async () => {
      const t = tabs[who];
      const seen = await t.open('/fee-lab');
      const facts = await t.facts('/fee-lab');
      const overview = seen.find((/** @type {any} */ r) => new URL(r.url).pathname === '/api/admin/fee-lab');
      expect(overview?.status).toBe(403);
      expect(facts.text).toContain('The server refused: the Fee Lab needs the fees.manage permission.');
      expect(facts.text).toContain('Admin permission required: fees.manage');
      expect(await t.canPress('[data-testid="pane-/fee-lab"]', 'Publish ')).toBeNull();
      expect(facts.stats.every((/** @type {any} */ s) => s.state === 'refused'), JSON.stringify(facts.stats)).toBe(true);
      expect(seen.some((/** @type {any} */ r) => new URL(r.url).pathname === '/api/admin/fee-lab/publish')).toBe(false);

      const before = await live();
      const r = await publishApi(admins[who], { changes: [{ key: KEY, from: before, to: another(before) }], reason: 'Not allowed to do this', password: admins[who].password });
      expect(r.status).toBe(403);
      expect(r.body.requiredPermissions).toEqual(['fees.manage']);
      expect(await live()).toBe(before);
    });
  }

  // ── 2. second factor ───────────────────────────────────────────────────────
  it('2a. a wrong authenticator code is refused and publishes nothing', async () => {
    const before = await live();
    const historyBefore = (await history()).length;
    const p = await lab('financeTotp');
    await p.setPercent(POINT, pct(another(before)));
    await p.reason('Raise the invoice fee (wrong code)');
    await p.factor('totp', wrongCode(admins.financeTotp.totpSecret));
    await p.publish();
    const problem = await p.problem();
    expect(problem).toContain('Not accepted');
    expect(problem).toContain('Nothing was published');
    expect(await live()).toBe(before);
    expect((await history()).length).toBe(historyBefore);
  });

  it('2b. the right code publishes, and the page says so and shows the new state', async () => {
    const before = await live();
    const to = another(before);
    const p = await lab('financeTotp');
    await p.setPercent(POINT, pct(to));
    await p.reason('Raise the invoice fee (right code)');
    codeUsedOnPage = await admins.financeTotp.code();
    await p.factor('totp', codeUsedOnPage);
    await p.publish();
    expect(await p.problem()).toBeNull();
    expect((await p.toasts()).join(' ')).toContain('Published 1 change');
    expect(await live()).toBe(to);
    // The page reloaded the live values and its history.
    await p.waitLive(POINT, pct(to));
    const h = await history();
    expect(h[0].adminName).toBe(admins.financeTotp.username);
    expect(h[0].items).toEqual([expect.objectContaining({ key: KEY, old: before, new: to })]);
    expect(Date.now() - Date.parse(h[0].at)).toBeLessThan(120_000);
    const shown = await p.history();
    expect(shown).toContain(admins.financeTotp.username);
    expect(shown).toContain('Raise the invoice fee (right code)');
    expect(shown).toContain(`${pct(before)}% → ${pct(to)}%`);
  });

  it('2c. the same code is not accepted twice', async () => {
    const before = await live();
    const historyBefore = (await history()).length;
    // Through the page: the code used in 2b, typed again.
    const p = await lab('financeTotp');
    await p.setPercent(POINT, pct(another(before)));
    await p.reason('Same code again');
    await p.factor('totp', codeUsedOnPage);
    await p.publish();
    const problem = await p.problem();
    expect(problem).toContain('Code already used');
    expect(problem).toMatch(/nothing was published/i);
    // And straight at the server.
    const r = await publishApi(admins.financeTotp, { changes: [{ key: KEY, from: before, to: another(before) }], reason: 'Same code, API', totpToken: codeUsedOnPage });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('TOTP_REPLAYED');
    expect(await live()).toBe(before);
    expect((await history()).length).toBe(historyBefore);
  });

  it('2d. an admin without an authenticator confirms with the password; a wrong one is refused', async () => {
    const before = await live();
    const to = another(before, -5);
    const p = await lab('financePwd');
    await p.setPercent(POINT, pct(to));
    await p.reason('Lower the invoice fee (password)');
    await p.factor('password', 'not-the-password-1!');
    await p.publish();
    expect(await p.problem()).toContain('Not accepted');
    expect(await live()).toBe(before);

    await p.factor('password', admins.financePwd.password);
    await p.publish();
    expect(await p.problem()).toBeNull();
    expect(await live()).toBe(to);
    expect((await history())[0].adminName).toBe(admins.financePwd.username);
  });

  // ── 3. two admins at once ──────────────────────────────────────────────────
  it('3a. the second of two conflicting publishes is refused, and its page shows the fresh state', async () => {
    const x = await live();
    const y = another(x, 10);
    const z = another(x, -10);
    const historyBefore = (await history()).length;
    const a = await lab('financeTotp');
    const b = await lab('financePwd');
    // Both loaded X. A publishes X → Y.
    await a.setPercent(POINT, pct(y));
    await a.reason('A: raise to Y');
    await a.factor('totp', await admins.financeTotp.code());
    await a.publish();
    expect(await a.problem()).toBeNull();
    // B, still showing X, publishes X → Z.
    await b.setPercent(POINT, pct(z));
    await b.reason('B: lower to Z');
    await b.factor('password', admins.financePwd.password);
    await b.publish();
    const problem = await b.problem();
    expect(problem).toContain('Someone changed these fees');
    // B's page reloaded and shows A's value as the live one.
    await b.waitLive(POINT, pct(y));
    expect(await live()).toBe(y);
    const h = await history();
    expect(h.length).toBe(historyBefore + 1);
    expect(h[0].items[0]).toEqual(expect.objectContaining({ old: x, new: y }));
  });

  it('3b. two publishes sent at the same moment: one applies, the other is refused, nothing doubles', async () => {
    const x = await live();
    const historyBefore = (await history()).length;
    const [r1, r2] = await Promise.all([
      publishApi(admins.financePwd, { changes: [{ key: KEY, from: x, to: another(x, 15) }], reason: 'Race: first', password: admins.financePwd.password }),
      publishApi(admins.super, { changes: [{ key: KEY, from: x, to: another(x, -15) }], reason: 'Race: second', password: admins.super.password }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.code).toBe('FEE_CHANGED_MEANWHILE');
    const winner = r1.status === 200 ? r1 : r2;
    expect(await live()).toBe(winner.body.data.published[0].to);
    expect((await history()).length).toBe(historyBefore + 1);
  });

  // ── 4. audit history ───────────────────────────────────────────────────────
  it('4. every publish is in the history and the audit log with who, what, from, to and when', async () => {
    const h = await history();
    const audit = await auditRows();
    const ours = h.filter((/** @type {any} */ e) => e.items.some((/** @type {any} */ i) => i.key === KEY));
    expect(ours.length).toBeGreaterThanOrEqual(4);
    for (const e of ours) {
      expect(e.adminName, 'who').toBeTruthy();
      expect(e.reason, 'why').toBeTruthy();
      expect(Number.isNaN(Date.parse(e.at)), 'when').toBe(false);
      for (const i of e.items) {
        expect(i.key).toBeTruthy();
        expect(i.old).not.toBeUndefined();
        expect(i.new).not.toBeUndefined();
      }
      const row = audit.find((/** @type {any} */ x) => x.targetId === e.id);
      expect(row, `audit row for publish ${e.id}`).toBeTruthy();
      expect(row.action).toBe('PUBLISH_FEES');
      expect(row.actorName).toBe(e.adminName);
    }
    // What the server records of refusals: nothing (a wrong code, a used code,
    // a stale publish and a permission refusal leave no audit row).
    const refusedReasons = ['Raise the invoice fee (wrong code)', 'Same code again', 'B: lower to Z', 'Not allowed to do this'];
    const recorded = audit.filter((/** @type {any} */ x) => refusedReasons.includes(x.metadata?.reason));
    expect(recorded).toEqual([]);
  });

  // ── 5. bounds and effective dates ──────────────────────────────────────────
  it('5a. a value outside its bounds: the page stops it with the server\'s bounds; the server refuses it with its message', async () => {
    const before = await live();
    const p = await lab('financeTotp');
    await p.setPercent(POINT, '10.01');
    expect(await p.field(POINT)).toMatch(/10(\.00)?%/);
    expect(await p.canPublish()).not.toBe(true);

    // Sent anyway (the relay changes the value on its way): the server's message.
    const code = await admins.financeTotp.code();
    await p.setPercent(POINT, pct(another(before)));
    await p.reason('Out of bounds on the wire');
    await p.factor('totp', code);
    stack.relay.rewriteNext('POST', PUBLISH, (body) => ({ ...body, changes: body.changes.map((/** @type {any} */ c) => ({ ...c, to: 1001 })) }));
    await p.publish();
    const problem = await p.problem();
    expect(problem).toContain('Not published');
    expect(problem).toMatch(/the new value is not allowed/);
    expect(await live()).toBe(before);

    // The bounds are checked before the second factor: that code is still good.
    const r = await publishApi(admins.financeTotp, { changes: [{ key: KEY, from: before, to: another(before) }], reason: 'Code survived the bounds refusal', totpToken: code });
    expect(r.status).toBe(200);
    admins.financeTotp.spend(stepAt());
  });

  it('5b. effective dates: a Fee Lab publish takes effect at once; the server has no schedule for it', async () => {
    const before = await live();
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const r = await publishApi(admins.financePwd, { changes: [{ key: KEY, from: before, to: another(before) }], reason: 'Asked to start in an hour', effectiveFrom: later, effectiveAt: later, password: admins.financePwd.password });
    expect(r.status).toBe(200);
    // Ignored: in force now.
    expect(await live()).toBe(another(before));
    const p = await lab('financePwd');
    expect(await p.text()).not.toMatch(/scheduled|takes effect on|effective from/i);
  });

  // ── 6. the answer lost after the server committed ──────────────────────────
  it('6a. a publish whose answer is lost (and the browser resend too): the page reads the live values and says it published once', async () => {
    const before = await live();
    const to = another(before, 20);
    const historyBefore = (await history()).length;
    const p = await lab('financeTotp');
    await p.setPercent(POINT, pct(to));
    await p.reason('Answer lost on the way back');
    await p.factor('totp', await admins.financeTotp.code());
    const lost = stack.relay.dropAnswers('POST', PUBLISH);
    try {
      await p.publish();
    } finally {
      lost.stop();
    }
    expect(lost.entries[0]?.status, 'the server committed the publish').toBe(200);
    // Chrome resends a request whose reused connection closed without an
    // answer, code and all; the server refuses the repeat as a used code.
    for (const resend of lost.entries.slice(1)) expect(resend.status).toBe(409);

    const problem = await p.problem();
    expect(problem).toContain('Published');
    expect(problem).toContain('it was not published twice');
    expect(problem).not.toMatch(/Nothing was published|refused\./i);
    expect(problem).not.toMatch(/^Not published/);
    await p.waitLive(POINT, pct(to));
    expect(await live()).toBe(to);
    expect((await history()).length).toBe(historyBefore + 1);
    expect(await p.canPublish()).not.toBe(true);
  });

  it('6b. when the live values cannot be read either: "not confirmed", never a failure; the refresh shows the publish; a retry does not publish twice', async () => {
    const before = await live();
    const to = another(before, 25);
    const historyBefore = (await history()).length;
    const stale = await lab('financePwd'); // a colleague's page, loaded before the publish
    const p = await lab('financeTotp');
    await p.setPercent(POINT, pct(to));
    await p.reason('Answer and reread both lost');
    await p.factor('totp', await admins.financeTotp.code());
    const lost = stack.relay.dropAnswers('POST', PUBLISH);
    const reads = stack.relay.dropAnswers('GET', /^\/api\/admin\/fee-lab$/);
    let problem;
    try {
      await p.publish();
      problem = await p.problem();
    } finally {
      lost.stop();
      reads.stop();
    }
    expect(lost.entries[0]?.status, 'the server committed the publish').toBe(200);
    expect(problem).toMatch(/not confirmed|may have/i);
    expect(problem).not.toMatch(/Nothing was published\.|Not published|refused\./i);
    expect(await live()).toBe(to);
    expect((await history()).length).toBe(historyBefore + 1);

    // Refreshed, the page shows what the server has.
    const again = await lab('financeTotp');
    await again.waitLive(POINT, pct(to));
    expect(await again.history()).toContain('Answer and reread both lost');

    // A retry of the same change from a page that still shows the old value.
    await stale.setPercent(POINT, pct(to));
    await stale.reason('Answer and reread both lost');
    await stale.factor('password', admins.financePwd.password);
    await stale.publish();
    expect(await stale.problem()).toContain('Already live');
    // And straight at the server, with a new code.
    const r = await publishApi(admins.financeTotp, { changes: [{ key: KEY, from: before, to }], reason: 'Answer and reread both lost', totpToken: await admins.financeTotp.code() });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FEE_CHANGED_MEANWHILE');
    expect((await history()).length).toBe(historyBefore + 1);
  });
});
