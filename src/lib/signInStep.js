// What the sign-in page shows after the server's answer. An admin who switched
// the authenticator on is asked for its code once the password is right
// (POST /api/auth/admin-session/login answers 403 SSO_TOTP_REQUIRED); the same
// email and password are then sent again with the code. Google and Apple
// (POST /api/auth/admin-session/sso) can be asked for the code, for the
// account's password the first time the two are connected, or for both.

const ASKS = {
  SSO_LINK_REQUIRED: { asksCode: false, asksPassword: true },
  SSO_LINK_AND_TOTP_REQUIRED: { asksCode: true, asksPassword: true },
  SSO_TOTP_REQUIRED: { asksCode: true },
};

/**
 * @param {{ success: boolean, code?: string, message?: string, statusCode?: number }} result
 * @param {{ asksCode?: boolean, asksPassword?: boolean }} [asked] what was being asked
 * @param {string} [provider] the name of the provider used ("Google"), if one was
 * @returns {{ asksCode: boolean, asksPassword?: boolean, error: string }}
 */
export function nextSignInStep(result, asked = {}, provider) {
  if (result.success) return { asksCode: false, error: '' };
  // Being asked is not an error.
  if (ASKS[result.code]) return { ...ASKS[result.code], error: '' };
  // A server from before this sign-in.
  if (provider && result.statusCode === 404) return { asksCode: false, error: `${provider} sign-in is not ready yet. Use your email and password.` };
  // A wrong or used answer: the same questions stay open. Anything else, such
  // as a locked account, starts again.
  const error = result.message || 'Sign-in failed. Try again.';
  if (result.code === 'SSO_TOTP_DENIED') return { ...asked, asksCode: true, error };
  if (result.code === 'SSO_LINK_DENIED') return { asksCode: Boolean(asked.asksCode), asksPassword: true, error };
  return { asksCode: false, error };
}

/** What is being asked, in words. @param {{ asksCode?: boolean, asksPassword?: boolean }} step */
export function askedWords({ asksCode, asksPassword }) {
  if (asksPassword) return `This account already has a password${asksCode ? ' and an authenticator. Enter both once to connect them.' : '. Enter it once to connect the two.'}`;
  return asksCode ? 'Enter the code from your authenticator app.' : 'Admin access only';
}
