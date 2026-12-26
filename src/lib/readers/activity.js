// src/lib/readers/activity.js
// What was done with an account and which doors refused somebody, in plain
// words. The server keeps the door's own name ("POST /api/friends/:id"), the
// answer's number, where from and with what; never what was sent.
//
//   GET /api/admin/users/:id/activity?before=&only=REFUSED   users.view
//   GET /api/admin/refused-doors?hours=1|24|168|720          audit.view

/** The first match wins, so the narrower door stands above the wider. */
const DOORS = /** @type {Array<[RegExp, string]>} */ ([
  [/^many doors$/, 'Many more different doors'],
  [/\/auth\/admin-session/, 'Signing in to the admin portal'],
  [/\/auth\/business-session/, 'Signing in to the business portal'],
  [/\/auth\/sso$/, 'Signing in with Google or Apple'],
  [/\/auth\/login$/, 'Signing in with a password'],
  [/\/auth\/register$/, 'Making an account'],
  [/\/auth\/logout$/, 'Signing out'],
  [/\/auth\/.*(password|reset)/, 'Setting a new password'],
  [/\/auth\//, 'Signing in'],
  [/\/admin(\/|$)/, 'The admin portal'],
  [/\/security\/.*pin|\/pin(\/|$)/, 'The PIN'],
  [/\/security\/sessions/, 'Signed-in devices'],
  [/\/(security|step-up)(\/|$)/, 'Security settings'],
  [/\/(withdraw|payout-destinations)(\/|$)/, 'Taking money out'],
  [/\/deposit(\/|$)/, 'Putting money in'],
  [/\/webhooks(\/|$)/, 'A message only a payment provider sends'],
  [/\/(wallet|azm-convert|multi-currency|p2p)(\/|$)/, 'Moving money'],
  [/\/azm/, 'AZM points'],
  [/\/(trades|ads|order-book|escrow|trade-accounts|vendor)(\/|$)/, 'Trading'],
  [/\/(payment-requests|shared-bills|bills|receipts|external-payments)(\/|$)/, 'Bills and payments'],
  [/\/stories.*\/reactions?$/, 'Reacting to a story'],
  [/^DELETE .*\/stories(\/|$)/, 'Deleting a story'],
  [/\/stories(\/|$)/, 'Stories'],
  [/\/(chat|chat-upload)\/.*upload/, 'Sending a picture or file in a chat'],
  [/\/friends\/chat|\/direct-messages|\/conversations|\/messages|\/chat(\/|$)/, 'Chats'],
  [/\/group-chats(\/|$)/, 'Group chats'],
  [/\/(friends|contacts)(\/|$)/, 'Friends'],
  [/\/blocks(\/|$)/, 'Blocking somebody'],
  [/\/reports(\/|$)/, 'Reporting something'],
  [/\/(users|me|handles)(\/|$)/, 'Their own profile and settings'],
  [/\/(kyc|papers)(\/|$)/, 'Identity papers'],
  [/\/(business|business-os|storefront|showcases|ad-posts)(\/|$)/, 'Running a business'],
  [/\/dine-in(\/|$)/, 'A table at a restaurant'],
  [/\/orders(\/|$)/, 'Orders'],
  [/\/(stays|reservations)(\/|$)/, 'Rooms and bookings'],
  [/\/transit(\/|$)/, 'Rides'],
  [/\/(marketplace|discovery|bookmarks|follows|recommendation-feedback)/, 'Browsing shops'],
  [/\/(susu|cross-border-susu|savings|vaults|shared-vaults)(\/|$)/, 'Susu and savings'],
  [/\/(support|support-desk)(\/|$)/, 'Writing to support'],
  [/\/(notifications|devices|presence)(\/|$)/, 'Notices'],
  [/\/qr(\/|$)/, 'Codes'],
]);
const VERBS = /** @type {Record<string, string>} */ ({ PUT: 'changed', PATCH: 'changed', DELETE: 'removed' });

/** @param {string} door */
export function doorWords(door) {
  const found = DOORS.find(([like]) => like.test(door));
  if (found) return found[1];
  return /^[A-Z]+ \/api\//.test(door) ? 'Another part of Azaman' : 'A page Azaman does not have';
}
/** "changed", for the small line under a door. @param {string} door */
export const verbOf = (door) => (doorWords(door).startsWith('Deleting') ? null : VERBS[door.split(' ')[0]]) || null;

/** Why the server said no. @param {number} status @param {string | null} code @param {string} [door] */
export function whyRefused(status, code, door = '') {
  if (code === 'SSO_TOTP_DENIED') return 'Wrong authenticator code';
  if (code && /BANNED|SUSPENDED/.test(code)) return 'The account is locked';
  return /** @type {Record<number, string>} */ ({
    401: /\/auth\//.test(door) ? 'Wrong details' : 'Not signed in', 403: 'Not allowed', 404: 'Not there', 429: 'Too many tries',
  })[status] || `Refused (${status})`;
}

/** What somebody used, from what it calls itself. Anybody can lie here. @param {string | null | undefined} agent */
export function deviceWords(agent) {
  if (!agent) return 'Does not say what it is';
  const app = /^Azaman \((\w+)\)/.exec(agent);
  if (app) return `Azaman app on ${app[1] === 'iOS' ? 'an iPhone' : app[1]}`;
  if (/^(curl|wget|python|go-http|java\/|okhttp|axios|node|postman|httpie|libwww|ruby|php)/i.test(agent)) return 'A program, not a phone or a browser';
  const on = /iPhone/.test(agent) ? 'an iPhone' : /iPad/.test(agent) ? 'an iPad' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS X/.test(agent) ? 'a Mac' : /Linux/.test(agent) ? 'Linux' : null;
  const browser = /Edg\//.test(agent) ? 'Edge' : /(Chrome|CriOS)\//.test(agent) ? 'Chrome' : /(Firefox|FxiOS)\//.test(agent) ? 'Firefox' : /Safari\//.test(agent) ? 'Safari' : null;
  if (browser || on) return [browser || 'A browser', on && `on ${on}`].filter(Boolean).join(' ');
  return agent.slice(0, 40);
}
/** Is it a program and not a person's phone or browser? @param {string | null | undefined} agent */
export const looksLikeAProgram = (agent) => !agent || deviceWords(agent).startsWith('A program');

const KINDS = ['SIGN_IN', 'SIGN_OUT', 'DID', 'REFUSED'];
const text = (/** @type {unknown} */ v) => (typeof v === 'string' && v ? v : null);
const whole = (/** @type {unknown} */ v) => (Number.isInteger(v) ? /** @type {number} */ (v) : null);

/** @param {any} e */
function readEvent(e) {
  if (!e || !KINDS.includes(e.kind) || !text(e.door)) return null;
  return {
    id: String(e.id), kind: /** @type {string} */ (e.kind), door: /** @type {string} */ (e.door), status: whole(e.status) ?? 0,
    code: text(e.code), address: text(e.address), device: text(e.device), times: whole(e.times) ?? 1, at: text(e.at),
  };
}

/** One page of a person's activity, or null when the answer is not one. @param {any} a */
export function readActivity(a) {
  if (!a?.success || !Array.isArray(a.events)) return null;
  const made = a.made && typeof a.made === 'object' ? a.made : null;
  return {
    keepDays: whole(a.keepDays), next: text(a.next),
    events: a.events.map(readEvent).filter(Boolean),
    signedInOn: Array.isArray(a.signedInOn)
      ? a.signedInOn.map((/** @type {any} */ s) => ({ device: text(s?.device), address: text(s?.address), door: text(s?.door), lastSeenAt: text(s?.lastSeenAt) })) : null,
    made: made && {
      messages: whole(made.messages), storiesUp: whole(made.storiesUp), friendRequests: whole(made.friendRequests), groups: whole(made.groups),
      orders: whole(made.orders), businesses: whole(made.businesses), timesReported: whole(made.timesReported),
    },
  };
}

/** @param {any} a */
export function readRefused(a) {
  if (!a?.success || !Array.isArray(a.groups)) return null;
  return a.groups.map((/** @type {any} */ g) => ({
    key: `${g.address}|${g.person?.id ?? ''}`, address: text(g.address), device: text(g.device),
    times: whole(g.times), doorCount: whole(g.doorCount), firstAt: text(g.firstAt), at: text(g.at),
    person: g.person?.id ? { id: g.person.id, username: text(g.person.username), displayName: text(g.person.displayName), locked: Boolean(g.person.banStatus && g.person.banStatus !== 'ACTIVE') } : null,
    doors: (Array.isArray(g.doors) ? g.doors : []).filter((/** @type {any} */ d) => text(d?.door))
      .map((/** @type {any} */ d) => ({ door: d.door, status: whole(d.status) ?? 0, code: text(d.code), times: whole(d.times) })),
  }));
}
