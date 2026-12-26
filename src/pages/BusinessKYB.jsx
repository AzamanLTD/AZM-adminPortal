/**
 * Business KYB: a business's identity documents, one decision per document,
 * then one for the business.
 *
 *   GET  /api/admin/business-kyb?status=&limit=50&cursor=   users.view
 *   POST /api/admin/business-kyb/:documentId/review        users.kyc_approve (approve AND reject a document)
 *   POST /api/admin/business-kyb/:bizId/approve            users.kyc_approve ({ reason } when no papers were sent)
 *   POST /api/admin/business-kyb/:bizId/reject             users.kyc_reject (also takes a verification back)
 *   GET  /api/admin/businesses?kybStatus=&limit=1           the counts (its `total`)
 */
import ShopAccounts from '@/components/compliance/ShopAccounts';
import { useMemo, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Building2, CheckCircle2, ChevronRight, Clock, FileCheck, FileX, RefreshCw, ShieldCheck, XCircle } from '@/components/icons';
import { businessKyb, businesses } from '@/lib/api';
import { Button, Card, CardBody, Segmented, Skel, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import { PaperPreview } from '@/components/compliance/PaperPreview';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import { countLabel, day, failureText, kybReady, readBusinessCount, readKybQueue, refusalOf } from '@/lib/readers/compliance';
import { refreshQueueBadges } from '@/lib/readers/queueCounts';

const TABS = [
  { value: 'PENDING', label: 'Waiting' },
  { value: 'UNVERIFIED', label: 'Not sent yet' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'REJECTED', label: 'Rejected' },
];
const COUNTS = [
  { kyb: 'PENDING', label: 'Waiting for review', icon: Clock, tone: 'hold' },
  { kyb: 'VERIFIED', label: 'Verified', icon: CheckCircle2, tone: 'neutral' },
  { kyb: 'REJECTED', label: 'Rejected', icon: XCircle, tone: 'neutral' },
  { kyb: 'UNVERIFIED', label: 'Not sent yet', icon: Building2, tone: 'neutral' },
];
const DOC_TONE = { PENDING: ['warn', 'Waiting'], APPROVED: ['ok', 'Approved'], REJECTED: ['bad', 'Rejected'] };

/** @param {{ status: string }} props */
const DocTag = ({ status }) => { const [tone, label] = DOC_TONE[status] || ['neutral', status]; return <Tag tone={tone}>{label}</Tag>; };

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['compliance', 'kyb'] });
    qc.invalidateQueries({ queryKey: ['compliance', 'biz-count'] });
    qc.invalidateQueries({ queryKey: ['biz-kyb'] });
    qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
    // A verification decision changes what the menu's KYB badge counts.
    refreshQueueBadges(qc, 'biz_kyb');
  };
}

/**
 * @param {object} props
 * @param {any} props.doc
 * @param {boolean} props.open   the business is waiting, so its documents can be decided
 * @param {ReturnType<typeof useRights>} props.rights
 */
