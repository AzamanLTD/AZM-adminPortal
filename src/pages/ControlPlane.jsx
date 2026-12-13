/**
 * Control Plane: workforce posture, the reconciliation exceptions waiting on
 * a person, and the trail of staff activity.
 * Routes: GET /api/admin/control-plane/summary and /activity (staff.view,
 * staff.activity.view); read by src/lib/readers/system.js.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Users, Wifi, ShieldCheck, ListChecks, Building2, History } from '@/components/icons';
import { getControlPlaneActivity, getControlPlaneSummary } from '@/lib/controlPlaneApi';
import { readWorkforceSummary, readActivityPage } from '@/lib/readers/system';
import { Button, Card, CardBody, Skel, TableSkeleton } from '@/components/forge';
import { PageHead, StatCard, Empty, Failed, refusedBy } from '@/components/kit';
import ReconciliationQueue from '@/components/admin/ReconciliationQueue';
import { SectionHead, fmtDateTime, failMessage, words } from '@/components/system/parts';

const PAGE = 50;

export default function ControlPlane() {
  const [page, setPage] = useState(1);
  const summary = useQuery({
    queryKey: ['control-plane', 'summary'],
    queryFn: async () => {
      const r = readWorkforceSummary(await getControlPlaneSummary());
      if (!r) throw new Error('The server sent a summary this page could not read.');
      return r;
    },
    refetchInterval: 30_000,
  });
  const activity = useQuery({
    queryKey: ['control-plane', 'activity', page],
    queryFn: async () => {
      const r = readActivityPage(await getControlPlaneActivity(page, PAGE));
      if (!r) throw new Error('The server sent activity this page could not read.');
      return r;
    },
    refetchInterval: 15_000,
  });

  const s = summary.data;
  const sf = { loading: summary.isLoading, failed: summary.isError, refused: refusedBy(summary.error, 'staff.view') };
  const activityRefused = refusedBy(activity.error, 'staff.view');

  return (
    <div className="space-y-6">
      <PageHead
        title="Control plane"
        lede="Workforce posture, the reconciliation exceptions waiting on a person, and the trail of what staff did."
        actions={<Button icon={RefreshCw} loading={(summary.isFetching || activity.isFetching) && !summary.isLoading} onClick={() => { summary.refetch(); activity.refetch(); }}>Refresh</Button>}
      />

      {summary.isError && (sf.refused
        ? <Failed inline title={`The workforce summary was refused for this admin. ${sf.refused}`} />
        : <Failed inline title={`The workforce summary could not be loaded: ${failMessage(summary.error, 'no reason given')}`} onRetry={() => summary.refetch()} />)}
      <div className="i-stat-row">
        <StatCard label="Active staff" icon={Users} value={s?.staff.activeStaff?.toLocaleString()} hint={s ? `Of ${s.staff.totalStaff} profiles` : undefined} {...sf} />
        <StatCard label="Online now" icon={Wifi} value={s?.staff.onlineStaff?.toLocaleString()} hint={s ? `${s.staff.awayStaff ?? '—'} away, ${s.staff.offlineStaff ?? '—'} offline` : undefined} {...sf} />
        <StatCard label="Active admins" icon={ShieldCheck} value={s?.staff.activeAdmins?.toLocaleString()} hint={s ? `${s.staff.activeEmployees ?? '—'} active employees` : undefined} {...sf} />
        <StatCard label="Duties in progress" icon={ListChecks} value={s?.duties.activeDuties?.toLocaleString()} hint={s ? `${s.duties.completedDuties ?? '—'} completed` : undefined} {...sf} />
      </div>

      <ReconciliationQueue />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="i-section lg:col-span-2" style={{ alignContent: 'start' }}>
          <SectionHead title="Staff activity"
            lede={s ? `${s.activity.eventsLast24h ?? '—'} events in the last day, ${s.activity.eventsLast7d ?? '—'} in the last week, ${s.activity.totalEvents ?? '—'} in all.` : 'Every change made through the control plane, newest first.'} />
          <Card>
            {activity.isLoading ? <TableSkeleton rows={6} cols={4} /> : activity.isError ? (
              activityRefused
                ? <Failed title="The activity was refused for this admin." body={activityRefused} />
                : <Failed title="The activity could not be loaded." body={failMessage(activity.error, '')} onRetry={() => activity.refetch()} />
            ) : activity.data && activity.data.events.length === 0 ? (
              <Empty icon={History} title={page > 1 ? 'Nothing on this page' : 'No staff activity yet'} />
            ) : activity.data && (
              <div className="i-table-wrap">
                <table className="i-table">
                  <thead><tr><th>What</th><th>Who</th><th>On</th><th>When</th></tr></thead>
                  <tbody>
                    {activity.data.events.map((e) => (
                      <tr key={e.id}>
                        <td style={{ color: 'var(--text)', fontWeight: 500 }}>{words(e.eventType)}</td>
                        <td>{e.actor || 'The system'}{e.subject && e.subject !== e.actor ? <span className="i-small block">about {e.subject}</span> : null}</td>
                        <td>{e.targetType || e.targetId ? (
                          <>{e.targetType ? words(e.targetType) : ''}{e.targetId ? <>{e.targetType ? ' ' : ''}<span className="i-code">{e.targetType ? '#' : ''}{e.targetId}</span></> : null}</>
                        ) : '—'}</td>
                        <td className="i-small whitespace-nowrap">{fmtDateTime(e.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          {activity.data && (page > 1 || activity.data.hasMore) && (
            <div className="flex items-center justify-end gap-3">
              <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
              <span className="i-small">Page {page}</span>
              <Button size="sm" disabled={!activity.data.hasMore} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          )}
        </section>

        <section className="i-section" style={{ marginTop: 0, alignContent: 'start' }}>
          <SectionHead title="Departments" lede="Online staff of all staff in each." />
          <Card>
            <CardBody style={{ padding: '4px 20px' }}>
              {summary.isLoading ? <div style={{ padding: '16px 0' }}><Skel h={120} /></div> : summary.isError ? (
                <div style={{ padding: '16px 0' }}>{sf.refused ? <Failed inline title={sf.refused} /> : <Failed inline title="Not loaded." onRetry={() => summary.refetch()} />}</div>
              ) : s && s.departments.length === 0 ? <Empty icon={Building2} title="No departments yet" /> : (
                <div className="i-rows">
                  {s?.departments.map((d) => (
                    <div key={d.id} className="i-row" style={{ minHeight: 48 }}>
                      <span className="i-row__main" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Building2 size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none' }} aria-hidden />
                        <span className="truncate" style={{ font: '500 14px/1.4 var(--font)', color: d.isActive ? 'var(--text)' : 'var(--text-3)' }}>{d.name}{d.isActive ? '' : ' (retired)'}</span>
                      </span>
                      <span className="i-row__end i-num i-small">{d.onlineStaff ?? '—'}/{d.staffCount ?? '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </section>
      </div>
    </div>
  );
}
