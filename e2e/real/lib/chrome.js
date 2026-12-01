// e2e/real/lib/chrome.js
// A headless Chrome (or Edge) of the suite's own, driven over the DevTools
// protocol: no browser of the user's is touched, and each admin gets a
// separate browser context (its own cookies). Test infrastructure only.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The DevTools connection: commands, and the events of every session. */
class Connection {
  /** @param {WebSocket} ws */
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    /** @type {Map<number, {resolve: Function, reject: Function, method: string}>} */
    this.pending = new Map();
    /** @type {Set<(msg: any) => void>} */
    this.listeners = new Set();
    /** @type {string|null} why the connection ended, once it has */
    this.closed = null;
    const fail = (/** @type {string} */ why) => {
      this.closed = why;
      for (const [, p] of this.pending) p.reject(new Error(`${p.method}: ${why}`));
      this.pending.clear();
    };
    ws.addEventListener('close', () => fail('the browser connection closed (did the browser exit?)'));
    ws.addEventListener('error', () => fail('the browser connection failed'));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result);
      } else {
        this.listeners.forEach((l) => l(msg));
      }
    });
  }

  /** @param {string} method @param {object} [params] @param {string} [sessionId] @returns {Promise<any>} */
  send(method, params = {}, sessionId, timeoutMs = 90_000) {
    if (this.closed) return Promise.reject(new Error(`${method}: ${this.closed}`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      // A page that never answers (frozen, or its renderer gone) fails the
      // test with that said, instead of holding it until the suite times out.
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method}: no answer from the browser in ${timeoutMs / 1000} s (the page froze or its renderer died)`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (/** @type {any} */ v) => { clearTimeout(timer); resolve(v); },
        reject: (/** @type {any} */ e) => { clearTimeout(timer); reject(e); },
        method,
      });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  /** @param {(msg: any) => void} fn */
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

/**
 * Start a headless browser of the suite's own.
 * @returns {Promise<{ cdp: Connection, close: () => Promise<void> }>}
 */
export async function launchBrowser() {
  const exe = CANDIDATES.find((p) => fs.existsSync(/** @type {string} */ (p)));
  if (!exe) throw new Error('No Chrome or Edge found: set CHROME_PATH.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'az-real-browser-'));
  // What the browser says goes to a file, kept after the run, for when it dies.
  const logFile = path.join(os.tmpdir(), `az-real-browser-${process.pid}.log`);
  const log = fs.openSync(logFile, 'a');
  /** @type {string|null} */
  let exited = null;
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--mute-audio',
    '--window-size=1600,1000', 'about:blank',
  ], { stdio: ['ignore', log, log] });
  proc.on('exit', (code, signal) => { exited = `the browser exited (code ${code}, signal ${signal}); its output is in ${logFile}`; });

  const portFile = path.join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + 30_000;
  while (!fs.existsSync(portFile) || fs.readFileSync(portFile, 'utf8').split('\n').length < 2) {
    if (Date.now() > deadline) { proc.kill(); throw new Error('The browser did not start.'); }
    await sleep(100);
  }
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
  const cdp = new Connection(ws);

  return {
    cdp,
    /** Why the browser is gone, or null while it runs. */
    get exited() { return exited; },
    async close() {
      try { await Promise.race([cdp.send('Browser.close', {}, undefined, 5000), sleep(3000)]); } catch { /* already gone */ }
      try { ws.close(); } catch { /* closed */ }
      if (proc.exitCode === null) proc.kill();
      await sleep(300);
      try { fs.closeSync(log); } catch { /* closed */ }
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* the browser may still hold a file */ }
    },
  };
}

/**
 * @typedef {{ id: string, method: string, url: string, status: number|null, failed: string|null, done: boolean, at: number }} SeenRequest
 */

/**
 * A tab in a browser context of its own (cookies, storage: nothing shared).
 * @param {Connection} cdp
 */
export async function openTab(cdp) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (/** @type {string} */ m, /** @type {object} */ p = {}) => cdp.send(m, p, sessionId);

  /** @type {Map<string, SeenRequest>} */
  const requests = new Map();
  /** @type {string[]} uncaught exceptions in the page */
  const errors = [];
  /** @type {string[]} console.error lines */
  const consoleErrors = [];
  let loads = 0;
  const off = cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    const p = msg.params || {};
    switch (msg.method) {
      case 'Network.requestWillBeSent':
        if (p.request.method === 'OPTIONS') break;
        requests.set(p.requestId, { id: p.requestId, method: p.request.method, url: p.request.url, status: null, failed: null, done: false, at: Date.now() });
        break;
      case 'Network.responseReceived': {
        const r = requests.get(p.requestId);
        if (r) r.status = p.response.status;
        break;
      }
      case 'Network.loadingFinished': {
        const r = requests.get(p.requestId);
        if (r) r.done = true;
        break;
      }
      case 'Network.loadingFailed': {
        const r = requests.get(p.requestId);
        if (r) { r.done = true; r.failed = p.errorText || 'failed'; }
        break;
      }
      case 'Runtime.exceptionThrown':
        errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception');
        break;
      case 'Runtime.consoleAPICalled':
        if (p.type === 'error') consoleErrors.push(p.args.map((/** @type {any} */ a) => a.value ?? a.description ?? '').join(' '));
        break;
      case 'Page.loadEventFired':
        loads += 1;
        break;
      case 'Inspector.targetCrashed':
        errors.push('the renderer of the page crashed');
        break;
      default:
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

  const tab = {
    send,
    requests,
    errors,
    consoleErrors,
    /** @param {string} url */
    async goto(url) {
      const before = loads;
      await send('Page.navigate', { url });
      const deadline = Date.now() + 60_000;
      while (loads === before) {
        if (Date.now() > deadline) throw new Error(`${url} did not load.`);
        await sleep(50);
      }
    },
    /**
     * Run a function in the page and return its (JSON) result.
     * @template T
     * @param {(...args: any[]) => T | Promise<T>} fn
     * @param {...any} args
     * @returns {Promise<T>}
     */
    async run(fn, ...args) {
      const r = await send('Runtime.evaluate', {
        expression: `(${fn.toString()})(...${JSON.stringify(args)})`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    /**
     * Wait until a function in the page returns something truthy.
     * @template T
     * @param {(...args: any[]) => T} fn @param {any[]} [args] @param {{timeout?: number, what?: string}} [opts]
     * @returns {Promise<T>}
     */
    async until(fn, args = [], { timeout = 30_000, what = 'the page' } = {}) {
      const deadline = Date.now() + timeout;
      let last;
      for (;;) {
        try { last = await tab.run(fn, ...args); } catch (e) { last = undefined; }
        if (last) return last;
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
        await sleep(150);
      }
    },
    /**
     * Wait until no request to `origin` has been in flight for `quietMs`, or
     * until `timeout` (pages poll, so a busy moment is not a fault). Returns
     * the requests still unanswered at the end.
     * @param {string} origin @param {{quietMs?: number, timeout?: number}} [opts]
     * @returns {Promise<SeenRequest[]>}
     */
    async settle(origin, { quietMs = 1200, timeout = 45_000 } = {}) {
      const deadline = Date.now() + timeout;
      let quietSince = Date.now();
      for (;;) {
        const busy = [...requests.values()].filter((r) => !r.done && r.url.startsWith(origin) && !r.url.includes('/socket.io/'));
        if (busy.length) quietSince = Date.now();
        if (Date.now() - quietSince >= quietMs || Date.now() > deadline) return busy;
        await sleep(100);
      }
    },
    /** Forget the requests seen so far. */
    reset() { requests.clear(); errors.length = 0; consoleErrors.length = 0; },
    /** @param {{ name: string, value: string, url: string, path?: string }} cookie */
    async setCookie(cookie) {
      await send('Network.setCookie', { ...cookie, httpOnly: true, sameSite: 'Lax' });
    },
    async close() {
      off();
      try { await cdp.send('Target.disposeBrowserContext', { browserContextId }, undefined, 10_000); } catch { /* gone */ }
    },
  };
  return tab;
}
