// Signing in as an admin with an authenticator: what goes to the server, and
// what the page does with its answers.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./adminSocket', () => ({ connectAdminSocket: vi.fn(), updateAdminSocketToken: vi.fn(), disconnectAdminSocket: vi.fn() }));

import { auth, setAccessToken } from './api';
import { nextSignInStep } from './signInStep';

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
afterEach(() => { vi.unstubAllGlobals(); setAccessToken(null); });

describe('the request', () => {
  it('carries the code only when there is one', async () => {
    const fetch = vi.fn(async () => answer(200, { success: true, accessToken: 'a' }));
    vi.stubGlobal('fetch', fetch);
    await auth.login('ops@example.com', 'secret');
    await auth.login('ops@example.com', 'secret', '123456');
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
      { email: 'ops@example.com', password: 'secret' },
      { email: 'ops@example.com', password: 'secret', totpToken: '123456' },
    ]);
  });

  it('a refusal keeps the server\'s code and words, and is sent once', async () => {
    const fetch = vi.fn(async () => answer(403, { success: false, code: 'SSO_TOTP_REQUIRED', message: 'Enter your authenticator code.' }));
    vi.stubGlobal('fetch', fetch);
    await expect(auth.login('ops@example.com', 'secret')).rejects.toMatchObject({ code: 'SSO_TOTP_REQUIRED', message: 'Enter your authenticator code.' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('the page after an answer', () => {
  it('asks for the code, and does not call that an error', () => {
    expect(nextSignInStep({ success: false, code: 'SSO_TOTP_REQUIRED', message: 'Enter your authenticator code.' })).toEqual({ asksCode: true, error: '' });
  });
  it('keeps asking after a wrong code', () => {
    expect(nextSignInStep({ success: false, code: 'SSO_TOTP_DENIED', message: 'Use a fresh authenticator code and try again.' }))
      .toEqual({ asksCode: true, error: 'Use a fresh authenticator code and try again.' });
  });
  it('starts again after anything else', () => {
    expect(nextSignInStep({ success: false, message: 'Account temporarily locked.' })).toEqual({ asksCode: false, error: 'Account temporarily locked.' });
    expect(nextSignInStep({ success: true })).toEqual({ asksCode: false, error: '' });
  });
});
