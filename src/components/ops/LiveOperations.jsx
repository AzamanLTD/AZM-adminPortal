// src/components/ops/LiveOperations.jsx
// =============================================================================
// Live operations: requests, HTTP errors and P95 time over the server's own
// window, asked for every 20 seconds while the page is in view. Shown only
// when the health answer says operationsAvailable. The server decides what is
// an alert; this panel shows the figures behind it and where to look.
//
// A figure the server did not send is "—", never 0. When answers stop, the
// last figures stay, marked from the first missed update, and nothing says
// all is well.
// =============================================================================
import { useEffect, useState } from 'react';
import { Button, Card, CardBody } from '@/components/forge';
import { Activity, AlertTriangle, Clock } from '@/components/icons';
import { Notice, ReadFailed } from '@/components/ops/OpsBits';
import { Figures, Panel } from '@/components/overview/OverviewParts';
import { count, millis } from '@/lib/readers/ops';
import { OPERATIONS_POLL_MS, useServiceOperations } from '@/lib/readers/ops.hooks';

/** Three missed turns: the figures are no longer live. */
export const STALE_MS = 3 * OPERATIONS_POLL_MS;
/** How often the open panel checks the age of its figures. */
const CLOCK_MS = 10_000;

const clock = (t, seconds = false) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });
const requests = (n) => `${count(n)} ${n === 1 ? 'request' : 'requests'}`;
const windowWords = (s) => (s % 60 === 0 ? (s === 60 ? '1 minute' : `${count(s / 60)} minutes`) : `${count(s)} seconds`);
const megabytes = (b) => (b === null ? '—' : `${count(b / 1048576)} MB`);

