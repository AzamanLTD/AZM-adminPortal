// src/lib/people.js
// =============================================================================
// Finding one person, and everything under them, for whoever helps them.
//
//   GET  /api/admin/people/find?q=        users.view     whole emails and phones
//   GET  /api/admin/people/:id            users.view     everything
//   POST /api/admin/people/:id/sign-out   users.ban, asked again
//   GET  /api/support-desk/find?q=        the support right; in part
//   GET  /api/support-desk/person/:id     the support right; the reduced view
//   POST /api/support-desk/person/:id/write      a conversation that starts with us
//   POST /api/support-desk/person/:id/sign-out   for somebody one is helping
//
// Opening a person is written down by the server, with the name of who did.
// A reader answers null for a shape it does not recognise.
// =============================================================================
import { useQuery } from '@tanstack/react-query';
import { apiRequest as request } from './api';
import { whyRefused, readActivity } from './readers/activity';
import { STATUS as SUPPORT_STATUS, TOPIC } from './support';

export const PEOPLE_FOUND = ['people', 'found'];
export const PERSON_KEY = ['people', 'one'];
const ADMIN = '/api/admin/people';
const DESK = '/api/support-desk';
const post = (/** @type {string} */ path, /** @type {object} */ body = {}) => request(path, { method: 'POST', body: JSON.stringify(body) });

/** @param {boolean} full   an administrator who may see people, or the desk */
export const peopleApi = (full) => ({
  find: (/** @type {string} */ q) => request(`${full ? `${ADMIN}/find` : `${DESK}/find`}?q=${encodeURIComponent(q)}`),
  read: (/** @type {string|number} */ id) => request(`${full ? ADMIN : `${DESK}/person`}/${encodeURIComponent(id)}`),
  signOut: (/** @type {string|number} */ id) => post(`${full ? ADMIN : `${DESK}/person`}/${encodeURIComponent(id)}/sign-out`),
  write: (/** @type {string|number} */ id, /** @type {{ text: string, topic: string, sendOnceId: string }} */ body) => post(`${DESK}/person/${encodeURIComponent(id)}/write`, body),
});

/** Where a person's page is, for who looks. @param {number} id @param {boolean} full */
export const personPath = (id, full) => (full ? `/users/${id}` : `/support/person/${id}`);

