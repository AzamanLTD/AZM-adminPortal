/**
 * System (/system): how the whole platform is doing, in one plain line and
 * then in parts, each of which opens for specifics.
 *
 *   GET /api/admin/system-health/overview    reports.view   every 15 s in view
 *   GET /api/admin/system-health/attention   every admin    every 30 s in view
 *   GET /api/admin/system-health/requests    super admins   only while open
 *   GET /readyz                              public         only while the first fails
 *
 * Read only. A figure the server does not send is "—" with the reason. When
 * answers stop, the last ones stay, marked, and nothing says all is well.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, Card } from '@/components/forge';
import { PageHead } from '@/components/kit';
import { Clock, RefreshCw } from '@/components/icons';
import { Notice, ReadFailed } from '@/components/ops/OpsBits';
import { LiveOperations } from '@/components/ops/LiveOperations';
import { RequestActivity } from '@/components/system/RequestActivity';
import {
  DatabasePart, JobsPart, LiveActivity, NeedsYou, ServerPart, ServicesPart, SystemHead,
} from '@/components/system/SystemParts';
import { useMotionTier } from '@/lib/motionTier';
import { useSystemHealth } from '@/lib/useAdminData';
import { useRead } from '@/lib/readers/ops.hooks';
import { readHealth } from '@/lib/readers/ops';
import { ATTENTION_POLL_MS, OVERVIEW_POLL_MS, refreshRecentRequests, useSystemView } from '@/lib/readers/systemView.hooks';
import { queueLines, systemNodes, systemProblems, verdict } from '@/lib/systemView';
import { reveal } from '@/components/desk/pageParts';

const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Requests by area: asked for only once the server part is open. */
function ServerAreas() {
  const health = useRead(useSystemHealth(), readHealth);
  // Its advice points at the sample that only the Overview holds.
  const value = health.value && { ...health.value, traceSummaryAvailable: false };
  return <LiveOperations health={{ ...health, value }} className="ov-span-12" />;
}

/**
 * The page, drawn from its reads; makes no request itself while its parts are closed.
 * @param {{
 *   overview: { data?: any, isError?: boolean, error?: any, isFetching?: boolean, dataUpdatedAt?: number, refetch: () => void },
 *   attention: { data?: any, isError?: boolean, error?: any, isFetching?: boolean, dataUpdatedAt?: number, refetch: () => void },
 *   reach: { answered: boolean, database: boolean | null, ready?: boolean } | null,
 *   tier: 'full' | 'lite' | 'still', now: number, startOpen?: string[],
 * }} props
 */
export function SystemView({ overview, attention, reach, tier, now, startOpen = [] }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(() => new Set(startOpen));
  const toggle = (/** @type {string} */ key) => setOpen((was) => { const next = new Set(was); if (!next.delete(key)) next.add(key); return next; });

  const seen = overview.data ?? null;
  const refused = overview.error?.statusCode === 403;
  const loading = (!seen && !overview.isError) || (!attention.data && !attention.isError);
  const queues = attention.data ? queueLines(attention.data) : null;
  const problems = refused ? [] : systemProblems(seen);

  // When an answer is overdue, the last one cannot speak for now.
  const age = (/** @type {{ dataUpdatedAt?: number }} */ q) => (q.dataUpdatedAt ? now - q.dataUpdatedAt : 0);
  const overdue = age(overview) >= 3 * OVERVIEW_POLL_MS;
  const systemLate = Boolean(seen) && !refused && (overview.isError || overdue);
  const queuesLate = Boolean(queues) && (attention.isError || age(attention) >= 3 * ATTENTION_POLL_MS);
  const late = [...(systemLate ? ['the system just now'] : []), ...(queuesLate ? ['the queues just now'] : [])];
  const line = verdict({ loading, reach, overview: refused ? null : seen, overviewRefused: refused, problems, queues, late });
  const down = line.kind === 'down';
  const nodes = systemNodes({ loading: !seen && !overview.isError, overview: refused || down ? null : seen, problems, queues, down: reach?.answered === false, refused });

  const readAt = Math.max(overview.dataUpdatedAt || 0, refused || !seen ? attention.dataUpdatedAt || 0 : 0);
  const goTo = (/** @type {string} */ key) => {
    if (key !== 'queues') setOpen((was) => new Set(was).add(key));
    requestAnimationFrame(() => reveal(document.getElementById(`sys-${key}`))?.scrollIntoView({ behavior: tier === 'still' ? 'auto' : 'smooth', block: 'center' }));
  };
  const part = (/** @type {string} */ key) => ({ overview: seen, open: open.has(key), onToggle: () => toggle(key) });

  return (
    <div className="ov sys" data-testid="system" data-tier={tier}>
      <PageHead title="System" lede="How the whole platform is doing now, and what needs a person."
        actions={<Button icon={RefreshCw} onClick={() => { overview.refetch(); attention.refetch(); void refreshRecentRequests(client); }}>Refresh</Button>} />

      <SystemHead line={line} nodes={nodes} tier={tier} beat={late.length || down ? 0 : overview.dataUpdatedAt || 0} onNode={goTo}
        updated={readAt ? `Updated ${clock(readAt)}` : overview.isError && attention.isError ? 'Not updated yet' : 'Updating'} />

      {systemLate && (
        <Notice tone="hold" icon={Clock} testId="system-stale">
          <div className="i-banner__title">{overview.error?.statusCode === 429 ? 'Updates are paused for a moment.' : overdue ? 'These figures are out of date' : 'The last update failed'}</div>
          They are from {clock(overview.dataUpdatedAt || 0)}. This page keeps trying.
        </Notice>
      )}

      <div className="ov-grid">
        <NeedsYou problems={problems} queues={queues} loading={loading} onSection={goTo} />
        <RequestActivity />
        {!seen || refused ? (
          <Card className="ov-span-12">
            {overview.isError ? <ReadFailed error={refused ? overview.error : { shape: overview.error?.shape, statusCode: overview.error?.statusCode }} what="how the system is doing" onRetry={() => overview.refetch()} testId="system-failed" />
              : <div className="i-skel" style={{ height: 260 }} role="img" aria-label="Checking the system" />}
          </Card>
        ) : (
          <>
            <LiveActivity {...part('activity')} />
            <ServerPart {...part('server')} now={now} />
            {open.has('server') && <ServerAreas />}
            <DatabasePart {...part('database')} />
            <JobsPart {...part('jobs')} />
            <ServicesPart {...part('services')} />
          </>
        )}
      </div>
    </div>
  );
}

export default function System() {
  const tier = useMotionTier();
  const reads = useSystemView();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);
  // A fresh answer is never older than the page's own clock.
  return <SystemView {...reads} tier={tier} now={Math.max(now, reads.overview.dataUpdatedAt || 0)} />;
}
