// src/components/compliance/useRights.js
// What the signed-in admin may do on the compliance and merchant pages.
//
// The server checks a permission per action (requireEffectivePermission); the
// admin session does not say which the admin holds. So an action is offered
// until the session's own list (when it carries one) or the server says no,
// and a refusal, once heard, is remembered: the action is then shown as not
// available, with the server's words, instead of being offered again.
import { useCallback, useContext, useState } from 'react';
import { AuthContext } from '@/lib/AuthContext';
import { mayAct, refusalOf } from '@/lib/readers/compliance';

/**
 * @returns {{
 *   can: (permission: string) => boolean,
 *   why: (permission: string) => string | null,
 *   heard: (permission: string, error: any) => boolean,
 * }}
 */
export function useRights() {
  const auth = useContext(AuthContext);
  const [refused, setRefused] = useState(/** @type {Record<string, string>} */ ({}));
  const user = auth?.user ?? null;

  const can = useCallback((/** @type {string} */ permission) => mayAct(user, permission, refused), [user, refused]);

  const why = useCallback((/** @type {string} */ permission) => {
    if (refused[permission]) return refused[permission];
    if (!mayAct(user, permission)) return `Your admin role does not hold ${permission}.`;
    return null;
  }, [user, refused]);

  /** Remember a refusal for `permission` (and any it names). True when it was one. */
  const heard = useCallback((/** @type {string} */ permission, /** @type {any} */ error) => {
    const r = refusalOf(error);
    if (!r) return false;
    setRefused((m) => {
      /** @type {Record<string, string>} */
      const next = { ...m, [permission]: r.message };
      r.required.forEach((p) => { next[p] = r.message; });
      return next;
    });
    return true;
  }, []);

  return { can, why, heard };
}
