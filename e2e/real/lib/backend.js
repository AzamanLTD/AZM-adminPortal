// e2e/real/lib/backend.js
// The suite's own calls to the backend under test, from Node: signing in as
// each admin, reading what a page should show, and creating the admins the
// suite needs through the server's own routes. Test infrastructure only.
//
// The backend limits requests per client address (60 a minute on the admin
// routes, 5 a minute on /api/auth). It takes the address from
// X-Forwarded-For ('trust proxy' 1), so each "lane" here is a made-up address
// of its own: the suite's many sign-ins stand for many admins on many
// machines, and one admin's own pace is never limited by another's.

import fs from 'node:fs';
import { REAL_API_URL, credentials, stateFile } from './env.js';
import { requireSeededDatabase } from './seedMarker.js';
import { freshCode } from './totp.js';

let laneCounter = 0;
/** A client address no earlier request used. */
export function freshLane() {
  laneCounter += 1;
  const n = (process.pid % 200) * 1000 + laneCounter;
  return `10.${100 + Math.floor(n / 65536) % 100}.${Math.floor(n / 256) % 256}.${n % 256}`;
}

/**
 * One HTTP call to the backend.
 * @param {string} method
 * @param {string} path
 * @param {{ token?: string|null, body?: unknown, lane?: string, headers?: Record<string, string> }} [opts]
 * @returns {Promise<{ status: number, body: any }>}
 */
