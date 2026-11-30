// e2e/real/global-setup.js
// Once per run: the admin portal is built as it ships (vite build, index.html
// and src/main.jsx), with VITE_API_URL pointed at the address the relay of each
// test file will listen on (lib/relay.js), and served from a folder of its own.
// Test infrastructure only.

import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { REAL_API_URL, enabled } from './lib/env.js';
import { requireSeededDatabase } from './lib/seedMarker.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
};

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (s.address());
      s.close(() => resolve(port));
    });
  });
}

/** A static server with the single-page fallback the portal's router needs. @param {string} dir */
function serveFolder(dir) {
  return http.createServer((req, res) => {
    const clean = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(dir, clean);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
}

/** @param {any} project */
export default async function setup(project) {
  if (!enabled) return undefined;
  // The suite writes: it refuses to start against a database the seed did not make.
  await requireSeededDatabase(REAL_API_URL);
  const relayPort = await freePort();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'az-real-portal-'));
  process.env.VITE_API_URL = `http://127.0.0.1:${relayPort}`;
  await build({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.js'),
    logLevel: 'warn',
    build: { outDir, emptyOutDir: true, sourcemap: false, reportCompressedSize: false },
  });
  const server = serveFolder(outDir);
  const port = await freePort();
  await new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(undefined)));
  project.provide('realPortal', { relayPort, portal: `http://127.0.0.1:${port}` });

  return async () => {
    await new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve(undefined)); });
    fs.rmSync(outDir, { recursive: true, force: true });
  };
}
