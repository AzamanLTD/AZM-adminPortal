// src/lib/systemView.js
// =============================================================================
// What the System page says, worked out from what was read. Pure functions.
//
// The rules:
//   - "Everything is working" is said only when every part and every queue this
//     admin may see was read, and none needs a person;
//   - a part that could not be read is never counted as fine;
//   - a queue this admin's role may not see is named, not counted;
//   - one thing is one line to act on, not one waiting item.
// =============================================================================
import { sayCode } from '@/lib/codeWords';
import { usdcOn } from '@/lib/cryptoScope';
import { count } from '@/lib/readers/ops';

/** The page where each queue is handled. */
export const QUEUE_PAGE = Object.freeze({
  withdrawals: '/withdrawals',
  payoutReview: '/withdrawals',
  reconciliation: '/money-checks',
  tradeDisputes: '/war-room',
  escrowDisputes: '/escrow-disputes',
  shopSaysNotPaid: '/paid-direct',
  refundsOwed: '/paid-direct',
  support: '/support',
  receivingAccounts: '/business-kyb',
  reports: '/reports',
  identity: '/users?tab=kyc',
  businesses: '/business-kyb',
  vendors: '/users?tab=vendors',
  susu: '/susu-incidents',
  deletions: '/account-deletions',
});

/** What each background job does, in words. A job not listed is said from its name. */
const JOBS = Object.freeze({
  leaderboard: 'Weekly leaderboard',
  analytics: 'Business figures',
  cfo: 'Spending review',
  'no-show-sweep': 'Mark guests who did not come',
  savings: 'Savings reminders',
  'account-events-old': 'Remove old account activity',
  'stored-files': 'Clean up deleted files and messages',
  'forgotten-files': 'Find unreferenced uploads',
  'vehicle-papers': 'Remind operators about vehicle documents',
  'invoice-repeats': 'Create recurring invoices',
  'testing-businesses': 'Maintain test businesses',
  'sold-out-for-today': 'Restore items sold out for the day',
  'sms-code-cleanup': 'Remove expired verification codes',
  'item-interest-tidy': 'Clear old and opted-out browsing history',
  'item-figures': 'Update product rankings',
  'item-pairs': 'Refresh related products',
  'reservation-reminder': 'Remind businesses to answer reservations',
  'hotel-room-repair': 'Correct stuck room availability',
  'support-desk': 'Assign support conversations',
  'withdrawal-recon': 'Confirm withdrawals',
  'payout-batch': 'Send payouts in batches',
  'deposit-recon': 'Confirm deposits',
  'escrow-expiry': 'Close expired escrows',
  vault: 'Vault releases',
  susu: 'Susu turns',
  'smart-route': 'Payout routes',
  'azm-auction': 'AZM auctions',
  'onchain-sweep': 'Move received crypto',
  'custody-recovery': 'Recover held crypto',
  'disappearing-msg': 'Delete disappearing messages',
  'proof-of-reserves': 'Proof of reserves',
  'transit-reminders': 'Trip reminders',
  'transit-settlements': 'Pay ride operators',
  'expired-ads': 'Close expired adverts',
  'transit-booking-expiry': 'Release unpaid seats',
  'account-deletion': 'Delete closed accounts',
  'store-rewards-expiry': 'Expire store rewards',
  'store-rewards-draw': 'Store reward draws',
  'store-rewards-reconcile': 'Check store rewards',
  'order-expiry': 'Cancel unpaid orders',
  'stay-expiry': 'Release unpaid stays',
  'webhook-retry': 'Retry provider messages',
  'webhook-delivery-retry': 'Retry messages to business systems',
  'susu-cycle-v2': 'Susu cycles',
  'susu-reminder': 'Susu reminders',
  'por-expiry': 'Expire proof of residency',
  'susu-initiation': 'Start Susu groups',
  'trade-milestones': 'Trade time warnings',
  'trade-escrow-release': 'Release trade escrows',
  'storefront-stake-daily': 'Store stake, daily',
  'storefront-stake-unstake': 'Store stake returns',
  'stories-expire': 'Remove old stories',
});
/** What the crypto jobs are called while USDC is out of the portal (lib/cryptoScope): they still run, so they are still listed. */
const JOBS_IN_CEDIS = Object.freeze({
  'azm-auction': 'Auctions',
  'onchain-sweep': 'Move received deposits',
  'custody-recovery': 'Recover held deposits',
});
/** @param {string} name */
export const jobWords = (name) => (!usdcOn() && JOBS_IN_CEDIS[name]) || JOBS[name] || sayCode(String(name).replace(/-/g, '_'));

