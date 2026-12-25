// src/lib/overview.js
// =============================================================================
// What the Overview (the landing page) works out from the reads it is given.
// Pure functions: the page hands in the reads it made (the shape `useRead`
// returns) and gets back plain data, so every rule below is tested without a
// browser.
//
// The rules:
//   - a queue that could not be read is "not checked", never "none waiting";
//   - an answer that lacks its figure is not a 0;
//   - a refusal (403) is named as a refusal, not as a failure;
//   - nothing is converted: a figure keeps the currency the server sent it in.
// =============================================================================
import { failureOf } from '@/lib/readers/ops';

/** Where the rollback switch lives (see classicOverviewOn). */
export const CLASSIC_OVERVIEW_KEY = 'azm.admin.overview';

/**
 * The switch back to the old landing page (the Command center). Two ways to
 * flip it, neither needing a deploy of the server:
 *   - build time:  VITE_ADMIN_OVERVIEW=classic
 *   - one browser: localStorage['azm.admin.overview'] = 'classic'
 * Anything else, or no value, shows the redesigned Overview.
 * @param {{ env?: Record<string, any>, storage?: { getItem: (k: string) => string | null } | null }} [where]
 */
export function classicOverviewOn(where) {
  const env = where?.env ?? (typeof import.meta !== 'undefined' ? import.meta.env : {}) ?? {};
  if (String(env?.VITE_ADMIN_OVERVIEW || '').toLowerCase() === 'classic') return true;
  let storage = where?.storage;
  if (storage === undefined) {
    try { storage = typeof window !== 'undefined' ? window.localStorage : null; } catch { storage = null; }
  }
  try { return String(storage?.getItem(CLASSIC_OVERVIEW_KEY) || '').toLowerCase() === 'classic'; } catch { return false; }
}

/**
 * @typedef {{ loading?: boolean, failed?: boolean, error?: any, value?: any }} Read
 * @typedef {{
 *   key: string, label: string, to: string, icon?: any, read: Read,
 *   figure: (value: any) => { n: number, more?: boolean } | null,
 * }} QueueSpec
 * @typedef {{
 *   key: string, label: string, to: string, icon?: any,
 *   state: 'loading' | 'waiting' | 'clear' | 'refused' | 'failed',
 *   n: number | null, more: boolean, why: string | null,
 * }} QueueLine
 */

/**
 * One queue, said as it is: waiting (with its count), clear, loading, refused
 * or not checked. A queue whose answer carries no figure is not checked.
 * @param {QueueSpec} q
 * @returns {QueueLine}
 */
export function queueLine(q) {
  const base = { key: q.key, label: q.label, to: q.to, icon: q.icon, n: null, more: false, why: null };
  const r = q.read;
  if (r.failed) {
    const f = failureOf(r.error, q.label.toLowerCase());
    return { ...base, state: f.refused ? 'refused' : 'failed', why: f.body || f.title || null };
  }
  if (r.loading || r.value === undefined) return { ...base, state: 'loading' };
  const fig = q.figure(r.value);
  if (!fig || !Number.isFinite(fig.n)) return { ...base, state: 'failed', why: 'The server answered without this figure.' };
  return { ...base, state: fig.n > 0 ? 'waiting' : 'clear', n: fig.n, more: fig.more === true };
}

/**
 * The "needs a human now" summary over every queue.
 * `waiting` is a floor when any queue is not checked or has more than it
 * counted; the page says so with `partial`.
 * @param {QueueSpec[]} specs
 */
export function needsNow(specs) {
  const lines = specs.map(queueLine);
  const waiting = lines.filter((l) => l.state === 'waiting').sort((a, b) => /** @type {number} */ (b.n) - /** @type {number} */ (a.n));
  const unchecked = lines.filter((l) => l.state === 'failed' || l.state === 'refused');
  const loading = lines.some((l) => l.state === 'loading');
  const total = waiting.reduce((s, l) => s + /** @type {number} */ (l.n), 0);
  return {
    lines,
    waiting,
    unchecked,
    loading,
    total,
    // Every queue was read and every one is empty: the only time "nothing waiting" is true.
    allClear: !loading && unchecked.length === 0 && waiting.length === 0,
    // A total that other queues may add to.
    partial: unchecked.length > 0 || waiting.some((l) => l.more),
  };
}

/**
 * The state of the platform as the server last reported it. `answering` is
 * the only state that means the server spoke; `unreachable` says the last ask
 * failed (the figures below it are then not shown as current).
 * @param {Read} health
 * @returns {'loading' | 'answering' | 'refused' | 'unreachable'}
 */
export function platformState(health) {
  if (health.failed) return failureOf(health.error, 'the platform status').refused ? 'refused' : 'unreachable';
  if (health.loading || health.value === undefined) return 'loading';
  return 'answering';
}

/** The five verticals, in the order the app lists them. Real Estate is not one. */
export const VERTICALS = Object.freeze([
  { key: 'eat', label: 'Eat', what: 'Restaurants and food' },
  { key: 'shop', label: 'Shop', what: 'Retail and stores' },
  { key: 'stay', label: 'Stay', what: 'Hotels and short stays' },
  { key: 'ride', label: 'Ride', what: 'Transit and trips' },
  { key: 'fuel', label: 'Fuel', what: 'Forecourts' },
]);

/**
 * What the server reports for each vertical today. Only Eat has a route
 * (the dine-in overview); the others have none, so their figures are "—".
 * When the server adds a per-vertical route, it is read here and nowhere else.
 * What businesses confirmed today as received from their customers is known
 * for all five: the server leaves out a vertical where nothing was confirmed,
 * so once it has answered, one it does not name is a true 0.
 * @param {Read} dineIn   the dine-in overview read
 * @param {Read} [paid]   today's confirmed payments (readers/paidDirect)
 */
export function verticalFigures(dineIn, paid) {
  const d = dineIn?.value;
  const p = paid && !paid.failed ? paid.value : null;
  const paidToday = (/** @type {string} */ key) => {
    const v = p?.byVertical.find((/** @type {{ key: string }} */ x) => x.key === key.toUpperCase());
    return p ? { payments: v ? v.payments : 0, amountGhs: v ? v.amountGhs : '0.00' } : null;
  };
  const dineInFigures = [
    { label: 'Open tabs', value: d ? d.openTabs : null },
    { label: 'Waiting to be paid', value: d ? d.finalizedTabs : null },
    { label: 'Closed today', value: d ? d.closedToday : null },
  ];
  const none = [{ label: 'Businesses', value: null }, { label: 'Orders today', value: null }, { label: 'Open now', value: null }];
  return {
    eat: { source: 'dine-in', figures: dineInFigures, read: dineIn, paid: paidToday('eat') },
    shop: { source: null, figures: none, read: null, paid: paidToday('shop') },
    stay: { source: null, figures: none, read: null, paid: paidToday('stay') },
    ride: { source: null, figures: none, read: null, paid: paidToday('ride') },
    fuel: { source: null, figures: none, read: null, paid: paidToday('fuel') },
  };
}

/**
 * Fold the connection state of the live feed into words.
 * @param {boolean | null | undefined} connected   null/undefined: unknown
 */
export function liveFeedWords(connected) {
  if (connected === true) return 'Connected';
  if (connected === false) return 'Not connected';
  return '—';
}