export function DocumentCard({ doc, open, rights }) {
  const invalidate = useInvalidate();
  // A decision on a document is confirmed first, approving as much as
  // rejecting, and goes out once (the dialog's own gate).
  const [deciding, setDeciding] = useState(/** @type {null | 'APPROVED' | 'REJECTED'} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const review = useMutation({
    mutationFn: /** @param {{ status: 'APPROVED' | 'REJECTED', notes?: string }} v */ (v) => businessKyb.reviewDoc(doc.id, v.status, v.notes),
    onSuccess: (_d, v) => {
      invalidate();
      setDeciding(null);
      toast.success(v.status === 'APPROVED' ? `${doc.label} approved` : `${doc.label} rejected`);
    },
    onError: (e) => {
      rights.heard('users.kyc_approve', e);
      setError(e.message || 'The decision was not made.');
    },
  });
  const may = rights.can('users.kyc_approve');
  // Its name inside a sentence: only the first letter lowered, so "ID" stays "ID".
  const named = doc.label ? doc.label[0].toLowerCase() + doc.label.slice(1) : 'this document';

  return (
    <Card className="grid content-start gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <h4 className="i-h3">{doc.label}</h4>
          {doc.reviewedAt && <p className="i-small">Decided {day(doc.reviewedAt)}</p>}
        </div>
        <DocTag status={doc.status} />
      </div>
      <PaperPreview of={`business:${doc.id}`} url={doc.documentUrl} label={doc.label}
        locked={may || rights.can('users.kyc_reject') ? null : 'Only somebody who decides on papers can open it.'} />
      {doc.reviewNotes && (
        <p className="rounded-[var(--r2)] bg-[var(--surface-sunk)] px-3 py-2 text-[13px] text-[var(--text-2)]">{doc.reviewNotes}</p>
      )}
      {open && doc.status === 'PENDING' && (may ? (
        <div className="flex gap-2">
          <Button size="sm" icon={CheckCircle2} className="flex-1" disabled={review.isPending}
            onClick={() => { setError(null); setDeciding('APPROVED'); }}>Approve</Button>
          <Button size="sm" variant="danger" icon={FileX} className="flex-1" disabled={review.isPending}
            onClick={() => { setError(null); setDeciding('REJECTED'); }}>Reject</Button>
        </div>
      ) : (
        <p className="i-small">{rights.why('users.kyc_approve')}</p>
      ))}
      <DecisionDialog
        open={deciding === 'APPROVED'}
        onClose={() => setDeciding(null)}
        title={`Approve ${named}`}
        body="It counts toward verifying the business. Once every document is approved, the business itself can be verified."
        confirmLabel="Approve document"
        pending={review.isPending}
        error={error}
        onConfirm={() => review.mutateAsync({ status: 'APPROVED' }).catch(() => undefined)}
      />
      <DecisionDialog
        open={deciding === 'REJECTED'}
        onClose={() => setDeciding(null)}
        title={`Reject ${named}`}
        body="The owner sees this note and can send the document again."
        reason="required"
        reasonLabel="What is wrong with it"
        confirmLabel="Reject document"
        tone="danger"
        pending={review.isPending}
        error={error}
        onConfirm={(notes) => review.mutateAsync({ status: 'REJECTED', notes }).catch(() => undefined)}
      />
    </Card>
  );
}

/** The server takes a business without papers only with a reason of this length. */
const REASON_LEAST = 10;

/**
 * @param {object} props
 * @param {any} props.biz
 * @param {ReturnType<typeof useRights>} props.rights
 * @param {() => void} props.onDone
 */
