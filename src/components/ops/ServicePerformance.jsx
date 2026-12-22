// src/components/ops/ServicePerformance.jsx
// =============================================================================
// Service performance: requests, HTTP errors and P95 time per area, from a
// small recent sample. Shown only when the health answer says the server keeps
// one, and asked for only when the admin presses the button. A figure the
// server did not send is "—", never 0.
//
// Two samples are compared only when they were loaded at least one lookback
// window apart (the server's own lookbackMinutes), so that they do not count
// the same requests twice. A rise is reported with its evidence, not judged
// against a limit: there is no agreed limit for these figures.
// =============================================================================
import { useEffect, useState } from 'react';
import { Button, Card, CardBody } from '@/components/forge';
import { Activity, AlertTriangle, Clock, RefreshCw } from '@/components/icons';
import { Empty } from '@/components/kit';
import { Ago, ReadFailed } from '@/components/ops/OpsBits';
import { Panel } from '@/components/overview/OverviewParts';
import { count, millis } from '@/lib/readers/ops';
import { useServiceTraces } from '@/lib/readers/ops.hooks';

/** @typedef {{ key: string, label: string, samples: number | null, clientErrors: number | null, serverErrors: number | null, p95Millis: number | null }} Row */
/** @typedef {{ sample: { lookbackMinutes: number, traceLimit: number, rows: Row[] }, at: string }} Loading */

/** How often the panel looks at the clock again, so an open page can say its sample is old. */
const CLOCK_MS = 30_000;

const windowMs = (sample) => sample.lookbackMinutes * 60_000;

/**
 * The most recent earlier sample that may be compared with this one: taken
 * with the same settings, and loaded at least one lookback window before it.
 * @param {Loading[]} history
 * @param {Loading} current
 * @returns {Loading | null}
 */
export function baselineFor(history, current) {
  const latest = Date.parse(current.at) - windowMs(current.sample);
  return history
    .filter(({ sample, at }) => Date.parse(at) <= latest
      && sample.lookbackMinutes === current.sample.lookbackMinutes && sample.traceLimit === current.sample.traceLimit)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] || null;
}

/**
 * The samples worth keeping once this one is loaded: anything older than its
 * baseline can never be a baseline again. An empty sample has nothing to
 * compare with, so it is not kept.
 * @param {Loading[]} history
 * @param {Loading} current
 * @returns {Loading[]}
 */
export function remember(history, current) {
  if (current.sample.rows.length === 0 || history.some((x) => x.at === current.at)) return history;
  const base = baselineFor(history, current);
  return [...history.filter((x) => !base || Date.parse(x.at) >= Date.parse(base.at)), current];
}

const hasFailures = (/** @type {Row | undefined} */ r) => Boolean(r && r.samples > 0 && r.serverErrors !== null && r.serverErrors <= r.samples);
const hasTime = (/** @type {Row | undefined} */ r) => Boolean(r && r.samples > 0 && r.p95Millis !== null);

/**
 * What rose between two samples. Rises in the share of HTTP 5xx come first
 * (largest first), then P95 time, then HTTP 4xx share. A figure missing
 * from either sample is never compared; its area is named in `partial`.
 * @param {Row[]} before
 * @param {Row[]} now
 */
export function compareSamples(before, now) {
  const labels = new Map([...before, ...now].map((r) => [r.key, r.label]));
  const failures = [], times = [], refusals = [], partial = [];
  let compared = 0;
  for (const [key, label] of labels) {
    const a = before.find((r) => r.key === key);
    const b = now.find((r) => r.key === key);
    const failuresKnown = hasFailures(a) && hasFailures(b);
    const timeKnown = hasTime(a) && hasTime(b);
    const clientsKnown = [a, b].every((r) => r && r.samples > 0 && Number.isInteger(r.clientErrors)
      && r.clientErrors >= 0 && r.clientErrors + (r.serverErrors ?? 0) <= r.samples);
    if (clientsKnown) {
      const by = b.clientErrors / b.samples - a.clientErrors / a.samples;
      if (by > 0) refusals.push({ kind: 'client', label, a, b, by });
    }
    if (failuresKnown || timeKnown || clientsKnown) compared += 1;
    if (!failuresKnown || !timeKnown || !clientsKnown) partial.push(label);
    if (failuresKnown) {
      const by = b.serverErrors / b.samples - a.serverErrors / a.samples;
      if (by > 0) failures.push({ kind: 'failures', label, a, b, by });
    }
    // A rise too small to show in the figures as written is not a rise.
    if (timeKnown && b.p95Millis > a.p95Millis && millis(a.p95Millis) !== millis(b.p95Millis)) {
      times.push({ kind: 'time', label, a, b, by: b.p95Millis - a.p95Millis });
    }
  }
  const largestFirst = (x, y) => y.by - x.by;
  return { rises: [...failures.sort(largestFirst), ...times.sort(largestFirst), ...refusals.sort(largestFirst)], partial, compared };
}

