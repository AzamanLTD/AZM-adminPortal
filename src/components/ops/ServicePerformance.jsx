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
      action={<Button size="sm" icon={RefreshCw} loading={fetching} onClick={() => load()}>{action}</Button>}>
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

function Sample({ sample, fetchedAt }) {
  return (
    <>
      <p className="i-small" style={{ margin: 0, padding: '14px 20px' }} data-testid="service-performance-scope">
        Sampled: up to {count(sample.traceLimit)} traces from the {count(sample.lookbackMinutes)} minutes before loading. Loaded <Ago iso={fetchedAt} />.
      </p>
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
