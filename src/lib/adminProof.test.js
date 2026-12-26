// "Is it really you?": the request that was refused goes again once the person
// has answered, everything that waited is served by one question, and saying no
// changes nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./adminSocket', () => ({ connectAdminSocket: vi.fn(), updateAdminSocketToken: vi.fn(), disconnectAdminSocket: vi.fn() }));

import { apiRequest, auth, clearAccessToken, setAccessToken } from './api';
import { forgetProof, keepProof, proofNow, whenAsked } from './adminProof';

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
const ASKED = { success: false, code: 'ADMIN_PROOF_REQUIRED', message: 'Confirm it is you first.', ways: ['password'] };
const inMinutes = (n) => new Date(Date.now() + n * 60_000).toISOString();
const headerOf = ([, init]) => new Headers(init.headers).get('X-Admin-Proof');

/** A server that wants the proof 'yes' before it does anything. */
const careful = () => vi.fn(async (_url, init) => (new Headers(init.headers).get('X-Admin-Proof') === 'yes' ? answer(200, { success: true }) : answer(403, ASKED)));
const ban = () => apiRequest('/api/admin/users/4/ban', { method: 'POST', body: '{"action":"BAN_24H"}' });

let stop = () => {};
beforeEach(() => setAccessToken('token'));
afterEach(() => { stop(); stop = () => {}; forgetProof(); vi.unstubAllGlobals(); setAccessToken(null); });

describe('a grave act', () => {
  it('asks with what the account has, then sends the same request again', async () => {
    const fetch = careful();
    vi.stubGlobal('fetch', fetch);
    const ask = vi.fn(async () => { keepProof({ proof: 'yes', until: inMinutes(15) }); return true; });
    stop = whenAsked(ask);
    await expect(ban()).resolves.toEqual({ success: true });
    expect(ask).toHaveBeenCalledWith(['password']);
    expect(fetch.mock.calls.map(headerOf)).toEqual([null, 'yes']);
    expect(fetch.mock.calls[1][1].body).toBe('{"action":"BAN_24H"}');
    // The next one is not asked.
    await ban();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('two at once are one question', async () => {
    vi.stubGlobal('fetch', careful());
    const ask = vi.fn(async () => { await new Promise((r) => { setTimeout(r, 5); }); keepProof({ proof: 'yes', until: inMinutes(15) }); return true; });
    stop = whenAsked(ask);
    await Promise.all([ban(), ban()]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a no is said plainly and nothing more is sent', async () => {
    const fetch = careful();
    vi.stubGlobal('fetch', fetch);
    stop = whenAsked(async () => false);
    await expect(ban()).rejects.toMatchObject({ code: 'ADMIN_PROOF_REQUIRED', message: 'You did not confirm it is you. Nothing was changed.' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('with no box to ask in, it is a no', async () => {
    vi.stubGlobal('fetch', careful());
    await expect(ban()).rejects.toMatchObject({ code: 'ADMIN_PROOF_REQUIRED' });
  });

  it('is never asked twice for one press', async () => {
    const fetch = vi.fn(async () => answer(403, ASKED));
    vi.stubGlobal('fetch', fetch);
    const ask = vi.fn(async () => { keepProof({ proof: 'other', until: inMinutes(15) }); return true; });
    stop = whenAsked(ask);
    await expect(ban()).rejects.toMatchObject({ code: 'ADMIN_PROOF_REQUIRED' });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('the answer', () => {
  it('is kept until its time, and gone at sign-out', () => {
    keepProof({ proof: 'yes', until: inMinutes(15) });
    expect(proofNow()).toBe('yes');
    expect(proofNow(Date.now() + 16 * 60_000)).toBeNull();
    keepProof({ proof: 'yes', until: inMinutes(15) });
    clearAccessToken();
    expect(proofNow()).toBeNull();
    keepProof({ proof: 'yes', until: 'soon' });
    expect(proofNow()).toBeNull();
  });

  it('a session that ended while the box was open is renewed, and the answer sent again', async () => {
    const seen = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, '');
      seen.push(path);
      if (path.endsWith('/admin-session')) return answer(200, { success: true, accessToken: 'fresh' });
      return seen.length === 1 ? answer(401, { success: false, code: 'TOKEN_EXPIRED' }) : answer(200, { success: true, proof: 'yes', until: inMinutes(15) });
    }));
    await expect(auth.prove({ password: 'x' })).resolves.toMatchObject({ proof: 'yes' });
    expect(seen).toEqual(['/api/auth/admin-session/proof', '/api/auth/admin-session', '/api/auth/admin-session/proof']);
  });

  it('a wrong password is said, not sent again', async () => {
    const fetch = vi.fn(async () => answer(401, { success: false, code: 'PASSWORD_INVALID', message: 'That password is not right.' }));
    vi.stubGlobal('fetch', fetch);
    await expect(auth.prove({ password: 'x' })).rejects.toMatchObject({ message: 'That password is not right.' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
