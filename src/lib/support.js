// src/lib/support.js
// =============================================================================
// The support desk: what people write to Azaman in the apps, answered here by
// whoever is on.
//
// Routes (backend api_contract.md):
//   /api/support-desk/*          the support right, or an admin with support.desk
//   /api/admin/support-people/*  users.role_change
//
// Someone with the support right who is not an admin signs in to this portal
// too. Their session reaches /api/support-desk only, and the portal shows them
// only that (components/support/SupportShell).
//
// A reader answers null for a shape it does not recognise: a failure to read,
// never an empty list.
// =============================================================================
import { apiRequest as request } from './api';
import { readPerson } from './azamanTeam';

export const PEOPLE_RIGHT = 'users.role_change';
/** The rights of a session that opens the support desk only. @type {import('./rightsKeeper').RightsSnapshot} */
export const SUPPORT_ONLY = { state: 'known', role: null, permissions: ['support.desk'], error: null };
export const SUPPORT_KEY = ['support'];
export const DESK_KEY = [...SUPPORT_KEY, 'me'];
export const PEOPLE_KEY = [...SUPPORT_KEY, 'people'];

const DESK = '/api/support-desk';
const PEOPLE = '/api/admin/support-people';
const send = (method, path, body) => request(path, { method, body: JSON.stringify(body) });
const at = (/** @type {string} */ id) => `${DESK}/conversations/${encodeURIComponent(id)}`;

