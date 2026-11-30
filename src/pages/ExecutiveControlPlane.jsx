/**
 * Executive view: a read-only snapshot across the workforce, escrow disputes,
 * money exceptions and platform revenue.
 * Route: GET /api/admin/control-plane/executive-summary (staff.view);
 * read by src/lib/readers/system.js. Money there is USDC.
 *
 * Revenue is read where the Revenue page reads it, GET /api/admin/
 * profit-breakdown?period=24h and 7d (fees.manage): fees net of refunds. The
 * summary's own `profit` is a raw sum of the profit log, which also holds
 * withdrawal principal and profit liquidations, so it is not shown.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Users, Wifi, ShieldAlert, Landmark, AlertTriangle, TrendingUp, ExternalLink, Lock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getExecutiveSummary } from '@/lib/controlPlaneExecutiveApi';
import { readExecutiveSummary, money } from '@/lib/readers/system';
import { readRevenue } from '@/lib/readers/finance';
import { useProfitBreakdown } from '@/lib/useAdminData';
import { Button, Card, Skel } from '@/components/forge';
import { PageHead, StatCard, Failed, refusedBy } from '@/components/kit';
import { SectionHead, fmtDateTime, failMessage, words } from '@/components/system/parts';

// The escrow dispute statuses (prisma DisputeStatus), in the order a case moves.
const DISPUTE_ORDER = ['PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'RESOLVED'];

export default function ExecutiveControlPlane() {
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ['control-plane', 'executive-summary'],
    queryFn: async () => {
      const r = readExecutiveSummary(await getExecutiveSummary());
      if (!r) throw new Error('The server sent a snapshot this page could not read.');
      return r;
    },
    refetchInterval: 30_000,
  });
  const e = q.data;
  const sf = { loading: q.isLoading, failed: q.isError, refused: refusedBy(q.error, 'staff.view') };
  // Revenue, as the Revenue page counts it (fees net of refunds).
  const day = useProfitBreakdown('24h');
  const week = useProfitBreakdown('7d');
  const dayRev = useMemo(() => (day.data ? readRevenue(day.data, '24h') : null), [day.data]);
  const weekRev = useMemo(() => (week.data ? readRevenue(week.data, '7d') : null), [week.data]);
  const dayOk = dayRev && dayRev.periodKey === '24h' ? dayRev : null;
  const weekOk = weekRev && weekRev.periodKey === '7d' ? weekRev : null;
  const statuses = e ? [...DISPUTE_ORDER, ...Object.keys(e.disputes.byStatus).filter((k) => !DISPUTE_ORDER.includes(k))] : [];

  return (
    <div className="space-y-6">
      <PageHead
        title="Executive view"
        lede="A read-only snapshot across the workforce, escrow disputes, money exceptions and platform profit."
        actions={<Button icon={RefreshCw} loading={q.isFetching && !q.isLoading} onClick={() => q.refetch()}>Refresh</Button>}
      />

      {q.isError && (sf.refused
        ? <Failed inline title={`The snapshot was refused for this admin. ${sf.refused}`} />
        : <Failed inline title={`The snapshot could not be loaded: ${failMessage(q.error, 'no reason given')}`} onRetry={() => q.refetch()} />)}

      <div className="i-stat-row">
        <StatCard label="Active staff" icon={Users} value={e?.workforce.activeStaff?.toLocaleString()} hint={e ? `${e.workforce.activeAdmins ?? '—'} of them admins` : undefined} {...sf} />
        <StatCard label="Online now" icon={Wifi} value={e?.workforce.onlineStaff?.toLocaleString()} {...sf} />
        <StatCard label="Open escrow disputes" icon={ShieldAlert} value={e?.disputes.open?.toLocaleString()} tone={e?.disputes.open ? 'hold' : 'neutral'} hint="Pending, assigned or under review" {...sf} />
        <StatCard label="Money exceptions" icon={AlertTriangle} value={e?.exceptions.exceptionCount?.toLocaleString()} tone={e?.exceptions.exceptionCount ? 'stop' : 'neutral'} hint="Transactions pending, failed or frozen" {...sf} />
        <StatCard label="Revenue, last 24 hours" icon={TrendingUp}
          value={dayOk ? money(dayOk.totalUsdc, 'USDC') : null}
          hint={weekOk ? `${money(weekOk.totalUsdc, 'USDC')} over 7 days · fees net of refunds` : week.isError ? 'The 7-day figure could not be loaded.' : 'Fees net of refunds'}
          loading={day.isPending && !day.isError} failed={day.isError || (!!day.data && !dayOk)} refused={refusedBy(day.error, 'fees.manage')} />
        <StatCard label="Fee treasury" icon={Landmark} value={e ? money(e.treasury.balanceUsdc, 'USDC') : null} hint={e ? `Updated ${fmtDateTime(e.treasury.updatedAt)}` : undefined} {...sf} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="i-section">
          <SectionHead title="Money exceptions" lede="Transactions that have not settled, across all time."
            actions={<Button size="sm" variant="ghost" iconRight={ExternalLink} onClick={() => navigate('/control-plane')}>Control Plane</Button>} />
          <Card className="p-4">
            {q.isLoading ? <Skel h={80} /> : q.isError ? (sf.refused ? <Failed inline title={sf.refused} /> : <Failed inline title="Not loaded." onRetry={() => q.refetch()} />) : e && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  ['Pending', e.exceptions.pendingCount],
                  ['Failed', e.exceptions.failedCount],
                  ['Frozen in a dispute', e.exceptions.frozenDisputeCount],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg p-3" style={{ background: 'var(--surface-sunk)' }}>
                    <p className="text-xs" style={{ color: 'var(--text-3)' }}>{label}</p>
                    <p className="mt-1 text-xl font-bold" style={{ color: 'var(--text)' }}>{value == null ? '—' : value.toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </section>

        <section className="i-section">
          <SectionHead title="Escrow disputes by status"
            actions={<Button size="sm" variant="ghost" iconRight={ExternalLink} onClick={() => navigate('/escrow-disputes')}>Escrow Disputes</Button>} />
          <Card className="p-4">
            {q.isLoading ? <Skel h={80} /> : q.isError ? (sf.refused ? <Failed inline title={sf.refused} /> : <Failed inline title="Not loaded." onRetry={() => q.refetch()} />) : e && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {statuses.map((st) => (
                  <div key={st} className="rounded-lg p-3" style={{ background: 'var(--surface-sunk)' }}>
                    <p className="text-xs" style={{ color: 'var(--text-3)' }}>{words(st)}</p>
                    <p className="mt-1 text-xl font-bold" style={{ color: 'var(--text)' }}>{(e.disputes.byStatus[st] ?? 0).toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </section>
      </div>

      <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-3)' }}>
        <Lock className="h-3.5 w-3.5" />
        Read-only: nothing on this page changes money or operations.{e?.generatedAt ? ` Snapshot taken ${fmtDateTime(e.generatedAt)}.` : ''}
      </div>
    </div>
  );
}
