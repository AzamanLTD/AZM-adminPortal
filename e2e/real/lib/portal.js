// e2e/real/lib/portal.js
// The real admin portal, built as it ships (e2e/real/global-setup.js) with
// VITE_API_URL pointed at this file's relay in front of the backend under
// test, a browser of the suite's own, and the helpers a test uses to act in
// the portal. Test infrastructure only.

import { inject } from 'vitest';
import { DOMAINS } from '../../../src/lib/nav.js';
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
     * @param {string} email @param {string} password
     * @param {() => Promise<string>} [authenticator] gives a code when the page asks for one
     * @returns {Promise<{ signedIn: boolean, message: string }>}
     */
    async signInWithForm(email, password, authenticator) {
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
      const finished = () => tab.until(() => {
        if (document.querySelector('input[autocomplete="one-time-code"]')
          && !document.querySelector('form button[type="submit"]').disabled
          && !document.querySelector('[role="alert"]')) return { signedIn: false, message: 'Asked for the authenticator code.', asked: true };
        // The desk's frame (src/components/desk/Desk.jsx) is drawn once signed in.
        if (document.querySelector('.az-app')) return { signedIn: true, message: '' };
        // The login page says why in a stop banner (src/pages/Login.jsx).
        const alert = [...document.querySelectorAll('[role="alert"], .i-banner--stop')]
          .map((n) => n.textContent.trim()).filter((x, i, all) => x && all.indexOf(x) === i).join(' ');
        const busy = [...document.querySelectorAll('form button[type="submit"]')].some((b) => b.disabled);
        return alert && !busy ? { signedIn: false, message: alert } : null;
      }, [], { what: 'the sign-in to finish' });
      const outcome = await finished();
      if (!outcome.asked || !authenticator) return outcome;
      await tab.run((c) => {
        const el = document.querySelector('input[autocomplete="one-time-code"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, c);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }, await authenticator());
      await tab.run(() => { document.querySelector('form button[type="submit"]').click(); return true; });
      return finished();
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
      await tab.until(() => !!document.querySelector('.az-app'), [], { what: 'the desk after a session restore' });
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
     * The badges the bars show for a category's pages: { page label: badge },
     * null where none is shown. The frame (src/components/desk/Bars.jsx): a
     * section of one page carries that page's badge in the top bar; a section
     * of several lists its pages down the side once it is open, each with its
     * own. A section or category this admin may open no page of is switched
     * off and shows no badge, so each of its pages is null.
     * @param {string} area the category's name in the bottom bar (Operations, Compliance, Money, ...)
     */
    async badges(area) {
      const category = DOMAINS.find((d) => d.label === area);
      if (!category) throw new Error(`no category "${area}" on the map (src/lib/nav.js)`);
      /** @type {Record<string, string|null>} */
      const got = {};
      const none = (/** @type {{ items: Array<{ label: string }> }} */ section) => section.items.forEach((i) => { got[i.label] = null; });

      // Open the category from the bottom bar.
      const opened = await tab.run((a) => {
        const link = [...document.querySelectorAll('.az-bar__link')].find((n) => n.querySelector('.az-bar__label')?.textContent?.trim() === a);
        if (!link) return 'missing';
        if (link.getAttribute('aria-disabled') === 'true') return 'refused';
        /** @type {HTMLElement} */ (link).click();
        return 'ok';
      }, area);
      if (opened === 'missing') throw new Error(`no "${area}" in the bottom bar`);
      if (opened === 'refused') { category.groups.forEach(none); return got; }
      await tab.until((a) => !!document.querySelector(`.az-topnav[aria-label="${a} sections"]`), [area], { what: `the ${area} sections` });
      await new Promise((r) => setTimeout(r, 500));

      for (const section of category.groups) {
        if (section.items.length === 1) {
          got[section.items[0].label] = await tab.run((label) => {
            const link = [...document.querySelectorAll('.az-topnav__link')].find((n) => n.querySelector('.az-topnav__label')?.textContent?.trim() === label);
            return link?.querySelector('.az-topnav__count')?.textContent?.trim() ?? null;
          }, section.label);
          continue;
        }
        // Open the section, so its pages show down the side.
        const shown = await tab.run((label) => {
          const link = [...document.querySelectorAll('.az-topnav__link')].find((n) => n.querySelector('.az-topnav__label')?.textContent?.trim() === label);
          if (!link || link.getAttribute('aria-disabled') === 'true') return false;
          /** @type {HTMLElement} */ (link).click();
          return true;
        }, section.label);
        if (!shown) { none(section); continue; }
        await tab.until((label) => document.querySelector('[data-testid="side-nav"] .az-sidenav__title')?.textContent?.trim() === label,
          [section.label], { what: `the pages of ${section.label}` });
        await new Promise((r) => setTimeout(r, 300));
        Object.assign(got, await tab.run(() => Object.fromEntries([...document.querySelectorAll('[data-testid="side-nav"] .az-sidenav__link')].map((n) => [
          n.querySelector('.az-sidenav__label')?.textContent?.trim() || '',
          n.querySelector('.az-sidenav__count')?.textContent?.trim() ?? null,
        ]))));
      }
      return got;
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