/**
 * @param {{ health: { failed?: boolean, value?: any }, className?: string }} props
 */
export function ServicePerformance({ health, className }) {
  // Kept here, above the health check: a health answer that fails for a moment
  // hides the panel, and must not lose the sample to compare the next one with.
  const [history, setHistory] = useState(/** @type {Loading[]} */ ([]));
  if (health.failed || health.value?.traceSummaryAvailable !== true) return null;
  return <Loaded className={className} history={history} setHistory={setHistory} />;
}

function Loaded({ className, history, setHistory }) {
  const read = useServiceTraces();
  const { value, fetchedAt } = read;
  useEffect(() => {
    if (value && fetchedAt) setHistory((h) => remember(h, { sample: value, at: fetchedAt }));
  }, [value, fetchedAt, setHistory]);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!fetchedAt) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), CLOCK_MS);
    return () => clearInterval(timer);
  }, [fetchedAt]);
  return <ServicePerformancePanel read={read} history={history} className={className} />;
}

/**
 * The panel, drawn from a read; makes no request itself.
 * @param {{ read: ReturnType<typeof useServiceTraces>, history?: Loading[], className?: string }} props
 */
export function ServicePerformancePanel({ read, history = [], className }) {
  const { value, fetching, failed, error, fetchedAt, load } = read;
  const state = failed ? (fetching ? 'loading' : 'failed') : value ? 'ready' : fetching ? 'loading' : 'idle';
  const action = state === 'failed' ? 'Try again' : value ? 'Refresh sample' : 'Load sample';
  const old = Boolean(value && fetchedAt && Date.now() - Date.parse(fetchedAt) >= windowMs(value));
  const base = value && fetchedAt ? baselineFor(history, { sample: value, at: fetchedAt }) : null;
  const change = base && value.rows.length > 0 ? compareSamples(base.sample.rows, value.rows) : null;
  return (
    <Panel title="Service performance" span={className} testId="service-performance"
      lede="A recent sample of requests, not all traffic."
      action={<Button style={{ minHeight: 'var(--h-xl)' }} icon={RefreshCw} loading={fetching} onClick={() => load()}>{action}</Button>}>
      <Card data-state={state}>
        <span role="status" className="sr-only">
          {fetching ? 'Loading the sample' : state !== 'ready' ? ''
            : old ? 'This sample is out of date'
              : change?.rises.length ? `Sample loaded. ${riseTitle(change.rises[0])}` : 'Sample loaded'}
        </span>
        {state === 'idle' ? <CardBody><p className="i-small" style={{ margin: 0 }}>Not loaded yet. Load a sample to see each area.</p></CardBody>
          : state === 'loading' ? <CardBody><div className="i-skel" style={{ height: 120 }} /></CardBody>
            // Only a refusal carries the server's words; any other failure is said plainly.
            : state === 'failed' ? <ReadFailed error={error?.statusCode === 403 ? error : { shape: error?.shape }} what="the service performance sample" testId="service-performance-failed" />
              : <Sample sample={value} fetchedAt={fetchedAt} old={old} base={base} change={change} />}
      </Card>
    </Panel>
  );
}

const riseTitle = ({ kind, label }) => (kind === 'client' ? `${label}: larger share of HTTP 4xx` : kind === 'failures' ? `${label}: larger share of HTTP 5xx` : `${label}: slower P95 time`);

const requests = (n) => `${count(n)} sampled ${n === 1 ? 'request' : 'requests'}`;

function riseEvidence({ kind, a, b }) {
  if (kind === 'client') {
    return `HTTP 4xx went from ${count(a.clientErrors)} of ${requests(a.samples)} to ${count(b.clientErrors)} of ${requests(b.samples)}. These responses can include expected refusals.`;
  }
  return kind === 'failures'
    ? `HTTP 5xx went from ${count(a.serverErrors)} of ${requests(a.samples)} to ${count(b.serverErrors)} of ${requests(b.samples)}.`
    : `P95 time went from ${millis(a.p95Millis)} (${requests(a.samples)}) to ${millis(b.p95Millis)} (${requests(b.samples)}).`;
}