export function ReviewPanel({ biz, rights, onDone }) {
  const invalidate = useInvalidate();
  const [deciding, setDeciding] = useState(/** @type {null | 'verify' | 'reject'} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const verified = biz.kybStatus === 'VERIFIED';
  const waiting = biz.kybStatus === 'PENDING';
  // Nothing was sent: it can still pass, with a reason that stays in the audit log.
  const bare = biz.documents.length === 0 && !verified;
  const ready = bare || kybReady(biz.documents);

  const approve = useMutation({
    mutationFn: /** @param {string} reason */ (reason) => {
      if (bare && reason.length < REASON_LEAST) throw new Error('Write a little more: why it can be verified without papers.');
      return businessKyb.approve(biz.bizId, reason);
    },
    onSuccess: () => { invalidate(); setDeciding(null); toast.success(`${biz.businessName} is verified`); onDone(); },
    onError: (e) => { rights.heard('users.kyc_approve', e); setError(e.message); },
  });
  const reject = useMutation({
    mutationFn: /** @param {string} reason */ (reason) => businessKyb.reject(biz.bizId, reason),
    onSuccess: () => { invalidate(); setDeciding(null); toast.success(verified ? `${biz.businessName} is no longer verified` : `${biz.businessName} was rejected`); onDone(); },
    onError: (e) => { rights.heard('users.kyc_reject', e); setError(e.message); },
  });
  const pendingDocs = biz.documents.filter((d) => d.status === 'PENDING').length;

  return (
    <Card className="grid gap-5 p-5" data-testid="kyb-review">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h3 className="i-h2">{biz.businessName}</h3>
          <p className="i-small">
            <span className="i-code text-[var(--text-2)]">{biz.bizId}</span>
            {biz.owner?.username && <> · @{biz.owner.username}</>}
            {biz.owner?.email && <> · {biz.owner.email}</>}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Tag status={biz.kybStatus} />
          <Link to={`/businesses/${encodeURIComponent(biz.bizId)}`} className="i-link inline-flex items-center gap-0.5 text-[14px]">
            Open business <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
          </Link>
        </div>
      </div>

      {biz.documents.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {biz.documents.map((d) => <DocumentCard key={d.id} doc={d} open={waiting} rights={rights} />)}
        </div>
      ) : (
        <Empty icon={FileCheck} title="No documents sent" body="This business has not sent any documents." />
      )}

      {(waiting || bare || verified) && (
        <div className="grid gap-3 border-t border-[var(--line)] pt-5">
          <p className="i-text">
            {verified ? 'Customers see this business as verified. If that is no longer right, take it back.'
              : bare ? 'You can verify it without papers when you know the business another way. Your reason is kept in the audit log.'
              : ready ? 'Every document is approved. Verify the business to make it public and let it take orders.'
              : `${pendingDocs ? `${pendingDocs} document${pendingDocs === 1 ? '' : 's'} still waiting. ` : ''}Every document must be approved before the business can be verified.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {verified ? null : rights.can('users.kyc_approve') ? (
              <Button variant={bare ? 'secondary' : 'primary'} icon={ShieldCheck} disabled={!ready} onClick={() => { setError(null); setDeciding('verify'); }}>{bare ? 'Verify without papers' : 'Verify business'}</Button>
            ) : <span className="i-small">{rights.why('users.kyc_approve')}</span>}
            {bare && !waiting ? null : rights.can('users.kyc_reject') ? (
              <Button variant="danger" icon={XCircle} onClick={() => { setError(null); setDeciding('reject'); }}>{verified ? 'Take back verification' : 'Reject business'}</Button>
            ) : <span className="i-small">{rights.why('users.kyc_reject')}</span>}
          </div>
        </div>
      )}

      <DecisionDialog
        open={deciding === 'verify'}
        onClose={() => setDeciding(null)}
        title={`Verify ${biz.businessName}`}
        body="The business becomes verified and publicly visible, and can take orders. The owner is told."
        reason={bare ? 'required' : null}
        reasonLabel="Why it can be verified without papers"
        confirmLabel="Verify business"
        pending={approve.isPending}
        error={error}
        onConfirm={(reason) => approve.mutateAsync(reason).catch(() => undefined)}
      />
      <DecisionDialog
        open={deciding === 'reject'}
        onClose={() => setDeciding(null)}
        title={verified ? `Take back the verification of ${biz.businessName}` : `Reject ${biz.businessName}`}
        body={verified ? 'It stops showing as verified at once. The owner is told why and can send documents again.'
          : 'Every document still waiting is rejected with it. The owner is told why and can send documents again.'}
        reason="required"
        reasonLabel={verified ? 'Why, in words the owner will read' : 'Why the business is rejected'}
        confirmLabel={verified ? 'Take it back' : 'Reject business'}
        tone="danger"
        pending={reject.isPending}
        error={error}
        onConfirm={(reason) => reject.mutateAsync(reason).catch(() => undefined)}
      />
    </Card>
  );
}

export default function BusinessKYB() {
  const rights = useRights();
  const [tab, setTab] = useState('PENDING');
  const [selectedId, setSelectedId] = useState(/** @type {string | null} */ (null));

  const counts = useQueries({
    queries: COUNTS.map((c) => ({
      queryKey: ['compliance', 'biz-count', { kybStatus: c.kyb }],
      queryFn: () => businesses.find({ kybStatus: c.kyb, limit: '1' }),
    })),
  });

  const queue = useInfiniteQuery({
    queryKey: ['compliance', 'kyb', tab],
    queryFn: ({ pageParam }) => businessKyb.queue(tab, pageParam),
    initialPageParam: '',
    getNextPageParam: (last) => { const r = readKybQueue(last); return r?.hasMore && r.nextCursor ? r.nextCursor : undefined; },
  });

  const read = useMemo(() => {
    if (!queue.data) return null;
    const pages = queue.data.pages.map(readKybQueue);
    if (pages.some((p) => p == null)) return { unreadable: true, rows: [] };
    return { unreadable: false, rows: pages.flatMap((p) => p.rows) };
  }, [queue.data]);
  const rows = read?.rows ?? [];
  const selected = rows.find((b) => b.id === selectedId) || null;
  const queueRefusal = refusalOf(queue.error);

  return (
    <>
      <PageHead
        title="Business verification"
        lede="Check each business's identity documents, then decide whether the business is verified."
        actions={<Button icon={RefreshCw} onClick={() => { queue.refetch(); counts.forEach((c) => c.refetch()); }}>Refresh</Button>}
      />

      <ShopAccounts />
      <div className="i-stat-row">
        {COUNTS.map((c, i) => {
          const q = counts[i];
          const n = readBusinessCount(q.data);
          return (
            <StatCard key={c.kyb} label={c.label} icon={c.icon}
              tone={c.tone === 'hold' && n ? 'hold' : 'neutral'}
              value={countLabel(n)}
              loading={q.isLoading}
              failed={q.isError || (q.isSuccess && n == null)} />
          );
        })}
      </div>

      <section className="i-section" style={{ marginTop: 26 }}>
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Businesses</h2>
            <p className="i-section__lede">Oldest first. Pick one to see its documents.</p>
          </div>
          <Segmented ariaLabel="KYB status" options={TABS} value={tab} onChange={(v) => { setTab(v); setSelectedId(null); }} />
        </div>

        {queue.isError && !queue.data ? (
          <Card><Failed
            title={queueRefusal ? 'You cannot see the KYB queue.' : 'The KYB queue could not be loaded.'}
            body={failureText(queue.error)}
            onRetry={queueRefusal ? undefined : () => queue.refetch()} /></Card>
        ) : read?.unreadable ? (
          <Card><Failed title="The KYB queue came back in a shape this page does not read." onRetry={() => queue.refetch()} /></Card>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(240px,340px)_1fr]">
            <div className="grid gap-2" data-testid="kyb-list">
              {queue.isLoading ? [0, 1, 2].map((i) => <Skel key={i} h={96} />)
                : rows.length === 0 ? (
                  <Card><Empty icon={FileCheck}
                    title={tab === 'PENDING' ? 'No business is waiting' : tab === 'VERIFIED' ? 'No verified businesses' : tab === 'UNVERIFIED' ? 'Every business has sent something' : 'No rejected businesses'}
                    body={tab === 'PENDING' ? 'New submissions appear here as owners send their documents.' : undefined} /></Card>
                ) : rows.map((b) => {
                  const on = b.id === selectedId;
                  const waiting = b.documents.filter((d) => d.status === 'PENDING').length;
                  return (
                    <button key={b.id} type="button" onClick={() => setSelectedId(b.id)} aria-pressed={on}
                      className="i-card grid gap-1 p-4 text-left"
                      style={on ? { borderColor: 'var(--accent-ink)', background: 'var(--accent-soft)' } : undefined}>
                      <span className="flex items-start justify-between gap-2">
                        <span className="i-h3 min-w-0 truncate">{b.businessName}</span>
                        <Tag status={b.kybStatus} />
                      </span>
                      <span className="i-small truncate">
                        {b.owner?.username ? `@${b.owner.username}` : 'Owner not sent'} · <span className="i-code text-[var(--text-2)]">{b.bizId}</span>
                      </span>
                      <span className="i-small i-num">
                        {b.documents.length} document{b.documents.length === 1 ? '' : 's'}{waiting ? ` · ${waiting} waiting` : ''}
                      </span>
                    </button>
                  );
                })}
              {queue.hasNextPage && (
                <Button variant="ghost" loading={queue.isFetchingNextPage} onClick={() => queue.fetchNextPage()}>Show more</Button>
              )}
              {queue.isFetchNextPageError && <Failed inline title={failureText(queue.error)} onRetry={() => queue.fetchNextPage()} />}
            </div>

            <div>
              {selected ? (
                <ReviewPanel key={selected.id} biz={selected} rights={rights} onDone={() => setSelectedId(null)} />
              ) : (
                <Card><CardBody><Empty icon={FileCheck} title="Pick a business" body="Its documents, and the decision on it, appear here." /></CardBody></Card>
              )}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
