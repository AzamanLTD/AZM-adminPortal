// The rules of the page that sets a new password (src/pages/ResetPassword.jsx).

export const SUPPORT = 'support@azaman.me';
export const MIN_PASSWORD = 8;

/** The secret of a reset link (after the #), or null. @param {string} hash */
export const tokenIn = (hash) => /^#([A-Za-z0-9_-]{43})$/.exec(hash || '')?.[1] ?? null;

/**
 * What is wrong with the form, or null.
 * @param {{ code: string, password: string, again: string, totp: string }} form
 * @param {{ texted: boolean, asksCode: boolean }} wanted
 */
export function formProblem(form, { texted, asksCode }) {
  if (texted && !form.code.trim()) return 'Enter the code we texted you.';
  if (form.password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (form.password !== form.again) return 'The two passwords are not the same.';
  if (asksCode && !form.totp.trim()) return 'Enter your authenticator code.';
  return null;
}

/**
 * What the page does with a refusal: ask for the authenticator, say a link is
 * over, or say the server's words and keep the form.
 * @param {{ code?: string, message: string }} error
 * @param {{ texted: boolean, asksCode: boolean }} now
 * @returns {{ asksCode: boolean, ended: boolean, error: string }}
 */
export function afterRefusal(error, { texted, asksCode }) {
  // Being asked is not an error.
  if (error.code === 'RESET_TOTP_REQUIRED') return { asksCode: true, ended: false, error: '' };
  if (error.code === 'RESET_TOTP_DENIED') return { asksCode: true, ended: false, error: error.message };
  // A mistyped code can be typed again; a link that is over cannot.
  return { asksCode, ended: error.code === 'RESET_INVALID' && !texted, error: error.message };
}
