// e2e/standin/people.js
// =============================================================================
// A stand-in for finding one person and everything under them:
// controllers/peopleController.js on the backend, both views, in its shapes
// and refusals. Test infrastructure only.
//
// `?noroutes=people` answers as a server from before it. The first person of
// the list has everything wrong at once, the second nothing at all.
// =============================================================================
import { ok, created, hoursAgo, minutesAgo, daysAgo } from './kit.js';

const json = (status, body) => ({ status, body: { success: false, ...body } });
const partOf = (email) => email && email.replace(/^(.)[^@]*(@.*)$/, '$1•••$2');

/** @param {URLSearchParams} q @param {any} who @param {any[]} users   the people of ./compliance.js */
export function peopleStandIn(q, who = {}, users = []) {
  if ((q.get('noroutes') || '').split(',').includes('people')) return { routes: [] };
  const perms = Array.isArray(who.permissions) ? who.permissions : [];
  const holds = (p) => perms.length === 0 || perms.includes('*') || perms.includes(p);
  const all = [
    ...users.map((u, i) => ({ ...u, phoneNumber: `+23324${String(4000000 + i * 7331).slice(0, 7)}` })),
    // Those who write in ./support.js.
    ...[[7, 'Yaw Darko', 'yaw.d'], [8, 'Akosua Asante', 'akosua'], [9, 'Kwame Nkansah', 'kwame']].map(([id, displayName, username]) => ({
      id, displayName, username, azamanId: `AZM-10000000${id}`, profilePictureUrl: null, email: `${username}@mail.example`, phoneNumber: `+23320555010${id}`, role: 'USER', banStatus: 'ACTIVE',
      kycStatus: 'UNVERIFIED', lastLoginAt: minutesAgo(12), createdAt: daysAgo(200),
    })),
  ];
  const shown = (u, full) => ({
    id: u.id, azamanId: u.azamanId, username: u.username, displayName: u.displayName, profilePictureUrl: u.profilePictureUrl, role: u.role,
    email: full ? u.email : partOf(u.email), phoneNumber: full ? u.phoneNumber : `•••• ${u.phoneNumber.slice(-3)}`, contactsInPart: !full,
    banStatus: u.banStatus, banned: u.banStatus !== 'ACTIVE', isDeleted: false, lastSeenAt: u.lastLoginAt, createdAt: u.createdAt,
  });

  const shop = (id, name, category) => ({ id, name, logoUrl: null, category });
  const MUNI = shop('b1', 'Auntie Muni', 'FOOD_BEVERAGE');
  const CLOTH = shop('b2', 'Kejetia Cloth', 'RETAIL');
  const HOTEL = shop('b3', 'Volta Lodge', 'HOSPITALITY');
  const BUS = shop('b4', 'Akwaaba Lines', 'LOGISTICS');
  const things = [
    { kind: 'ORDER', id: 'o1', status: 'AWAITING_PAYMENT', reference: 'AZM-20261226-0419', title: 'Jollof and chicken, two plates', at: hoursAgo(3), amountGhs: '85', business: MUNI, payment: { status: 'WAITING', refund: null } },
    { kind: 'SEAT', id: 's1', status: 'CONFIRMED', reference: 'AZM-20261225-1127', title: 'Kumasi to Accra', at: daysAgo(1), starts: hoursAgo(-20), amountGhs: '140', business: BUS, payment: { status: 'CONFIRMED', refund: null } },
    { kind: 'TABLE_BOOKING', id: 't1', status: 'BOOKED', reference: 'AZM-20261224-0033', title: null, at: daysAgo(2), starts: hoursAgo(-6), amountGhs: null, people: 4, business: MUNI, payment: null },
    { kind: 'ORDER', id: 'o2', status: 'COMPLETED', reference: 'AZM-20261220-0915', title: 'Six yards of wax print', at: daysAgo(6), amountGhs: '240', business: CLOTH, payment: { status: 'CONFIRMED', refund: 'OWED' } },
    { kind: 'STAY', id: 'r1', status: 'CHECKED_OUT', reference: 'AZM-20261212-0007', title: null, at: daysAgo(14), starts: daysAgo(12), ends: daysAgo(10), amountGhs: '920.5', business: HOTEL, payment: { status: 'CONFIRMED', refund: null } },
    { kind: 'ORDER', id: 'o3', status: 'CANCELLED', reference: 'AZM-20261210-0212', title: 'Waakye', at: daysAgo(16), amountGhs: '30', why: 'UNPAID_TIMEOUT', business: MUNI, payment: null },
  ];
  const wrong = [
    { weight: 'STOPS', code: 'SIGN_IN_REFUSED', times: 4, at: hoursAgo(5), status: 401, reason: null, cameInAfter: false },
    { weight: 'STOPS', code: 'MONEY_BACK_OWED', kind: 'ORDER', reference: 'AZM-20261220-0915', business: CLOTH, amountGhs: '40', at: daysAgo(1) },
    { weight: 'CARE', code: 'PAYMENT_NOT_ANSWERED', kind: 'ORDER', reference: 'AZM-20261226-0419', business: MUNI, amountGhs: '85', at: hoursAgo(3) },
    { weight: 'CARE', code: 'PAPERS_WAITING' },
    { weight: 'CARE', code: 'NO_NOTICES' },
    { weight: 'KNOW', code: 'HIDDEN_FROM_SEARCH' },
  ];
  const PHONE = 'Azaman (Android)';
  const events = (n) => [
    { id: '9', kind: 'REFUSED', door: 'POST /api/auth/login', status: 401, code: null, address: '102.176.4.18', device: PHONE, times: 4, at: hoursAgo(5) },
    { id: '8', kind: 'DID', door: 'POST /api/orders', status: 201, code: null, address: '102.176.4.18', device: PHONE, times: 1, at: hoursAgo(6) },
    { id: '7', kind: 'DID', door: 'DELETE /api/stories/:id', status: 200, code: null, address: '102.176.4.18', device: PHONE, times: 2, at: daysAgo(1) },
    { id: '6', kind: 'SIGN_IN', door: 'POST /api/auth/sso', status: 200, code: null, address: '102.176.4.18', device: PHONE, times: 1, at: daysAgo(1, 8) },
  ].slice(0, n);
  const plain = { SIGN_IN: true, REFUSED: true, SIGN_OUT: true };

  const pageOf = (u, full) => {
    const at = all.indexOf(u);
    const quiet = at === 1;
    const seen = events(quiet ? 0 : 4).filter((e) => full || plain[e.kind]).map((e) => (full ? e : { ...e, address: undefined }));
    return {
      success: true, view: full ? 'FULL' : 'SUPPORT',
      person: {
        ...shown(u, full), bio: null, phoneVerified: at % 2 === 0, banUntil: u.banUntil ?? null, kycStatus: u.kycStatus,
        waysIn: { google: at % 2 === 0, apple: false, twoFactor: false, launcherPin: true }, lockedUntil: null, noticesReach: quiet, discoverable: quiet, strikeCount: 0,
        ...(full ? { balanceGhs: '0' } : {}),
      },
      mayBeWrong: quiet ? [] : wrong,
      things: quiet ? { counts: { ORDER: 0 }, list: [] } : { counts: { ORDER: 21, SEAT: 1, TABLE_BOOKING: 1, STAY: 1, TABLE: 0, INVOICE: 0 }, list: things },
      shops: {
        owns: at % 3 === 0 ? [{ id: 'b9', bizId: 'BIZ-731904', name: 'Adinkra Prints', logoUrl: null, category: 'RETAIL', kybStatus: 'PENDING', isSuspended: false, isPausedByOwner: false, isTesting: false, createdAt: daysAgo(90) }] : [],
        works: at % 3 === 0 ? [{ id: 'w1', title: 'Waiter', status: 'ACTIVE', hireDate: daysAgo(40), terminationDate: null, business: MUNI }] : [],
      },
      savings: quiet ? [] : [{ id: 'm1', status: 'ACTIVE', groupId: 'g1', name: 'Friday savers', groupStatus: 'ACTIVE', startDate: daysAgo(60), frozen: false }],
      support: quiet ? [] : [{ id: 'c1', reference: 'S-1001', kind: 'PROBLEM', topic: 'ORDER', status: 'OPEN', lastMessageAt: minutesAgo(12), assignedTo: { id: 1, username: 'ama.owusu', displayName: 'Ama Owusu' } }],
      reports: { made: 0, received: quiet ? 0 : 1, waiting: 0, list: [] },
      signedInOn: quiet ? [] : [{ device: PHONE, address: full ? '102.176.4.18' : undefined, door: 'APP', lastSeenAt: hoursAgo(1) }, { device: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36', address: full ? '102.176.4.18' : undefined, door: 'BUSINESS', lastSeenAt: daysAgo(2) }],
      circle: { groups: 3, friends: quiet ? 0 : 27 },
      activity: { keepDays: 30, made: { messages: quiet ? 0 : 214, storiesUp: 1, friendRequests: 2, groups: 1, orders: 5, businesses: 0, timesReported: 0 }, events: seen, next: null },
    };
  };

  const DOORS = [['^\\/api\\/admin\\/people\\/find\\?(.*)$', '^\\/api\\/admin\\/people\\/(\\d+)$', '^\\/api\\/admin\\/people\\/(\\d+)\\/sign-out$', true, 'users.view'],
    ['^\\/api\\/support-desk\\/find\\?(.*)$', '^\\/api\\/support-desk\\/person\\/(\\d+)$', '^\\/api\\/support-desk\\/person\\/(\\d+)\\/sign-out$', false, 'support.desk']];
  const needs = (right, fn) => (m, b) => (holds(right) ? fn(m, b) : json(403, { message: `Admin permission required: ${right}`, requiredPermissions: [right] }));
  const byId = (m) => all.find((u) => u.id === Number(m[1]));
  const NOBODY = json(404, { code: 'USER_NOT_FOUND', message: 'There is no such person.' });

  const find = (words, full) => {
    const text = words.trim().toLowerCase().replace(/^@/, '');
    if (text.length < 2) return [];
    const digits = text.replace(/\D/g, '');
    const bill = things.find((t) => t.reference.toLowerCase() === text);
    if (bill) return [{ ...shown(all[0], full), by: { what: 'ORDER', reference: bill.reference } }];
    return all.filter((u) => `${u.username} ${u.displayName || ''} ${u.azamanId}`.toLowerCase().includes(text) || u.email === text || (full && u.email.includes(text))
      || (digits.length >= 9 && u.phoneNumber.endsWith(digits.replace(/^0|^233/, '')))).slice(0, 12).map((u) => ({ ...shown(u, full), by: { what: 'NAME', reference: null } }));
  };

  return { routes: [
    ...DOORS.flatMap(([findAt, readAt, outAt, full, right]) => [
      { verb: 'GET', full: true, feed: 'people-found', pattern: new RegExp(String(findAt)), answer: needs(right, (m) => ok({ success: true, people: find(new URLSearchParams(m[1]).get('q') || '', full) })) },
      { verb: 'GET', feed: 'person', pattern: new RegExp(String(readAt)), answer: needs(right, (m) => { const u = byId(m); return u ? ok(pageOf(u, full)) : NOBODY; }) },
      { verb: 'POST', feed: null, pattern: new RegExp(String(outAt)), answer: needs(full ? 'users.ban' : right, (m) => (byId(m) ? ok({ success: true, signedOut: 2 }) : NOBODY)) },
    ]),
    { verb: 'POST', feed: 'support-send', pattern: /^\/api\/support-desk\/person\/(\d+)\/write$/, answer: needs('support.desk', (m, b) => (byId(m) ? created({ success: true, created: true, conversation: { id: 'c1' }, sent: b.text }) : NOBODY)) },
  ] };
}
