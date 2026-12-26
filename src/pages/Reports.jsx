/**
 * Reports (/reports): people and content the app's members reported.
 *
 *   GET   /api/admin/reports?status=&cursor=   messages.view   each read is audited
 *   PATCH /api/admin/reports/:id               users.ban       { status, note }, audited
 *   Opened (components/ops/OpenReport.jsx): GET /reports/:id, POST /reports/:id/act,
 *   POST /hidden/:hideId/put-back
 *
 * A report can hold a private message, and the server records who read the
 * list, so this page never reads it by itself: only when it is opened, its
 * filter is changed, or a person presses Refresh. A decision records what was
 * done; hiding, warning and banning are done in the opened report.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { contentReports } from '@/lib/api';
import { Button, Card, Segmented, Tag } from '@/components/forge';
import { Empty, PageHead } from '@/components/kit';
import { Flag, RefreshCw } from '@/components/icons';
import { Ago, Fact, ReadFailed, Who, sayEnum } from '@/components/ops/OpsBits';
import OpenReport from '@/components/ops/OpenReport';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import { readAs } from '@/lib/readers/ops.hooks';
import { readReportSave, readReports } from '@/lib/readers/controls';

const FILTERS = [
  { value: 'OPEN', label: 'Waiting' }, { value: 'REVIEWING', label: 'Being checked' },
  { value: 'ACTIONED', label: 'Acted on' }, { value: 'DISMISSED', label: 'Dismissed' },
];
const TONE = { OPEN: 'warn', REVIEWING: 'info', ACTIONED: 'ok', DISMISSED: 'neutral' };
const STATUS_WORDS = Object.fromEntries(FILTERS.map((f) => [f.value, f.label]));

/** What each decision asks and says. */
export const DECISIONS = {
  REVIEWING: { button: 'Start checking', title: 'Start checking this report?', body: 'It moves to “Being checked”, so other admins know someone has it.', reason: /** @type {const} */ ('optional') },
  ACTIONED: { button: 'Mark as acted on', title: 'Mark this report as acted on?', body: 'Use this for something done elsewhere. This only records it. To hide it or ban the person, open the report instead.', reason: /** @type {const} */ ('required') },
  DISMISSED: { button: 'Dismiss', title: 'Dismiss this report?', body: 'Use this when nothing is wrong with what was reported. The person who reported it is not told.', reason: /** @type {const} */ ('required') },
};
const NEXT = { OPEN: ['REVIEWING', 'ACTIONED', 'DISMISSED'], REVIEWING: ['ACTIONED', 'DISMISSED'], ACTIONED: ['REVIEWING'], DISMISSED: ['REVIEWING'] };

