import React, { createContext, useState, useContext, useEffect, useCallback, useMemo, useRef } from 'react';
import api, { clearAccessToken } from './api';
import { connectAdminSocket, disconnectAdminSocket } from './adminSocket';
import { createRightsKeeper } from './rightsKeeper';
import { toast } from 'sonner';
import { readSession } from './session';
import { queryClientInstance } from './query-client';
import { SUPPORT_KEY, SUPPORT_ONLY } from './support';
import { clearDrafts } from './supportDrafts';

/** @typedef {{ success: boolean, message?: string, code?: string, statusCode?: number }} SignInResult */

/** @typedef {{
 * user: object | null,
 * isAuthenticated: boolean,
 * isLoadingAuth: boolean,
 * isLoadingPublicSettings: boolean,
 * authError: { type: string, message: string } | null,
 * appPublicSettings: unknown,
 * authChecked: boolean,
 * rightsState?: 'loading' | 'known' | 'unknown',
 * rightsError?: string | null,
 * retryRights?: () => void,
 * login: (email: string, password: string, totpToken?: string) => Promise<SignInResult>,
 * loginWithProvider?: (proof: { provider: string, idToken: string, password?: string, totpToken?: string }) => Promise<SignInResult>,
 * logout: () => Promise<void>,
 * navigateToLogin: () => void,
 * checkUserAuth: () => Promise<void>,
 * checkAppState: () => Promise<void>
 * }} AuthContextValue */
// Exported so a harness can stand in a signed-in admin without a server.
export const AuthContext = createContext(/** @type {AuthContextValue | null} */ (null));

/** A backup code opened this session: say what is left while they can act on it. */
function tellBackupCodeUsed(/** @type {number} */ left) {
  const description = left > 3 ? `You have ${left} left.`
    : `${left === 0 ? 'You have none left.' : `You have only ${left} left.`} Make new ones in System config, under Your two-step sign-in.`;
  (left > 3 ? toast.info : toast.warning)('You signed in with a backup code', { description, duration: 12_000 });
}

/** @type {import('./rightsKeeper').RightsSnapshot} */
const NOT_READ = { state: 'loading', role: null, permissions: null, error: null };

export const AuthProvider = ({ children }) => {
  const [sessionUser, setSessionUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  // The signed-in admin's effective role and permissions, from the server's
  // role assignment (lib/rightsKeeper). Every admin's account role is ADMIN,
  // so the session alone cannot tell a finance admin from a read-only one.
  // While they are not known, money and irreversible actions stay off
  // (lib/rights), the read is retried, and the desk says so.
  const [rights, setRights] = useState(NOT_READ);
  const keeper = useRef(/** @type {ReturnType<typeof createRightsKeeper> | null} */ (null));
  if (!keeper.current) {
    keeper.current = createRightsKeeper({ load: () => api.admin.myPermissions(), onChange: setRights });
  }

  const applySession = useCallback(async (session) => {
    const { token, access, user } = readSession(session);

    // Session restoration does not pass through api.auth.login(), so it must
    // explicitly establish the realtime handshake after the fresh access JWT
    // has been validated. connectAdminSocket also rotates credentials on an
    // already-connected singleton when the backend issues a fresh access JWT.
    // A support person has no admin feed.
    if (access === 'admin') connectAdminSocket(token);

    setSessionUser(user);
    setIsAuthenticated(true);
    setAuthError(null);

    if (access === 'admin') {
      // A restored session reads the rights again.
      await keeper.current?.start();
    } else {
      // Their session opens the support desk only, so there are no admin
      // rights to read, and the portal shows that desk only (App.jsx).
      keeper.current?.stop();
      setRights(SUPPORT_ONLY);
    }
  }, []);

  const checkAuth = useCallback(async () => {
    setIsLoadingAuth(true);
    try {
      // No localStorage token is trusted. The backend validates and rotates the
      // HttpOnly refresh cookie, then returns a short-lived access JWT.
      const session = await api.auth.restore();
      await applySession(session);
    } catch (error) {
      keeper.current?.stop();
      setRights(NOT_READ);
      clearAccessToken();
      disconnectAdminSocket();
      setSessionUser(null);
      setIsAuthenticated(false);
      setAuthError({ type: 'auth_required', message: error.message || 'Please log in' });
    } finally {
      setIsLoadingAuth(false);
    }
  }, [applySession]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // The window back in use: read the rights again (lib/rightsKeeper decides
  // whether the last read is old enough).
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const onFocus = () => { keeper.current?.focus(); };
    const onVisible = () => { if (document.visibilityState === 'visible') onFocus(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticated]);

  useEffect(() => () => keeper.current?.stop(), []);

  const enter = async (/** @type {Promise<any>} */ asked) => {
    try {
      const data = await asked;
      if (!data.success) throw new Error(data.message || 'Login failed');
      await applySession(data);
      if (typeof data.backupCodesLeft === 'number') tellBackupCodeUsed(data.backupCodesLeft);
      return { success: true };
    } catch (error) {
      return { success: false, message: error.message, code: error.code, statusCode: error.statusCode };
    }
  };
  const login = (email, password, totpToken) => enter(api.auth.login(email, password, totpToken));
  const loginWithProvider = (proof) => enter(api.auth.loginWithProvider(proof));

  const logout = async () => {
    try {
      await api.auth.logout();
    } finally {
      // Revoke the REST session and immediately tear down the authenticated
      // admin_spy socket. Keeping it alive after logout would leave the old
      // authenticated connection subscribed to privileged realtime data.
      keeper.current?.stop();
      setRights(NOT_READ);
      disconnectAdminSocket();
      // The next person here must not find this one's desk or unsent answers.
      queryClientInstance.removeQueries({ queryKey: SUPPORT_KEY });
      clearDrafts();
      setSessionUser(null);
      setIsAuthenticated(false);
      setAuthError({ type: 'auth_required', message: 'Logged out' });
    }
  };

  const retryRights = useCallback(() => { keeper.current?.refresh(); }, []);

  // The admin as the pages see them: the session, and the rights as far as
  // they are known (lib/rights reads `rights` and `permissions`).
  const user = useMemo(() => (sessionUser ? {
    ...sessionUser,
    rights: rights.state,
    ...(rights.state === 'known' ? { adminRole: rights.role, permissions: rights.permissions } : {}),
  } : null), [sessionUser, rights]);

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings: null,
      authChecked: !isLoadingAuth,
      rightsState: rights.state,
      rightsError: rights.error,
      retryRights,
      login,
      loginWithProvider,
      logout,
      navigateToLogin: () => {},
      checkUserAuth: checkAuth,
      checkAppState: checkAuth,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
