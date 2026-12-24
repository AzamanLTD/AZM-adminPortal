/**
 * Executive view: a read-only snapshot across the workforce, escrow disputes,
 * money exceptions and platform revenue.
 * Route: GET /api/admin/control-plane/executive-summary (staff.view);
 * read by src/lib/readers/system.js. Money there is USDC, so the two money
 * figures are left out while USDC is out of the portal (lib/cryptoScope).
 *
 * Revenue is read where the Revenue page reads it, GET /api/admin/
 * profit-breakdown?period=24h and 7d (fees.manage): fees net of refunds. The
 * summary's own `profit` is a raw sum of the profit log, which also holds
 * withdrawal principal and profit liquidations, so it is not shown.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Users, Wifi, ShieldAlert, Landmark, AlertTriangle, TrendingUp, ChevronRight, Lock } from '@/components/icons';
import { useNavigate } from 'react-router-dom';
import { getExecutiveSummary } from '@/lib/controlPlaneExecutiveApi';
import { readExecutiveSummary, money } from '@/lib/readers/system';
import { usdcOn } from '@/lib/cryptoScope';
import { readRevenue } from '@/lib/readers/finance';
import { useProfitBreakdown } from '@/lib/useAdminData';
import { Button, Card, CardBody, Skel } from '@/components/forge';
import { PageHead, StatCard, Failed, refusedBy } from '@/components/kit';
import { SectionHead, fmtDateTime, failMessage, words } from '@/components/system/parts';

// The escrow dispute statuses (prisma DisputeStatus), in the order a case moves.
const DISPUTE_ORDER = ['PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'RESOLVED'];

/** Two sections side by side: heads level at the top, cards ending level. */
const PAIRED = { marginTop: 0, gridTemplateRows: 'auto 1fr' };

/**
 * A small figure in a well: what it counts, and how many.
 * @param {{ label: import('react').ReactNode, value: import('react').ReactNode }} props
 */
function Figure({ label, value }) {
  return (
    <div className="i-well" style={{ padding: '12px 14px' }}>
      <p className="i-small" style={{ margin: 0 }}>{label}</p>
      <p className="i-num" style={{ margin: '4px 0 0', font: '600 20px/1.2 var(--font)', color: 'var(--text)' }}>{value}</p>
    </div>
  );
}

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
        lede={usdcOn()
          ? 'A read-only snapshot across the workforce, escrow disputes, money exceptions and platform profit.'
          : 'A read-only snapshot across the workforce, escrow disputes and money exceptions.'}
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
        {usdcOn() && <StatCard label="Revenue, last 24 hours" icon={TrendingUp}
          value={dayOk ? money(dayOk.totalUsdc, 'USDC') : null}
          hint={weekOk ? `${money(weekOk.totalUsdc, 'USDC')} over 7 days · fees net of refunds` : week.isError ? 'The 7-day figure could not be loaded.' : 'Fees net of refunds'}
          loading={day.isPending && !day.isError} failed={day.isError || (!!day.data && !dayOk)} refused={refusedBy(day.error, 'fees.manage')} />}
        {usdcOn() && <StatCard label="Fee treasury" icon={Landmark} value={e ? money(e.treasury.balanceUsdc, 'USDC') : null} hint={e ? `Updated ${fmtDateTime(e.treasury.updatedAt)}` : undefined} {...sf} />}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="i-section" style={PAIRED}>
          <SectionHead title="Money exceptions" lede="Transactions that have not settled, across all time."
            actions={<Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => navigate('/control-plane')}>Open the control plane</Button>} />
          <Card>
            <CardBody>
              {q.isLoading ? <Skel h={80} /> : q.isError ? (sf.refused ? <Failed inline title={sf.refused} /> : <Failed inline title="Not loaded." onRetry={() => q.refetch()} />) : e && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    ['Pending', e.exceptions.pendingCount],
                    ['Failed', e.exceptions.failedCount],
                    ['Frozen in a dispute', e.exceptions.frozenDisputeCount],
                  ].map(([label, value]) => (
                    <Figure key={String(label)} label={label} value={value == null ? '—' : value.toLocaleString()} />
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </section>

        <section className="i-section" style={PAIRED}>
          <SectionHead title="Escrow disputes by status" lede="Every escrow dispute in the snapshot, by where it stands."
            actions={<Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => navigate('/escrow-disputes')}>Open escrow disputes</Button>} />
          <Card>
            <CardBody>
              {q.isLoading ? <Skel h={80} /> : q.isError ? (sf.refused ? <Failed inline title={sf.refused} /> : <Failed inline title="Not loaded." onRetry={() => q.refetch()} />) : e && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {statuses.map((st) => (
                    <Figure key={st} label={words(st)} value={(e.disputes.byStatus[st] ?? 0).toLocaleString()} />
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </section>
      </div>

      <p className="i-small flex items-center gap-2">
        <Lock size={14} strokeWidth={1.75} aria-hidden style={{ flex: 'none' }} />
        Read-only: nothing on this page changes money or operations.{e?.generatedAt ? ` Snapshot taken ${fmtDateTime(e.generatedAt)}.` : ''}
      </p>
    </div>
  );
}
