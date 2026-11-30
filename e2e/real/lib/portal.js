// e2e/real/lib/portal.js
// The real admin portal, built as it ships (e2e/real/global-setup.js) with
// VITE_API_URL pointed at this file's relay in front of the backend under
// test, a browser of the suite's own, and the helpers a test uses to act in
// the portal. Test infrastructure only.

import { inject } from 'vitest';
import { REAL_API_URL } from './env.js';
import { launchBrowser, openTab } from './chrome.js';
import { startRelay } from './relay.js';

/**
 * Everything a test file needs: the relay, the portal, a browser.
 * @returns {Promise<Stack>}
 */
export async function startStack() {
  const { relayPort, portal } = /** @type {{ relayPort: number, portal: string }} */ (inject(/** @type {any} */ ('realPortal')));
  const relay = await startRelay(REAL_API_URL, relayPort);
  const browser = await launchBrowser();

  /** @type {Stack} */
  const stack = {
    relay,
    portal,
    browser,
    async close() {
      await browser.close();
      await relay.close();
    },
  };
  return stack;
}

/**
 * @typedef {{ relay: Awaited<ReturnType<typeof startRelay>>, portal: string,
 *   browser: Awaited<ReturnType<typeof launchBrowser>>, close: () => Promise<void> }} Stack
 * @typedef {Awaited<ReturnType<typeof openTab>>} Tab
 */

// ── in the page ──────────────────────────────────────────────────────────────

/** Set a React-controlled input's value as typing would. */
function typeInto(/** @type {string} */ scope, /** @type {string} */ label, /** @type {string} */ value) {
  const root = document.querySelector(scope);
  if (!root) return `no ${scope}`;
  const labels = [...root.querySelectorAll('label')];
  const l = labels.find((x) => x.textContent.trim().startsWith(label));
  const el = l && l.htmlFor ? document.getElementById(l.htmlFor) : null;
  if (!el) return `no field "${label}"`;
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  return 'ok';
}

