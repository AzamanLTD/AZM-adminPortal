// src/components/ops/ServicePerformance.jsx
// =============================================================================
// Service performance: requests, HTTP errors and P95 time per area, from a
// small recent sample. Shown only when the health answer says the server keeps
// one, and asked for only when the admin presses the button. A figure the
// server did not send is "—", never 0.
// =============================================================================
import { Button, Card, CardBody } from '@/components/forge';
import { Activity, RefreshCw } from '@/components/icons';
import { Empty } from '@/components/kit';
import { Ago, ReadFailed } from '@/components/ops/OpsBits';
import { Panel } from '@/components/overview/OverviewParts';
import { count, millis } from '@/lib/readers/ops';
import { useServiceTraces } from '@/lib/readers/ops.hooks';

/**
 * @param {{ health: { failed?: boolean, value?: any }, className?: string }} props
 */
export function ServicePerformance({ health, className }) {
  if (health.failed || health.value?.traceSummaryAvailable !== true) return null;
  return <Loaded className={className} />;
}

function Loaded({ className }) {
  return <ServicePerformancePanel read={useServiceTraces()} className={className} />;
}

/**
 * The panel, drawn from a read; makes no request itself.
 * @param {{ read: ReturnType<typeof useServiceTraces>, className?: string }} props
 */
export function ServicePerformancePanel({ read, className }) {
  const { value, fetching, failed, error, fetchedAt, load } = read;
  const state = failed ? (fetching ? 'loading' : 'failed') : value ? 'ready' : fetching ? 'loading' : 'idle';
  const action = state === 'failed' ? 'Try again' : value ? 'Refresh sample' : 'Load sample';
  return (
    <Panel title="Service performance" span={className} testId="service-performance"
      lede="A recent sample of requests, not all traffic."
      action={<Button style={{ minHeight: 'var(--h-xl)' }} icon={RefreshCw} loading={fetching} onClick={() => load()}>{action}</Button>}>
      <Card data-state={state}>
        <span role="status" className="sr-only">
          {fetching ? 'Loading the sample' : state === 'ready' ? 'Sample loaded' : ''}
        </span>
        {state === 'idle' ? <CardBody><p className="i-small" style={{ margin: 0 }}>Not loaded yet. Load a sample to see each area.</p></CardBody>
          : state === 'loading' ? <CardBody><div className="i-skel" style={{ height: 120 }} /></CardBody>
            // Only a refusal carries the server's words; any other failure is said plainly.
            : state === 'failed' ? <ReadFailed error={error?.statusCode === 403 ? error : { shape: error?.shape }} what="the service performance sample" testId="service-performance-failed" />
              : <Sample sample={value} fetchedAt={fetchedAt} />}
      </Card>
    </Panel>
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

function Sample({ sample, fetchedAt }) {
  return (
    <>
      <p className="i-small" style={{ margin: 0, padding: '14px 20px' }} data-testid="service-performance-scope">
        Sampled: up to {count(sample.traceLimit)} traces from the {count(sample.lookbackMinutes)} minutes before loading. Loaded <Ago iso={fetchedAt} />.
      </p>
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
