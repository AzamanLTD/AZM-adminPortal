/**
 * Money checks (/money-checks): records whose two sides do not agree, provider
 * messages kept aside, and deposits that never finished.
 *
 *   GET /api/admin/reconciliation/exceptions/summary
 *   GET /api/admin/reconciliation/{exceptions,quarantined,stuck-deposits}
 *
 * Needs reconciliation.view. Read only: the server settles nothing from here,
 * so the page offers no button that would seem to.
 */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { reconciliation } from '@/lib/api';
import { Button, Card, CardBody, Segmented } from '@/components/forge';
import { Empty, PageHead, StatCard } from '@/components/kit';
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, RefreshCw, ScanSearch, ShieldAlert } from '@/components/icons';
import { Ago, ReadFailed, sayEnum } from '@/components/ops/OpsBits';
import { SectionHead } from '@/components/system/parts';
import { Pair, Row, Rows, Stands, Who } from '@/components/rows/Rows';
import { readAs, useRead } from '@/lib/readers/ops.hooks';
import { age, count, money } from '@/lib/readers/ops';
import { readChecksSummary, readExceptions, readQuarantined, readStuckDeposits } from '@/lib/readers/controls';

const PAGE = 50;
const code = (v) => (v ? <span className="i-code sys-ref">{v}</span> : '—');

export const LISTS = {
  exceptions: {
    label: 'Do not match', ask: reconciliation.exceptions, read: readExceptions, params: { status: 'OPEN' },
    lede: 'A payment and Azaman’s own record of it disagree. Nothing is guessed: each stays open until the two agree.',
    empty: 'Every record matches', emptyBody: 'When a payment and its record disagree, it appears here.',
    head: ['What', 'Reason', 'Reference', 'First seen', 'Last seen'],
    row: (r) => (
      <>
        <Who noFace name={sayEnum(r.what) || '—'} detail={r.whatId ? <span className="i-code sys-ref">{r.whatId}</span> : null} />
        <Pair main={sayEnum(r.reason) || '—'} />
        <Pair main={code(r.reference)} />
        <Pair main={<Ago iso={r.firstSeenAt} />} sub="first seen" />
        <Pair main={<Ago iso={r.lastSeenAt} />} sub="last seen" />
      </>
    ),
  },
  deposits: {
    label: 'Deposits not finished', ask: reconciliation.stuckDeposits, read: readStuckDeposits, params: {},
    lede: 'Deposits still waiting an hour after they began. The customer may have paid, or may have given up.',
    empty: 'No deposit is stuck', emptyBody: 'A deposit that waits more than an hour appears here.',
    head: ['Deposit', 'Amount', 'State', 'Reference', 'Began'],
    row: (r) => (
      <>
        <Who noFace name={sayEnum(r.type) || '—'} detail={<span className="i-code sys-ref">{r.id}</span>} />
        <Pair figure main={money(r.amountGhs, 'GHS')} />
        <Pair main={<Stands tone="hold">{sayEnum(r.status) || 'Not said'}</Stands>} />
        <Pair main={code(r.reference)} />
        <Pair main={<Ago iso={r.createdAt} />} />
      </>
    ),
  },
  quarantined: {
    label: 'Kept aside', ask: reconciliation.quarantined, read: readQuarantined, params: {},
    lede: 'Provider messages Azaman could not tie to a payment, kept so nothing is lost.',
    empty: 'Nothing is kept aside', emptyBody: 'A provider message that fits no payment appears here.',
    head: ['Provider', 'About', 'Account', 'Claimed by', 'First seen'],
    row: (r) => (
      <>
        <Who noFace name={sayEnum(r.provider) || '—'} />
        <Pair main={sayEnum(r.purpose) || '—'} />
        <Pair main={code(r.account)} sub="account" />
        <Pair main={code(r.claimedBy)} sub="claimed by" />
        <Pair main={<Ago iso={r.firstSeenAt} />} />
      </>
    ),
  },
};
const OPTIONS = Object.entries(LISTS).map(([value, l]) => ({ value, label: l.label }));

function CheckList({ kind }) {
  const spec = LISTS[kind];
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ['ops', 'money-checks', kind, page],
    queryFn: () => readAs(() => spec.ask({ ...spec.params, limit: PAGE, offset: page * PAGE }), spec.read, 'the money checks'),
    placeholderData: keepPreviousData,
  });
  const q = useRead(query);
  const rows = q.value;
  return (
    <section className="i-section">
      <SectionHead title={spec.label} lede={spec.lede} actions={<Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => q.refetch()}>Refresh</Button>} />
      {rows && !q.failed && !q.loading && (rows.length > 0 || page > 0) ? (
        <Rows name={spec.label} testId={`checks-${kind}`} busy={q.fetching} dots={false} head={spec.head}>
          {rows.map((r) => <Row key={r.id}>{spec.row(r)}</Row>)}
        </Rows>
      ) : (
        <Card>
          {q.loading ? <CardBody><div className="i-skel" style={{ height: 180 }} /></CardBody>
            : q.failed || !rows ? <ReadFailed error={q.error} what="the money checks" onRetry={() => q.refetch()} testId="checks-failed" />
              : <Empty icon={CheckCircle2} title={spec.empty} body={spec.emptyBody} />}
        </Card>
      )}
      {rows && (page > 0 || rows.length === PAGE) && (
        <div className="flex items-center justify-between gap-3">
          <span className="i-small">Page {page + 1}</span>
          <div className="flex gap-2">
            <Button size="sm" icon={ChevronLeft} disabled={page === 0 || q.fetching} onClick={() => setPage(page - 1)}>Back</Button>
            <Button size="sm" iconRight={ChevronRight} disabled={rows.length < PAGE || q.fetching} onClick={() => setPage(page + 1)}>More</Button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function MoneyChecks() {
  const [kind, setKind] = useState('exceptions');
  const sum = useRead(useQuery({
    queryKey: ['ops', 'money-checks', 'summary'],
    queryFn: () => readAs(reconciliation.summary, readChecksSummary, 'the money checks'),
  }));
  const s = sum.value;
  const stat = (n) => ({ value: s && n !== null && n !== undefined ? count(n) : null, loading: sum.loading, failed: sum.failed || (Boolean(s) && n === null), tone: /** @type {'hold' | 'neutral'} */ (n ? 'hold' : 'neutral') });
  return (
    <div className="space-y-6" data-testid="money-checks">
      <PageHead title="Money checks" lede="Where Azaman’s records and the payment companies disagree. This page only shows them; nothing here moves money." />
      <div className="i-stat-row">
        <StatCard label="Do not match" icon={ScanSearch} {...stat(s?.open)} hint={s?.oldestAt ? `Oldest from ${age(s.oldestAt)} ago` : 'Open now'} />
        <StatCard label="Deposits not finished" icon={Clock} {...stat(s?.stuckDeposits)} hint="Waiting more than an hour" />
        <StatCard label="Kept aside" icon={ShieldAlert} {...stat(s?.quarantined)} hint="Fits no payment" />
      </div>
      <div className="max-w-full overflow-x-auto no-scrollbar"><Segmented options={OPTIONS} value={kind} onChange={setKind} ariaLabel="Which check" /></div>
      <CheckList key={kind} kind={kind} />
    </div>
  );
}
