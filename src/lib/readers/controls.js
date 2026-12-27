// src/lib/readers/controls.js
// =============================================================================
// Reads what the control pages show: Money checks, Reports, Account deletions,
// Launch and features. Each returns null for an answer it does not recognise,
// so a page shows a failure and never an empty list or a 0 in its place.
// =============================================================================
import { sayCode } from '@/lib/codeWords';
import { safeUrl } from '@/lib/safeUrl';
import { toNumber } from './ops';
import { momentText } from '@/lib/dates';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const id = (v) => (typeof v === 'number' || str(v) ? String(v) : null);
const when = (v) => (str(v) && !Number.isNaN(new Date(v).getTime()) ? v : null);
const whole = (v) => { const n = typeof v === 'number' || typeof v === 'string' ? toNumber(v) : null; return n !== null && n >= 0 ? n : null; };

/** @template T @param {any} rows @param {(r: any) => T} read @returns {T[] | null} */
function rowsOf(rows, read) {
  if (!Array.isArray(rows) || rows.some((r) => !isObj(r) || id(r.id) === null)) return null;
  return rows.map(read);
}

// ── Money checks (GET /api/admin/reconciliation/*) ───────────────────────────

export function readChecksSummary(body) {
  const s = isObj(body?.summary) ? body.summary : null;
  if (!s || whole(s.openExceptions) === null) return null;
  return {
    open: whole(s.openExceptions),
    quarantined: whole(s.quarantinedObservations),
    stuckDeposits: whole(s.stuckPendingDeposits),
    oldestAt: when(s.oldestOpenCaseAt),
  };
}

export const readExceptions = (body) => rowsOf(body?.items, (r) => ({
  id: id(r.id), what: str(r.entityType), whatId: id(r.entityId), reference: str(r.reference), reason: str(r.reason), status: str(r.status),
  firstSeenAt: when(r.firstSeenAt), lastSeenAt: when(r.lastSeenAt),
}));
export const readQuarantined = (body) => rowsOf(body?.items, (r) => ({
  id: id(r.id), purpose: str(r.purpose), provider: str(r.provider), account: str(r.accountKey), claimedBy: str(r.claimedByRef), firstSeenAt: when(r.firstSeenAt),
}));
export const readStuckDeposits = (body) => rowsOf(body?.items, (r) => ({
  id: id(r.id), type: str(r.type), status: str(r.status), amountGhs: r.amountGhs ?? null, reference: str(r.reference), createdAt: when(r.createdAt),
}));

// ── Reports (GET /api/admin/reports) ─────────────────────────────────────────

export const REPORT_STATUSES = ['OPEN', 'REVIEWING', 'ACTIONED', 'DISMISSED'];
const person = (p) => (isObj(p) && id(p.id) !== null ? { id: p.id, username: str(p.username) } : null);