export const supportApi = {
  me: () => request(`${DESK}/me`),
  setOn: (/** @type {boolean} */ on) => send('PUT', `${DESK}/me/on`, { on }),
  people: () => request(`${DESK}/people`),
  /** @param {{ view: string, q?: string, cursor?: string }} by */
  list: ({ view, q, cursor }) => {
    const query = new URLSearchParams({ view });
    if (q) query.set('q', q);
    if (cursor) query.set('cursor', cursor);
    return request(`${DESK}/conversations?${query}`);
  },
  read: (/** @type {string} */ id, /** @type {string} */ cursor = '') => request(`${at(id)}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  answer: (/** @type {string} */ id, /** @type {{ text: string, sendOnceId: string, status: 'WAITING'|'SOLVED' }} */ body) => send('POST', `${at(id)}/replies`, body),
  note: (/** @type {string} */ id, /** @type {{ text: string, sendOnceId: string }} */ body) => send('POST', `${at(id)}/notes`, body),
  handOver: (/** @type {string} */ id, /** @type {number} */ toUserId) => send('POST', `${at(id)}/hand-over`, { toUserId }),
  setStatus: (/** @type {string} */ id, /** @type {string} */ status) => send('PATCH', `${at(id)}/status`, { status }),

  find: (/** @type {import('./azamanTeam').Lookup} */ by) => send('POST', `${PEOPLE}/find`, by),
  give: (/** @type {import('./azamanTeam').Lookup} */ by) => send('POST', PEOPLE, by),
  remove: (/** @type {number} */ userId) => request(`${PEOPLE}/${userId}`, { method: 'DELETE' }),
  addShift: (/** @type {number} */ userId, /** @type {ShiftTimes} */ shift) => send('POST', `${PEOPLE}/${userId}/shifts`, shift),
  removeShift: (/** @type {number} */ userId, /** @type {string} */ shiftId) => request(`${PEOPLE}/${userId}/shifts/${encodeURIComponent(shiftId)}`, { method: 'DELETE' }),
};

// ── Words ────────────────────────────────────────────────────────────────────

export const VIEWS = [
  { value: 'mine', label: 'My conversations' }, { value: 'waiting', label: 'Waiting for someone' },
  { value: 'all', label: 'All' }, { value: 'solved', label: 'Solved' },
];
export const TOPIC = {
  PAYMENTS: 'Payments', ORDER: 'An order', TRIP_OR_STAY: 'A trip or a stay', ACCOUNT: 'Account and sign-in', BUSINESS: 'A business', OTHER: 'Something else',
};
export const KIND = { PROBLEM: 'Problem', FEEDBACK: 'Feedback' };
/** What each status says to staff, and its colour. */
export const STATUS = {
  NEW: { label: 'New', tone: 'warn' },
  OPEN: { label: 'Owed an answer', tone: 'warn' },
  WAITING: { label: 'Waiting for the person', tone: 'info' },
  SOLVED: { label: 'Solved', tone: 'ok' },
};
export const LINK = { ORDER: 'Order', STAY: 'Stay', TRIP: 'Trip', PAYMENT: 'Payment' };

// ── Readers ──────────────────────────────────────────────────────────────────

/** @typedef {import('./azamanTeam').Person} Person */
/** @typedef {{ day: number, startMinute: number, endMinute: number }} ShiftTimes */
/** @typedef {ShiftTimes & { id: string }} Shift */
/** @typedef {{ person: Person, active: boolean, on: boolean, byHand: boolean, onUntil: string|null, nextOnAt: string|null, unanswered: number, shifts: Shift[], givenAt: string|null, givenBy: string|null }} Agent */
/** @typedef {{ id: string, reference: string, kind: string, topic: string, status: string, createdAt: string|null, lastMessageAt: string|null, waitingSince: string|null, person: Person, holder: Person|null, last: { fromSupport: boolean, text: string, hasImage: boolean }|null }} Conversation */
/** @typedef {{ id: string, from: 'PERSON'|'SUPPORT'|'NOTE', text: string, imageUrl: string|null, at: string|null, author: string|null, seenByPerson: boolean|null }} Message */

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (/** @type {unknown} */ v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const when = (/** @type {unknown} */ v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

/** Every item read, or null when any is not recognised. @template T @param {unknown} list @param {(v: unknown) => T|null} one @returns {T[]|null} */
function each(list, one) {
  if (!Array.isArray(list)) return null;
  const read = list.map(one);
  return read.includes(null) ? null : /** @type {T[]} */ (read);
}

const minute = (/** @type {unknown} */ v) => Number.isInteger(v) && /** @type {number} */ (v) >= 0 && /** @type {number} */ (v) < 1440;

/** @param {unknown} v @returns {Shift|null} */
function readShift(v) {
  if (!isObj(v) || !str(v.id) || !Number.isInteger(v.day) || v.day < 0 || v.day > 6 || !minute(v.startMinute) || !minute(v.endMinute)) return null;
  return { id: v.id, day: v.day, startMinute: v.startMinute, endMinute: v.endMinute };
}

/** @param {unknown} v @returns {Agent|null} */
export function readAgent(v) {
  const person = isObj(v) ? readPerson(v.user) : null;
  const shifts = isObj(v) ? each(v.shifts, readShift) : null;
  if (!isObj(v) || !person || !shifts || typeof v.on !== 'boolean' || !Number.isInteger(v.unanswered)) return null;
  return {
    person, shifts, on: v.on, active: v.active !== false, byHand: v.byHand === true, unanswered: v.unanswered,
    onUntil: when(v.onUntil), nextOnAt: when(v.nextOnAt), givenAt: when(v.givenAt), givenBy: readPerson(v.givenBy)?.name ?? null,
  };
}

/** @param {unknown} res @returns {{ mine: number, waiting: number, agent: Agent|null }|null} */
export function readDesk(res) {
  if (!isObj(res) || !isObj(res.counts) || !Number.isInteger(res.counts.mine) || !Number.isInteger(res.counts.waiting)) return null;
  const agent = res.agent === null ? null : readAgent(res.agent);
  if (res.agent !== null && !agent) return null;
  return { mine: res.counts.mine, waiting: res.counts.waiting, agent };
}

/** @param {unknown} res @returns {Agent[]|null} */
export const readPeople = (res) => (isObj(res) ? each(res.people, readAgent) : null);

/** @param {unknown} v @returns {Conversation|null} */
function readConversation(v) {
  const person = isObj(v) ? readPerson(v.person) : null;
  if (!isObj(v) || !person || !str(v.id) || !str(v.reference) || !Object.hasOwn(STATUS, v.status)) return null;
  const last = isObj(v.lastMessage) ? v.lastMessage : null;
  return {
    id: v.id, reference: v.reference, kind: String(v.kind), topic: String(v.topic), status: v.status,
    createdAt: when(v.createdAt), lastMessageAt: when(v.lastMessageAt), waitingSince: when(v.waitingSince),
    person, holder: readPerson(v.assignedTo),
    last: last && { fromSupport: last.fromSupport === true, text: String(last.text ?? ''), hasImage: last.hasImage === true },
  };
}

/** @param {unknown} res @returns {{ items: Conversation[], next: string|null }|null} */
export function readList(res) {
  const items = isObj(res) ? each(res.conversations, readConversation) : null;
  return items && isObj(res) ? { items, next: str(res.nextCursor) } : null;
}

/** @param {unknown} v @returns {Message|null} */
function readMessage(v) {
  if (!isObj(v) || !str(v.id) || typeof v.text !== 'string' || !['PERSON', 'SUPPORT', 'NOTE'].includes(v.from)) return null;
  return {
    id: v.id, from: v.from, text: v.text, imageUrl: str(v.imageUrl), at: when(v.createdAt),
    author: readPerson(v.author)?.name ?? null, seenByPerson: typeof v.seenByPerson === 'boolean' ? v.seenByPerson : null,
  };
}

/**
 * What the conversation is about, when the person said and it still exists.
 * @param {unknown} v
 */
function readLink(v) {
  if (!isObj(v) || !Object.hasOwn(LINK, v.type)) return null;
  const amount = str(v.amount);
  return {
    type: v.type, reference: str(v.reference), title: str(v.title), status: str(v.status), business: str(v.businessName),
    at: when(v.at), amount, currency: amount && str(v.currency),
  };
}

/** @param {unknown} res */
export function readThread(res) {
  const conversation = isObj(res) ? readConversation(res.conversation) : null;
  const messages = isObj(res) ? each(res.messages, readMessage) : null;
  if (!conversation || !messages || !isObj(res)) return null;
  return { conversation, messages, older: str(res.olderCursor), link: readLink(res.conversation.link) };
}

/** @param {unknown} res @returns {{ person: Person, hasSupportRight: boolean }|null} */
export function readFound(res) {
  const person = isObj(res) ? readPerson(res.person) : null;
  if (!person || !isObj(res) || typeof res.hasSupportRight !== 'boolean') return null;
  return { person, hasSupportRight: res.hasSupportRight };
}

/** Read an answer, or fail as a request would. @template T @param {Promise<unknown>} answer @param {(res: unknown) => T|null} reader @param {string} what @returns {Promise<T>} */
export async function readOr(answer, reader, what) {
  const read = reader(await answer);
  if (read === null) throw new Error(`The server sent ${what} this page could not read.`);
  return read;
}

// ── The week, in Ghana time (UTC all year) ───────────────────────────────────

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The week as it is read here: Monday first. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
const DAY = 1440;

/** 545 → "09:05". The end of a day is said as "24:00". @param {number} minutes */
export const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "09:05" → 545, or null. @param {string} text */
export function minutesOf(text) {
  const m = /^(\d{2}):(\d{2})/.exec(text);
  const value = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return value >= 0 && value < DAY ? value : null;
}

/** "Mon 22:00 to Tue 06:00", "Mon 09:00 to 17:00". @param {ShiftTimes} shift */
export function sayShift({ day, startMinute, endMinute }) {
  const nextDay = endMinute <= startMinute && endMinute !== 0;
  const end = endMinute === 0 ? DAY : endMinute;
  return `${DAYS[day].slice(0, 3)} ${clock(startMinute)} to ${nextDay ? `${DAYS[(day + 1) % 7].slice(0, 3)} ` : ''}${clock(end)}`;
}

/** The parts of a day a shift covers: two when it crosses midnight. @param {ShiftTimes} s @returns {Array<{ day: number, from: number, to: number }>} */
export function partsOf({ day, startMinute, endMinute }) {
  if (endMinute > startMinute) return [{ day, from: startMinute, to: endMinute }];
  const first = { day, from: startMinute, to: DAY };
  return endMinute === 0 ? [first] : [first, { day: (day + 1) % 7, from: 0, to: endMinute }];
}

/**
 * The hours of one day that no shift covers.
 * @param {ShiftTimes[]} shifts   everyone's
 * @param {number} day
 * @returns {Array<{ from: number, to: number }>}
 */
export function gapsOn(shifts, day) {
  const covered = shifts.flatMap(partsOf).filter((p) => p.day === day).sort((a, b) => a.from - b.from);
  const gaps = [];
  let reached = 0;
  for (const { from, to } of covered) {
    if (from > reached) gaps.push({ from: reached, to: from });
    reached = Math.max(reached, to);
  }
  if (reached < DAY) gaps.push({ from: reached, to: DAY });
  return gaps;
}

/** A moment in Ghana time: "Mon 14:30". @param {string|null} iso */
export function ghanaTime(iso) {
  if (!iso) return '—';
  const at = new Date(iso);
  return `${DAYS[at.getUTCDay()].slice(0, 3)} ${clock(at.getUTCHours() * 60 + at.getUTCMinutes())}`;
}

// ── Sending once ─────────────────────────────────────────────────────────────

/** One id for one message, kept until it is sent, so trying again never sends two. */
export const newSendId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
