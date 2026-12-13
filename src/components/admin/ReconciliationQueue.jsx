// The reconciliation exceptions that automation refused to settle by guessing,
// for a person to claim, investigate and resolve. Only Control Plane shows it.
// Routes: routes/adminReconciliationRoutes.js under /api/admin/control-plane
// (list: staff.view; claim, release, resolve: staff.manage AND a staff profile
// of your own, or the server answers 403 "Staff profile is required.").
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, LockKeyhole, UnlockKeyhole, Scale } from '@/components/icons';
import { toast } from 'sonner';
import { controlPlaneApi } from '@/lib/controlPlaneApi';
import { useAuth } from '@/lib/AuthContext';
import { readExceptionsPage, readStaffList, claimActive } from '@/lib/readers/system';
import {
  Button, Card, Tag, Segmented, Field, Textarea, TableSkeleton,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { Empty, Failed } from '@/components/kit';
import { SectionHead, fmtDateTime, failMessage, words } from '@/components/system/parts';

const PAGE = 25;
const FILTERS = [{ value: 'OPEN', label: 'Open' }, { value: 'RESOLVED', label: 'Resolved' }, { value: 'ALL', label: 'All' }];

export default function ReconciliationQueue() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const me = Number(/** @type {any} */ (user)?.id);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('OPEN');
  const [resolving, setResolving] = useState(/** @type {{ id: string, reason: string|null } | null} */ (null));
  const [note, setNote] = useState('');

  const query = useQuery({
    queryKey: ['control-plane', 'reconciliation', status, page],
    queryFn: async () => {
      const r = readExceptionsPage(await controlPlaneApi.reconciliation.list(page, PAGE, status));
      if (!r) throw new Error('The server sent exceptions this page could not read.');
      return r;
    },
    refetchInterval: 15_000,
  });
  // Your own staff profile decides whether you can claim or resolve.
  const staff = useQuery({
    queryKey: ['control-plane', 'staff'],
    queryFn: async () => {
      const r = readStaffList(await controlPlaneApi.staff.list());
      if (!r) throw new Error('The server sent a staff list this page could not read.');
      return r;
    },
  });
  const noProfile = staff.data ? !staff.data.some((s) => s.userId === me) : false;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['control-plane', 'reconciliation'] });
    qc.invalidateQueries({ queryKey: ['control-plane', 'activity'] });
  };
  const fail = (/** @type {Error} */ e) => toast.error(e.message || 'The server did not make the change.');
  const claim = useMutation({ mutationFn: (/** @type {string} */ id) => controlPlaneApi.reconciliation.claim(id), onSuccess: () => { toast.success('Claimed for 15 minutes.'); refresh(); }, onError: fail });
  const release = useMutation({ mutationFn: (/** @type {string} */ id) => controlPlaneApi.reconciliation.release(id), onSuccess: () => { toast.success('Released.'); refresh(); }, onError: fail });
  const resolve = useMutation({
    mutationFn: (/** @type {{ id: string, reason: string }} */ v) => controlPlaneApi.reconciliation.resolve(v.id, v.reason),
    onSuccess: () => { toast.success('Resolved.'); setResolving(null); setNote(''); refresh(); },
    onError: fail,
  });
  const busy = (/** @type {string} */ id) => (claim.isPending && claim.variables === id) || (release.isPending && release.variables === id);

  const data = query.data;
  const now = Date.now();
  const noteOk = note.trim().length >= 3 && note.trim().length <= 500;

  return (
    <section className="i-section">
      <SectionHead title="Reconciliation exceptions"
        lede="Money records that automation would not settle by guessing. Claim one while you look into it (the claim lasts 15 minutes), then resolve it with the reason."
        actions={<Segmented ariaLabel="Exception status" options={FILTERS} value={status} onChange={(v) => { setStatus(v); setPage(1); }} />} />

      {noProfile && (
        <div className="i-banner i-banner--cool" role="status">
          <Scale size={16} strokeWidth={1.75} aria-hidden />
          <div className="i-banner__body">Claiming and resolving need a staff profile of your own, and you have none. Ask for one on Staff and access.</div>
        </div>
      )}

      <Card>
        {query.isLoading ? <TableSkeleton rows={4} cols={5} /> : query.isError ? (
          <Failed title="The exceptions could not be loaded." body={failMessage(query.error, '')} onRetry={() => query.refetch()} />
        ) : data && data.exceptions.length === 0 ? (
          <Empty icon={CheckCircle2} title={status === 'OPEN' ? 'No open exceptions' : status === 'RESOLVED' ? 'Nothing resolved yet' : 'No exceptions'}
            body={page > 1 ? 'There is nothing on this page.' : undefined} />
        ) : data && (
          <div className="i-table-wrap">
            <table className="i-table">
              <thead><tr><th>Issue</th><th>Record</th><th>Reference</th><th>Last seen</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {data.exceptions.map((x) => {
                  const held = claimActive(x, now);
                  const mine = held && x.claim?.actorUserId === me;
                  const theirs = held && !mine;
                  return (
                    <tr key={x.id}>
                      <td style={{ paddingTop: 10, paddingBottom: 10 }}>
                        <span className="block" style={{ font: '500 14px/1.4 var(--font)', color: 'var(--text)', marginBottom: 4 }}>{words(x.reason)}</span>
                        <Tag tone={x.status === 'OPEN' ? 'warn' : 'ok'}>{words(x.status)}</Tag>
                      </td>
                      <td><span className="i-code">{x.entityType}:{x.entityId}</span></td>
                      <td>{x.reference ? <span className="i-code">{x.reference}</span> : '—'}</td>
                      <td className="i-small whitespace-nowrap">{fmtDateTime(x.lastSeenAt)}</td>
                      <td className="whitespace-nowrap" style={{ textAlign: 'right' }}>
                        {x.status === 'RESOLVED' ? (
                          <span className="i-small">by {x.resolvedBy || 'an admin'} · {fmtDateTime(x.resolvedAt)}</span>
                        ) : theirs ? (
                          <span className="i-small">Claimed by someone else until {fmtDateTime(x.claim?.expiresAt)}</span>
                        ) : !noProfile && (
                          <span className="inline-flex flex-wrap justify-end gap-2">
                            {mine
                              ? <Button size="sm" icon={UnlockKeyhole} loading={busy(x.id)} onClick={() => release.mutate(x.id)}>Release</Button>
                              : <Button size="sm" icon={LockKeyhole} loading={busy(x.id)} onClick={() => claim.mutate(x.id)}>Claim</Button>}
                            <Button size="sm" onClick={() => setResolving({ id: x.id, reason: x.reason })}>Resolve</Button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {data && (page > 1 || data.hasMore) && (
        <div className="flex items-center justify-end gap-3">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="i-small">Page {page}</span>
          <Button size="sm" disabled={!data.hasMore} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}

      <Dialog open={!!resolving} onOpenChange={(o) => { if (!o) { setResolving(null); setNote(''); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Resolve {resolving?.reason ? words(resolving.reason).toLowerCase() : 'this exception'}</DialogTitle>
            <DialogDescription>Say what you found and what was done. It is kept with the exception and in the staff activity trail.</DialogDescription>
          </DialogHeader>
          <Field label="Resolution" hint={`${note.trim().length}/500, at least 3`} required>
            {({ id }) => <Textarea id={id} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setResolving(null); setNote(''); }}>Cancel</Button>
            <Button variant="primary" loading={resolve.isPending} disabled={!noteOk}
              onClick={() => resolving && resolve.mutate({ id: resolving.id, reason: note.trim() })}>Resolve</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
