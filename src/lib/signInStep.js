// What the sign-in page shows after the server's answer. An admin who switched
// the authenticator on is asked for its code once the password is right
// (POST /api/auth/admin-session/login answers 403 SSO_TOTP_REQUIRED); the same
// email and password are then sent again with the code.

/**
 * @param {{ success: boolean, code?: string, message?: string }} result
 * @returns {{ asksCode: boolean, error: string }}
 */
export function nextSignInStep(result) {
  if (result.success) return { asksCode: false, error: '' };
  // Being asked is not an error.
  if (result.code === 'SSO_TOTP_REQUIRED') return { asksCode: true, error: '' };
  // A wrong or used code: the question stays open. Anything else, such as a
  // locked account, starts again.
  return { asksCode: result.code === 'SSO_TOTP_DENIED', error: result.message || 'Sign-in failed. Try again.' };
}
