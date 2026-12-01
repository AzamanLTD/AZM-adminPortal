// e2e/real/money-settings.test.js
// =============================================================================
// Money Settings against the real backend, through the page
// (src/pages/MoneySettings.jsx): PUT /api/admin/money-settings/:key needs
// money.settings.write and a second factor. The same chain as the Fee Lab,
// more briefly: rights, the second factor (code, password, a used code),
// bounds, a change scheduled for later, two admins at once, and an answer
// lost after the server stored the change. The value it changes is put back.
// Skipped unless REAL_API_URL is set (see lib/env.js).
// =============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enabled } from './lib/env.js';
import { provisionAdmins } from './lib/backend.js';
import { adminTab, paneSel, startStack } from './lib/portal.js';
import { wrongCode } from './lib/totp.js';

const KEY = 'quoteTtl.payment_topup';
const LABEL = 'Payment top-up quote TTL';
const PANE = paneSel('/money-settings');
const PUT = /^\/api\/admin\/money-settings\/quoteTtl\.payment_topup$/;

/** "YYYY-MM-DDTHH:MM" in local time, as a datetime-local input takes it. @param {Date} d */
const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

describe.skipIf(!enabled)('Money Settings against the real backend', () => {
  /** @type {any} */ let stack;
  /** @type {Record<string, any>} */ let admins;
  /** @type {Record<string, any>} */ const tabs = {};
  /** @type {number} */ let original;
  /** @type {string} */ let usedCode = '';

  const current = async () => (await admins.super.get('/api/admin/money-settings')).data.settings.find((/** @type {any} */ s) => s.key === KEY);
  const revisions = async () => (await admins.super.get(`/api/admin/money-settings/${KEY}/history`)).history;
  const put = (/** @type {any} */ who, /** @type {object} */ body) => who.call('PUT', `/api/admin/money-settings/${KEY}`, body);
  /** The revision a change made now replaces: the server requires it on every write (428 without it). */
  const head = async () => (await current()).headRevisionId ?? null;

  /** The page, with helpers to act on the setting's row and edit form. @param {string} who */
  async function page(who) {
    const t = tabs[who];
    await t.open('/money-settings');
    await t.see(PANE, LABEL);
    const row = () => t.tab.run((sel, label) => {
      const tr = [...document.querySelectorAll(`${sel} tr`)].find((r) => r.textContent.includes(label));
      return tr ? /** @type {HTMLElement} */ (tr).innerText.replace(/\s+/g, ' ') : null;
    }, PANE, LABEL);
    return {
      t,
      row,
      /** Is there a Change button on the row? */
      canChange: () => t.tab.run((sel, label) => {
        const tr = [...document.querySelectorAll(`${sel} tr`)].find((r) => r.textContent.includes(label));
        return !!tr && [...tr.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Change');
      }, PANE, LABEL),
      async edit() {
        await t.tab.run((sel, label) => {
          const tr = [...document.querySelectorAll(`${sel} tr`)].find((r) => r.textContent.includes(label));
          /** @type {HTMLElement} */ ([...tr.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Change')).click();
          return true;
        }, PANE, LABEL);
        await t.see(PANE, `Change ${LABEL}`);
      },
      async fill({ value, when = '', reason, factor }) {
        await t.fill(PANE, 'New value', String(value));
        await t.fill(PANE, 'Takes effect', when);
        await t.fill(PANE, 'Reason', reason);
        if (factor) {
          const want = factor.mode === 'totp' ? 'Authenticator code' : 'Your password';
          const has = await t.tab.run((sel, l) => [...document.querySelectorAll(`${sel} label`)].some((x) => x.textContent.startsWith(l)), PANE, want);
          if (!has) await t.press(PANE, factor.mode === 'totp' ? 'Use an authenticator code' : 'Use my password instead');
          await t.fill(PANE, want, factor.value);
        }
      },
      async save() {
        await t.press(PANE, 'Save change');
        await new Promise((r) => setTimeout(r, 300));
        await t.tab.until((sel) => ![...document.querySelectorAll(`${sel} button[aria-busy="true"]`)].length, [PANE], { what: 'the save to finish', timeout: 60_000 });
        await new Promise((r) => setTimeout(r, 600));
        await t.tab.settle(stack.relay.url, { quietMs: 800, timeout: 15_000 });
      },
      /** The error the form shows, or null. */
      error: () => t.tab.run((sel) => {
        const n = document.querySelector(`${sel} .i-failed--inline`);
        return n ? /** @type {HTMLElement} */ (n).innerText.trim() : null;
      }, PANE),
      /** The confirmation banner, or null. */
      saved: () => t.tab.run((sel) => {
        const n = [...document.querySelectorAll(`${sel} [role="status"]`)].find((x) => x.textContent.startsWith('Saved'));
        return n ? n.textContent.trim() : null;
      }, PANE),
      text: () => t.text('/money-settings'),
    };
  }

  beforeAll(async () => {
    admins = await provisionAdmins();
    stack = await startStack();
    for (const who of ['financeTotp', 'financePwd', 'support', 'readonly']) {
      tabs[who] = await adminTab(stack);
      const { refreshToken } = await admins[who].generalLogin();
      await tabs[who].signInWithRefreshToken(refreshToken);
    }
    original = Number((await current()).value);
  });

  afterAll(async () => {
    try {
      const now = await current();
      if (Number(now.value) !== original) {
        await put(admins.super, { value: original, note: 'Real-backend suite: restore', password: admins.super.password, expectedRevisionId: await head() });
      }
    } finally {
      for (const t of Object.values(tabs)) await t.close();
      await stack?.close();
    }
  });

  it('rights: no view right, no request and a named refusal; view without write, no Change', async () => {
    const support = tabs.support;
    const seen = await support.open('/money-settings');
    expect(await support.text('/money-settings')).toContain('Money settings are not available to this account.');
    expect(seen.some((/** @type {any} */ r) => new URL(r.url).pathname === '/api/admin/money-settings')).toBe(false);

    const ro = await page('readonly');
    expect(await ro.row()).toContain(`${(await current()).value} seconds`);
    expect(await ro.canChange()).toBe(false);
    expect(await ro.text()).toMatch(/YOUR ACCESS\s*Read only/i);
    // And the server agrees.
    const r = await put(admins.readonly, { value: original + 1, note: 'Read-only tries', password: admins.readonly.password, expectedRevisionId: await head() });
    expect(r.status).toBe(403);
  });

  it('second factor: a wrong code saves nothing; the right code saves; the same code twice is refused', async () => {
    const before = await revisions();
    const p = await page('financeTotp');
    await p.edit();
    await p.fill({ value: original + 5, reason: 'TTL up (wrong code)', factor: { mode: 'totp', value: wrongCode(admins.financeTotp.totpSecret) } });
    await p.save();
    expect(await p.error()).toMatch(/not accepted.*Nothing was saved/);
    expect((await revisions()).length).toBe(before.length);

    usedCode = await admins.financeTotp.code();
    await p.fill({ value: original + 5, reason: 'TTL up (right code)', factor: { mode: 'totp', value: usedCode } });
    await p.save();
    expect(await p.saved()).toContain('is in force now');
    expect(Number((await current()).value)).toBe(original + 5);
    expect(await p.row()).toContain(`${original + 5} seconds`);
    const h = await revisions();
    expect(h.length).toBe(before.length + 1);
    expect(h[0].updatedBy?.adminName).toBe(admins.financeTotp.username);
    expect(h[0].reason).toBe('TTL up (right code)');

    await p.edit();
    await p.fill({ value: original + 6, reason: 'Same code again', factor: { mode: 'totp', value: usedCode } });
    await p.save();
    expect(await p.error()).toMatch(/already used, so this request saved nothing/);
    expect((await revisions()).length).toBe(before.length + 1);
  });

  it('password path: an admin without an authenticator confirms with the password', async () => {
    const p = await page('financePwd');
    await p.edit();
    await p.fill({ value: original + 7, reason: 'TTL by password', factor: { mode: 'password', value: admins.financePwd.password } });
    await p.save();
    expect(await p.saved()).toContain('is in force now');
    expect(Number((await current()).value)).toBe(original + 7);
  });

  it('bounds: the page stops a value outside them; the server refuses it with its own message', async () => {
    const before = (await revisions()).length;
    const p = await page('financeTotp');
    await p.edit();
    await p.fill({ value: 5, reason: 'Too short' });
    expect(await p.text()).toMatch(/10.*900|at least 10|Minimum/i);
    expect(await p.t.canPress(PANE, 'Save change')).toBe(false);

    const code = await admins.financeTotp.code();
    await p.fill({ value: original + 1, reason: 'Out of bounds on the wire', factor: { mode: 'totp', value: code } });
    stack.relay.rewriteNext('PUT', PUT, (body) => ({ ...body, value: 5 }));
    await p.save();
    const error = await p.error();
    expect(error).toContain('outside the bounds the backend enforces');
    expect(error).toContain('The server said:');
    expect((await revisions()).length).toBe(before);
    // The server checks the change before the second factor, so the refused
    // value did not spend the code: the same code saves a valid change, once.
    const again = await put(admins.financeTotp, { value: original + 1, note: 'Same code after a bounds refusal', totpToken: code, expectedRevisionId: await head() });
    expect(again.status).toBe(200);
    expect((await revisions()).length).toBe(before + 1);
    const twice = await put(admins.financeTotp, { value: original + 2, note: 'Same code a second time', totpToken: code, expectedRevisionId: await head() });
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe('TOTP_REPLAYED');
  });

  it('effective date: a change scheduled for later is shown as scheduled and takes effect only then', async () => {
    const inForce = Number((await current()).value);
    const at = new Date(Math.ceil((Date.now() + 61_000) / 60_000) * 60_000); // the next minute but one
    const p = await page('financePwd');
    await p.edit();
    await p.fill({ value: inForce + 3, when: localInput(at), reason: 'Scheduled TTL', factor: { mode: 'password', value: admins.financePwd.password } });
    await p.save();
    expect(await p.saved()).toContain('will take effect');
    expect(Number((await current()).value)).toBe(inForce);
    expect(await p.row()).toContain(`${inForce} seconds`);
    expect((await revisions())[0].status).toBe('scheduled');

    await new Promise((r) => setTimeout(r, Math.max(0, at.getTime() - Date.now()) + 3000));
    await p.t.press(PANE, 'Refresh');
    await p.t.see(PANE, `${inForce + 3} seconds`);
    expect(Number((await current()).value)).toBe(inForce + 3);
    expect((await revisions())[0].status).toBe('active');
  });

  it('two admins at once: the later save, made on a version that is no longer current, is refused and shown the fresh state', async () => {
    const before = (await revisions()).length;
    const a = await page('financeTotp');
    const b = await page('financePwd');
    await a.edit();
    await b.edit();
    await a.fill({ value: original + 10, reason: 'A at once', factor: { mode: 'totp', value: await admins.financeTotp.code() } });
    await b.fill({ value: original + 11, reason: 'B at once', factor: { mode: 'password', value: admins.financePwd.password } });
    await a.save();
    await b.save();
    expect(await a.saved()).toContain('is in force now');
    // B opened the version A replaced: the server stores nothing for B and says so.
    expect(await b.saved()).toBe(null);
    expect(await b.error()).toContain('changed since you opened it');
    const h = await revisions();
    expect(h.length).toBe(before + 1);
    expect(h[0].reason).toBe('A at once');
    expect(Number((await current()).value)).toBe(original + 10);
    // B's page shows the value now in force.
    await b.t.see(PANE, `${original + 10} seconds`);
  });

  it('an answer lost after the server stored the change: the page finds it in History and does not send it again', async () => {
    const before = (await revisions()).length;
    const replaced = await head();
    const p = await page('financeTotp');
    await p.edit();
    await p.fill({ value: original + 12, reason: 'Answer lost (money)', factor: { mode: 'totp', value: await admins.financeTotp.code() } });
    const lost = stack.relay.dropAnswers('PUT', PUT);
    try {
      await p.save();
    } finally {
      lost.stop();
    }
    expect(lost.entries[0]?.status, 'the server stored it').toBe(200);
    // Chrome resends a request whose reused connection closed without an
    // answer; with the same code, the server refuses the repeat.
    for (const resend of lost.entries.slice(1)) expect(resend.status).toBe(409);
    expect(await p.saved()).toContain('the history shows it was stored');
    expect(await p.row()).toContain(`${original + 12} seconds`);
    expect((await revisions()).length).toBe(before + 1);

    // A deliberate resend of the same change still names the version it
    // replaced, which is no longer the newest: refused, so it is never stored twice.
    const r = await put(admins.financeTotp, { value: original + 12, note: 'Answer lost (money)', totpToken: await admins.financeTotp.code(), expectedRevisionId: replaced });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('MONEY_SETTING_CHANGED_MEANWHILE');
    expect((await revisions()).length).toBe(before + 1);
  });

  it('a password-confirmed change whose answer is lost is stored once', async () => {
    const before = (await revisions()).length;
    const p = await page('financePwd');
    await p.edit();
    await p.fill({ value: original + 13, reason: 'Answer lost (password)', factor: { mode: 'password', value: admins.financePwd.password } });
    const lost = stack.relay.dropNextAnswer('PUT', PUT);
    await p.save();
    expect((await lost).status, 'the server stored it').toBe(200);
    const h = await revisions();
    // A browser resend of the dropped request carries the password again, and
    // the server, with no guard against a repeated change, stores it again.
    expect(h.slice(0, 3).filter((/** @type {any} */ x) => x.reason === 'Answer lost (password)').length, 'revisions stored for one save').toBe(1);
    expect(h.length).toBe(before + 1);
  });
});
