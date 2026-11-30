// e2e/real/lib/env.js
// What the real-backend suite is pointed at. Test infrastructure only.
//
//   REAL_API_URL          the backend under test (required; the suite is skipped without it).
//                         Only an address on this machine is accepted: the suite
//                         never talks to a live server.
//   REAL_SUPER_EMAIL      an admin the bootstrap script made SUPER_ADMIN
//   REAL_SUPER_PASSWORD
//   REAL_STAFF_PASSWORD   the password the suite gives the admins it creates
//   REAL_STAFF_DOMAIN     the e-mail domain of those admins (default azm.local)
//   REAL_STATE_FILE       where the suite keeps what it must remember between
//                         runs (the authenticator secret it enrolled); default
//                         a file in the system temp folder named after the URL
//   CHROME_PATH           a Chrome or Edge to drive (found in the usual places otherwise)

import os from 'node:os';
import path from 'node:path';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export const REAL_API_URL = (process.env.REAL_API_URL || '').trim().replace(/\/+$/, '');
export const enabled = REAL_API_URL !== '';

if (enabled) {
  let host = '';
  try { host = new URL(REAL_API_URL).hostname; } catch { /* reported below */ }
  if (!LOOPBACK.has(host)) {
    throw new Error(`REAL_API_URL must be a backend on this machine (got "${REAL_API_URL}"). The suite never calls a live server.`);
  }
}

/** @param {string} name */
function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see e2e/real/lib/env.js).`);
  return v;
}

export const credentials = () => ({
  superEmail: required('REAL_SUPER_EMAIL'),
  superPassword: required('REAL_SUPER_PASSWORD'),
  staffPassword: required('REAL_STAFF_PASSWORD'),
  staffDomain: process.env.REAL_STAFF_DOMAIN || 'azm.local',
});

export const stateFile = () => process.env.REAL_STATE_FILE
  || path.join(os.tmpdir(), `azaman-admin-real-${REAL_API_URL.replace(/[^a-z0-9]+/gi, '-')}.json`);
