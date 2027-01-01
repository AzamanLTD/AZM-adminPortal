// src/lib/readers/systemView.js
// =============================================================================
// What the System page reads, in one shape whichever server answers.
//
//   GET /api/admin/system-health/overview    reports.view
//   GET /api/admin/system-health/attention   every admin
//
// A server without these two (a 404) is read through the older routes, and
// what it does not report is null with that as the reason. An unknown figure
// is null with a reason, never 0. Pure functions only.
// =============================================================================
import { toNumber } from './ops';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const when = (v) => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? v : null);
const amount = (v) => { const n = typeof v === 'number' ? toNumber(v) : null; return n !== null && n >= 0 ? n : null; };
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);

/** Why a figure is missing when the server is one that has no System routes yet. */
export const OLDER_SERVER = 'This version of the server does not report it yet.';
const NOT_SENT = 'The server did not send it.';

/** A part of the overview: { value, reason }, its value read by `reader`. */
function part(raw, reader) {
  const value = isObj(raw) && isObj(raw.value) ? reader(raw.value) : null;
  return { value, reason: value ? null : str(raw?.reason) || NOT_SENT };
}

export const JOB_STATES = ['failed', 'late', 'running', 'waiting', 'ok', 'off'];
export const PROVIDER_STATES = ['failing', 'not_set_up', 'unused', 'unknown', 'working'];

function readJobs(v) {
  if (!Array.isArray(v.jobs)) return null;
  const jobs = list(v.jobs).filter((j) => str(j.name)).map((j) => ({
    name: j.name,
    state: JOB_STATES.includes(j.state) ? j.state : null,
    everyMillis: amount(j.everyMillis),
    lastStartedAt: when(j.lastStartedAt),
    lastSuccessAt: when(j.lastSuccessAt),
    lastFailureAt: when(j.lastFailureAt),
    lastDurationMillis: amount(j.lastDurationMillis),
    failures: amount(j.failures),
    lastError: str(j.lastError),
  }));
  return { mode: str(v.mode), scheduling: typeof v.scheduling === 'boolean' ? v.scheduling : null, jobs };
}

function readProviders(v) {
  if (!Array.isArray(v.items)) return null;
  return {
    since: when(v.since),
    items: list(v.items).filter((p) => str(p.key)).map((p) => ({
      key: p.key,
      label: str(p.label) || p.key,
      state: PROVIDER_STATES.includes(p.state) ? p.state : 'unknown',
      mode: str(p.mode),
      service: str(p.service),
      lastSuccessAt: when(p.lastSuccessAt),
      lastFailureAt: when(p.lastFailureAt),
      lastError: str(p.lastError),
      reason: str(p.reason),
    })),
  };
}

function readActivity(v) {
  if (!Array.isArray(v.items)) return null;
  return {
    countedAt: when(v.countedAt),
    items: list(v.items).filter((i) => str(i.key)).map((i) => ({
      key: i.key,
      label: str(i.label) || i.key,
      about: str(i.about),
      today: amount(i.today),
      yesterdayByNow: amount(i.yesterdayByNow),
      reason: amount(i.today) === null ? str(i.reason) || NOT_SENT : null,
    })),
  };
}

const readRequests = (v) => (amount(v.requests) === null ? null : {
  requests: amount(v.requests),
  serverErrors: amount(v.serverErrors),
  errorRate: amount(v.errorRate),
  p95Millis: amount(v.p95Millis),
  windowSeconds: amount(v.windowSeconds),
  cpuPercent: amount(v.cpuPercent),
  areas: Array.isArray(v.slowOrFailingAreas) ? v.slowOrFailingAreas.filter((a) => str(a)) : [],
});

function readServer(s) {
  const m = isObj(s.memory) ? s.memory : {};
  return {
    commit: str(s.commit),
    branch: str(s.branch),
    version: str(s.version),
    node: str(s.node),
    environment: str(s.environment),
    startedAt: when(s.startedAt),
    uptimeWords: /** @type {string | null} */ (null),
    memory: { usedBytes: amount(m.rssBytes), limitBytes: amount(m.limitBytes), heapUsedBytes: amount(m.heapUsedBytes) },
  };
}

/** The overview answer, or null when it is not one this page knows. @param {any} body */
export function readSystemOverview(body) {
  const d = body?.success === true ? body.data : null;
  if (!isObj(d) || !isObj(d.server) || !isObj(d.database) || typeof d.database.reachable !== 'boolean') return null;
  return {
    older: false,
    server: readServer(d.server),
    requests: part(d.requests, readRequests),
    database: {
      reachable: d.database.reachable,
      pingMillis: amount(d.database.pingMillis),
      details: part(d.database.details, (v) => ({ sizeBytes: amount(v.sizeBytes), connections: amount(v.connections), maxConnections: amount(v.maxConnections) })),
    },
    cache: str(d.cache?.state),
    jobs: part(d.jobs, readJobs),
    queue: part(d.queue, (v) => (amount(v.waiting) === null ? null : { waiting: amount(v.waiting), failedLastDay: amount(v.failedLastDay) })),
    connected: part(d.connected, (v) => (amount(v.people) === null ? null : { people: amount(v.people), admins: amount(v.admins) })),
    activity: part(d.activity, readActivity),
    providers: part(d.providers, readProviders),
  };
}