/** What changed since the earlier sample: the first area to look at, and on what evidence. */
function Change({ base, change, old, lookbackMinutes }) {
  if (!change) {
    return (
      <p className="i-small" style={{ margin: 0, padding: '0 20px 14px' }} data-testid="service-performance-no-baseline">
        No earlier sample to compare with. Samples are compared when loaded at least {count(lookbackMinutes)} minutes apart, while this page stays open.
      </p>
    );
  }
  const { rises, partial, compared } = change;
  const [top, ...others] = rises;
  return (
    <div style={{ padding: '0 20px 14px' }} data-testid="service-performance-change">
      {top ? (
        <div className="i-banner i-banner--hold">
          <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
          <div className="i-banner__body">
            <div className="i-banner__title">{riseTitle(top)}</div>
            <div>{riseEvidence(top)}{old ? '' : ` Look at ${top.label} first.`}</div>
          </div>
        </div>
      ) : (
        <p className="i-small" style={{ margin: 0 }}>
          {compared ? 'Nothing rose among the figures compared. This does not prove the service is healthy.' : 'The two samples have no figures in common to compare.'}
        </p>
      )}
      {others.length > 0 && <p className="i-small" style={{ margin: '8px 0 0' }}>Also rose: {others.map(riseTitle).join('; ')}.</p>}
      {partial.length > 0 && <p className="i-small" style={{ margin: '8px 0 0' }}>Not fully compared, because a figure is missing from one sample or both: {partial.join(', ')}.</p>}
      <p className="i-small" style={{ margin: '8px 0 0' }}>
        Compared with the sample loaded <Ago iso={base.at} />. Small samples can differ by chance.
      </p>
    </div>
  );
}

function LatencyComparison({ rows }) {
  const timed = rows.filter(r => r.samples > 0 && Number.isFinite(r.p95Millis))
    .sort((a, b) => b.p95Millis - a.p95Millis);
  if (timed.length < 2) return null;
  const peak = timed[0].p95Millis;
  return (
    <details style={{ padding: '0 20px 12px' }}>
      <summary style={{ cursor: 'pointer', minHeight: 'var(--h-xl)', lineHeight: 'var(--h-xl)' }}>Compare response times</summary>
      <p className="i-small">P95 is the time within which 95% of sampled requests finished. Small samples can change sharply.</p>
      <ol aria-label="P95 response time, slowest first" style={{ listStyle: 'none', padding: 0 }}>
        {timed.map(r => (
          <li key={r.key} style={{ padding: '8px 0' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
              <span>{r.label}</span>
              <span className="i-num">{millis(r.p95Millis)} · {count(r.samples)} {r.samples === 1 ? 'request' : 'requests'}</span>
            </div>
            <div aria-hidden="true" style={{ width: (peak ? 100 * r.p95Millis / peak : 0) + '%', height: 6, background: 'currentColor', borderRadius: 3, marginTop: 6 }} />
          </li>
        ))}
      </ol>
    </details>
  );
}

function Sample({ sample, fetchedAt, old, base, change }) {
  return (
    <>
      <p className="i-small" style={{ margin: 0, padding: '14px 20px' }} data-testid="service-performance-scope">
        Sampled: up to {count(sample.traceLimit)} traces from the {count(sample.lookbackMinutes)} minutes before loading. Loaded <Ago iso={fetchedAt} />.
      </p>
      {old && (
        <div style={{ padding: '0 20px 14px' }} data-testid="service-performance-old">
          <div className="i-banner i-banner--hold">
            <Clock size={16} strokeWidth={1.75} aria-hidden />
            <div className="i-banner__body">
              <div className="i-banner__title">This sample is out of date</div>
              <div>It holds nothing from the last {count(sample.lookbackMinutes)} minutes. Refresh it before acting on it.</div>
            </div>
          </div>
        </div>
      )}
      {sample.rows.length > 0 && <Change base={base} change={change} old={old} lookbackMinutes={sample.lookbackMinutes} />}
      <LatencyComparison rows={sample.rows} />
      {sample.rows.length === 0 ? <Empty icon={Activity} title="No requests in this sample" body="This does not mean there was no traffic." />
        : (
          <div className="i-table-wrap">
            <table className="i-table">
              <caption className="sr-only">Sampled requests, HTTP errors and P95 time by area</caption>
              <thead>
                <tr>
                  <th scope="col">Area</th><th scope="col" data-numeric>Sampled requests</th><th scope="col" data-numeric>HTTP 4xx</th>
                  <th scope="col" data-numeric>HTTP 5xx</th><th scope="col" data-numeric>P95 time</th>
                </tr>
              </thead>
              <tbody>
                {sample.rows.map((r) => (
                  <tr key={r.key} data-testid={`service-performance-${r.key}`}>
                    <td>{r.label}</td>
                    <td data-numeric className="i-num">{count(r.samples)}</td>
                    <td data-numeric className="i-num">{count(r.clientErrors)}</td>
                    <td data-numeric className="i-num">{count(r.serverErrors)}</td>
                    <td data-numeric className="i-num">{millis(r.p95Millis)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </>
  );
}