/** One report. @param {{ report: NonNullable<ReturnType<typeof readReports>>['items'][number], may: boolean, onDecide: (status: string) => void, onOpen?: () => void }} props */
export function ReportCard({ report: r, may, onDecide, onOpen }) {
  return (
    <Card className="grid gap-3 p-5" data-testid={`report-${r.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="i-h3">{sayEnum(r.reason) || 'No reason given'}</h2>
          <p className="i-small" style={{ margin: '2px 0 0' }}>{sayEnum(r.type) || 'Something'} · reported by <Who party={r.reporter} fallback="someone who has left" /> · <Ago iso={r.createdAt} /></p>
        </div>
        <span className="flex flex-wrap gap-2">
          {r.hidden && <Tag tone="info">Hidden</Tag>}
          <Tag tone={TONE[r.status] || 'neutral'}>{STATUS_WORDS[r.status] || 'Not known'}</Tag>
        </span>
      </div>
      {r.details && <p className="i-text" style={{ margin: 0, overflowWrap: 'anywhere' }}>“{r.details}”</p>}
      <dl className="i-kv">
        <Fact label="About"><Who party={r.about} fallback="Nobody on record" /></Fact>
        {r.copy.map((c) => <Fact key={c.label} label={c.label}>{c.text}</Fact>)}
        {r.note && <Fact label="Note">{r.note}</Fact>}
        {r.reviewedAt && <Fact label="Decided"><Ago iso={r.reviewedAt} /> by <Who party={r.reviewedBy} /></Fact>}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        {onOpen && <Button size="sm" variant="primary" onClick={onOpen}>Open</Button>}
        {may && (NEXT[r.status] || []).map((s) => <Button key={s} size="sm" onClick={() => onDecide(s)}>{r.status === 'ACTIONED' || r.status === 'DISMISSED' ? 'Open again' : DECISIONS[s].button}</Button>)}
        {r.about?.username && <Link to={`/users?q=${encodeURIComponent(r.about.username)}`} className="i-link">Open this person</Link>}
      </div>
    </Card>
  );
}

export default function Reports() {
  const [status, setStatus] = useState('OPEN');
  const [asking, setAsking] = useState(/** @type {null | { id: string, status: string }} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [opened, setOpened] = useState(/** @type {string | null} */ (null));
  const rights = useRights();
  const qc = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: ['ops', 'content-reports', 'list', status],
    initialPageParam: /** @type {string | undefined} */ (undefined),
    queryFn: ({ pageParam }) => readAs(() => contentReports.list({ status, cursor: pageParam }), readReports, 'the reports'),
    getNextPageParam: (last) => last.next || undefined,
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, staleTime: 60_000,
  });
  const decide = useMutation({
    mutationFn: async (/** @type {{ id: string, status: string, note: string }} */ v) => {
      const saved = readReportSave(await contentReports.review(v.id, { status: v.status, ...(v.note ? { note: v.note } : {}) }), v.status);
      if (!saved) throw new Error('The server answered without confirming this. Refresh to see how the report stands.');
    },
    onSuccess: (_d, v) => {
      setAsking(null);
      toast.success(`Saved: ${STATUS_WORDS[v.status].toLowerCase()}.`);
      qc.invalidateQueries({ queryKey: ['ops', 'content-reports'] });
      qc.invalidateQueries({ queryKey: ['ops', 'system-attention'] });
    },
    onError: (/** @type {any} */ e) => { rights.heard('users.ban', e); setError(e.message); },
  });

  const missing = /** @type {any} */ (list.error)?.statusCode === 404;
  const rows = (list.data?.pages || []).flatMap((p) => p.items);
  const may = rights.can('users.ban');
  const ask = asking && DECISIONS[asking.status];

  return (
    <div className="space-y-6" data-testid="reports">
      <PageHead title="Reports" lede="People and content that members reported. A report can hold a private message, so each time this list is read the server records who read it."
        actions={<Button icon={RefreshCw} loading={list.isRefetching} onClick={() => list.refetch()}>Refresh</Button>}>
        {!missing && <div className="max-w-full overflow-x-auto no-scrollbar"><Segmented options={FILTERS} value={status} onChange={setStatus} ariaLabel="Which reports" /></div>}
      </PageHead>
      {!may && !missing && <p className="i-small">Deciding: {rights.why('users.ban')}</p>}

      {list.isPending ? <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="i-skel" style={{ height: 150, borderRadius: 'var(--r5)' }} />)}</div>
        : missing ? <Card><Empty icon={Flag} title="Reports are not on this server yet" body="Members can report people and content once the server is updated. They will appear here." /></Card>
          : list.isError && !rows.length ? <Card><ReadFailed error={list.error} what="the reports" onRetry={() => list.refetch()} testId="reports-failed" /></Card>
            : rows.length === 0 ? <Card><Empty icon={Flag} title={status === 'OPEN' ? 'No report is waiting' : `None ${STATUS_WORDS[status].toLowerCase()}`} body="When a member reports a person or something they saw, it appears here." /></Card>
              : (
                <div className="space-y-3">
                  {rows.map((r) => <ReportCard key={r.id} report={r} may={may} onDecide={(s) => { setError(null); setAsking({ id: r.id, status: s }); }}
                    onOpen={r.hidden === undefined ? undefined : () => setOpened(r.id)} />)}
                  {list.isError && <ReadFailed inline error={list.error} what="more reports" onRetry={() => list.fetchNextPage()} />}
                  {list.hasNextPage && <div className="flex justify-center"><Button loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Show more reports</Button></div>}
                </div>
              )}

      {opened && <OpenReport reportId={opened} rights={rights} onClose={() => setOpened(null)} />}
      <DecisionDialog open={Boolean(ask)} onClose={() => setAsking(null)} title={ask?.title || ''} body={ask?.body} reason={ask?.reason || null}
        reasonLabel="Note for other admins" maxLength={1000} confirmLabel={ask?.button || ''} pending={decide.isPending} error={error}
        onConfirm={(note) => (asking ? decide.mutateAsync({ ...asking, note }).catch(() => undefined) : undefined)} />
    </div>
  );
}
