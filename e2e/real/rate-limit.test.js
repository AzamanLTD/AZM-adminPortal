// e2e/real/rate-limit.test.js
// =============================================================================
// One admin, on one machine (one client address), using the portal at a
// normal pace, against the backend's rate limits. The other files give every
// request its own address (lib/relay.js) so the limits do not decide what a
// page test sees; this one pins a single address, as in real use.
// Skipped unless REAL_API_URL is set (see lib/env.js).
// =============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_API_URL, enabled } from './lib/env.js';
import { freshLane, provisionAdmins } from './lib/backend.js';
import { adminTab, startStack } from './lib/portal.js';

describe.skipIf(!enabled)('rate limits, for one admin on one machine', () => {
  /** @type {any} */ let stack;
  /** @type {Record<string, any>} */ let admins;
  beforeAll(async () => {
    admins = await provisionAdmins();
    stack = await startStack();
  });
  afterAll(async () => {
    stack?.relay.pin(null);
    await stack?.close();
  });

  it('an admin request counts once against the per-address limit', async () => {
    const lane = freshLane();
    const token = admins.super.token || (await admins.super.signIn()).token;
    const remaining = [];
    for (let i = 0; i < 2; i += 1) {
      const r = await fetch(`${REAL_API_URL}/api/admin/withdrawals/pending`, { headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': lane } });
      remaining.push(Number(r.headers.get('ratelimit-remaining')));
    }
    expect(remaining[0] - remaining[1], `ratelimit-remaining went ${remaining.join(' → ')}`).toBe(1);
  });

  it('signing in and opening three pages from one address is not refused with 429', async () => {
    stack.relay.pin(freshLane());
    const t = await adminTab(stack);
    try {
      const r = await t.signInWithForm(admins.super.email, admins.super.password);
      expect(r.signedIn).toBe(true);
      const limited = [];
      for (const to of ['/withdrawals', '/war-room', '/escrow-disputes']) {
        const seen = await t.open(to);
        limited.push(...seen.filter((/** @type {any} */ x) => x.status === 429).map((/** @type {any} */ x) => `${to}: ${new URL(x.url).pathname}`));
      }
      expect(limited, `${limited.length} requests refused with 429`).toEqual([]);
    } finally {
      stack.relay.pin(null);
      await t.close();
    }
  });

  it('reloading the portal six times in a minute keeps the admin signed in', async () => {
    const t = await adminTab(stack);
    try {
      const r = await t.signInWithForm(admins.super.email, admins.super.password);
      expect(r.signedIn).toBe(true);
      stack.relay.pin(freshLane());
      const restores = [];
      for (let i = 0; i < 6; i += 1) {
        t.tab.reset();
        await t.tab.goto(`${stack.portal}/`);
        await t.tab.until(() => !!document.querySelector('.az-app') || !!document.querySelector('form input[type="password"]'), [], { what: 'the portal frame or the login page' });
        const restore = [...t.tab.requests.values()].find((x) => new URL(x.url).pathname === '/api/auth/admin-session' && x.method === 'POST');
        restores.push(restore?.status ?? null);
      }
      expect(restores, `session restores answered ${restores.join(', ')}`).toEqual([200, 200, 200, 200, 200, 200]);
    } finally {
      stack.relay.pin(null);
      await t.close();
    }
  });
});