/** @param {number | null} s seconds */
export function duration(s) {
  if (s === null) return '—';
  const m = Math.floor(s / 60);
  if (m < 1) return `${Math.floor(s)} s`;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

/** The total of a figure over the areas; unknown when any area did not send it. */
export function total(rows, key) {
  return rows.some((r) => r[key] === null) ? null : rows.reduce((sum, r) => sum + r[key], 0);
}

/**
 * @param {{ health: { value?: any, error?: any }, className?: string }} props
 */
export function LiveOperations({ health, className }) {
  // A health answer that fails for a moment keeps its last value, and must not
  // hide this panel just when it is needed. A refusal does hide it.
  if (health.value?.operationsAvailable !== true || health.error?.statusCode === 403) return null;
  return <Live className={className} sampleAvailable={health.value.traceSummaryAvailable === true} />;
}

function Live({ className, sampleAvailable }) {
  const [paused, setPaused] = useState(false);
  const read = useServiceOperations({ paused });
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
  return <LiveOperationsPanel read={read} paused={paused} onPause={setPaused} sampleAvailable={sampleAvailable} className={className} />;
}

/**
 * The panel, drawn from a read; makes no request itself.
 * @param {{ read: ReturnType<typeof useServiceOperations>, paused?: boolean, onPause?: (v: boolean) => void, sampleAvailable?: boolean, className?: string }} props
 */
export function LiveOperationsPanel({ read, paused = false, onPause = () => {}, sampleAvailable = false, className }) {
  const { value, failed, error, offline, refetch } = read;
  const refused = error?.statusCode === 403;
  const shown = refused ? undefined : value;
  const stale = Boolean(shown && Date.now() - shown.seenAt >= STALE_MS);
  const state = shown ? (stale ? 'stale' : offline ? 'offline' : failed ? 'failing' : 'ready') : failed ? 'failed' : 'loading';
  // Said again only when the words change, so a routine refresh is silent.
  const alerts = shown ? [...shown.alerts.map(alertTitle), ...(shown.unreadAlerts ? ['one or more alerts this page cannot name'] : [])].join('; ') : '';
  // Once an update is missed, the last answer cannot speak for now.
  const said = !shown ? '' : stale ? 'Live operations figures are out of date'
    : offline || failed ? `Live operations updates are interrupted${alerts && `. Last known operations alerts: ${alerts}`}`
      : alerts ? `Operations alerts: ${alerts}` : 'No operations alerts';
  return (
    <Panel title="Live operations" span={className} testId="live-operations"
      lede={`Updates every ${OPERATIONS_POLL_MS / 1000} seconds while this page is in view.`}
      action={shown && (
        <Button style={{ minHeight: 'var(--h-xl)' }} onClick={() => onPause(!paused)}>{paused ? 'Resume updates' : 'Pause updates'}</Button>
      )}>
      <Card data-state={state}>
        <span role="status" className="sr-only">{said}</span>
        {shown ? <Operations value={shown} stale={stale} failed={failed} offline={offline} paused={paused} sampleAvailable={sampleAvailable} />
          // Only a refusal carries the server's words; any other failure is said plainly.
          : failed ? <ReadFailed error={refused ? error : { shape: error?.shape }} what="the live operations figures" onRetry={() => refetch()} testId="live-operations-failed" />
            : (
              <CardBody>
                {offline ? <p className="i-small" style={{ margin: 0 }}>Waiting for a connection.</p>
                  : <div className="i-skel" style={{ height: 160 }} role="img" aria-label="Loading the live operations figures" />}
              </CardBody>
            )}
      </Card>
    </Panel>
  );
}

const alertTitle = ({ label, reason }) => (reason === 'errors' ? `${label}: server errors` : `${label}: slow responses`);

function alertEvidence({ row, reason }, span) {
  if (reason === 'errors') {
    return !row || row.serverErrors === null || row.requests === null ? 'The server raised this alert without its error figures.'
      : `${count(row.serverErrors)} of ${requests(row.requests)} answered HTTP 5xx in the ${span}.`;
  }
  return !row || row.p95Millis === null ? 'The server raised this alert without its response time.'
    : `P95 time was ${millis(row.p95Millis)}${row.requests === null ? '' : ` over ${requests(row.requests)}`} in the ${span}.`;
}

function alertGuidance({ area, reason }, sampleAvailable) {
  const sample = sampleAvailable ? ' Load a sample in Service performance below to compare areas.' : '';
  if (reason === 'latency') {
    return `If other areas or the event loop are slow too, look at the whole server first. If not, look at what this area waits for, such as the database or a provider.${sample}`;
  }
  return (area === 'payments'
    ? 'Check the server logs and the provider status. Confirm what happened to a payment before anyone retries it.'
    : 'Check the server logs for this area and what changed in the last release.') + sample;
}

function Operations({ value, stale, failed, offline, paused, sampleAvailable }) {
  const { rows, alerts, unreadAlerts, history, runtime, windowSeconds, seenAt } = value;
  const span = windowWords(windowSeconds);
  const interrupted = failed || offline;
  const figure = (key, label, text, note) => ({ key: `ops-${key}`, label, value: text, note });
  return (
    <CardBody>
      <div className="i-stack ov-live">
        {(stale || interrupted) && (
          <div className="i-banner i-banner--hold" data-testid="live-operations-stale">
            <Clock size={16} strokeWidth={1.75} aria-hidden />
            <div className="i-banner__body">
              <div className="i-banner__title">{stale ? 'These figures are out of date' : offline ? 'No connection' : 'The last update failed'}</div>
              <div>
                {stale ? 'They' : 'These figures'} are from {clock(seenAt, true)}. {paused ? 'Updates are paused. Resume them before acting on these figures.'
                  : offline ? 'This browser is offline. Updates start again with the connection.'
                    : failed ? 'The server did not give a usable answer. This page keeps trying.'
                      : 'No newer measurement has arrived. This page keeps trying.'}
              </div>
            </div>
          </div>
        )}

        {alerts.length > 0 && (
          <ul aria-label="Operations alerts" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
            {alerts.map((a) => (
              <li key={`${a.area}-${a.reason}`} className={`i-banner i-banner--${a.reason === 'errors' ? 'stop' : 'hold'}`} data-testid={`live-operations-alert-${a.area}-${a.reason}`}>
                <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                <div className="i-banner__body">
                  <div className="i-banner__title">{alertTitle(a)}</div>
                  <div>{alertEvidence(a, stale ? `${span} before ${clock(seenAt)}` : `last ${span}`)}{stale ? '' : ` ${alertGuidance(a, sampleAvailable)}`}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {unreadAlerts > 0 && <Notice icon={AlertTriangle}>The server sent {count(unreadAlerts)} {unreadAlerts === 1 ? 'alert' : 'alerts'} this page cannot name. Check the server directly.</Notice>}
        {alerts.length === 0 && unreadAlerts === 0 && !stale && !interrupted && (
          <p className="i-small" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}>
            <Activity size={16} strokeWidth={1.75} style={{ flex: 'none' }} aria-hidden />
            {rows.length === 0 ? `No requests were measured in the last ${span}, so there is nothing to raise an alert from.` : 'The server raised no alerts. This does not prove every service is healthy.'}
          </p>
        )}

        <Figures items={[
          figure('requests', 'Requests', rows.length ? count(total(rows, 'requests')) : null, `Over ${span}`),
          figure('5xx', 'HTTP 5xx', rows.length ? count(total(rows, 'serverErrors')) : null, `Over ${span}`),
          figure('cpu', 'CPU', runtime.cpuPercent === null ? null : `${runtime.cpuPercent.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`, 'Server process'),
          figure('memory', 'Memory', megabytes(runtime.rssBytes), `Heap in use ${megabytes(runtime.heapUsedBytes)}`),
          figure('loop', 'Event loop P95', millis(runtime.eventLoopP95Millis), 'Delay before work starts'),
          figure('uptime', 'Uptime', duration(runtime.uptimeSeconds), 'Since the process started'),
        ]} />

        <Trend minutes={history} />
        {value.client && (
          <section aria-label="App and assistant activity">
            <h3>App and assistant activity</h3>
            <p className="i-small">Based on {count(value.client.reports)} app reports over {span}. These are events from participating devices. One person can send several reports.</p>
            <Figures items={[
              figure('frames', 'Frames drawn', count(value.client.frames), 'Reported by the app'),
              figure('slow', 'Slow frames', count(value.client.slowFrames), 'Build or rendering took over 16.7 ms'),
              figure('opened', 'Assistant opened', count(value.client.opened), 'Assistant sessions started'),
              figure('suggested', 'Requests matched', count(value.client.suggested), 'Typed requests with a suggestion'),
              figure('accepted', 'Destinations opened', count(value.client.accepted), 'Includes default shortcuts'),
              figure('failed', 'Unmatched or failed', count(value.client.failed), 'No match, failed lookup or interrupted navigation'),
            ]} />
          </section>
        )}
        {rows.length > 0 && <AreaTable rows={rows} span={span} />}
        {rows.length > 0 && (
          <details className="i-small">
            <summary style={SUMMARY}>How to read these figures</summary>
            <p>Interrupted requests ended before the response finished. P95 shows the time bucket containing the 95th percentile. The value is an upper bound. Times above 10 seconds have no upper bound here.</p>
            <p>An area needs at least 20 requests in the window for an alert. An alert appears when at least 5% return HTTP 5xx or more than 5% take a second or longer.</p>
          </details>
        )}
        <p className="i-small" style={{ margin: 0 }}>Updated {clock(seenAt, true)}. Measured by the server process that answered.</p>
      </div>
    </CardBody>
  );
}

const SUMMARY = { cursor: 'pointer', minHeight: 'var(--h-xl)', lineHeight: 'var(--h-xl)' };
const swatch = (background) => <span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background, display: 'inline-block', marginRight: 6 }} />;
const minuteWords = (p) => (p.requests === null ? `${clock(p.at)}: not reported` : `${clock(p.at)}: ${requests(p.requests)}, HTTP 5xx ${count(p.serverErrors)}`);

/** Requests by minute, with HTTP 5xx at the foot of each bar. A minute not reported is a gap. */
function Trend({ minutes }) {
  const known = minutes.filter((p) => p.requests !== null);
  if (known.length < 2) return <p className="i-small" style={{ margin: 0 }}>Not enough minutes measured yet to draw a trend.</p>;
  const peak = Math.max(...known.map((p) => p.requests));
  const errorsKnown = known.filter((p) => p.serverErrors !== null);
  const failing = errorsKnown.filter((p) => p.serverErrors > 0).length;
  const [first, last] = [minutes[0], minutes[minutes.length - 1]];
  const summary = `Requests by minute from ${clock(first.at)} to ${clock(last.at)}. The busiest minute had ${requests(peak)}. HTTP 5xx in ${count(failing)} of ${count(errorsKnown.length)} reported minutes.`;
  const height = (n) => `${peak ? (100 * n) / peak : 0}%`;
  return (
    <div data-testid="live-operations-trend">
      <div className="i-small" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 16px', marginBottom: 8 }}>
        <span>Requests by minute, peak {count(peak)}</span>
        <span style={{ display: 'flex', gap: 16 }}><span>{swatch('var(--text-3)')}Requests</span><span>{swatch('var(--stop)')}HTTP 5xx</span></span>
      </div>
      <div role="img" aria-label={summary} style={{ display: 'flex', alignItems: 'stretch', gap: 2, height: 72, borderBottom: '1px solid var(--line-firm)' }}>
        {minutes.map((p) => (
          <div key={p.at} title={minuteWords(p)} style={{ flex: '1 1 0', minWidth: 0, position: 'relative' }}>
            {p.requests > 0 && <div style={{ position: 'absolute', insetInline: 0, bottom: 0, height: height(p.requests), minHeight: 2, background: 'var(--text-3)', borderRadius: '2px 2px 0 0' }} />}
            {p.requests !== null && p.serverErrors > 0 && <div style={{ position: 'absolute', insetInline: 0, bottom: 0, height: height(Math.min(p.serverErrors, p.requests)), minHeight: 4, background: 'var(--stop)' }} />}
          </div>
        ))}
      </div>
      <div className="i-small i-num" aria-hidden style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
        <span>{clock(first.at)}</span><span>{clock(last.at)}</span>
      </div>
      <details>
        <summary style={SUMMARY}>Figures by minute</summary>
        <div className="i-table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }} tabIndex={0} role="region" aria-label="Figures by minute">
          <table className="i-table">
            <caption className="sr-only">Requests and HTTP 5xx by minute, newest first</caption>
            <thead><tr><th scope="col">Minute</th><th scope="col" data-numeric>Requests</th><th scope="col" data-numeric>HTTP 5xx</th></tr></thead>
            <tbody>
              {[...minutes].reverse().map((p) => (
                <tr key={p.at}>
                  <td className="i-num">{clock(p.at)}</td>
                  <td data-numeric className="i-num">{count(p.requests)}</td>
                  <td data-numeric className="i-num">{count(p.serverErrors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function AreaTable({ rows, span }) {
  return (
    <details>
      <summary style={SUMMARY}>Figures by area ({count(rows.length)})</summary>
      <div className="i-table-wrap">
        <table className="i-table">
          <caption className="sr-only">Requests, HTTP errors and P95 time by area over {span}</caption>
          <thead>
            <tr>
              <th scope="col">Area</th><th scope="col" data-numeric>Requests</th><th scope="col" data-numeric>HTTP 4xx</th>
              <th scope="col" data-numeric>HTTP 5xx</th><th scope="col" data-numeric>Interrupted</th><th scope="col" data-numeric>P95 time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} data-testid={`live-operations-${r.key}`}>
                <td>{r.label}</td>
                <td data-numeric className="i-num">{count(r.requests)}</td>
                <td data-numeric className="i-num">{count(r.clientErrors)}</td>
                <td data-numeric className="i-num">{count(r.serverErrors)}</td>
                <td data-numeric className="i-num">{count(r.aborted)}</td>
                <td data-numeric className="i-num">{millis(r.p95Millis)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