export async function call(method, path, { token = null, body, lane, headers = {} } = {}) {
  const res = await fetch(`${REAL_API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': lane || freshLane(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  return { status: res.status, body: json };
}

/**
 * Sign in through the admin session route, as the portal does.
 * @param {string} email @param {string} password
 */
export async function signIn(email, password) {
  const r = await call('POST', '/api/auth/admin-session/login', { body: { email, password } });
  if (r.status !== 200 || !r.body.accessToken) {
    const err = new Error(`Sign-in as ${email} refused: ${r.status} ${r.body.message || ''}`);
    /** @type {any} */ (err).status = r.status;
    throw err;
  }
  return { token: r.body.accessToken, user: r.body.user };
}

/** An admin the suite signs in as, holding its own session. */
export class Admin {
  /** @param {{ key: string, email: string, password: string, role: string, username?: string }} who */
  constructor(who) {
    Object.assign(this, who);
    /** @type {string|null} */ this.token = null;
    /** @type {number|null} */ this.id = null;
    /** @type {string|null} */ this.totpSecret = null;
    /** @type {Set<number>} */ this.spentSteps = new Set();
    this.lane = freshLane();
  }

  /**
   * One sign-in: the password, and the authenticator code if the server asks.
   * @param {string} path @param {string} [lane]
   */
  async signInAt(path, lane) {
    const { email, password } = /** @type {any} */ (this);
    const r = await call('POST', path, { body: { email, password }, lane });
    if (r.body.code !== 'SSO_TOTP_REQUIRED' || !this.totpSecret) return r;
    return call('POST', path, { body: { email, password, totpToken: await this.code() }, lane });
  }

  /**
   * Sign in through the admin session route, as the portal does. If the
   * server refuses this admin there (see portalLoginRefusal), sign in through
   * the general login route so the rest of the suite can still act as it.
   */
  async signIn() {
    const r = await this.signInAt('/api/auth/admin-session/login', this.lane);
    if (r.status === 200 && r.body.accessToken) {
      this.token = r.body.accessToken;
      this.id = r.body.user?.id ?? this.id;
      this.portalLoginRefusal = null;
      return this;
    }
    if (r.status === 429) { this.lane = freshLane(); return this.signIn(); }
    /** @type {{status: number, message: string}|null} */
    this.portalLoginRefusal = { status: r.status, message: String(r.body.message || '') };
    const g = await this.generalLogin();
    this.token = g.accessToken;
    this.id = g.user?.id ?? this.id;
    return this;
  }

  /** The general login route: an access token and a refresh token. */
  async generalLogin() {
    const me = /** @type {any} */ (this);
    const g = await this.signInAt('/api/auth/login');
    if (g.status !== 200 || !g.body.accessToken) throw new Error(`Sign-in as ${me.email} refused: ${g.status} ${g.body.message || ''}`);
    return g.body;
  }

  /** @param {string} method @param {string} path @param {unknown} [body] */
  async call(method, path, body) {
    if (!this.token) await this.signIn();
    let r = await call(method, path, { token: this.token, body, lane: this.lane });
    if (r.status === 401 && !(body && typeof body === 'object' && ('totpToken' in body || 'password' in body))) {
      await this.signIn();
      r = await call(method, path, { token: this.token, body, lane: this.lane });
    }
    if (r.status === 429) {
      this.lane = freshLane();
      r = await call(method, path, { token: this.token, body, lane: this.lane });
    }
    return r;
  }

  /** @param {string} path */
  async get(path) {
    const r = await this.call('GET', path);
    if (r.status !== 200) throw new Error(`GET ${path} as ${/** @type {any} */ (this).key}: ${r.status} ${r.body.message || ''}`);
    return r.body;
  }

  /** A code the server has not seen from this admin (remembered across runs). */
  async code() {
    if (!this.totpSecret) throw new Error(`${/** @type {any} */ (this).key} has no authenticator.`);
    const state = readState();
    const email = /** @type {any} */ (this).email;
    for (const s of state[email]?.spent || []) this.spentSteps.add(s);
    const code = await freshCode(this.totpSecret, this.spentSteps);
    state[email] = { ...(state[email] || {}), totpSecret: this.totpSecret, spent: [...this.spentSteps].sort((a, b) => b - a).slice(0, 8) };
    writeState(state);
    return code;
  }

  /** Mark a step as used by someone other than this helper (a code typed into a page). @param {number} step */
  spend(step) {
    this.spentSteps.add(step);
    const state = readState();
    const email = /** @type {any} */ (this).email;
    state[email] = { ...(state[email] || {}), spent: [...this.spentSteps].sort((a, b) => b - a).slice(0, 8) };
    writeState(state);
  }
}

// ── the admins the suite needs ───────────────────────────────────────────────

/** @typedef {'super'|'financeTotp'|'financePwd'|'compliance'|'support'|'readonly'} AdminKey */
export const STAFF = /** @type {const} */ ([
  { key: 'financeTotp', role: 'FINANCE_ADMIN', local: 'real-finance-a', username: 'real_finance_a', totp: true },
  { key: 'financePwd', role: 'FINANCE_ADMIN', local: 'real-finance-b', username: 'real_finance_b', totp: false },
  { key: 'compliance', role: 'COMPLIANCE_ADMIN', local: 'real-compliance', username: 'real_compliance', totp: false },
  { key: 'support', role: 'SUPPORT_ADMIN', local: 'real-support', username: 'real_support', totp: false },
  { key: 'readonly', role: 'READ_ONLY_ADMIN', local: 'real-readonly', username: 'real_readonly', totp: false },
]);

function readState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; }
}
/** @param {object} state */
function writeState(state) {
  fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2));
}

/**
 * Every admin the suite signs in as, made through the server's own routes the
 * first time: register the account, make it an ADMIN (users.role_change, the
 * super admin's), give it its role (the role-management route), and for the
 * first finance admin enrol an authenticator through the 2FA routes.
 * @returns {Promise<Record<AdminKey, Admin>>}
 */
export async function provisionAdmins() {
  // Nothing is written (not even a sign-in) to a database the seed did not make.
  await requireSeededDatabase(REAL_API_URL);
  const c = credentials();
  const state = readState();
  const superAdmin = new Admin({ key: 'super', email: c.superEmail, password: c.superPassword, role: 'SUPER_ADMIN' });
  await superAdmin.signIn();

  const roster = await superAdmin.get('/api/admin/rbac/admins');
  /** @type {Record<string, Admin>} */
  const out = { super: superAdmin };

  for (const s of STAFF) {
    const email = `${s.local}@${c.staffDomain}`;
    const admin = new Admin({ key: s.key, email, password: c.staffPassword, role: s.role, username: s.username });
    let row = roster.admins.find((/** @type {any} */ a) => a.email === email);
    if (!row) {
      const reg = await call('POST', '/api/auth/register', { body: { username: s.username, email, password: c.staffPassword } });
      // An earlier, interrupted run may have registered it already.
      const already = /already registered|already exists/i.test(String(reg.body?.message || ''));
      if (reg.status >= 300 && !already) throw new Error(`Register ${email}: ${reg.status} ${JSON.stringify(reg.body)}`);
      const found = await superAdmin.get(`/api/admin/users?page=1&search=${encodeURIComponent(s.username)}`);
      const user = (found.data?.users || found.users || []).find((/** @type {any} */ u) => u.email === email);
      if (!user) throw new Error(`${email} was registered but the users list does not show it.`);
      const promote = await superAdmin.call('POST', `/api/admin/users/${user.id}/role`, { role: 'ADMIN' });
      if (promote.status !== 200) throw new Error(`Make ${email} an admin: ${promote.status} ${promote.body.message}`);
      row = { id: user.id, effectiveRole: 'ADMIN' };
    }
    if (row.effectiveRole !== s.role) {
      const assign = await superAdmin.call('POST', `/api/admin/rbac/admins/${row.id}/role`, { role: s.role });
      if (assign.status !== 200) throw new Error(`Give ${email} ${s.role}: ${assign.status} ${assign.body.message}`);
    }
    admin.id = row.id;
    // Known from an earlier run: the server asks for its code at sign-in.
    if (s.totp) admin.totpSecret = state[email]?.totpSecret || null;
    await admin.signIn();

    if (s.totp) {
      const status = await admin.get('/api/admin/2fa/status');
      if (status.enabled && state[email]?.totpSecret) {
        admin.totpSecret = state[email].totpSecret;
      } else {
        if (status.enabled) {
          throw new Error(`${email} has an authenticator the suite does not know (state file ${stateFile()} lost). Reset the local database copy.`);
        }
        const setup = await admin.call('POST', '/api/admin/2fa/setup');
        if (setup.status !== 200 || !setup.body.secret) throw new Error(`2FA setup for ${email}: ${setup.status} ${setup.body.message}`);
        admin.totpSecret = setup.body.secret;
        const verify = await admin.call('POST', '/api/admin/2fa/verify', { token: await admin.code() });
        if (verify.status !== 200) throw new Error(`2FA verify for ${email}: ${verify.status} ${verify.body.message}`);
        const now = readState();
        now[email] = { ...(now[email] || {}), totpSecret: admin.totpSecret };
        writeState(now);
      }
    }
    out[s.key] = admin;
  }
  return /** @type {Record<AdminKey, Admin>} */ (out);
}
