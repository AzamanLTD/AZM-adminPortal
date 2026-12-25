// @vitest-environment jsdom
// Getting into the admin portal: Google and Apple, a backup code in place of
// the authenticator, a new password for a forgotten one, and making the codes.
// The provider's own window and the server are stood in for; what the pages
// send and do with the answers is the real thing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const popup = vi.hoisted(() => vi.fn());
const made = vi.hoisted(() => ({ persistence: '', signOut: vi.fn(async () => {}) }));
vi.mock('firebase/app', () => ({ initializeApp: vi.fn(() => ({})) }));
vi.mock('firebase/auth', () => ({
  initializeAuth: (/** @type {any} */ _app, /** @type {any} */ options) => { made.persistence = options.persistence; return {}; },
  inMemoryPersistence: 'memory',
  browserPopupRedirectResolver: 'popup',
  GoogleAuthProvider: class { id = 'google'; setCustomParameters() {} },
  OAuthProvider: class { /** @param {string} id */ constructor(id) { this.id = id; } addScope() {} },
  signInWithPopup: (/** @type {any} */ _auth, /** @type {any} */ way) => popup(way.id),
  signOut: made.signOut,
}));
vi.mock('@/lib/adminSocket', () => ({ connectAdminSocket: vi.fn(), updateAdminSocketToken: vi.fn(), disconnectAdminSocket: vi.fn() }));
vi.mock('sonner', async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }) };
});

import { toast } from 'sonner';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { setAccessToken } from '@/lib/api';
import { askProvider, offeredProviders } from '@/lib/providerSignIn';
import BackupCodes, { CodesOnce } from '@/components/system/BackupCodes';
import Login from './Login';
import ResetPassword from './ResetPassword';

const LOGIN = '/api/auth/admin-session/login';
const SSO = '/api/auth/admin-session/sso';
const ASK = '/api/auth/password-reset';
const OPTIONS = `${ASK}/options?place=admin`;
const CONFIRM = `${ASK}/confirm`;
const CODES = '/api/security/2fa/backup-codes';
const TOKEN = 'a'.repeat(43);
const VALUES = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID'];

const access = (/** @type {object} */ claims) => `h.${btoa(JSON.stringify(claims))}.s`;
const ADMIN = { success: true, accessToken: access({ id: 1, role: 'ADMIN', username: 'ops' }) };

/** @type {Array<{ key: string, body: any }>} */
let sent = [];
/** Answers by path (or "VERB path"); a list is given out one by one. Anything else is a 404. */
function server(/** @type {Record<string, any>} */ answers) {
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const key = `${init.method || 'GET'} ${path}`;
    sent.push({ key, body: init.body ? JSON.parse(init.body) : null });
    const found = answers[key] ?? answers[path];
    const [status, body] = !found ? [404, { message: 'Not found' }] : Array.isArray(found[0]) ? found.shift() : found;
    return { ok: status < 400, status, statusText: '', json: async () => body };
  }));
}
const bodies = (/** @type {string} */ path) => sent.filter((s) => s.key.endsWith(` ${path}`) && s.body).map((s) => s.body);

function configure(/** @type {string} */ providers = 'google') {
  for (const k of VALUES) vi.stubEnv(`VITE_FIREBASE_${k}`, 'public-value');
  vi.stubEnv('VITE_SSO_PROVIDERS', providers);
}
const show = (/** @type {any} */ page) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>,
);
const Who = () => { const { isAuthenticated } = useAuth(); return isAuthenticated ? <p>Inside</p> : <Login />; };
const signIn = () => show(<AuthProvider><Who /></AuthProvider>);
const press = (/** @type {string} */ name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (/** @type {string|RegExp} */ label, /** @type {string} */ value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  popup.mockReset().mockResolvedValue({ user: { getIdToken: async () => 'proof-1' } });
  for (const k of VALUES) vi.stubEnv(`VITE_FIREBASE_${k}`, '');
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  setAccessToken(null);
  window.history.replaceState(null, '', '/');
});

