/**
 * The backend this portal talks to: one place, used by the API client, the
 * admin socket and anything that prints a backend address.
 *
 * VITE_API_URL wins when it is set. Otherwise a production build talks to the
 * live server, and everything else (npm run dev, vite preview of a dev build,
 * tests) talks to a backend on this machine: a development session must never
 * reach the live server by leaving a variable unset.
 */
export const PRODUCTION_API_URL = 'https://azm-backend-9o0b.onrender.com';
export const DEVELOPMENT_API_URL = 'http://localhost:3000';

/**
 * @param {{ VITE_API_URL?: string, PROD?: boolean }} env
 * @returns {string}
 */
export function resolveApiBaseUrl(env) {
  const configured = typeof env?.VITE_API_URL === 'string' ? env.VITE_API_URL.trim() : '';
  if (configured) return configured.replace(/\/+$/, '');
  return env?.PROD ? PRODUCTION_API_URL : DEVELOPMENT_API_URL;
}

export const API_BASE_URL = resolveApiBaseUrl(import.meta.env);
