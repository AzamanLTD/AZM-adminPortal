import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkAssets } from '../../scripts/check-assets.mjs';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';

const read = (path) => readFileSync(path, 'utf8');
const config = JSON.parse(read('vercel.json'));
const matches = (source, path) => new RegExp('^' + source + '$').test(path);
const servesApp = (path) => config.rewrites.some(({ source, destination }) =>
  destination === '/index.html' && matches(source, path));
const headers = (path) => config.headers.flatMap((rule) =>
  matches(rule.source, path) ? rule.headers : []);

describe('Admin hosting', () => {
  it('revalidates the shell on direct visits and nested links', () => {
    expect(config.outputDirectory).toBe('dist');
    for (const path of ['/', '/login', '/reset-password', '/system', '/support/person/23', '/businesses/42']) {
      expect(servesApp(path), path).toBe(true);
      expect(headers(path)).toContainEqual({ key: 'Cache-Control', value: 'no-cache' });
    }
    expect(headers('/index.html')).toContainEqual({ key: 'Cache-Control', value: 'no-cache' });
  });

  it('keeps missing assets and server endpoints out of the shell fallback', () => {
    for (const path of ['/assets/old.js', '/assets/old.css', '/assets/chunk', '/manifest.json',
      '/theme-first.js', '/load-recovery.js', '/icon-192.png', '/api/health', '/.well-known/other']) {
      expect(servesApp(path), path).toBe(false);
    }
  });

  it('publishes a plain-text security contact', () => {
    const path = '/.well-known/security.txt';
    expect(servesApp(path)).toBe(false);
    expect(headers(path)).toContainEqual({ key: 'Content-Type', value: 'text/plain; charset=utf-8' });
    expect(read('public' + path)).toMatch(/^Contact: mailto:\S+@\S+\r?\nExpires: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\r?\n$/);
  });
});

describe('bundle recovery', () => {
  it('offers one explicit reload for the entry module or a lazy page, leaving ordinary errors alone', () => {
    const { window } = new JSDOM(read('index.html'));
    const { document, HTMLScriptElement, Event } = window;
    const dialog = document.querySelector('#load-error');
    dialog.showModal = vi.fn(() => { dialog.open = true; });
    const reload = vi.fn();
    const loader = document.querySelector('script[src="/load-recovery.js"]');
    runInNewContext(read('public' + loader.src), {
      window: { addEventListener: window.addEventListener.bind(window), location: { reload } },
      document, HTMLScriptElement,
    });

    window.dispatchEvent(new Event('error'));
    loader.dispatchEvent(new Event('error'));
    expect(dialog.showModal).not.toHaveBeenCalled();
    document.querySelector('script[type="module"]').dispatchEvent(new Event('error'));
    expect(dialog.open).toBe(true);
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(dialog.showModal).toHaveBeenCalledTimes(1);
    dialog.open = false;
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(dialog.open).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    document.querySelector('#reload-page').click();
    expect(reload).toHaveBeenCalledTimes(1);
    window.close();
  });
});

describe('compiled admin output', () => {
  it('fails the build if a signed-in chunk or an entry resource is stale', () => {
    const root = mkdtempSync(join(tmpdir(), 'admin-output-'));
    const put = (name, text) => writeFileSync(join(root, name), text);
    try {
      for (const dir of ['.vite', 'assets', '.well-known']) mkdirSync(join(root, dir));
      put('.well-known/security.txt', read('public/.well-known/security.txt'));
      put('.vite/manifest.json', JSON.stringify({
        'index.html': { isEntry: true, file: 'assets/main.js', dynamicImports: ['desk'] },
        desk: { file: 'assets/desk.js', css: ['assets/desk.css'] },
      }));
      const html = '<script src="/theme-first.js"></script><script type="module" src="/assets/main.js"></script>' +
        '<script src="/load-recovery.js"></script><link rel="stylesheet" href="/assets/base.css">';
      put('index.html', html);
      for (const script of ['theme-first.js', 'load-recovery.js', 'assets/main.js']) put(script, 'export {}');
      put('assets/base.css', 'body {}');
      put('assets/desk.css', '.desk {}');
      put('assets/Desk.js', 'export {}');
      expect(() => checkAssets(root)).toThrow('Missing output: assets/desk.js');
      rmSync(join(root, 'assets/Desk.js'));
      put('assets/desk.js', '<!DOCTYPE html>');
      expect(() => checkAssets(root)).toThrow('HTML output: assets/desk.js');
      put('assets/desk.js', 'export {}');
      expect(checkAssets(root)).toBe(6);
      put('index.html', html.replace('main.js', 'old.js'));
      expect(() => checkAssets(root)).toThrow('HTML does not reference');
      put('index.html', html);
      put('assets/base.css', '  ');
      expect(() => checkAssets(root)).toThrow('Empty or HTML output');
      put('assets/base.css', 'body {}');
      put('.well-known/security.txt', 'Contact: mailto:example@example.com');
      expect(() => checkAssets(root)).toThrow('Unexpected security contact');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