/** Click the first enabled button (or link) whose text starts with `text`. */
function press(/** @type {string} */ scope, /** @type {string} */ text, /** @type {boolean} */ exact) {
  const root = document.querySelector(scope);
  if (!root) return `no ${scope}`;
  const all = [...root.querySelectorAll('button, a, [role="button"]')];
  const match = all.filter((b) => {
    const t = (b.innerText || b.textContent || '').trim().replace(/\s+/g, ' ');
    return exact ? t === text : t.startsWith(text);
  });
  if (!match.length) return `no button "${text}"`;
  const live = match.find((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
  if (!live) return `button "${text}" is disabled`;
  live.click();
  return 'ok';
}

/** Is there an enabled button whose text starts with `text`? */
function canPress(/** @type {string} */ scope, /** @type {string} */ text) {
  const root = document.querySelector(scope);
  if (!root) return null;
  const b = [...root.querySelectorAll('button')].find((x) => (x.innerText || '').trim().replace(/\s+/g, ' ').startsWith(text));
  if (!b) return null;
  return !b.disabled;
}

// ── a signed-in tab ──────────────────────────────────────────────────────────

/** The page key the desk gives an address (src/components/desk/pages.js). @param {string} to */
export const paneKey = (to) => (to.startsWith('/businesses/') ? '/businesses' : to);
/** @param {string} to */
export const paneSel = (to) => `[data-testid="pane-${paneKey(to)}"]`;

/**
 * A tab for one admin, in a browser context of its own.
 * @param {Stack} stack
 */
export async function adminTab(stack) {
  const tab = await openTab(stack.browser.cdp);
  return {
    tab,
    /**
     * Sign in through the portal's login page.
     * @returns {Promise<{ signedIn: boolean, message: string }>}
     */
    async signInWithForm(/** @type {string} */ email, /** @type {string} */ password) {
      await tab.goto(`${stack.portal}/login`);
      await tab.until(() => document.querySelectorAll('form input').length >= 2, [], { what: 'the login form' });
      await tab.run((e, p) => {
        const [a, b] = [...document.querySelectorAll('form input')];
        const set = (el, v) => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        set(a, e); set(b, p);
        return true;
      }, email, password);
      await tab.run(() => { document.querySelector('form button[type="submit"]').click(); return true; });
      const outcome = await tab.until(() => {
        if (document.querySelector('.az-desk')) return { signedIn: true, message: '' };
        const alert = [...document.querySelectorAll('[role="alert"], [style*="--f-bad"]')]
          .map((n) => n.textContent.trim()).filter((x, i, all) => x && all.indexOf(x) === i).join(' ');
        const busy = [...document.querySelectorAll('form button[type="submit"]')].some((b) => b.disabled);
        return alert && !busy ? { signedIn: false, message: alert } : null;
      }, [], { what: 'the sign-in to finish' });
      return outcome;
    },
    /**
     * Start a session from a refresh token the server issued (the portal then
     * restores it through POST /api/auth/admin-session, as on any reload).
     * @param {string} refreshToken
     */
    async signInWithRefreshToken(refreshToken) {
      await tab.goto('about:blank');
      await tab.setCookie({ name: 'azm_admin_refresh', value: refreshToken, url: `${stack.relay.url}/api/auth`, path: '/api/auth' });
      await tab.goto(`${stack.portal}/`);
      await tab.until(() => !!document.querySelector('.az-desk'), [], { what: 'the desk after a session restore' });
    },
    /**
     * Open one page of the portal on its own (a fresh load, the desk's memory
     * of open sheets cleared), wait for its requests to finish, and return
     * what it requested.
     * @param {string} to
     */
    async open(to) {
      await tab.run(() => { Object.keys(sessionStorage).filter((k) => k.startsWith('az-desk:')).forEach((k) => sessionStorage.removeItem(k)); return true; }).catch(() => true);
      tab.reset();
      await tab.goto(`${stack.portal}${to}`);
      await tab.until((sel) => !!document.querySelector(sel), [paneSel(to)], { what: `the ${to} sheet`, timeout: 45_000 });
      await tab.settle(stack.relay.url);
      // Let the last answers render.
      await new Promise((r) => setTimeout(r, 400));
      return this.seen();
    },
    /** The backend requests this tab made since it last loaded a page. */
    seen() {
      return [...tab.requests.values()].filter((r) => r.url.startsWith(stack.relay.url) && !r.url.includes('/socket.io/'));
    },
    /** The text of a page's sheet. @param {string} to */
    text(to) { return tab.run((sel) => document.querySelector(sel)?.innerText || '', paneSel(to)); },
    /**
     * What a page's sheet shows: its text, the failure notices it draws, its
     * stat tiles and whether it crashed.
     * @param {string} to
     */
    facts(to) {
      return tab.run((sel) => {
        const pane = document.querySelector(sel);
        if (!pane) return null;
        const t = (/** @type {Element|null} */ n) => (n ? /** @type {HTMLElement} */ (n).innerText.trim().replace(/\s+/g, ' ') : '');
        return {
          text: /** @type {HTMLElement} */ (pane).innerText,
          crashed: !!pane.querySelector('h2') && [...pane.querySelectorAll('h2')].some((h) => h.textContent === 'Something went wrong'),
          failures: [...pane.querySelectorAll('.i-failed')].map(t),
          stats: [...pane.querySelectorAll('.i-stat')].map((n) => ({
            label: t(n.querySelector('.i-stat__label')),
            state: n.getAttribute('data-state'),
            value: t(n.querySelector('.i-stat__value')),
          })),
          empties: [...pane.querySelectorAll('.i-empty')].map(t),
        };
      }, paneSel(to));
    },
    /**
     * The menu badges the desk shows for an area's pages: { label: badge }.
     * @param {string} area the area's name on the rail (Operations, Finance, ...)
     */
    async badges(area) {
      await tab.run((a) => { /** @type {HTMLElement} */ (document.querySelector(`.az-rail__areas [aria-label="${a}"]`))?.click(); return true; }, area);
      await new Promise((r) => setTimeout(r, 500));
      return tab.run(() => Object.fromEntries([...document.querySelectorAll('.az-menu-item')].map((n) => [
        n.querySelector('.az-menu-item__label')?.textContent?.trim() || '',
        n.querySelector('.az-menu-item__badge')?.textContent?.trim() ?? null,
      ])));
    },
    /** @param {string} scope @param {string} label @param {string} value */
    async fill(scope, label, value) {
      const r = await tab.run(typeInto, scope, label, value);
      if (r !== 'ok') throw new Error(r);
    },
    /** @param {string} scope @param {string} text @param {{exact?: boolean}} [opts] */
    async press(scope, text, { exact = false } = {}) {
      const r = await tab.run(press, scope, text, exact);
      if (r !== 'ok') throw new Error(r);
    },
    /** null: no such button; true/false: enabled or not. @param {string} scope @param {string} text */
    canPress(scope, text) { return tab.run(canPress, scope, text); },
    /** Wait for some text to appear in a scope. @param {string} scope @param {string|RegExp} what */
    async see(scope, what, timeout = 20_000) {
      const src = what instanceof RegExp ? { re: what.source, flags: what.flags } : { text: what };
      return tab.until((sel, w) => {
        const t = document.querySelector(sel)?.innerText || '';
        return w.re ? new RegExp(w.re, w.flags).test(t) : t.includes(w.text);
      }, [scope, src], { timeout, what: `"${String(what)}" in ${scope}` });
    },
    close() { return tab.close(); },
  };
}
