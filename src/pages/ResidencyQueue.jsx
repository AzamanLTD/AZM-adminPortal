/**
 * Residency Queue: proof-of-residency documents waiting for a decision. A
 * verified residency lets a person take part in a Susu.
 *
 *   GET  /api/admin/proof-of-residency/queue                admin → { success, data: { queue } }  oldest first, ≤50
 *   POST /api/admin/proof-of-residency/:userId/review       admin   { decision: 'approve' | 'reject', reason (1..500 on reject) }
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Clock, Home, RefreshCw, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { Button, Card, Skel } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import { DocPreview } from '@/components/compliance/DocPreview';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { countLabel, day, failureText, moment, readResidencyQueue, refusalOf } from '@/lib/readers/compliance';

export default function ResidencyQueue() {
  const qc = useQueryClient();
  const [target, setTarget] = useState(/** @type {null | { s: any, decision: 'approve' | 'reject' }} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const queue = useQuery({
    queryKey: ['compliance', 'por-queue'],
    queryFn: () => api.proofOfResidency.queue(),
    refetchInterval: 30_000,
  });
  const read = readResidencyQueue(queue.data);

  const review = useMutation({
    mutationFn: /** @param {{ userId: number, decision: 'approve' | 'reject', reason?: string }} v */ (v) => (
      v.decision === 'approve' ? api.proofOfResidency.approve(v.userId) : api.proofOfResidency.reject(v.userId, v.reason || '')),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['compliance', 'por-queue'] });
      qc.invalidateQueries({ queryKey: ['admin', 'por-queue'] });
      setTarget(null);
      toast.success(v.decision === 'approve' ? 'Residency verified' : 'Residency rejected');
    },
    onError: (e) => setError(e.message),
  });

  const oldest = read?.rows[0]?.submittedAt ?? null;
  const s = target?.s;
  const refused = refusalOf(queue.error);

  return (
    <>
      <PageHead
        title="Residency Queue"
        lede="Check the residency documents people sent to join a Susu, and verify or reject each one."
        actions={<Button icon={RefreshCw} loading={queue.isFetching && !queue.isLoading} onClick={() => queue.refetch()}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard label="Waiting" icon={Home} tone={read?.rows.length ? 'hold' : 'neutral'}
          value={read ? countLabel(read.rows.length, read.mayHaveMore) : null}
          hint={read?.mayHaveMore ? 'The server sends the oldest 50 at a time.' : undefined}
          loading={queue.isLoading} failed={queue.isError || (queue.isSuccess && !read)} />
        <StatCard label="Oldest waiting since" icon={Clock}
          value={read ? (oldest ? day(oldest) : 'Nobody waiting') : null}
          loading={queue.isLoading} failed={queue.isError || (queue.isSuccess && !read)} />
      </div>

      <section className="i-section" style={{ marginTop: 26 }}>
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Documents</h2>
            <p className="i-section__lede">Oldest first. Open a document to read it whole before deciding.</p>
          </div>
        </div>

        {queue.isError && !queue.data ? (
          <Card><Failed title={refused ? 'You cannot see the residency queue.' : 'The residency queue could not be loaded.'}
            body={failureText(queue.error)} onRetry={refused ? undefined : () => queue.refetch()} /></Card>
        ) : queue.isLoading ? (
          <div className="grid gap-3">{[0, 1, 2].map((i) => <Skel key={i} h={96} />)}</div>
        ) : !read ? (
          <Card><Failed title="The residency queue came back in a shape this page does not read." onRetry={() => queue.refetch()} /></Card>
        ) : read.rows.length === 0 ? (
          <Card><Empty icon={Home} title="No residency documents waiting" body="Documents appear here when people send them from the app." /></Card>
        ) : (
          <div className="grid gap-3" data-testid="residency-queue">
            {read.rows.map((r) => (
              <Card key={r.id} className="grid items-center gap-4 p-4 sm:grid-cols-[120px_1fr_auto]">
                <DocPreview url={r.url} label={`@${r.username}: residency document`} height={84} />
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-[var(--text)]">@{r.username || r.id}</div>
                  <div className="truncate text-[12px] text-[var(--text-3)]">{r.email || 'No email'}</div>
                  <div className="mt-1 text-[12px] text-[var(--text-2)]">Sent {moment(r.submittedAt) ?? '—'}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" icon={CheckCircle2} onClick={() => { setError(null); setTarget({ s: r, decision: 'approve' }); }}>Verify</Button>
                  <Button variant="danger" icon={XCircle} onClick={() => { setError(null); setTarget({ s: r, decision: 'reject' }); }}>Reject</Button>
                </div>
              </Card>
            ))}
            {read.mayHaveMore && <p className="text-[12px] text-[var(--text-3)]">These are the oldest 50. More appear as these are decided.</p>}
          </div>
        )}
      </section>

      <DecisionDialog
        open={target?.decision === 'approve'}
        onClose={() => setTarget(null)}
        title={`Verify @${s?.username}'s residency`}
        body="Their residency is verified for a year, and any Susu waiting on it moves them on to signing the contract."
        confirmLabel="Verify residency"
        pending={review.isPending}
        error={error}
        onConfirm={() => s && review.mutateAsync({ userId: s.id, decision: 'approve' }).catch(() => undefined)}
      />
      <DecisionDialog
        open={target?.decision === 'reject'}
        onClose={() => setTarget(null)}
        title={`Reject @${s?.username}'s residency`}
        body="They are shown your reason and can send a new document."
        reason="required"
        reasonLabel="Reason (they will read this)"
        maxLength={500}
        confirmLabel="Reject residency"
        tone="danger"
        pending={review.isPending}
        error={error}
        onConfirm={(reason) => s && review.mutateAsync({ userId: s.id, decision: 'reject', reason }).catch(() => undefined)}
      />
    </>
  );
}
