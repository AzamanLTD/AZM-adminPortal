// e2e/standin/support.js
// =============================================================================
// A stand-in for the support desk: routes/supportDeskRoutes.js and the
// support-people routes in routes/adminRoutes.js, in the shapes and refusals
// of the backend. Test infrastructure only.
//
// `?noroutes=support` answers as a server from before the support desk;
// `?gaps=none` fills the week. `who` is { permissions, userId?, agent? }:
// `agent: false` is an admin without the support right.
// =============================================================================
import { ok, created, notFound, hoursAgo, minutesAgo, inHours, daysAgo } from './kit.js';

const json = (status, body) => ({ status, body: { success: false, ...body } });

/** @param {URLSearchParams} q @param {any} who */
export function supportStandIn(q, who = {}) {
  if ((q.get('noroutes') || '').split(',').includes('support')) return { routes: [] };
  const me = Number(who.userId ?? 1);
  const perms = Array.isArray(who.permissions) ? who.permissions : [];
  const holds = (p) => perms.length === 0 || perms.includes('*') || perms.includes(p);
  const person = (id, displayName, username) => ({ id, azamanId: `AZM-10000000${id}`, username, displayName, profilePictureUrl: null });
  const STAFF = { 1: person(1, 'Ama Owusu', 'ama.owusu'), 2: person(2, 'Kofi Boateng', 'kofi.boateng'), 3: person(3, 'Efua Mensah', 'efua.mensah') };
  const staff = ({ id, username, displayName }) => ({ id, username, displayName });

  let sequence = 0;
  const shift = (day, startMinute, endMinute) => ({ id: `shift-${++sequence}`, day, startMinute, endMinute });
  const everyDay = (from, to) => [0, 1, 2, 3, 4, 5, 6].map((d) => shift(d, from, to));
  const agents = [
    ...(who.agent === false ? [] : [{ id: me, on: true, byHand: false, shifts: q.get('gaps') === 'none' ? everyDay(360, 1320) : [1, 2, 3, 4, 5].map((d) => shift(d, 480, 1020)) }]),
    { id: 2, on: false, byHand: false, shifts: q.get('gaps') === 'none' ? everyDay(1320, 360) : [shift(5, 1320, 360)] },
  ];

  const say = (from, text, at, author = null, more = {}) => ({ id: `message-${++sequence}`, from, text, imageUrl: null, createdAt: at, author: author && staff(STAFF[author]), seenByPerson: from === 'SUPPORT' ? false : null, ...more });
  const conversations = [
    {
      id: 'c1', reference: 'S-1001', kind: 'PROBLEM', topic: 'ORDER', status: 'OPEN', assigned: me, person: person(7, 'Yaw Darko', 'yaw.d'), waitingSince: minutesAgo(12),
      link: { type: 'ORDER', id: 'o1', reference: 'ORD-4471', title: 'Jollof and chicken', at: hoursAgo(3), status: 'OUT_FOR_DELIVERY', businessName: 'Auntie Muni', amount: '85.00', currency: 'GHS' },
      messages: [say('PERSON', 'My order has not arrived.', hoursAgo(2)), say('SUPPORT', 'I am looking into it.', hoursAgo(1), me, { seenByPerson: true }), say('NOTE', 'The rider is not answering.', minutesAgo(40), 2), say('PERSON', 'Still nothing.', minutesAgo(12))],
    },
    { id: 'c2', reference: 'S-1002', kind: 'FEEDBACK', topic: 'OTHER', status: 'NEW', assigned: null, person: person(8, 'Akosua Asante', 'akosua'), waitingSince: hoursAgo(5), link: null, messages: [say('PERSON', 'Please add Twi.', hoursAgo(5), null, { imageUrl: 'javascript:alert(1)' })] },
    { id: 'c3', reference: 'S-1003', kind: 'PROBLEM', topic: 'PAYMENTS', status: 'OPEN', assigned: 2, person: person(9, 'Kwame Nkansah', 'kwame'), waitingSince: hoursAgo(1), link: null, messages: [say('PERSON', 'I paid twice.', hoursAgo(1))] },
    { id: 'c4', reference: 'S-1004', kind: 'PROBLEM', topic: 'ACCOUNT', status: 'SOLVED', assigned: me, person: person(8, 'Akosua Asante', 'akosua'), waitingSince: null, link: null, messages: [say('PERSON', 'I cannot sign in.', daysAgo(2)), say('SUPPORT', 'Try now.', daysAgo(1), me)] },
  ];

  const owed = (c) => c.status === 'NEW' || c.status === 'OPEN';
  const waitingOf = (id) => conversations.filter((c) => owed(c) && c.assigned === id).length;
  const show = (c) => {
    const last = c.messages.findLast((m) => m.from !== 'NOTE');
    return {
      id: c.id, reference: c.reference, kind: c.kind, topic: c.topic, status: c.status, createdAt: c.messages[0].createdAt, lastMessageAt: last.createdAt, waitingSince: c.waitingSince,
      person: c.person, assignedTo: c.assigned ? staff(STAFF[c.assigned]) : null,
      lastMessage: { fromSupport: last.from === 'SUPPORT', text: last.text, hasImage: Boolean(last.imageUrl), at: last.createdAt },
    };
  };
  const agentOf = (a) => ({
    user: STAFF[a.id], givenAt: daysAgo(20), givenBy: staff(STAFF[1]), shifts: a.shifts, unanswered: waitingOf(a.id), active: true,
    on: a.on, byHand: a.byHand, onUntil: a.on ? inHours(4) : null, nextOnAt: a.on || !a.shifts.length ? null : inHours(30),
  });
  const desk = () => {
    const mine = agents.find((a) => a.id === me);
    return { success: true, userId: me, counts: { mine: waitingOf(me), waiting: conversations.filter((c) => owed(c) && !c.assigned).length }, agent: mine ? agentOf(mine) : null };
  };
  const read = (c) => ({ success: true, conversation: { ...show(c), person: { ...c.person, createdAt: daysAgo(200) }, link: c.link }, messages: c.messages, olderCursor: null });

  const atDesk = (fn) => (m, b, u) => (holds('support.desk') || agents.some((a) => a.id === me) ? fn(m, b, u) : json(403, { code: 'SUPPORT_RIGHT_REQUIRED', message: 'This needs the support right.' }));
  const held = (fn) => atDesk((m, b) => {
    const c = conversations.find((x) => x.id === m[1]);
    return c ? fn(c, b) : json(404, { code: 'CONVERSATION_NOT_FOUND', message: 'This conversation was not found.' });
  });
  const mustHave = (fn) => held((c, b) => (c.assigned && c.assigned !== me ? json(409, { code: 'HELD_BY_ANOTHER', message: 'Someone else has this conversation. Take it over first.' }) : fn(c, b)));
  const admin = (fn) => (m, b) => (holds('users.role_change') ? fn(m, b) : json(403, { message: 'Admin permission required: users.role_change', requiredPermissions: ['users.role_change'] }));
  const byId = (m) => agents.find((a) => a.id === Number(m[1]));
  const add = (c, from, b, change) => {
    if (c.messages.some((x) => x.sendOnceId === b.sendOnceId)) return ok({ ...read(c), created: false });
    c.messages.push(say(from, b.text, minutesAgo(0), me, { sendOnceId: b.sendOnceId }));
    Object.assign(c, change);
    return created({ ...read(c), created: true });
  };

  const DESK = '^\\/api\\/support-desk';
  const PEOPLE = '^\\/api\\/admin\\/support-people';
  const route = (verb, path, feed, answer, full = false) => ({ verb, pattern: new RegExp(path), feed, answer, full });
  const VIEW = { mine: (c) => c.assigned === me && c.status !== 'SOLVED', waiting: (c) => !c.assigned && owed(c), all: () => true, solved: (c) => c.status === 'SOLVED' };

  return { routes: [
    route('GET', `${DESK}\\/me$`, 'support-me', atDesk(() => ok(desk()))),
    route('PUT', `${DESK}\\/me\\/on$`, null, atDesk((_m, b) => {
      const mine = agents.find((a) => a.id === me);
      if (!mine) return json(409, { code: 'NOT_A_SUPPORT_PERSON', message: 'Only support people have a switch. An admin can add you to them.' });
      Object.assign(mine, { on: b.on, byHand: true });
      return ok(desk());
    })),
    route('GET', `${DESK}\\/people$`, 'support-people', atDesk(() => ok({ success: true, people: agents.map(agentOf) }))),
    route('GET', `${DESK}\\/conversations\\?(.*)$`, 'support-list', atDesk((m) => {
      const by = new URLSearchParams(m[1]);
      const words = (by.get('q') || '').toLowerCase();
      const found = conversations.filter(VIEW[by.get('view')]).filter((c) => `${c.reference} ${c.person.displayName} ${c.person.username} ${c.person.azamanId}`.toLowerCase().includes(words));
      return ok({ success: true, conversations: found.map(show), nextCursor: null });
    }), true),
    route('GET', `${DESK}\\/conversations\\/([^/?]+)$`, 'support-thread', held((c) => ok(read(c)))),
    route('POST', `${DESK}\\/conversations\\/([^/]+)\\/replies$`, 'support-send', mustHave((c, b) => add(c, 'SUPPORT', b, { status: b.status, assigned: me, waitingSince: null }))),
    route('POST', `${DESK}\\/conversations\\/([^/]+)\\/notes$`, 'support-send', held((c, b) => add(c, 'NOTE', b, {}))),
    route('POST', `${DESK}\\/conversations\\/([^/]+)\\/hand-over$`, null, held((c, b) => { c.assigned = b.toUserId; return ok(read(c)); })),
    route('PATCH', `${DESK}\\/conversations\\/([^/]+)\\/status$`, null, mustHave((c, b) => { Object.assign(c, { status: b.status, assigned: me }); return ok(read(c)); })),
    route('POST', `${PEOPLE}\\/find$`, null, admin(() => ok({ success: true, person: STAFF[3], hasSupportRight: agents.some((a) => a.id === 3) }))),
    route('POST', `${PEOPLE}$`, null, admin(() => {
      const given = !agents.some((a) => a.id === 3);
      if (given) agents.push({ id: 3, on: false, byHand: false, shifts: [] });
      return ok({ success: true, person: agentOf(agents.find((a) => a.id === 3)), given });
    })),
    route('DELETE', `${PEOPLE}\\/(\\d+)$`, null, admin((m) => {
      const at = agents.findIndex((a) => a.id === Number(m[1]));
      if (at >= 0) agents.splice(at, 1);
      return ok({ success: true, removed: at >= 0 });
    })),
    route('POST', `${PEOPLE}\\/(\\d+)\\/shifts$`, null, admin((m, b) => {
      const a = byId(m);
      if (!a) return notFound('This person does not have the support right.');
      a.shifts.push(shift(b.day, b.startMinute, b.endMinute));
      return ok({ success: true, person: agentOf(a), added: true });
    })),
    route('DELETE', `${PEOPLE}\\/(\\d+)\\/shifts\\/([^/]+)$`, null, admin((m) => {
      const a = byId(m);
      if (!a) return notFound('This person does not have the support right.');
      a.shifts = a.shifts.filter((s) => s.id !== m[2]);
      return ok({ success: true, person: agentOf(a), removed: true });
    })),
  ] };
}
