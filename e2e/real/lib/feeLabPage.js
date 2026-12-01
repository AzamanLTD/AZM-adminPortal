// e2e/real/lib/feeLabPage.js
// Acting in the Fee Lab page (src/pages/FeeLab.jsx) as an admin would.
// Test infrastructure only.

import { paneSel } from './portal.js';

const PANE = paneSel('/fee-lab');

/** @param {number} bps */
export const pct = (bps) => String(Number((bps / 100).toFixed(2)));

/**
 * @param {any} t an admin tab (lib/portal.js adminTab)
 */
export function feeLabPage(t) {
  const run = (/** @type {any} */ fn, /** @type {any[]} */ ...args) => t.tab.run(fn, ...args);
  return {
    /** Type a value (in percent) into a charge point's (first) rate, found by the point's name. */
    async setPercent(/** @type {string} */ point, /** @type {string} */ percent) {
      const r = await run((sel, name, v) => {
        const h = [...document.querySelectorAll(`${sel} h3`)].find((x) => x.textContent.trim() === name);
        const input = h?.closest('.rounded-lg')?.querySelector('.f-field input');
        if (!input) return `no rate input for "${name}"`;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return 'ok';
      }, PANE, point, percent);
      if (r !== 'ok') throw new Error(r);
    },
    /** The text of a charge point's (first) rate field: its label, and its hint or error. */
    field(/** @type {string} */ point) {
      return run((sel, name) => {
        const h = [...document.querySelectorAll(`${sel} h3`)].find((x) => x.textContent.trim() === name);
        const f = h?.closest('.rounded-lg')?.querySelector('.f-field');
        return f ? /** @type {HTMLElement} */ (f).innerText.replace(/\s+/g, ' ') : null;
      }, PANE, point);
    },
    /** Wait until a charge point's rate says it is live at `percent`. */
    waitLive(/** @type {string} */ point, /** @type {string} */ percent) {
      return t.tab.until((sel, name, want) => {
        const h = [...document.querySelectorAll(`${sel} h3`)].find((x) => x.textContent.trim() === name);
        const f = h?.closest('.rounded-lg')?.querySelector('.f-field');
        return !!f && f.innerText.includes(`Live: ${want}%`);
      }, [PANE, point, percent], { what: `${point} live at ${percent}%`, timeout: 20_000 });
    },
    reason: (/** @type {string} */ text) => t.fill(PANE, 'Why are you changing these fees?', text),
    async factor(/** @type {'totp'|'password'} */ mode, /** @type {string} */ value) {
      const want = mode === 'totp' ? 'Authenticator code' : 'Your password';
      const has = await run((sel, label) => [...document.querySelectorAll(`${sel} label`)].some((l) => l.textContent.startsWith(label)), PANE, want);
      if (!has) await t.press(PANE, mode === 'totp' ? 'Use an authenticator code' : 'Use my password instead');
      await t.fill(PANE, want, value);
    },
    /** Press Publish, then confirm in the dialog; wait for the outcome. */
    async publish() {
      await t.press(PANE, 'Publish ');
      await t.tab.until(() => !!document.querySelector('[role="dialog"]'), [], { what: 'the publish dialog' });
      await t.press('[role="dialog"]', 'Publish ');
      await t.tab.until(() => !document.querySelector('[role="dialog"]'), [], { what: 'the dialog to close', timeout: 60_000 });
      await new Promise((r) => setTimeout(r, 300));
      await t.tab.settle(t.relayUrl || '', { quietMs: 800, timeout: 15_000 });
    },
    /** The problem the panel shows after a publish, or null. */
    problem() {
      return run((sel) => {
        const h = [...document.querySelectorAll(`${sel} h2`)].find((x) => x.textContent === 'Publish to the live app');
        const panel = h?.closest('section');
        const box = panel ? [...panel.querySelectorAll('[role="alert"], [role="status"]')].find((n) => n.querySelector('.font-semibold')) : null;
        return box ? /** @type {HTMLElement} */ (box).innerText.replace(/\s+/g, ' ').trim() : null;
      }, PANE);
    },
    /** Toasts on screen. */
    toasts() { return run(() => [...document.querySelectorAll('[data-sonner-toast]')].map((n) => n.textContent.trim())); },
    /** Is there a Publish button, and is it enabled? null when there is none. */
    canPublish() { return t.canPress(PANE, 'Publish '); },
    /** The "Published from the Fee Lab" list's text. */
    history() {
      return run((sel) => {
        const h = [...document.querySelectorAll(`${sel} h2`)].find((x) => x.textContent === 'Published from the Fee Lab');
        return h ? h.closest('.i-section')?.innerText || '' : null;
      }, PANE);
    },
    text: () => t.text('/fee-lab'),
  };
}
