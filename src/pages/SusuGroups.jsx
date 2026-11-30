import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  PiggyBank, RefreshCw, Snowflake, Users, CalendarClock, Eye, AlertTriangle, Hourglass,
} from 'lucide-react';
import api from '@/lib/api';
import { readSusuList, readSusuDetail, money, alertState, SUSU_STATUSES } from '@/lib/readers/system';
import {
  Button, Tag, Segmented, TableSkeleton, Skel,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/forge';
import { PageHead, StatCard, Empty, Failed } from '@/components/kit';
import MemberDetailDialog from '@/components/admin/MemberDetailDialog';
import { ResolveSusuDialog } from '@/components/system/ResolveSusuDialog';
import {
  SectionHead, fmtDate, fmtDateTime, capped, words, frozenSusuQuery, FROZEN_CAP, failMessage,
} from '@/components/system/parts';

const PAGE = 50;
const STATUS_TONE = { CONFIGURING: 'info', ACTIVE: 'ok', COMPLETED: 'neutral', CANCELLED: 'neutral', FROZEN_DISPUTE: 'bad' };
const CYCLE_TONE = { PENDING: 'neutral', COLLECTING: 'warn', COLLECTING_GRACE: 'bad', PAID_OUT: 'ok', DEFAULTED: 'bad' };
const MEMBER_TONE = { PENDING_VOUCH: 'neutral', PENDING_CONTRACT: 'warn', ACTIVE: 'ok', DEFAULTED: 'bad', REMOVED: 'neutral' };
const STATUS_LABEL = { CONFIGURING: 'Configuring', ACTIVE: 'Active', FROZEN_DISPUTE: 'Frozen', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
const FILTERS = [{ value: 'ALL', label: 'All' }, ...SUSU_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))];

/** @param {{ contributionUsdc: number|null, frequency: string|null }} s */
const contribution = (s) => `${money(s.contributionUsdc, 'USDC')}${s.frequency ? ` / ${s.frequency.toLowerCase()}` : ''}`;

