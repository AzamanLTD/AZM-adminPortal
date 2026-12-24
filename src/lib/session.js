// src/lib/session.js — who a session from the server belongs to.
//
// Read from the signed token first: the login answer's `user` can lack role,
// username and email (authController.login's normal path answers with the
// lockout check's row). For display and routing only: the server checks every
// request itself.

/** @param {string} token @returns {any} */
function decodeJwtPayload(token) {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

/**
 * `access` is 'admin', or 'support' for someone with the support right who is
 * not an admin: their token opens the support desk and nothing else.
 * Anyone else is refused.
 * @param {any} session
 * @returns {{ token: string, access: 'admin'|'support', user: Record<string, any> }}
 */
export function readSession(session) {
  const token = session?.accessToken;
  if (!token) throw new Error('No access token returned from server');
  const payload = decodeJwtPayload(token);
  const fromSession = session.user || payload || {};
  const support = payload?.scope === 'support';
  if (!support && String(payload?.role || fromSession.role || '').toUpperCase() !== 'ADMIN') {
    throw new Error('Access denied. Admin credentials required.');
  }
  const access = support ? 'support' : 'admin';
  // A permission list the login answer may carry is not the server's word
  // on rights: only the rights read is.
  const { permissions: _ignored, ...rest } = fromSession;
  return {
    token,
    access,
    user: {
      ...rest,
      role: support ? 'USER' : 'ADMIN',
      access,
      id: payload?.id ?? fromSession.id,
      username: payload?.username ?? fromSession.username,
    },
  };
}
