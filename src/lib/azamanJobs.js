// src/lib/azamanJobs.js
// =============================================================================
// The people who run Azaman from this portal, each with one job. A job is a
// server role; what it allows is the server's own list, in the server's words.
//
// Routes (backend api_contract.md, /admin/rbac). Reading the list and every
// change need an administrator whose job is Everything (SUPER_ADMIN):
//   GET  /api/admin/rbac/roles                  → { roles: { <ROLE>: { job, can, cannot } } }
//   GET  /api/admin/rbac/admins                 → { admins }, or 403 with teamHasLeader
//   POST /api/admin/rbac/admins                 { userId, role, reason } → 201 { admin }
//   POST /api/admin/rbac/admins/:id/role        { role, reason }
//   POST /api/admin/rbac/admins/:id/deprovision { reason }
// Each change also carries `totpToken` or `password`.
//
// A reader answers null for a shape it does not recognise: a failure to read,
// never an empty list.
// =============================================================================
import { apiRequest as request } from './api';
import { readPerson } from './azamanTeam';

export const JOBS_KEY = ['admin', 'rbac', 'admins'];
export const JOB_LIST_KEY = ['admin', 'rbac', 'roles'];

const PATH = '/api/admin/rbac';
// The body carries the second step, so it is sent once and never again by itself.
const post = (path, body) => request(path, { method: 'POST', factorBearing: true, body: JSON.stringify(body) });

/** @typedef {{ totpToken: string } | { password: string }} Factor */
/** @typedef {{ role: string, job: string, can: string[], cannot: string[] }} Job */
/** @typedef {{ person: import('./azamanTeam').Person, role: string|null, everything: boolean, givenBy: string|null, givenAt: string|null, twoStep: boolean|null, stopped: boolean }} Admin */

export const jobsApi = {
  jobs: () => request(`${PATH}/roles`),
  list: () => request(`${PATH}/admins`),
  add: (/** @type {number} */ userId, /** @type {string} */ role, /** @type {string} */ reason, /** @type {Factor} */ factor) => post(`${PATH}/admins`, { userId, role, reason, ...factor }),
  change: (/** @type {number} */ userId, /** @type {string} */ role, /** @type {string} */ reason, /** @type {Factor} */ factor) => post(`${PATH}/admins/${userId}/role`, { role, reason, ...factor }),
  remove: (/** @type {number} */ userId, /** @type {string} */ reason, /** @type {Factor} */ factor) => post(`${PATH}/admins/${userId}/deprovision`, { reason, ...factor }),
};

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (/** @type {unknown} */ v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const words = (/** @type {unknown} */ v) => (Array.isArray(v) && v.every(str) ? v : null);

/** Every job, in the server's order. An older server names no `job`: null. @param {unknown} res @returns {Job[]|null} */
export function readJobs(res) {
  if (!isObj(res) || !isObj(res.roles)) return null;
  const jobs = Object.entries(res.roles).map(([role, r]) => {
    const can = words(r?.can);
    const cannot = words(r?.cannot);
    return str(r?.job) && can && cannot ? { role, job: r.job, can, cannot } : null;
  });
  return jobs.length && !jobs.includes(null) ? /** @type {Job[]} */ (jobs) : null;
}

/** @param {unknown} res @returns {Admin[]|null} */
export function readAdmins(res) {
  if (!isObj(res) || !Array.isArray(res.admins)) return null;
  const rows = res.admins.map((a) => {
    const person = readPerson(a);
    if (!person) return null;
    const given = isObj(a.assignment) ? a.assignment : null;
    return {
      person,
      role: str(given?.role),
      // An administrator from before jobs existed: every right, and nobody chose it.
      everything: a.legacyFullAdmin === true,
      givenBy: str(given?.assignedByName),
      givenAt: str(given?.assignedAt),
      twoStep: typeof a.twoStepOn === 'boolean' ? a.twoStepOn : null,
      stopped: Boolean(str(a.banStatus) && a.banStatus !== 'ACTIVE'),
    };
  });
  return rows.includes(null) ? null : /** @type {Admin[]} */ (rows);
}

/** The refusal of the list, and whether anybody leads the team yet. Null when it is no refusal. @param {any} e */
export function refusedList(e) {
  if (e?.statusCode !== 403) return null;
  return { hasLeader: typeof e.teamHasLeader === 'boolean' ? e.teamHasLeader : null };
}
