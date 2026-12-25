// src/lib/azamanTeam.js
// =============================================================================
// The Azaman team: who holds which team role. A person can hold several. DEV is
// the only role staff can give now; it shows "Dev" beside the name in the apps
// and grants no right. Admins follow their account's role and are only listed.
//
// Routes (backend api_contract.md, /admin/team), each needing
// users.role_change:
//   GET    /api/admin/team                      → { success, members, admins }
//   POST   /api/admin/team/find                 { email } or { azamanId }
//                                               → { success, person, roles }
//   POST   /api/admin/team/roles                the same and { role }
//                                               → { success, member, given }
//   DELETE /api/admin/team/:userId/roles/:role  → { success, removed }
//   GET    /api/admin/team/numbers              → { success, people, next }
//   POST   /api/admin/team/numbers              { email } or { azamanId }, and
//                                               { number } → { success, person, given }
//
// A reader answers null for a shape it does not recognise: a failure to read,
// never an empty list.
// =============================================================================
import { apiRequest as request } from './api';

export const TEAM_RIGHT = 'users.role_change';
export const TEAM_KEY = ['admin', 'team'];
export const NUMBERS_KEY = ['admin', 'special-numbers'];

const PATH = '/api/admin/team';
const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) });

export const teamApi = {
  list: () => request(PATH),
  find: (/** @type {Lookup} */ by) => post(`${PATH}/find`, by),
  give: (/** @type {Lookup} */ by, /** @type {string} */ role) => post(`${PATH}/roles`, { ...by, role }),
  remove: (/** @type {number} */ userId, /** @type {string} */ role) => request(`${PATH}/${userId}/roles/${role}`, { method: 'DELETE' }),
  numbers: () => request(`${PATH}/numbers`),
  giveNumber: (/** @type {Lookup} */ by, /** @type {string} */ number) => post(`${PATH}/numbers`, { ...by, number }),
};

/** @typedef {{ email: string } | { azamanId: string }} Lookup */
/** @typedef {{ id: number, azamanId: string|null, name: string, username: string|null, picture: string|null, joinedAt: string|null }} Person */
/** @typedef {{ role: string, givenBy: string|null, givenAt: string|null }} Held */
/** @typedef {{ person: Person, shows: 'ADMIN'|'DEV'|null, roles: Held[] }} Member */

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

/** @param {unknown} v @returns {Member|null} */
function readMember(v) {
  const person = isObj(v) ? readPerson(v.user) : null;
  if (!isObj(v) || !person || !Array.isArray(v.roles) || !v.roles.every((r) => str(r?.role))) return null;
  return {
    person,
    shows: v.teamBadge === 'ADMIN' || v.teamBadge === 'DEV' ? v.teamBadge : null,
    roles: v.roles.map((r) => ({ role: r.role, givenBy: readPerson(r.givenBy)?.name ?? null, givenAt: when(r.givenAt) })),
  };
}

/** @param {unknown} res @returns {{ members: Member[], admins: Person[] }|null} */
export function readTeam(res) {
  if (!isObj(res) || !Array.isArray(res.members) || !Array.isArray(res.admins)) return null;
  const members = res.members.map(readMember);
  const admins = res.admins.map((a) => readPerson(a?.user));
  if (members.includes(null) || admins.includes(null)) return null;
  return { members: /** @type {Member[]} */ (members), admins: /** @type {Person[]} */ (admins) };
}

/** @param {unknown} res @returns {{ person: Person, roles: string[] }|null} */
export function readFound(res) {
  const person = isObj(res) ? readPerson(res.person) : null;
  if (!person || !isObj(res) || !Array.isArray(res.roles) || !res.roles.every(str)) return null;
  return { person, roles: res.roles };
}

/** Who has a special number, and the lowest free one. @param {unknown} res @returns {{ people: Person[], next: string|null }|null} */
export function readNumbers(res) {
  if (!isObj(res) || !Array.isArray(res.people)) return null;
  const people = res.people.map(readPerson);
  return people.includes(null) ? null : { people: /** @type {Person[]} */ (people), next: numberFrom(str(res.next) || '') };
}

/** @param {unknown} res @returns {{ person: Person, given: boolean }|null} */
export function readNumberGiven(res) {
  const person = isObj(res) ? readPerson(res.person) : null;
  return person?.azamanId && isObj(res) && typeof res.given === 'boolean' ? { person, given: res.given } : null;
}

/**
 * 7, 000000007 or AZM-000000007 as AZM-000000007. The server decides which
 * numbers may be given. Null when it is not a number yet.
 * @param {string} typed @returns {string|null}
 */
export function numberFrom(typed) {
  const digits = /^(?:azm-?)?(\d{1,9})$/i.exec(typed.trim().replace(/,/g, ''));
  return digits ? `AZM-${digits[1].padStart(9, '0')}` : null;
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