/** @param {number | null} n @param {string} one @param {string} [many] */
export const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
/** @param {string[]} items */
const names = (items) => (items.length <= 2 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** "73 MB", "1.4 GB"; null when unknown. @param {number | null} b */
export function bytes(b) {
  if (b === null) return null;
  const mb = b / 1048576;
  if (mb < 1) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return mb < 1024 ? `${count(Math.round(mb))} MB` : `${(mb / 1024).toLocaleString('en-US', { maximumFractionDigits: 1 })} GB`;
}

/** "every 30 s", "every hour"; null when unknown. @param {number | null} ms */
export function everyWords(ms) {
  if (!ms) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `every ${s} s`;
  /** @type {Array<[number, string]>} */
  const units = [[604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
  const [size, word] = units.find(([u]) => s >= u && s % u === 0) || units[3];
  const n = Math.round(s / size);
  return n === 1 ? `every ${word}` : `every ${n} ${word}s`;
}

/** A share as a percentage; a tiny one is never rounded to 0. @param {number | null} share */
export function percent(share) {
  if (share === null) return null;
  if (share > 0 && share < 0.001) return '<0.1%';
  return `${(share * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
}

/**
 * @typedef {NonNullable<ReturnType<typeof import('./readers/systemView').readSystemOverview>>} SystemOverview
 * @typedef {{ key: string, section: string, tone: 'bad' | 'warn', label: string, detail: string }} Problem
 */

/**
 * What the system itself needs a person for.
 * @param {SystemOverview | null | undefined} o
 * @returns {Problem[]}
 */
export function systemProblems(o) {
  if (!o) return [];
  /** @type {Problem[]} */
  const out = [];
  const say = (/** @type {string} */ key, /** @type {string} */ section, /** @type {'bad' | 'warn'} */ tone, /** @type {string} */ label, /** @type {string} */ detail) => out.push({ key, section, tone, label, detail });

  if (!o.database.reachable) say('database', 'database', 'bad', 'The database is not answering', 'Nothing that reads or saves works until it does.');
  const size = o.database.details.value;
  if (size?.connections && size.maxConnections && size.connections / size.maxConnections >= 0.9) {
    say('connections', 'database', 'warn', 'The database is nearly out of connections', `${count(size.connections)} of ${count(size.maxConnections)} are in use.`);
  }
  if (o.cache === 'disconnected') say('cache', 'database', 'warn', 'Redis is not connected', 'Phone codes, rate limits and live updates between servers depend on it.');

  const areas = o.requests.value?.areas || [];
  if (areas.length) say('requests', 'server', 'warn', `Slow or failing: ${names(areas.map(sayCode))}`, 'More than 1 in 20 requests there failed or took over a second.');
  const { usedBytes, limitBytes } = o.server.memory;
  if (usedBytes !== null && limitBytes && usedBytes / limitBytes >= 0.9) {
    say('memory', 'server', 'warn', 'The server is nearly out of memory', `${bytes(usedBytes)} of ${bytes(limitBytes)} is in use. It restarts when it runs out.`);
  }

  const jobs = o.jobs.value;
  if (jobs?.scheduling === false) {
    say('jobs-off', 'jobs', 'bad', 'Background jobs are not running', 'Payouts, deposits, expiries and reminders wait until they do.');
  } else if (jobs) {
    const wrong = jobs.jobs.filter((j) => j.state === 'failed' || j.state === 'late');
    if (wrong.length) {
      const first = names(wrong.slice(0, 3).map((j) => jobWords(j.name)));
      say('jobs', 'jobs', wrong.some((j) => j.state === 'failed') ? 'bad' : 'warn',
        `${plural(wrong.length, 'background job')} failed or late`, wrong.length > 3 ? `${first}, and ${wrong.length - 3} more.` : `${first}.`);
    }
  }
  if (o.queue.value?.failedLastDay) {
    say('webhooks', 'jobs', 'warn', `${plural(o.queue.value.failedLastDay, 'message')} to business systems failed`, 'In the last 24 hours.');
  }

  const providers = o.providers.value?.items || [];
  providers.filter((p) => p.state === 'failing').forEach((p) => {
    const warning = p.key === 'payouts' && p.reason ? 'needs attention' : 'the last try failed';
    say(`provider-${p.key}`, 'services', 'bad', `${p.label}: ${warning}`, p.lastError || p.reason || 'The provider did not accept it.');
  });
  const payouts = providers.find((p) => p.key === 'payouts');
  if (payouts?.state === 'unknown') {
    say('provider-payouts', 'services', 'warn', 'Money out: health unavailable', payouts.reason || 'Payout health could not be checked.');
  }
  const missing = providers.filter((p) => p.state === 'not_set_up');
  if (missing.length) say('providers-missing', 'services', 'warn', `Not set up: ${names(missing.map((p) => p.label))}`, 'Open Outside services to see what each one stops.');
  // What is broken comes before what is worth a look.
  return out.sort((a, b) => Number(b.tone === 'bad') - Number(a.tone === 'bad'));
}

/**
 * The queues as lines, each with where it is handled.
 * @param {ReturnType<typeof import('./readers/systemView').readAttention> | undefined} items
 */
export function queueLines(items) {
  // Old attention responses may include P2P onboarding. Keep real disputes
  // and marketplace business approvals visible independently of this switch.
  const queues = usdcOn() ? items : items?.filter((q) => q.key !== 'vendors');
  return (queues || []).map((q) => ({
    ...q,
    to: QUEUE_PAGE[q.key] || null,
    state: !q.allowed ? 'refused' : !q.available ? 'absent' : q.count === null ? 'unread' : q.count > 0 ? 'waiting' : 'clear',
    // What the count alone does not say.
    note: q.stuck ? `${count(q.stuck)} for more than a day`
      : q.stuckDeposits ? `${plural(q.stuckDeposits, 'deposit')} still waiting after an hour` : null,
  }));
}

const PART_WORDS = { jobs: 'background jobs', activity: 'activity', providers: 'outside services', connected: 'people connected' };

/**
 * The one line the page opens with.
 * @param {{
 *   loading: boolean, reach: { answered: boolean, database: boolean | null, ready?: boolean } | null,
 *   overview: SystemOverview | null, overviewRefused: boolean, problems: Problem[], queues: ReturnType<typeof queueLines> | null,
 *   late?: string[],
 * }} seen
 * @returns {{ kind: 'loading' | 'ok' | 'needs' | 'down' | 'partial', text: string, detail: string }}
 */
export function verdict({ loading, reach, overview, overviewRefused, problems, queues, late = [] }) {
  if (reach && !reach.answered) return { kind: 'down', text: 'The server is not answering', detail: 'The app and the portals cannot work until it does. This page keeps trying.' };
  if (reach && reach.database === false) return { kind: 'down', text: 'The server answers, but its database does not', detail: 'Nothing that reads or saves works until it does. This page keeps trying.' };
  if (reach?.ready === false) return { kind: 'down', text: 'The server is not ready', detail: 'It answered the readiness check but did not report which service failed. This page keeps trying.' };

  const things = problems.length + (queues || []).filter((q) => q.state === 'waiting').length;
  // Request timing that is switched off is said in its own place: it is a choice, not a part that failed.
  const unread = [
    ...late,
    ...(!overview && !overviewRefused ? ['the system'] : []),
    ...(overview && overview.queue?.value?.failedLastDay == null ? ['business message delivery'] : []),
    ...(overview ? Object.keys(PART_WORDS).filter((k) => overview[k].value === null).map((k) => PART_WORDS[k]) : []),
    ...(queues ? queues.filter((q) => q.state === 'unread').map((q) => q.label.toLowerCase()) : ['the queues']),
  ];
  const hidden = (queues || []).filter((q) => q.state === 'refused').length + (overviewRefused ? 1 : 0);
  const rest = [
    unread.length ? `Could not check: ${names(unread)}.` : '',
    hidden ? `${plural(hidden, 'part')} your admin role cannot see.` : '',
  ].filter(Boolean).join(' ');

  if (loading) return { kind: 'loading', text: 'Checking the system', detail: '' };
  if (things > 0) return { kind: 'needs', text: things === 1 ? '1 thing needs you' : `${count(things)} things need you`, detail: rest };
  if (unread.length) return { kind: 'partial', text: 'Nothing needs you in what could be checked', detail: rest };
  if (hidden) return { kind: 'ok', text: 'Everything you can see is working', detail: rest };
  return { kind: 'ok', text: 'Everything is working', detail: 'Every part was checked and no queue is waiting.' };
}

/**
 * The five parts of the strip under the verdict, each with one word on how it is.
 * @param {{ loading: boolean, overview: SystemOverview | null, problems: Problem[], queues: ReturnType<typeof queueLines> | null, down?: boolean, refused?: boolean }} seen
 * @returns {Array<{ key: string, label: string, state: 'loading' | 'ok' | 'warn' | 'bad' | 'unknown', words: string }>}
 */
export function systemNodes({ loading, overview, problems, queues, down = false, refused = false }) {
  const toneOf = (/** @type {string} */ section) => {
    const own = problems.filter((p) => p.section === section);
    return own.some((p) => p.tone === 'bad') ? 'bad' : own.length ? 'warn' : 'ok';
  };
  const node = (/** @type {string} */ key, /** @type {string} */ label, /** @type {string | null | undefined} */ words) => {
    if (words && (overview || key === 'queues')) return { key, label, state: /** @type {any} */ (key === 'queues' ? 'ok' : toneOf(key)), words };
    return { key, label, state: /** @type {any} */ (loading ? 'loading' : 'unknown'), words: loading ? 'Checking' : refused && key !== 'queues' ? 'Not in your role' : 'Not known' };
  };
  const jobs = overview?.jobs.value;
  const counted = jobs?.jobs.filter((j) => j.state === 'ok').length;
  const running = jobs?.jobs.filter((j) => j.state === 'running').length;
  const summary = [
    counted && `${count(counted)} on time`,
    running && `${count(running)} running`,
  ].filter(Boolean).join(', ');
  const failing = jobs?.jobs.filter((j) => j.state === 'failed' || j.state === 'late').length;
  const providers = overview?.providers.value?.items;
  const working = providers?.filter((p) => p.state === 'working').length;
  const failed = providers?.filter((p) => p.state === 'failing').length;
  const p95 = overview?.requests.value?.p95Millis ?? null;
  const ping = overview?.database.pingMillis ?? null;

  const server = node('server', 'Server', overview && (p95 !== null ? `${count(Math.round(p95))} ms` : 'Answering'));
  const queueNode = node('queues', 'Queues', null);
  const read = (queues || []).filter((q) => q.count !== null);
  if (read.length) {
    const total = read.reduce((n, q) => n + (q.count || 0), 0);
    Object.assign(queueNode, { state: total ? 'warn' : 'ok', words: total ? `${count(total)} waiting` : 'Clear' });
  }
  return [
    down ? { ...server, state: 'bad', words: 'Not answering' } : server,
    node('database', 'Database', overview && (!overview.database.reachable ? 'Not answering' : ping !== null ? `${count(Math.round(ping))} ms` : 'Answering')),
    node('jobs', 'Jobs', !jobs ? null : jobs.scheduling === false ? 'Not running' : failing ? `${count(failing)} failed or late` : summary || (jobs.jobs.some((j) => j.state === 'waiting') ? 'Not run yet' : jobs.jobs.length && jobs.jobs.every((j) => j.state === 'off') ? 'Off' : null)),
    node('services', 'Services', !providers ? null : failed ? `${count(failed)} failing` : working ? `${count(working)} working` : 'Not used yet'),
    queueNode,
  ];
}
