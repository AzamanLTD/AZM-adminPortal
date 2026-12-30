import { readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { argv } from 'node:process';
import { JSDOM } from 'jsdom';

// Verify what Vite actually emitted, including nested routes loaded on demand.
// Resolve every path component with exact case even on a Windows workstation.
export function checkAssets(root) {
  const files = new Map();
  function read(path) {
    let dir = root;
    for (const part of path.split('/')) {
      if (!files.has(dir)) files.set(dir, new Set(readdirSync(dir)));
      if (!part || !files.get(dir).has(part)) throw new Error('Missing output: ' + path);
      dir = join(dir, part);
    }
    const text = readFileSync(dir, 'utf8').trim();
    if (!text || (path !== 'index.html' && text.startsWith('<'))) throw new Error('Empty or HTML output: ' + path);
    return text;
  }
  const manifest = JSON.parse(read('.vite/manifest.json'));
  const entry = manifest['index.html'];
  if (!entry?.isEntry || !entry.file?.endsWith('.js')) throw new Error('Missing application entry');
  const document = new JSDOM(read('index.html')).window.document;
  const scripts = [...document.querySelectorAll('script[src]')];
  if (!scripts.some(tag => tag.type === 'module' && tag.getAttribute('src') === '/' + entry.file)) {
    throw new Error('HTML does not reference this build of the application');
  }
  for (const name of ['/load-recovery.js', '/theme-first.js']) {
    if (!scripts.some(tag => tag.getAttribute('src') === name)) throw new Error('Missing startup script: ' + name);
  }
  const outputs = new Set();
  for (const link of document.querySelectorAll('script[src],link[rel="stylesheet"],link[rel="modulepreload"]')) {
    const path = link.getAttribute('src') || link.getAttribute('href');
    if (!path?.startsWith('/') || !/\.(css|js)$/.test(path)) throw new Error('Unexpected startup path: ' + path);
    outputs.add(path.slice(1));
  }
  for (const chunk of Object.values(manifest)) {
    if (/\.(css|js)$/.test(chunk.file)) outputs.add(chunk.file);
    for (const css of chunk.css || []) outputs.add(css);
    for (const key of [...(chunk.imports || []), ...(chunk.dynamicImports || [])]) {
      if (!Object.hasOwn(manifest, key)) throw new Error('Unknown chunk: ' + key);
    }
  }
  for (const file of outputs) read(file);
  const contact = read('.well-known/security.txt');
  if (!/^Contact: mailto:pyprophunt@gmail\.com\r?\nExpires: 2027-11-30T00:00:00Z$/.test(contact)) {
    throw new Error('Unexpected security contact');
  }
  return outputs.size;
}

if (argv[1] && pathToFileURL(argv[1]).href === import.meta.url) {
  const count = checkAssets('dist');
  unlinkSync('dist/.vite/manifest.json');
  console.log('Verified the security contact and ' + count + ' scripts and stylesheets.');
}