/** @param {{ susuId: string|null, onClose: () => void, onResolve: (s: any) => void, onMember: (id: number) => void }} props */
function DetailDialog({ susuId, onClose, onResolve, onMember }) {
  const q = useQuery({
    queryKey: ['admin', 'susu', 'detail-read', susuId],
    enabled: !!susuId,
    queryFn: async () => {
      const d = readSusuDetail(await api.susuAdmin.detail(susuId));
      if (!d) throw new Error('The server sent a group this page could not read.');
      return d;
    },
  });
  const s = q.data;
  const nameOf = useMemo(() => new Map((s?.members || []).map((m) => [m.userId, m.displayName])), [s]);

  return (
    <Dialog open={!!susuId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{s?.name || 'Susu group'}</DialogTitle>
          {s && <DialogDescription>{contribution(s)} · {s.totalCycles ?? '—'} cycles · pool {money(s.projectedPoolUsdc, 'USDC')} a cycle · started {fmtDate(s.startDate)}</DialogDescription>}
        </DialogHeader>

        {q.isLoading && <div className="space-y-2"><Skel h={14} w="60%" /><Skel h={120} /></div>}
        {q.isError && <Failed inline title={failMessage(q.error, 'This group could not be loaded.')} onRetry={() => q.refetch()} />}

        {s && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Tag tone={STATUS_TONE[s.status] || 'neutral'}>{STATUS_LABEL[s.status] || words(s.status)}</Tag>
            </div>

            {s.status === 'FROZEN_DISPUTE' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3" style={{ borderColor: 'var(--stop)', background: 'var(--surface-sunk)' }}>
                <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text)' }}>
                  <Snowflake className="h-4 w-4" style={{ color: 'var(--stop)' }} />
                  Frozen{s.frozenReason ? ` for ${words(s.frozenReason).toLowerCase()}` : ''} since {fmtDateTime(s.frozenAt)}
                </div>
                <Button size="sm" variant="danger" onClick={() => onResolve({ id: s.id, name: s.name, frozenReason: s.frozenReason })}>Decide</Button>
              </div>
            )}

            <section className="i-section">
              <SectionHead title={<span className="inline-flex items-center gap-2"><Users className="h-4 w-4" /> Members ({s.members.length})</span>} />
              {s.members.length === 0 ? <Empty icon={Users} title="No members yet" /> : (
                <div className="space-y-1.5">
                  {s.members.map((m) => (
                    <button key={m.susuMemberId} type="button" onClick={() => m.userId != null && onMember(m.userId)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm"
                      style={{ background: 'var(--surface-sunk)' }}>
                      <span className="flex min-w-0 items-center gap-2">
                        <Tag tone="neutral" dot={false}>slot {m.payoutSlot ?? '—'}</Tag>
                        <span className="truncate" style={{ color: 'var(--text)' }}>{m.displayName}</span>
                        {m.autoRetainNextCycle && <Tag tone="info" dot={false}>keeps next contribution</Tag>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {m.totalSeizedUsdc ? <span className="text-xs" style={{ color: 'var(--stop)' }}>{money(m.totalSeizedUsdc, 'USDC')} seized</span> : null}
                        <Tag tone={MEMBER_TONE[m.status] || 'neutral'}>{words(m.status)}</Tag>
                        <Eye className="h-3.5 w-3.5" style={{ color: 'var(--text-3)' }} />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="i-section">
              <SectionHead title={<span className="inline-flex items-center gap-2"><CalendarClock className="h-4 w-4" /> Cycles ({s.cycles.length})</span>} />
              {s.cycles.length === 0 ? <Empty icon={CalendarClock} title="No cycles scheduled yet" /> : (
                <div className="overflow-x-auto">
                  <table className="f-tab i-table">
                    <thead><tr><th>#</th><th>Collection</th><th>Paid to</th><th className="text-right">Payout</th><th>Status</th></tr></thead>
                    <tbody>
                      {s.cycles.map((c) => (
                        <tr key={c.id}>
                          <td>{c.cycleNumber}</td>
                          <td>{fmtDate(c.collectionDate)}{c.status === 'COLLECTING_GRACE' && c.graceUntil ? <span className="block text-xs" style={{ color: 'var(--stop)' }}>grace until {fmtDateTime(c.graceUntil)}</span> : null}</td>
                          <td>{c.payoutUserId != null ? (nameOf.get(c.payoutUserId) || `User ${c.payoutUserId}`) : '—'}{c.escrowDivertedAt ? <span className="block text-xs" style={{ color: 'var(--hold)' }}>diverted to treasury</span> : null}</td>
                          <td className="f-num text-right">{money(c.payoutAmountUsdc, 'USDC')}</td>
                          <td><Tag tone={CYCLE_TONE[c.status] || 'neutral'}>{c.status === 'COLLECTING_GRACE' ? 'In grace' : words(c.status)}</Tag></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {s.alerts.length > 0 && (
              <section className="i-section">
                <SectionHead title={<span className="inline-flex items-center gap-2"><AlertTriangle className="h-4 w-4" /> Incidents ({s.alerts.length})</span>} />
                <div className="space-y-1.5">
                  {s.alerts.map((a) => {
                    const state = alertState(a);
                    return (
                      <div key={a.id} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-xs" style={{ background: 'var(--surface-sunk)' }}>
                        <span style={{ color: 'var(--text-2)' }}>{words(a.alertType)}{a.summary ? ` · ${a.summary}` : ''}</span>
                        <span className="flex items-center gap-2">
                          <Tag tone={state === 'RESOLVED' ? 'ok' : state === 'ACKNOWLEDGED' ? 'warn' : 'bad'}>{state === 'RESOLVED' ? words(a.resolution) : words(state)}</Tag>
                          <span style={{ color: 'var(--text-3)' }}>{fmtDate(a.createdAt)}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function SusuGroups() {
  const [filter, setFilter] = useState('ALL');
  const [detailId, setDetailId] = useState(/** @type {string|null} */ (null));
  const [resolving, setResolving] = useState(/** @type {any} */ (null));
  const [memberId, setMemberId] = useState(/** @type {number|null} */ (null));

  const list = useInfiniteQuery({
    queryKey: ['admin', 'susu', 'pages', filter],
    initialPageParam: /** @type {string|undefined} */ (undefined),
    queryFn: async ({ pageParam }) => {
      const rows = readSusuList(await api.susuAdmin.page({ status: filter === 'ALL' ? undefined : filter, take: PAGE, cursor: pageParam }));
      if (!rows) throw new Error('The server sent a list this page could not read.');
      return rows;
    },
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
    refetchInterval: 30_000,
  });
  const frozen = useQuery(frozenSusuQuery);

  const rows = useMemo(() => (list.data?.pages || []).flat(), [list.data]);
  const inGrace = rows.filter((s) => s.nextCycle?.status === 'COLLECTING_GRACE').length;
  const filterLabel = FILTERS.find((f) => f.value === filter)?.label || 'All';

  return (
    <div className="space-y-6">
      <PageHead
        title="Susu Groups"
        lede="Every savings group on the platform: where it stands, who is in it, and the frozen ones waiting on a decision."
        actions={<Button icon={RefreshCw} onClick={() => { list.refetch(); frozen.refetch(); }} loading={list.isFetching && !list.isLoading}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard label="Frozen, waiting on a decision" icon={Snowflake}
          value={frozen.data ? capped(frozen.data.length, FROZEN_CAP) : null}
          tone={frozen.data?.length ? 'stop' : 'neutral'}
          hint="Groups the circuit breaker froze"
          loading={frozen.isLoading} failed={frozen.isError} />
        <StatCard label="Collecting in grace" icon={Hourglass}
          value={inGrace.toLocaleString()}
          tone={inGrace ? 'hold' : 'neutral'}
          hint={`Among the ${rows.length} group(s) listed below`}
          loading={list.isLoading} failed={list.isError} />
        <StatCard label="Groups listed" icon={PiggyBank}
          value={list.hasNextPage ? `${rows.length}+` : rows.length.toLocaleString()}
          hint={filter === 'ALL' ? 'Newest first' : `${filterLabel} only, newest first`}
          loading={list.isLoading} failed={list.isError} />
      </div>

      <section className="i-section">
        <SectionHead title="Groups" lede="Open a group to see its members, its cycle schedule and its incidents."
          actions={<div className="max-w-full overflow-x-auto"><Segmented ariaLabel="Group status" options={FILTERS} value={filter} onChange={setFilter} /></div>} />

        {list.isLoading ? <TableSkeleton rows={6} cols={6} /> : list.isError && !rows.length ? (
          <Failed title="The groups could not be loaded." body={failMessage(list.error, '')} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <Empty icon={PiggyBank} title={filter === 'ALL' ? 'No Susu groups yet' : `No ${filterLabel.toLowerCase()} groups`}
            body={filter === 'ALL' ? 'Groups appear here once someone starts one in a group chat.' : 'Pick another status to see the rest.'} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="f-tab i-table">
                <thead>
                  <tr><th>Group</th><th>Status</th><th className="text-right">Contribution</th><th>Members</th><th>Next cycle</th><th aria-label="Actions" /></tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <button type="button" className="text-left" onClick={() => setDetailId(s.id)}>
                          <span className="block font-medium" style={{ color: 'var(--text)' }}>{s.name}</span>
                          <span className="block text-xs" style={{ color: 'var(--text-3)' }}>started {fmtDate(s.createdAt)}</span>
                        </button>
                      </td>
                      <td><Tag tone={STATUS_TONE[s.status] || 'neutral'}>{STATUS_LABEL[s.status] || words(s.status)}</Tag></td>
                      <td className="f-num text-right whitespace-nowrap">{contribution(s)}</td>
                      <td className="whitespace-nowrap">
                        {s.activeMembers ?? '—'} active of {s.memberCount ?? '—'}
                        {s.defaultedMembers ? <span className="block text-xs" style={{ color: 'var(--stop)' }}>{s.defaultedMembers} in default</span> : null}
                      </td>
                      <td className="whitespace-nowrap">
                        {s.nextCycle ? (
                          <>
                            #{s.nextCycle.cycleNumber} · {fmtDate(s.nextCycle.collectionDate)}
                            {s.nextCycle.status === 'COLLECTING_GRACE' && <span className="block text-xs" style={{ color: 'var(--stop)' }}>in grace</span>}
                          </>
                        ) : <span style={{ color: 'var(--text-3)' }}>None left</span>}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        {s.frozen && (
                          <Button size="sm" variant="danger" icon={Snowflake} onClick={() => setResolving({ id: s.id, name: s.name, frozenReason: s.frozenReason })}>Decide</Button>
                        )}
                        <Button size="sm" variant="ghost" icon={Eye} aria-label={`Open ${s.name}`} onClick={() => setDetailId(s.id)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.isError && <Failed inline title={failMessage(list.error, 'The next page could not be loaded.')} onRetry={() => list.fetchNextPage()} />}
            {list.hasNextPage && (
              <div className="flex justify-center">
                <Button onClick={() => list.fetchNextPage()} loading={list.isFetchingNextPage}>Show more groups</Button>
              </div>
            )}
          </>
        )}
      </section>

      <DetailDialog
        susuId={detailId}
        onClose={() => setDetailId(null)}
        onResolve={(s) => { setDetailId(null); setResolving(s); }}
        onMember={(uid) => setMemberId(uid)}
      />
      <ResolveSusuDialog susu={resolving} onClose={() => setResolving(null)} />
      <MemberDetailDialog userId={memberId} open={memberId != null} onOpenChange={(o) => { if (!o) setMemberId(null); }} />
    </div>
  );
}