describe('Google and Apple', () => {
  it('no button without the four values, Google with them, Apple only when named', () => {
    server({});
    expect(offeredProviders()).toEqual([]);
    signIn();
    expect(screen.queryByRole('button', { name: /Continue with/ })).toBeNull();
    configure();
    expect(offeredProviders()).toEqual(['google']);
    configure('google, apple');
    expect(offeredProviders()).toEqual(['google', 'apple']);
  });

  it('an existing admin comes in, and nothing is kept in the browser', async () => {
    configure();
    server({ [SSO]: [200, ADMIN] });
    signIn();
    press('Continue with Google');
    await screen.findByText('Inside');
    expect(bodies(SSO)).toEqual([{ provider: 'google', idToken: 'proof-1' }]);
    expect(made.persistence).toBe('memory');
    expect(made.signOut).toHaveBeenCalled();
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });

  it('someone who is not an admin is refused in the server\'s words', async () => {
    configure();
    server({ [SSO]: [403, { success: false, code: 'ADMIN_REQUIRED', message: 'This sign-in does not belong to an Azaman admin.' }] });
    signIn();
    press('Continue with Google');
    await screen.findByText('This sign-in does not belong to an Azaman admin.');
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(screen.queryByText('Inside')).toBeNull();
  });

  it('asks for the password and the authenticator, and sends the same proof with them', async () => {
    configure();
    server({ [SSO]: [
      [403, { code: 'SSO_LINK_AND_TOTP_REQUIRED', message: 'x' }],
      [403, { code: 'SSO_LINK_DENIED', message: 'That password is not right.' }],
      [403, { code: 'SSO_TOTP_DENIED', message: 'Use a fresh authenticator code and try again.' }],
      [200, ADMIN],
    ] });
    signIn();
    press('Continue with Google');
    for (const words of [null, 'That password is not right.', 'Use a fresh authenticator code and try again.']) {
      if (words) await screen.findByText(words); else await screen.findByLabelText('Azaman password');
      // Both questions stay open whichever answer was wrong.
      type('Azaman password', 'a-long-one');
      type('Authenticator code', '123456');
      press('Continue');
      await waitFor(() => expect(screen.queryByText(words || 'nothing yet')).toBeNull());
    }
    await screen.findByText('Inside');
    expect(bodies(SSO).at(-1)).toEqual({ provider: 'google', idToken: 'proof-1', password: 'a-long-one', totpToken: '123456' });
    expect(popup).toHaveBeenCalledTimes(1);
  });

  it('an older server, a closed window and a blocked one are said plainly', async () => {
    configure();
    server({});
    signIn();
    press('Continue with Google');
    await screen.findByText('Google sign-in is not ready yet. Use your email and password.');
    popup.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' });
    expect(await askProvider('google')).toBeNull();
    popup.mockRejectedValueOnce({ code: 'auth/unauthorized-domain' });
    await expect(askProvider('google')).rejects.toThrow('not set up for this web address');
  });
});

describe('a backup code at sign-in', () => {
  it('is typed where the authenticator code is, and the admin is told what is left', async () => {
    server({ [LOGIN]: [[403, { code: 'SSO_TOTP_REQUIRED', message: 'x' }], [200, { ...ADMIN, backupCodesLeft: 2 }]] });
    signIn();
    type('Email', 'ops@example.com');
    type('Password', 'a-long-one');
    press('Sign in');
    const code = await screen.findByLabelText('Authenticator code');
    expect(code.getAttribute('inputmode')).toBeNull();
    type('Authenticator code', 'k7m2q 9xr4t ');
    press('Continue');
    await screen.findByText('Inside');
    expect(bodies(LOGIN).at(-1)).toEqual({ email: 'ops@example.com', password: 'a-long-one', totpToken: 'k7m2q 9xr4t' });
    expect(toast.warning).toHaveBeenCalledWith('You signed in with a backup code', expect.objectContaining({ description: expect.stringContaining('only 2 left') }));
  });
});