/** "friendshipId" → "Friendship id". */
const fieldWords = (key) => { const s = key.replace(/([A-Z])/g, ' $1').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
/**
 * The copy of what was reported, as label and text. Pictures are counted, never loaded.
 * @param {any} snapshot @returns {Array<{ label: string, text: string, file?: boolean }>}
 */
function copyOf(snapshot) {
  if (!isObj(snapshot)) return [];
  return Object.entries(snapshot).flatMap(([key, v]) => {
    if (/url$/i.test(key)) return str(v) ? [{ label: fieldWords(key).replace(/ url$/, ''), text: 'One file, not shown here', file: true }] : [];
    if (Array.isArray(v)) return v.length ? [{ label: fieldWords(key).replace(/ urls$/, 's'), text: `${v.length} item${v.length === 1 ? '' : 's'}, not shown here`, file: true }] : [];
    if (typeof v === 'number' || typeof v === 'boolean') return [{ label: fieldWords(key), text: String(v) }];
    if (!str(v)) return [];
    if (/At$/.test(key) && when(v)) return [{ label: fieldWords(key), text: momentText(v) }];
    // What a person wrote is shown as written; only the server's own codes are said in words.
    return [{ label: fieldWords(key), text: /(type|status|category)$/i.test(key) ? sayCode(v) : v }];
  });
}

/** The addresses of the reported pictures and films, for the opened report only. An unsafe one is dropped. */
function filesOf(snapshot) {
  if (!isObj(snapshot)) return [];
  const all = Object.entries(snapshot).flatMap(([key, v]) => (/url$/i.test(key) ? [v] : /urls$/i.test(key) && Array.isArray(v) ? v : []));
  return all.map((v) => safeUrl(v)).filter((href) => href !== null).map((href) => ({ href, film: /\.(mp4|mov|webm|m3u8)$|\/video\/upload\//i.test(href.split('?')[0]) }));
}
/** The hiding in force on the reported thing: null when it is not hidden, undefined when the server does not say. */
function hiddenOf(v) {
  if (v === undefined) return undefined;
  return isObj(v) && id(v.id) !== null ? { id: id(v.id), reason: str(v.reason), at: when(v.hiddenAt), by: person(v.hiddenBy) } : null;
}

/** @param {any} r */
const reportOf = (r) => ({
  id: id(r.id), type: str(r.targetType), targetId: id(r.targetId), reason: str(r.reason), details: str(r.details), copy: copyOf(r.snapshot),
  status: REPORT_STATUSES.includes(r.status) ? r.status : null, note: str(r.note), createdAt: when(r.createdAt), reviewedAt: when(r.reviewedAt),
  reporter: person(r.reporter), about: person(r.targetUser), reviewedBy: person(r.reviewedBy), hidden: hiddenOf(r.hidden),
});

export function readReports(body) {
  const items = rowsOf(body?.reports, reportOf);
  return items && { items, next: str(body.nextCursor) };
}

/** One report, opened: its files, and what was reported and done before. */
export function readOpenReport(body) {
  const r = isObj(body?.report) && id(body.report.id) !== null ? body.report : null;
  const h = isObj(body?.history) ? body.history : null;
  const hides = rowsOf(h?.hides, (x) => ({ id: id(x.id), type: str(x.targetType), reason: str(x.reason), at: when(x.hiddenAt), backAt: when(x.putBackAt), by: person(x.hiddenBy) }));
  if (!r || !h || !hides || [h.sameThing, h.aboutPerson, h.actedOn].some((n) => whole(n) === null)) return null;
  return { ...reportOf(r), files: filesOf(r.snapshot), history: { sameThing: whole(h.sameThing), aboutPerson: whole(h.aboutPerson), actedOn: whole(h.actedOn), hides } };
}

/** What each action does, said before it is done. Order: the mildest first. */
export const REPORT_ACTS = [
  { action: 'HIDE', label: 'Hide it', what: 'It is gone for everyone in Azaman. The person is told why.' },
  { action: 'HIDE_AND_WARN', label: 'Hide it and warn the person', what: 'They are also told their account can be closed if it happens again.' },
  { action: 'HIDE_AND_BAN', label: 'Hide it and ban the person', what: 'They are signed out and cannot use Azaman for the time you choose.' },
];
export const BAN_LENGTHS = [{ value: 'BAN_24H', label: 'One day' }, { value: 'BAN_1W', label: 'One week' }, { value: 'BAN_INDEF', label: 'For good' }];
/** Hiding a person or a group takes off what others see; hiding a business closes its page. */
export const HIDES_WHAT = {
  USER: 'Their picture, name and words are taken off. The account stays open.',
  GROUP: 'The group loses its name, picture and words. The chat stays open.',
  BUSINESS: 'The business is suspended and its page is closed to customers.',
  PRODUCT: 'The product leaves the shop, and the shop cannot put it back itself.',
  REVIEW: 'The review no longer shows and no longer counts in the rating.',
};
/** The server confirmed the hiding or the putting back. */
export const readHidden = (body) => (isObj(body) && id(body.hideId) !== null && body.finished === true ? { hideId: id(body.hideId), banned: Boolean(str(body.banStatus)) } : null);
export const readPutBack = (body) => (isObj(body) && body.back === true ? true : null);

/** The report as the server stored it after a decision; null when it did not confirm. */
export function readReportSave(body, status) {
  return isObj(body?.report) && body.report.status === status ? body.report : null;
}

// ── Launch and features (/api/early-access/admin/*) ──────────────────────────

const strings = (v) => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null);
export function readLaunch(body) {
  const s = isObj(body?.setting) ? body.setting : null;
  const features = strings(body?.features);
  // The stored list is what counts while the edition is off: the app is told none then.
  const locked = strings(s?.storedLockedFeatures) || strings(s?.lockedFeatures);
  if (!s || typeof s.launchEdition !== 'boolean' || !features || !locked) return null;
  return { on: s.launchEdition, locked, features, configured: s.configured !== false, money: moneyOf(s) };
}

const phaseIn = (v) => (v === 1 || v === 2 || v === 3 ? v : null);
/** How customers pay now, what was chosen, and how far this server release can go. Null: the server did not say. */
function moneyOf(s) {
  const now = phaseIn(s.moneyPhase);
  const highest = phaseIn(s.highestMoneyPhase);
  if (now === null || highest === null) return null;
  return { now, chosen: phaseIn(s.storedMoneyPhase) ?? now, highest };
}

export const MONEY_PHASES = [
  { phase: 1, label: 'Customers pay the business directly', what: 'Azaman keeps the bill, the proof of payment and the answer. No money passes through Azaman.' },
  { phase: 2, label: 'A payment provider takes the payment', what: 'Customers pay inside the app and the provider passes the money on. Azaman still holds none of it.' },
  { phase: 3, label: 'Azaman holds money', what: 'Balances, payments held until delivery, savings and Susu.' },
];

/** How many asked to be told about each feature. @returns {Record<string, number | null> | null} */
export function readWaiting(body) {
  if (!isObj(body?.counts)) return null;
  return Object.fromEntries(Object.entries(body.counts).map(([k, v]) => [k, whole(isObj(v) ? v.total : v)]));
}

export const FEATURES = {
  save: { label: 'Save', what: 'Savings goals and the save tab.' },
  susu: { label: 'Susu', what: 'Group savings.' },
  bills: { label: 'Bills', what: 'Airtime, power and other bills.' },
  send: { label: 'Send money', what: 'Sending money to a person, chat included.' },
  wallet_tools: { label: 'Wallet tools', what: 'Exchange, vaults and the rest of the wallet’s tools.' },
};

// ── Account deletions (/api/account-deletions/admin/*) ───────────────────────

export function readDeletions(body) {
  return rowsOf(body?.requests, (r) => ({
    id: id(r.id), userId: id(r.userId), ref: str(r.erasureRef), status: str(r.status), why: str(r.reasonCode),
    requestedAt: when(r.requestedAt), scheduledFor: when(r.scheduledFor), attempts: whole(r.attempts), lastError: str(r.lastError),
    blockers: Array.isArray(r.lastBlockers) ? r.lastBlockers.map((b) => (typeof b === 'string' ? b : str(b?.code))).filter(Boolean) : [],
    cancelledAt: when(r.cancelledAt), completedAt: when(r.completedAt),
  }));
}

/** What still stops one deletion, asked now. Null inside means the server could not say. */
export function readDeletionDetail(body) {
  if (!isObj(body?.request)) return null;
  const list = body.liveBlockers;
  return {
    blockers: Array.isArray(list)
      ? list.filter(isObj).map((b) => ({ code: str(b.code) || 'UNKNOWN', message: str(b.message), count: whole(b.count) })) : null,
  };
}

export function readDeletionSettings(body) {
  const s = isObj(body?.setting) ? body.setting : null;
  if (!s || typeof s.enabled !== 'boolean' || typeof s.dryRun !== 'boolean') return null;
  return { enabled: s.enabled, dryRun: s.dryRun, graceDays: whole(s.graceDays) };
}

export function readHeldMoney(body) {
  return rowsOf(body?.funds, (f) => ({
    id: id(f.id), userId: id(f.userId), source: str(f.source), reference: str(f.providerRef), amount: f.amount ?? null, currency: str(f.currency),
    status: str(f.status), note: str(f.note), createdAt: when(f.createdAt), resolvedAt: when(f.resolvedAt),
  }));
}
