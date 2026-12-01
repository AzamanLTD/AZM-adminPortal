// e2e/real/lib/relay.js
// A small relay between the portal and the backend under test. It forwards
// every request as it is, with two additions:
//   - the client address the backend sees (X-Forwarded-For): by default a new
//     one for every request, so the backend's per-address rate limits (which
//     one desk load alone exceeds: see rate-limit.test.js) do not decide what
//     a page test sees; or one fixed "lane" when a test pins it;
//   - it can let one chosen request reach the backend, wait for the backend's
//     answer, and then cut the connection instead of passing the answer on:
//     the server did the work, the portal never hears about it;
//   - it can change the JSON body of one chosen request on its way, to send
//     the server what the portal's own checks would never let through.
// Test infrastructure only.

import http from 'node:http';
import net from 'node:net';

/**
 * @typedef {{ method: string, url: string, lane: string, status: number|null, dropped: boolean, body: string|null }} RelayEntry
 */

/**
 * Where to connect for a backend base URL. URL keeps the brackets of an IPv6
 * address in `hostname` ("[::1]"), which Node's http.request and net.connect
 * would look up as a name and fail on; and an address with its scheme's
 * default port has an empty `port`.
 * @param {string} target
 * @returns {{ hostname: string, port: number, host: string }}  host: the Host header, as the URL has it
 */
export function upstreamOf(target) {
  const t = new URL(target);
  const hostname = t.hostname.replace(/^\[(.*)\]$/, '$1');
  const port = t.port ? Number(t.port) : (t.protocol === 'https:' ? 443 : 80);
  return { hostname, port, host: t.host };
}

/** @param {string} target the backend's base URL @param {number} [port] where to listen (any free one when absent) */
export async function startRelay(target, port = 0) {
  const t = upstreamOf(target);
  /** @type {string|null} a pinned client address, or null for a new one per request */
  let pinned = null;
  let spread = 0;
  const nextAddress = () => {
    if (pinned) return pinned;
    spread += 1;
    return `10.200.${Math.floor(spread / 250) % 250}.${(spread % 250) + 1}`;
  };
  /** @type {RelayEntry[]} */
  const log = [];
  /** @type {Array<{ method: string, path: RegExp, resolve: (e: RelayEntry) => void }>} */
  const drops = [];
  /** @type {Array<{ method: string, path: RegExp, entries: RelayEntry[] }>} answers dropped for as long as each is in the list */
  const blackouts = [];
  /** @type {Array<{ method: string, path: RegExp, change: (body: any) => any }>} */
  const rewrites = [];

  const server = http.createServer((req, res) => {
    /** @type {Buffer[]} */
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = Buffer.concat(chunks);
      const rw = rewrites.findIndex((r) => r.method === req.method && r.path.test((req.url || '/').split('?')[0]));
      if (rw >= 0) {
        const { change } = rewrites.splice(rw, 1)[0];
        body = Buffer.from(JSON.stringify(change(JSON.parse(body.toString('utf8') || '{}'))));
      }
      const address = nextAddress();
      const headers = { ...req.headers, host: t.host, 'x-forwarded-for': address };
      delete headers['content-length'];
      if (body.length) headers['content-length'] = String(body.length);
      /** @type {RelayEntry} */
      const entry = { method: req.method || 'GET', url: req.url || '/', lane: address, status: null, dropped: false, body: null };
      log.push(entry);
      const at = drops.findIndex((d) => d.method === entry.method && d.path.test(entry.url.split('?')[0]));
      const blackout = blackouts.find((d) => d.method === entry.method && d.path.test(entry.url.split('?')[0]));
      const drop = at >= 0 ? drops.splice(at, 1)[0] : blackout ? { resolve: (/** @type {RelayEntry} */ e) => blackout.entries.push(e) } : null;

      const up = http.request({ host: t.hostname, port: t.port, method: req.method, path: req.url, headers }, (upRes) => {
        entry.status = upRes.statusCode ?? null;
        if (drop) {
          /** @type {Buffer[]} */
          const got = [];
          upRes.on('data', (c) => got.push(c));
          upRes.on('end', () => {
            entry.dropped = true;
            entry.body = Buffer.concat(got).toString('utf8');
            req.socket.destroy();
            drop.resolve(entry);
          });
          return;
        }
        res.writeHead(upRes.statusCode || 502, upRes.headers);
        upRes.pipe(res);
      });
      up.on('error', () => {
        entry.status = 502;
        if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'Relay could not reach the backend.' }));
      });
      up.end(body);
    });
  });

  /** @type {Set<import('node:net').Socket>} every socket, so close() can end them all */
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

  // Socket.IO's websocket: passed through byte for byte.
  server.on('upgrade', (req, socket, head) => {
    const up = net.connect(t.port, t.hostname, () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        if (name.toLowerCase() === 'host') lines.push(`Host: ${t.host}`);
        else lines.push(`${name}: ${req.rawHeaders[i + 1]}`);
      }
      lines.push(`X-Forwarded-For: ${nextAddress()}`);
      up.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head && head.length) up.write(head);
      socket.pipe(up).pipe(socket);
    });
    sockets.add(up);
    up.on('close', () => { sockets.delete(up); socket.destroy(); });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
    socket.on('close', () => up.destroy());
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(undefined));
  });
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());

  return {
    url: `http://127.0.0.1:${address.port}`,
    log,
    /** Pin every request to one client address, or (null) give each its own. @param {string|null} ip */
    pin(ip) { pinned = ip; },
    /**
     * The next matching request reaches the backend; its answer does not
     * reach the portal. Resolves with what the backend answered.
     * @param {string} method @param {RegExp} path
     * @returns {Promise<RelayEntry>}
     */
    dropNextAnswer(method, path) {
      return new Promise((resolve) => drops.push({ method, path, resolve }));
    },
    /**
     * Every matching request reaches the backend and none of their answers
     * reaches the portal, until stop(): a browser that resends a request whose
     * connection dropped gets no answer to the resend either.
     * @param {string} method @param {RegExp} path
     */
    dropAnswers(method, path) {
      const b = { method, path, entries: /** @type {RelayEntry[]} */ ([]) };
      blackouts.push(b);
      return {
        entries: b.entries,
        stop() { const i = blackouts.indexOf(b); if (i >= 0) blackouts.splice(i, 1); },
      };
    },
    /**
     * Change the JSON body of the next matching request before it reaches the backend.
     * @param {string} method @param {RegExp} path @param {(body: any) => any} change
     */
    rewriteNext(method, path, change) { rewrites.push({ method, path, change }); },
    close() {
      return new Promise((resolve) => {
        server.close(() => resolve(undefined));
        for (const s of sockets) s.destroy();
      });
    },
  };
}
