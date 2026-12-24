// src/lib/devBadges.js
// =============================================================================
// The Dev badge: the mark the apps show beside a developer's name. Staff give
// and remove it here; the Admin badge follows the admin role and is only
// listed. A badge grants no right.
//
// Routes (backend api_contract.md, /admin/dev-badges), each needing
// users.role_change:
//   GET    /api/admin/dev-badges          → { success, devs, admins }
//   POST   /api/admin/dev-badges/find     { email } or { azamanId }
//                                         → { success, person, hasDevBadge }
//   POST   /api/admin/dev-badges          the same body → { success, dev, given }
//   DELETE /api/admin/dev-badges/:userId  → { success, removed }
//
// A reader answers null for a shape it does not recognise: a failure to read,
// never an empty list.
// =============================================================================
import { apiRequest as request } from './api';

export const BADGE_RIGHT = 'users.role_change';
export const DEV_BADGES_KEY = ['admin', 'dev-badges'];

const PATH = '/api/admin/dev-badges';
const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) });

export const devBadgesApi = {
  list: () => request(PATH),
  find: (/** @type {Lookup} */ by) => post(`${PATH}/find`, by),
  give: (/** @type {Lookup} */ by) => post(PATH, by),
  remove: (/** @type {number} */ userId) => request(`${PATH}/${userId}`, { method: 'DELETE' }),
};

/** @typedef {{ email: string } | { azamanId: string }} Lookup */
/** @typedef {{ id: number, azamanId: string|null, name: string, username: string|null, picture: string|null, joinedAt: string|null }} Person */
/** @typedef {{ person: Person, givenBy: string|null, givenAt: string|null, shows: 'ADMIN'|'DEV'|null }} Dev */

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (/** @type {unknown} */ v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const when = (/** @type {unknown} */ v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

/** @param {unknown} v @returns {Person|null} */
export function readPerson(v) {
  if (!isObj(v) || !Number.isInteger(v.id)) return null;
  return {
    id: v.id,
    azamanId: str(v.azamanId),
    name: str(v.displayName) || str(v.username) || `User ${v.id}`,
    username: str(v.username),
    picture: str(v.profilePictureUrl),
    joinedAt: when(v.createdAt),
  };
}

/** @param {unknown} v @returns {Dev|null} */
function readDev(v) {
  const person = isObj(v) ? readPerson(v.user) : null;
  if (!isObj(v) || !person) return null;
  const by = readPerson(v.givenBy);
  return {
    person,
    givenBy: by && by.name,
    givenAt: when(v.givenAt),
    shows: v.teamBadge === 'ADMIN' || v.teamBadge === 'DEV' ? v.teamBadge : null,
  };
}

/** @param {unknown} res @returns {{ devs: Dev[], admins: Person[] }|null} */
export function readDevBadges(res) {
  if (!isObj(res) || !Array.isArray(res.devs) || !Array.isArray(res.admins)) return null;
  const devs = res.devs.map(readDev);
  const admins = res.admins.map((a) => readPerson(a?.user));
  if (devs.includes(null) || admins.includes(null)) return null;
  return { devs: /** @type {Dev[]} */ (devs), admins: /** @type {Person[]} */ (admins) };
}

/** @param {unknown} res @returns {{ person: Person, hasDevBadge: boolean }|null} */
export function readFound(res) {
  const person = isObj(res) ? readPerson(res.person) : null;
  if (!person || !isObj(res) || typeof res.hasDevBadge !== 'boolean') return null;
  return { person, hasDevBadge: res.hasDevBadge };
}

/**
 * What was typed, as the server takes it: an email, or an Azaman ID with or
 * without its AZM-. Null when it is neither yet.
 * @param {string} typed @returns {Lookup|null}
 */
export function lookupFrom(typed) {
  const text = typed.trim();
  if (/^[^\s@]+@[^\s@]+$/.test(text)) return { email: text };
  const digits = /^(?:azm-?)?(\d{9})$/i.exec(text);
  return digits ? { azamanId: `AZM-${digits[1]}` } : null;
}

/** An older server has no such routes: the section is then not drawn. @param {unknown} error */
export const notOnThisServer = (error) => /** @type {any} */ (error)?.statusCode === 404;