// ── Readers ──────────────────────────────────────────────────────────────────

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (/** @type {unknown} */ v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const when = (/** @type {unknown} */ v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
const whole = (/** @type {unknown} */ v) => (Number.isInteger(v) ? /** @type {number} */ (v) : null);
const list = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.filter(isObj) : []);

/** @param {any} v */
function readWho(v) {
  if (!isObj(v) || !Number.isInteger(v.id)) return null;
  return {
    id: /** @type {number} */ (v.id), azamanId: str(v.azamanId), username: str(v.username), displayName: str(v.displayName),
    name: str(v.displayName) || (str(v.username) ? `@${v.username}` : `Person ${v.id}`),
    picture: str(v.profilePictureUrl), role: str(v.role), email: str(v.email), phone: str(v.phoneNumber), inPart: v.contactsInPart === true,
    banned: v.banned === true, gone: v.isDeleted === true, lastSeenAt: when(v.lastSeenAt), joinedAt: when(v.createdAt),
  };
}
/** @typedef {NonNullable<ReturnType<typeof readWho>>} Found */

/** @param {any} res */
export function readFoundPeople(res) {
  if (!isObj(res) || !Array.isArray(res.people)) return null;
  return res.people.map((p) => { const who = readWho(p); return who && { ...who, by: { what: str(p.by?.what), reference: str(p.by?.reference) } }; }).filter((p) => p !== null);
}

const place = (/** @type {any} */ b) => (isObj(b) ? { id: str(b.id), name: str(b.name), logo: str(b.logoUrl), category: str(b.category) } : null);

/** @param {any} t */
const readThing = (t) => ({
  kind: String(t.kind), id: String(t.id), status: str(t.status), reference: str(t.reference), title: str(t.title), at: when(t.at), starts: when(t.starts), ends: when(t.ends),
  amountGhs: str(t.amountGhs), people: whole(t.people), why: str(t.why), stage: str(t.stage), business: place(t.business),
  payment: isObj(t.payment) ? { status: str(t.payment.status), refund: str(t.payment.refund) } : null,
});

/** @param {any} res */
export function readPersonPage(res) {
  if (!isObj(res) || !isObj(res.person) || !Array.isArray(res.mayBeWrong)) return null;
  const who = readWho(res.person);
  if (!who) return null;
  const { person: p } = res;
  const things = isObj(res.things) ? res.things : {};
  const ways = isObj(p.waysIn) ? p.waysIn : {};
  const activity = readActivity({ success: true, ...(isObj(res.activity) ? res.activity : {}), signedInOn: res.signedInOn });
  return {
    full: res.view === 'FULL',
    who: {
      ...who, bio: str(p.bio), phoneVerified: p.phoneVerified === true, banStatus: str(p.banStatus), banUntil: when(p.banUntil), kycStatus: str(p.kycStatus),
      ways: { google: ways.google === true, apple: ways.apple === true, twoFactor: ways.twoFactor === true, launcherPin: ways.launcherPin === true },
      noticesReach: p.noticesReach === true, balanceGhs: str(p.balanceGhs), strikes: whole(p.strikeCount),
    },
    wrong: list(res.mayBeWrong).map((w) => sayWrong(w)),
    counts: /** @type {Record<string, number>} */ (isObj(things.counts) ? things.counts : {}),
    things: list(things.list).map(readThing),
    owns: list(res.shops?.owns).map((b) => ({
      id: String(b.id), bizId: str(b.bizId), name: str(b.name) || 'Business', logo: str(b.logoUrl), category: str(b.category), papers: str(b.kybStatus),
      suspended: b.isSuspended === true, paused: b.isPausedByOwner === true, testing: b.isTesting === true, since: when(b.createdAt),
    })),
    works: list(res.shops?.works).map((w) => ({ id: String(w.id), title: str(w.title), status: str(w.status), since: when(w.hireDate), until: when(w.terminationDate), business: place(w.business) })),
    savings: list(res.savings).map((s) => ({ id: String(s.id), name: str(s.name) || 'Savings group', status: str(s.status), group: str(s.groupStatus), since: when(s.startDate), frozen: s.frozen === true })),
    support: list(res.support).map((c) => ({
      id: String(c.id), reference: str(c.reference) || '—', topic: TOPIC[/** @type {keyof typeof TOPIC} */ (c.topic)] || 'Something else',
      status: SUPPORT_STATUS[/** @type {keyof typeof SUPPORT_STATUS} */ (c.status)] || null, at: when(c.lastMessageAt), holder: str(c.assignedTo?.displayName) || str(c.assignedTo?.username),
    })),
    reports: { made: whole(res.reports?.made), received: whole(res.reports?.received), waiting: whole(res.reports?.waiting) },
    circle: { groups: whole(res.circle?.groups), friends: whole(res.circle?.friends) },
    signedInOn: activity?.signedInOn ?? [],
    activity: { keepDays: activity?.keepDays ?? null, made: activity?.made ?? null, events: activity?.events ?? [], next: activity?.next ?? null },
  };
}
/** @typedef {NonNullable<ReturnType<typeof readPersonPage>>} PersonPage */

// ── What may be wrong, in words, and what to do about it ─────────────────────

const cedis = (/** @type {string|null} */ v) => (v === null || Number.isNaN(Number(v)) ? null : `GH₵ ${Number(v).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export { cedis };
const KIND_WORDS = /** @type {Record<string, string>} */ ({
  ORDER: 'order', TABLE: 'table bill', TABLE_SHARE: 'part of a table bill', TABLE_BOOKING: 'table booking', STAY: 'stay', SEAT: 'trip', INVOICE: 'bill',
});
const WANTS = /** @type {Record<string, string>} */ ({ EXCHANGE: 'an exchange', MONEY_BACK: 'the money back' });
const PROBLEM = /** @type {Record<string, string>} */ ({
  DAMAGED: 'came damaged', WRONG_ITEM: 'was the wrong thing', MISSING_ITEM: 'had something missing', NOT_AS_DESCRIBED: 'was not as described', NOT_RECEIVED: 'did not come', OTHER: 'had a problem',
});

/**
 * @typedef {{ kind: 'write', label: string, topic: string, text: string } | { kind: 'open', label: string, to: string } | { kind: 'sign-out', label: string }} Act
 * @typedef {{ code: string, weight: 'STOPS'|'CARE'|'KNOW', title: string, says: string, at: string|null, until: string|null, act: Act|null }} Wrong
 */

/** @param {Record<string, any>} w @returns {Wrong} */
export function sayWrong(w) {
  const weight = ['STOPS', 'CARE', 'KNOW'].includes(w.weight) ? w.weight : 'CARE';
  const money = cedis(str(w.amountGhs)) || 'The money';
  const shop = str(w.business?.name) || 'the business';
  const thing = [KIND_WORDS[w.kind] || 'bill', str(w.reference)].filter(Boolean).join(' ');
  const say = (/** @type {string} */ title, /** @type {string} */ says, /** @type {Act|null} */ act = null) => ({ code: String(w.code), weight, title, says, at: when(w.at), until: when(w.until), act });
  const write = (/** @type {string} */ topic, /** @type {string} */ text) => /** @type {Act} */ ({ kind: 'write', label: 'Write to them', topic, text });
  const open = (/** @type {string} */ label, /** @type {string} */ to) => /** @type {Act} */ ({ kind: 'open', label, to });
  switch (w.code) {
    case 'ACCOUNT_GONE': return say('This account was deleted', 'What is left is kept because the law or a business needs it. Nobody can sign in to it.');
    case 'BANNED': return say('The account is banned', 'They can write to support and do nothing else. Lift it under Manage the account.');
    case 'LOCKED_OUT': return say('Too many wrong passwords', 'Signing in with the password opens again by itself. Google and Apple work now, and so does “Forgot password”.');
    case 'LEAVING': return say('They asked to delete the account', 'It goes on the day shown unless they stop it in the app.', open('See the request', '/account-deletions'));
    case 'SIGN_IN_REFUSED': {
      const tries = `${w.times} ${w.times === 1 ? 'try' : 'tries'} refused this week, the last with “${whyRefused(whole(w.status) ?? 401, str(w.reason), 'POST /api/auth/login').toLowerCase()}”.`;
      return w.cameInAfter ? say('Refused at sign-in, then came in', `${tries} They are in now.`)
        : say('They could not sign in', `${tries} Tell them to press “Forgot password” on the sign-in page. If it was not them, sign the account out everywhere.`, { kind: 'sign-out', label: 'Sign out everywhere' });
    }
    case 'MONEY_BACK_OWED': return say(`${money} is owed back to them`, `${shop} has to send it back for ${thing}, and has not said it did.`, open('Open direct payments', '/paid-direct'));
    case 'MONEY_BACK_NOT_CONFIRMED': return say(`${money} was sent back, they have not said it came`, `${shop} says it was sent for ${thing}.`,
      write('PAYMENTS', `${shop} says it sent ${money} back to you for ${thing}. Did it reach you? Open the bill in Azaman and press the answer, or tell us here.`));
    case 'PAYMENT_NOT_FOUND': return say(`${shop} did not find their ${money}`, `They paid outside Azaman for ${thing}. The shop answered that it did not come, or that it was another amount.`, open('Open direct payments', '/paid-direct'));
    case 'PAYMENT_NOT_ANSWERED': return say(`${shop} has not answered a payment`, `${money} for ${thing}. The customer sent the proof and waits.`, open('Open direct payments', '/paid-direct'));
    case 'WITHDRAWAL_WAITING': return say('A withdrawal waits', `${money} is still to be sent to them.`, open('Open withdrawals', '/withdrawals'));
    case 'ORDER_PROBLEM': return say(`An order ${PROBLEM[w.what] || PROBLEM.OTHER}`, `${str(w.reference) || 'The order'}: they asked for ${WANTS[w.wants] || 'help'}. The shop has not answered.`);
    case 'RAN_OUT': return say(w.reason === 'UNPAID_TIMEOUT' ? 'An order was not paid in time' : `A ${KIND_WORDS[w.kind] || 'booking'} was not answered in time`,
      `${thing[0].toUpperCase()}${thing.slice(1)} at ${shop} closed by itself. Nobody cancelled it, and no money was taken.`);
    case 'SHOP_SUSPENDED': return say(`${shop} is suspended`, str(w.reason) || 'No reason was written.');
    case 'SHOP_PAPERS_WAITING': return say(`${shop}'s papers wait on us`, 'They were sent and nobody has decided yet.', open('Check the papers', '/business-kyb'));
    case 'SHOP_CLOSED_BY_OWNER': return say(`${shop} is closed for now`, 'Its owner paused it in the business settings. Customers cannot order until it is opened again.');
    case 'PAPERS_WAITING': return say('Their ID waits on us', 'It was sent and nobody has decided yet.', open('Check the ID', '/users?tab=kyc'));
    case 'PAPERS_REFUSED': return say('Their ID was refused', 'They can send it again in the app, under their profile.');
    case 'ADDRESS_WAITING': return say('Their proof of address waits on us', 'It was sent and nobody has decided yet.', open('Check the address', '/residency-queue'));
    case 'ADDRESS_REFUSED': return say('Their proof of address was refused', 'They can send another one in the app.');
    case 'WE_OWE_AN_ANSWER': return say(`${str(w.reference) || 'A conversation'} waits for our answer`, 'They wrote to support and nobody has answered yet.', w.conversationId ? open('Open it', `/support/${encodeURIComponent(w.conversationId)}`) : null);
    case 'NO_NOTICES': return say('Notices do not reach their phone', 'They are signed in, and the phone gave no address for notices. Usually notices are off for Azaman in the phone’s own settings.',
      write('ACCOUNT', 'Your phone is not letting Azaman send you notices, so you may miss orders and messages. Open your phone’s settings, find Azaman, allow notifications, then open Azaman once.'));
    case 'HIDDEN_FROM_SEARCH': return say('Friends cannot find them by name', 'They turned this off themselves, under privacy in the app.');
    default: return say('Something the server says needs care', String(w.code || 'It gave no name for it').replace(/_/g, ' ').toLowerCase());
  }
}

// ── Asking ───────────────────────────────────────────────────────────────────

/** @template T @param {Promise<unknown>} answer @param {(res: any) => T|null} reader @param {string} what @returns {Promise<T>} */
async function readOr(answer, reader, what) {
  const read = reader(await answer);
  if (read === null) throw new Error(`The server sent ${what} this page could not read.`);
  return read;
}

/** @param {string} q @param {{ full: boolean, on?: boolean }} by */
export const usePeopleFound = (q, { full, on = true }) => useQuery({
  queryKey: [...PEOPLE_FOUND, full, q], queryFn: () => readOr(peopleApi(full).find(q), readFoundPeople, 'a list of people'),
  enabled: on && q.trim().length >= 2, staleTime: 30_000, retry: false, placeholderData: (/** @type {any} */ before) => before,
});

/** @param {string|number} id @param {{ full: boolean, on?: boolean }} by */
export const usePerson = (id, { full, on = true }) => useQuery({
  queryKey: [...PERSON_KEY, full, String(id)], queryFn: () => readOr(peopleApi(full).read(id), readPersonPage, 'a person'),
  enabled: on, staleTime: 30_000, retry: false,
});