/** "214.30 MB" as the older health route writes memory, in bytes. */
function bytesOf(text) {
  const m = /^([\d.]+)\s*MB$/i.exec(String(text || '').trim());
  return m ? Number(m[1]) * 1048576 : null;
}

/** The older payout health rows as the one provider they describe. */
function payoutsOf(payouts) {
  const records = isObj(payouts?.data) ? Object.values(payouts.data) : [];
  const rows = records.filter((r) => isObj(r) && typeof r.healthy === 'boolean');
  if (rows.length === 0) return null;
  const at = (value) => when(value) ? new Date(value).toISOString() : null;
  const failing = rows.filter((row) => {
    const failure = at(row.lastFailureAt);
    return !row.healthy || (failure && failure >= (at(row.lastSuccessAt) || ''));
  });
  const incomplete = records.length !== rows.length || rows.some((row) =>
    (row.lastFailureAt != null && !at(row.lastFailureAt)) ||
    (row.lastSuccessAt != null && !at(row.lastSuccessAt)));
  if (incomplete && !failing.length) return null;
  const evidence = failing.length ? failing : rows;
  const last = (key) => evidence.map((r) => at(r[key])).filter(Boolean).sort().pop() || null;
  const lastSuccessAt = last('lastSuccessAt');
  const lastFailureAt = last('lastFailureAt');
  const unused = !lastSuccessAt && !lastFailureAt;
  return {
    since: null,
    items: [{
      key: 'payouts', label: 'Money out', mode: null, service: null, lastSuccessAt, lastFailureAt, lastError: null,
      state: failing.length ? 'failing' : unused ? 'unused' : 'working',
      reason: failing.length ? 'At least one payout service needs attention.' : unused ? 'Not used since the server started.' : null,
    }],
  };
}

/** Totals over the areas of the older live figures; null when they are not measured. */
function requestsOf(operations) {
  if (!operations) return null;
  const add = (key) => (operations.rows.some((r) => r[key] === null) ? null : operations.rows.reduce((n, r) => n + r[key], 0));
  const requests = add('requests');
  if (requests === null) return null;
  const serverErrors = add('serverErrors');
  return {
    requests,
    serverErrors,
    errorRate: requests && serverErrors !== null ? serverErrors / requests : null,
    // Each area's slowest times say nothing true about all of them together.
    p95Millis: operations.rows.length === 1 ? operations.rows[0].p95Millis : null,
    windowSeconds: operations.windowSeconds,
    cpuPercent: operations.runtime.cpuPercent,
    areas: [...new Set(operations.alerts.map((a) => a.area))],
  };
}

/**
 * The same shape from the older routes.
 * @param {{ health: any, operations?: any, payouts?: any }} answers
 *   health      GET /system-health, as sent
 *   operations  readServiceOperations(...) of /system-health/operations, or null
 *   payouts     GET /payment-providers/health, as sent, or null
 * @returns {ReturnType<typeof readSystemOverview>}
 */
export function fromOlderServer({ health, operations = null, payouts = null }) {
  const d = isObj(health?.data) ? health.data : health;
  if (!isObj(d) || !isObj(d.engine)) return null;
  const unknown = { value: null, reason: OLDER_SERVER };
  const requests = requestsOf(operations);
  const providers = payoutsOf(payouts);
  return {
    older: true,
    server: {
      commit: null, branch: null, version: null, node: str(d.engine.nodeVersion), environment: null,
      startedAt: null, uptimeWords: str(d.engine.uptime),
      memory: {
        usedBytes: operations?.runtime.rssBytes ?? null,
        limitBytes: null,
        heapUsedBytes: operations?.runtime.heapUsedBytes ?? bytesOf(d.engine.memoryUsage),
      },
    },
    requests: requests ? { value: requests, reason: null } : { value: null, reason: 'Request timing is switched off on this server.' },
    // The health answer is worked out from the database, so it was reached.
    database: { reachable: true, pingMillis: null, details: unknown },
    cache: null,
    jobs: unknown,
    queue: unknown,
    connected: unknown,
    activity: unknown,
    providers: providers ? { value: providers, reason: null } : unknown,
  };
}

/** The attention answer: every queue with its count, or why there is none. @param {any} body */
export function readAttention(body) {
  const d = body?.success === true ? body.data : null;
  if (!isObj(d) || !Array.isArray(d.items)) return null;
  return list(d.items).filter((i) => str(i.key)).map((i) => ({
    key: i.key,
    label: str(i.label) || i.key,
    allowed: i.allowed !== false,
    available: i.available !== false,
    needs: str(i.needs),
    count: amount(i.count),
    more: false,
    oldestAt: when(i.oldestAt),
    stuck: amount(i.stuck),
    stuckDeposits: amount(i.stuckDeposits),
    reason: amount(i.count) === null ? str(i.reason) || NOT_SENT : null,
  }));
}