describe('a forgotten password', () => {
  it('the sign-in page leads to it', () => {
    server({});
    signIn();
    expect(screen.getByRole('link', { name: 'Forgot your password?' }).getAttribute('href')).toBe('/reset-password');
  });

  it.each([['nothing can be sent', { [OPTIONS]: [200, { email: false, text: false }] }], ['the server is older', {}]])('says so and gives support when %s', async (_why, answers) => {
    server(answers);
    show(<ResetPassword />);
    await screen.findByText('We cannot send a reset link or a code yet.');
    expect(screen.getByRole('link', { name: 'support@azaman.me' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('a failed load is not shown as nothing to send', async () => {
    server({ [OPTIONS]: [500, { message: 'x' }] });
    show(<ResetPassword />);
    await screen.findByTestId('reset-failed');
    expect(screen.queryByText(/We cannot send/)).toBeNull();
  });

  it('asks for a link for this portal and repeats the server\'s words', async () => {
    server({ [OPTIONS]: [200, { email: true, text: false }], [ASK]: [202, { message: 'If that is an account, a link is on its way.' }] });
    show(<ResetPassword />);
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: ' ops@example.com ' } });
    expect(screen.queryByText('Use my phone number instead')).toBeNull();
    press('Email me a link');
    await screen.findByText('If that is an account, a link is on its way.');
    expect(bodies(ASK)).toEqual([{ channel: 'email', email: 'ops@example.com', place: 'admin' }]);
  });

  it('a link sets the password, with the authenticator when asked, and its secret leaves the address', async () => {
    window.history.replaceState(null, '', `/reset-password#${TOKEN}`);
    server({ [CONFIRM]: [[403, { code: 'RESET_TOTP_REQUIRED', message: 'x' }], [403, { code: 'RESET_TOTP_DENIED', message: 'That code is not right.' }], [200, { success: true }]] });
    show(<ResetPassword />);
    expect(window.location.hash).toBe('');
    type('New password', 'a-new-one-1');
    type('New password again', 'a-new-one-2');
    press('Save new password');
    expect(screen.getByRole('alert').textContent).toMatch(/not the same/);
    expect(sent).toEqual([]);
    type('New password again', 'a-new-one-1');
    press('Save new password');
    await screen.findByLabelText('Authenticator code');
    expect(screen.queryByRole('alert')).toBeNull();
    type('Authenticator code', '000000');
    press('Save new password');
    await screen.findByText('That code is not right.');
    type('Authenticator code', 'K7M2Q-9XR4T');
    press('Save new password');
    await screen.findByText('Password changed');
    expect(bodies(CONFIRM).at(-1)).toEqual({ token: TOKEN, newPassword: 'a-new-one-1', totpToken: 'K7M2Q-9XR4T' });
  });

  it('a link that is over offers a new one; a mistyped code can be typed again', async () => {
    const over = [400, { code: 'RESET_INVALID', message: 'That link or code is wrong, was used or is too old.' }];
    window.history.replaceState(null, '', `/reset-password#${TOKEN}`);
    server({ [CONFIRM]: over, [OPTIONS]: [200, { email: false, text: true }], [ASK]: [202, { message: 'A code is on its way.', requestId: 'r-1' }] });
    show(<ResetPassword />);
    type('New password', 'a-new-one-1');
    type('New password again', 'a-new-one-1');
    press('Save new password');
    await screen.findByText(/was used or is too old/);
    expect(screen.queryByLabelText('New password')).toBeNull();
    press('Ask for a new link');
    fireEvent.change(await screen.findByLabelText('Phone number'), { target: { value: '0240000000' } });
    press('Text me a code');
    fireEvent.change(await screen.findByLabelText('Code from the text'), { target: { value: '12345678' } });
    type('New password', 'a-new-one-1');
    type('New password again', 'a-new-one-1');
    press('Save new password');
    await screen.findByText(/was used or is too old/);
    expect(screen.getByLabelText('Code from the text')).toBeTruthy();
    expect(bodies(CONFIRM).at(-1)).toEqual({ requestId: 'r-1', code: '12345678', newPassword: 'a-new-one-1' });
  });
});

describe('backup codes in System config', () => {
  const TEN = Array.from({ length: 10 }, (_, i) => `AAAA${i}-BBBBB`);

  it('are made with a fresh code and handed over once', async () => {
    const onMade = vi.fn();
    server({ [`GET ${CODES}`]: [200, { success: true, authenticatorOn: true, left: 0, total: 10 }], [`POST ${CODES}`]: [[400, { message: 'That code is not right.' }], [201, { success: true, backupCodes: TEN }]] });
    show(<BackupCodes onMade={onMade} />);
    fireEvent.change(await screen.findByLabelText(/A current code/), { target: { value: '111111' } });
    press('Make backup codes');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('That code is not right.'));
    expect(onMade).not.toHaveBeenCalled();
    type(/A current code/, '222222');
    press('Make backup codes');
    await waitFor(() => expect(onMade).toHaveBeenCalledWith(TEN));
    expect(bodies(CODES)).toEqual([{ token: '111111' }, { token: '222222' }]);
  });

  it('can be copied, and a browser that will not copy is said', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('no'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    show(<CodesOnce codes={TEN} onKept={vi.fn()} />);
    for (const code of TEN) expect(screen.getByText(code)).toBeTruthy();
    press('Copy');
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(writeText).toHaveBeenCalledWith(TEN.join('\n'));
    press('Copy');
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('says when few are left; an older server shows nothing; a failed load is not none', async () => {
    server({ [`GET ${CODES}`]: [200, { success: true, authenticatorOn: true, left: 2, total: 10 }] });
    show(<BackupCodes onMade={vi.fn()} />);
    await screen.findByText(/You have 2 backup codes left\..*Make new ones soon\./);
    cleanup();
    server({});
    const { container } = show(<BackupCodes onMade={vi.fn()} />);
    await waitFor(() => expect(container.textContent).toBe(''));
    cleanup();
    server({ [`GET ${CODES}`]: [500, { message: 'x' }] });
    show(<BackupCodes onMade={vi.fn()} />);
    await screen.findByTestId('backup-codes-failed');
    expect(screen.queryByText(/You have no backup codes/)).toBeNull();
  });
});
