/**
 * Withdrawals: the payouts waiting for an admin's decision.
 *
 * GET /api/admin/withdrawals/pending (withdrawals.review), drained across its
 * cursor pages by lib/withdrawalQueue. Approving and refusing need
 * withdrawals.approve (POST /withdrawals/:id/approve, /reject); the server
 * also asks for recorded approvals on large payouts (2 from $10,000, 3 with
 * Finance or Compliance from $50,000).
 *
 * Amounts keep their currency: a native-GHS payout is in cedis (its USDC
 * amount is 0), every other one in USDC, and the two are never added up.
 * Every approval is confirmed first (who is paid what, in which currency),
 * and goes out once: a second press while it is on its way does nothing.
 * The checks beside each request are the portal's reading of the person's
 * record, not a server verdict.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle, CheckCircle2, CheckSquare, ChevronRight, Coins, Inbox, RefreshCw, ShieldAlert, ShieldCheck,
  Snowflake, Square, Wallet, XCircle,
} from 'lucide-react';
import {
  Button, Card, CardBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Field, Segmented, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Tag, Textarea,
} from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import { MoneyConfirmDialog } from '@/components/MoneyConfirmDialog';
import { useAuth } from '@/lib/AuthContext';
import { useGate, sendOnce } from '@/lib/inFlight';
import { approveEach, batchApprovalPlan, batchToSend, withdrawalApprovalPlan } from '@/lib/moneyConfirm';
import { whyNot } from '@/lib/rights';
import { useWithdrawals } from '@/lib/useAdminData';
import { financialApi } from '@/lib/financialApi';
import { captureWithdrawal, patchWithdrawal, rollbackWithdrawal } from '@/lib/optimisticWithdrawalCache';
import {
  approvalTier, batchSelectable, formatMoney, holdsRight, isRefusal, readWithdrawalDecision, readWithdrawalQueue, refusalOf,
  reviewChecks, totalsByCurrency, CEDI_TIER_WORDS,
} from '@/lib/readers/finance';

const KEY = ['admin', 'withdrawals'];

const LEVELS = {
  care: { tone: 'bad', label: 'Needs care', Icon: ShieldAlert },
  some: { tone: 'warn', label: 'Some checks', Icon: AlertTriangle },
  clear: { tone: 'ok', label: 'Clear', Icon: ShieldCheck },
};
const FILTERS = [
  { value: 'ALL', label: 'All' }, { value: 'care', label: 'Needs care' },
  { value: 'some', label: 'Some checks' }, { value: 'clear', label: 'Clear' },
];
const TONE_COLOR = { stop: 'var(--stop)', hold: 'var(--hold)', cool: 'var(--cool)' };

/** @param {import('@/lib/readers/finance').Money | null} m */
const money = (m) => (m ? formatMoney(m.value, m.currency) : 'Amount not readable');
/** @param {string | null} at */
const whenText = (at) => (at ? new Date(at).toLocaleString() : '—');
/** @param {any} row */
const who = (row) => row.user?.username || row.user?.email || (row.user?.id != null ? `User #${row.user.id}` : 'Unknown account');
/** An optimistic status this page set while the server answers. @param {string | null} s */
const sending = (s) => s === 'approved' || s === 'rejected';

/** @param {Awaited<ReturnType<typeof approveEach>>} results @param {number} asked */
function toastBatch(results, asked) {
  const done = results.filter((r) => r.outcome === 'approved').length;
  const refused = results.filter((r) => r.outcome === 'refused');
  const unknown = results.filter((r) => r.outcome === 'unknown');
  const notSent = asked - results.length;
  if (refused.length === 0 && unknown.length === 0 && notSent === 0) {
    toast.success(`Approved ${done} payout${done === 1 ? '' : 's'}.`);
    return;
  }
  toast.warning([
    `Approved ${done}.`,
    refused.length ? `Not approved: ${refused.length}${refused[0]?.message ? ` (${refused[0].message})` : ''}.` : '',
    unknown.length ? `Outcome not known: ${unknown.length} (${unknown.map((u) => `#${u.id}`).join(', ')}); no answer came back, so each may have been approved. Check the queue before approving them again.` : '',
    notSent > 0 ? `Not sent: ${notSent}.` : '',
  ].filter(Boolean).join(' '), { duration: 15_000 });
}

export default function Withdrawals() {
  const { user } = useAuth();
  const query = useWithdrawals();
  const qc = useQueryClient();
  const queue = useMemo(() => (query.data ? readWithdrawalQueue(query.data) : null), [query.data]);
  const loading = query.isLoading;
  const failed = query.isError || (!loading && !queue);
  const loadErr = refusalOf(query.error);

  // The server decides; this hides what it would refuse, and remembers a
  // refusal it gave so the buttons stop offering it.
  const [refusedRight, setRefusedRight] = useState(/** @type {string | null} */ (null));
  const canDecide = holdsRight(user, 'withdrawals.approve') && !refusedRight;
  const gate = useGate();

  const [filter, setFilter] = useState('ALL');
  const [selected, setSelected] = useState(() => new Set());
  const [detail, setDetail] = useState(/** @type {any} */ (null));
  const [refuseTarget, setRefuseTarget] = useState(/** @type {any} */ (null));
  const [reason, setReason] = useState('');
  const [batchOpen, setBatchOpen] = useState(false);
  const [approveTarget, setApproveTarget] = useState(/** @type {any} */ (null));

  const rows = useMemo(() => {
    const now = Date.now();
    return (queue?.rows || [])
      .map((r) => ({ ...r, review: reviewChecks(r, now), tier: approvalTier(r.amount) }))
      .sort((a, b) => b.review.score - a.review.score);
  }, [queue]);
  const shown = filter === 'ALL' ? rows : rows.filter((r) => r.review.level === filter);
  const totals = totalsByCurrency(rows);
  const careCount = rows.filter((r) => r.review.level === 'care').length;

  /** @param {any} e */
  const onDecisionError = (e) => {
    const r = refusalOf(e);
    if (r.status === 403 && !r.code) {
      setRefusedRight(r.message);
      toast.error(`The server refused: ${r.message}`);
    } else if (isRefusal(e)) {
      toast.error(r.message);
    } else {
      // No answer, or a server failure: the decision may have been made.
      toast.warning(`No answer came back (${r.message}). This payout may or may not have been decided: the queue is being refreshed, check it before trying again.`);
    }
  };
  /** @param {any} res @param {string} done */
  const confirmDecision = (res, done) => {
    const ok = readWithdrawalDecision(res);
    if (ok) toast.success(ok.message || done);
    else toast.warning('The server answered without confirming. Refresh to see where this payout stands.');
  };

  const approve = useMutation({
    mutationFn: /** @param {string | number} id */ (id) => financialApi.withdrawals.approve(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: KEY });
      const previousItem = captureWithdrawal(qc.getQueryData(KEY), id);
      qc.setQueryData(KEY, (/** @type {any} */ old) => patchWithdrawal(old, id, 'approved'));
      return { id, previousItem };
    },
    onSuccess: (res) => { confirmDecision(res, 'Approved.'); setDetail(null); setApproveTarget(null); },
    onError: (e, id, ctx) => {
      qc.setQueryData(KEY, (/** @type {any} */ cur) => rollbackWithdrawal(cur, ctx?.id ?? id, ctx?.previousItem, 'approved'));
      setApproveTarget(null);
      onDecisionError(e);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });

  const refuse = useMutation({
    mutationFn: /** @param {{ id: string | number, reason: string }} v */ ({ id, reason: why }) => financialApi.withdrawals.reject(id, why),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: KEY });
      const previousItem = captureWithdrawal(qc.getQueryData(KEY), id);
      qc.setQueryData(KEY, (/** @type {any} */ old) => patchWithdrawal(old, id, 'rejected'));
      return { id, previousItem };
    },
    onSuccess: (res) => { confirmDecision(res, 'Refused and refunded.'); setRefuseTarget(null); setReason(''); setDetail(null); },
    onError: (e, v, ctx) => {
      qc.setQueryData(KEY, (/** @type {any} */ cur) => rollbackWithdrawal(cur, ctx?.id ?? v.id, ctx?.previousItem, 'rejected'));
      onDecisionError(e);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });

  const batch = useMutation({
    /** @param {Array<string | number>} ids */
    mutationFn: async (ids) => {
      return approveEach(ids, (id) => financialApi.withdrawals.approve(id), (message) => setRefusedRight(message));
    },
    onSuccess: (results, ids) => {
      toastBatch(results, ids.length);
      setSelected(new Set());
      setBatchOpen(false);
    },
    onError: (e) => toast.error(refusalOf(e).message),
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });

  /** @param {string | number} id */
  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // Only what one approval is known to settle: a payout that needs recorded
  // approvals would be refused, and a cedi payout's tier is set by the server
  // at approval time (finance.batchSelectable), so neither is ever in a batch.
  const selectableClear = shown.filter((r) => batchSelectable(r) && !sending(r.status));
  const selectedIds = Array.from(selected);
  // The batch sends exactly the payouts its confirmation lists: the selected
  // ones still waiting on the list. One that has left it is named, not sent.
  const toSend = batchToSend(selectedIds, rows);
  const batchPlan = batchApprovalPlan(toSend.rows);
  const approvePlan = approveTarget ? withdrawalApprovalPlan(approveTarget) : null;
  /** @param {any} r */
  const askApprove = (r) => setApproveTarget(r);

  return (
    <div>
      <PageHead
        title="Withdrawals"
        lede="Payouts waiting for an admin's decision: read the person's record, then approve the payout or refuse it with a reason."
        actions={<Button icon={RefreshCw} onClick={() => query.refetch()} loading={query.isFetching && !loading}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard
          label="Waiting"
          value={queue ? rows.length.toLocaleString() : null}
          hint={queue?.total != null && queue.total > rows.length ? `${queue.total.toLocaleString()} in the backlog` : undefined}
          icon={Inbox} loading={loading} refused={refusedBy(query.error)} failed={failed}
        />
        <StatCard label="In USDC" value={queue ? formatMoney(totals.USDC, 'USDC') : null} icon={Wallet} loading={loading} refused={refusedBy(query.error)} failed={failed} />
        <StatCard label="In cedis" value={queue ? formatMoney(totals.GHS, 'GHS') : null} hint="Native GHS payouts" icon={Coins} loading={loading} refused={refusedBy(query.error)} failed={failed} />
        <StatCard
          label="Needs care"
          value={queue ? careCount.toLocaleString() : null}
          tone={careCount > 0 ? 'stop' : 'neutral'}
          icon={ShieldAlert} loading={loading} refused={refusedBy(query.error)} failed={failed}
        />
      </div>

      {failed ? (
        <section className="i-section">
          <Failed
            title={loadErr.status === 403 ? 'The server refused: this queue needs the withdrawals.review permission.' : 'The withdrawal queue could not be loaded just now.'}
            body={query.isError ? loadErr.message : 'The answer was not in the shape this page reads.'}
            onRetry={() => query.refetch()}
          />
        </section>
      ) : (
        <>
          {!canDecide && !loading && (
            <section className="i-section">
              <Failed
                inline
                title={refusedRight
                  ? `The server refused a decision: ${refusedRight} You can still read the queue.`
                  : `You can read this queue. ${whyNot(user, 'withdrawals.approve') || 'Approving and refusing need the withdrawals.approve permission.'}`}
              />
            </section>
          )}

          {queue && queue.truncated && (
            <section className="i-section">
              <Failed inline title={`Showing the newest ${rows.length} requests: the backlog is longer than this page loads. Do not read this as the whole queue.`} />
            </section>
          )}

          {queue && queue.frozen.length > 0 && (
            <section className="i-section">
              <div className="i-section__head">
                <div>
                  <h2 className="i-h2">Frozen payouts ({queue.frozen.length})</h2>
                  <p className="i-section__lede">
                    Payouts frozen mid-flight at the provider (FROZEN_DISPUTE). They are settled through reconciliation in the Control Plane; approving or refusing here does not apply to them.
                  </p>
                </div>
              </div>
              <Card>
                <CardBody className="space-y-2">
                  {queue.frozen.map((f) => (
                    <div key={String(f.id)} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2" style={{ background: 'var(--surface-sunk)' }}>
                      <span className="flex items-center gap-2 min-w-0 text-sm" style={{ color: 'var(--text)' }}>
                        <Snowflake className="w-4 h-4 shrink-0" style={{ color: 'var(--cool)' }} />
                        <span className="truncate">{who(f)}{f.type ? <span style={{ color: 'var(--text-3)' }}> · {f.type}</span> : null}</span>
                      </span>
                      <span className="flex items-center gap-3 shrink-0">
                        <span className="text-sm font-semibold f-num" style={{ color: 'var(--text)' }}>{money(f.amount)}</span>
                        <span className="text-xs" style={{ color: 'var(--text-3)' }}>{whenText(f.createdAt)}</span>
                      </span>
                    </div>
                  ))}
                </CardBody>
              </Card>
            </section>
          )}

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Waiting for a decision</h2>
                <p className="i-section__lede">The requests with the most checks come first. A check is the portal&apos;s reading of the record, not a verdict.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented ariaLabel="Show" options={FILTERS} value={filter} onChange={(/** @type {string} */ v) => setFilter(v)} />
                {canDecide && (selectedIds.length > 0 ? (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear selection</Button>
                    <Button variant="primary" size="sm" icon={CheckSquare} onClick={() => setBatchOpen(true)}>Approve {selectedIds.length}</Button>
                  </>
                ) : (
                  <Button size="sm" disabled={selectableClear.length === 0} onClick={() => setSelected(new Set(selectableClear.map((r) => r.id)))}>
                    Select the clear ones ({selectableClear.length})
                  </Button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="i-skel" style={{ height: 64 }} />)}</div>
            ) : rows.length === 0 ? (
              <Card><Empty icon={Inbox} title="No payout is waiting for a decision." body="New withdrawal requests appear here as they come in." /></Card>
            ) : shown.length === 0 ? (
              <Card><Empty title="None in this view." body="Choose All to see every waiting request." /></Card>
            ) : (
              <div className="space-y-2">
                {shown.map((r) => {
                  const lvl = LEVELS[r.review.level];
                  const isOn = selected.has(r.id);
                  const busy = sending(r.status);
                  return (
                    <div
                      key={String(r.id)}
                      className="flex items-center gap-3 rounded-xl border p-3"
                      style={{ background: 'var(--surface)', borderColor: isOn ? 'var(--line-firm)' : 'var(--line)' }}
                    >
                      {canDecide && (
                        <button type="button" className="shrink-0 p-1" onClick={() => toggle(r.id)} disabled={busy}
                                aria-label={isOn ? 'Leave out of the batch' : 'Add to the batch'} aria-pressed={isOn}>
                          {isOn ? <CheckSquare className="w-4 h-4" style={{ color: 'var(--accent-ink)' }} /> : <Square className="w-4 h-4" style={{ color: 'var(--text-3)' }} />}
                        </button>
                      )}
                      <button type="button" className="flex-1 min-w-0 text-left" onClick={() => setDetail(r)}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{who(r)}</span>
                          <span className="text-sm font-bold f-num" style={{ color: 'var(--text)' }}>{money(r.amount)}</span>
                          <Tag tone={lvl.tone}>{lvl.label}</Tag>
                          {r.tier && r.tier.approvals > 1 && <Tag tone="info">{`Needs ${r.tier.approvals} approvals`}</Tag>}
                          {busy && <Tag tone="neutral">Sending…</Tag>}
                        </div>
                        <div className="flex flex-wrap gap-3 mt-1 text-xs" style={{ color: 'var(--text-3)' }}>
                          <span>{r.method || 'Method not stated'}{r.network ? ` · ${r.network}` : ''}</span>
                          <span>{whenText(r.createdAt)}</span>
                          {r.review.checks.filter((c) => c.weight > 0).slice(0, 2).map((c) => (
                            <span key={c.label} style={{ color: TONE_COLOR[c.tone] }}>{c.label}</span>
                          ))}
                        </div>
                      </button>
                      <div className="flex gap-2 shrink-0">
                        {canDecide && (
                          <>
                            <Button size="sm" variant="primary" icon={CheckCircle2} disabled={busy || approve.isPending} onClick={() => askApprove(r)}>Approve</Button>
                            <Button size="sm" variant="danger" icon={XCircle} disabled={busy || refuse.isPending} onClick={() => { setReason(''); setRefuseTarget(r); }}>Refuse</Button>
                          </>
                        )}
                        <Button size="sm" variant="ghost" icon={ChevronRight} aria-label="Details" onClick={() => setDetail(r)} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      <Sheet open={!!detail} onOpenChange={(/** @type {boolean} */ o) => { if (!o) setDetail(null); }}>
        <SheetContent className="overflow-y-auto">
          {detail && <Detail row={detail} canDecide={canDecide} busy={approve.isPending || refuse.isPending || sending(detail.status)}
                             onApprove={() => askApprove(detail)} onRefuse={() => { setReason(''); setRefuseTarget(detail); }} />}
        </SheetContent>
      </Sheet>

      <Dialog open={!!refuseTarget} onOpenChange={(/** @type {boolean} */ o) => { if (!o && !refuse.isPending) setRefuseTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Refuse this payout?</DialogTitle>
            <DialogDescription>
              {refuseTarget ? `${who(refuseTarget)} · ${money(refuseTarget.amount)}. The server refunds the amount to their balance and tells them your reason.` : ''}
            </DialogDescription>
          </DialogHeader>
          <Field label="Reason (sent to the customer)">
            {({ id }) => <Textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why the payout is refused" />}
          </Field>
          <DialogFooter>
            <Button variant="ghost" disabled={refuse.isPending} onClick={() => setRefuseTarget(null)}>Cancel</Button>
            <Button variant="danger" loading={refuse.isPending} disabled={!reason.trim()}
                    onClick={() => refuseTarget && sendOnce(gate, refuse, { id: refuseTarget.id, reason: reason.trim() })}>
              Refuse and refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MoneyConfirmDialog
        open={!!approveTarget}
        plan={approvePlan}
        confirmLabel={approvePlan?.ok ? 'Approve and pay' : 'Approve'}
        pending={approve.isPending}
        onClose={() => setApproveTarget(null)}
        onConfirm={() => approveTarget && sendOnce(gate, approve, approveTarget.id)}
      >
        {approveTarget && !approveTarget.tier && (
          <p style={{ margin: 0, color: 'var(--text-2)' }}>{CEDI_TIER_WORDS}</p>
        )}
        {approveTarget?.tier && approveTarget.tier.approvals > 1 && (
          <p style={{ margin: 0, color: 'var(--text-2)' }}>{`The server asks for ${approveTarget.tier.approvals} recorded approvals first; without them it refuses.`}</p>
        )}
      </MoneyConfirmDialog>

      <Dialog open={batchOpen} onOpenChange={(/** @type {boolean} */ o) => { if (!o && !batch.isPending) setBatchOpen(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`Approve ${toSend.ids.length} payout${toSend.ids.length === 1 ? '' : 's'}?`}</DialogTitle>
            <DialogDescription>Each is sent on its own, one after another; the payout worker then pays them out. Any the server refuses stay in the queue.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 text-sm" data-testid="batch-plan">
            {toSend.dropped.length > 0 && (
              <p role="status" style={{ margin: 0, color: 'var(--hold)' }}>
                {`${toSend.dropped.length === 1 ? 'One selected payout is' : `${toSend.dropped.length} selected payouts are`} no longer waiting on the list (${toSend.dropped.map((id) => `#${id}`).join(', ')}), so ${toSend.dropped.length === 1 ? 'it is' : 'they are'} left out and not sent.`}
              </p>
            )}
            <ul className="grid gap-1" style={{ maxHeight: 240, overflowY: 'auto', margin: 0, padding: 0, listStyle: 'none' }}>
              {batchPlan.items.map((it) => (
                <li key={String(it.id)} className="flex items-center justify-between gap-3 rounded-lg px-3 py-1.5" style={{ background: 'var(--surface-sunk)' }}>
                  <span className="truncate" style={{ color: 'var(--text)' }}>{`#${it.id} · ${it.who}`}</span>
                  <span className="f-num shrink-0" style={{ color: 'var(--text)' }}>{it.amount || 'Amount not readable'}</span>
                </li>
              ))}
            </ul>
            {batchPlan.totals.map((t) => (
              <p key={t.currency} className="flex justify-between" style={{ margin: 0, color: 'var(--text)', fontWeight: 600 }}>
                <span>{`Total in ${t.currency === 'GHS' ? 'cedis' : t.currency}`}</span><span className="f-num">{t.amount}</span>
              </p>
            ))}
            <p style={{ margin: 0, color: 'var(--stop)', fontWeight: 600 }}>{batchPlan.undo}</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" disabled={batch.isPending} onClick={() => setBatchOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={batch.isPending} disabled={batchPlan.unreadable > 0 || toSend.ids.length === 0}
                    onClick={() => sendOnce(gate, batch, toSend.ids)}>Approve {toSend.ids.length}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** @param {{ row: any, canDecide: boolean, busy: boolean, onApprove: () => void, onRefuse: () => void }} props */
function Detail({ row, canDecide, busy, onApprove, onRefuse }) {
  const lvl = LEVELS[row.review.level];
  const u = row.user;
  /** @param {{ label: string, children: any }} p */
  const Line = ({ label, children }) => (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span style={{ color: 'var(--text-3)' }}>{label}</span>
      <span className="text-right truncate" style={{ color: 'var(--text)' }}>{children}</span>
    </div>
  );
  return (
    <>
      <SheetHeader>
        <SheetTitle>{who(row)}</SheetTitle>
        <SheetDescription>{`Withdrawal #${row.id} · ${lvl.label}`}</SheetDescription>
      </SheetHeader>
      <div className="p-4 space-y-5">
        <div className="rounded-xl p-4" style={{ background: 'var(--surface-sunk)' }}>
          <p className="text-xs uppercase tracking-wide" style={{ color: 'var(--text-3)' }}>Amount</p>
          <p className="text-2xl font-bold f-num" style={{ color: 'var(--text)' }}>{money(row.amount)}</p>
          {row.native && <p className="text-xs mt-1" style={{ color: 'var(--text-3)' }}>Paid from the native GHS balance.</p>}
        </div>

        <div className="space-y-2">
          <h3 className="i-h2" style={{ fontSize: 13 }}>Approvals the server asks for</h3>
          {row.tier ? (
            <p className="text-sm" style={{ color: 'var(--text-2)' }}>
              {row.tier.approvals <= 1
                ? 'One admin with withdrawals.approve can approve this.'
                : `${row.tier.approvals} recorded approvals from eligible admins${row.tier.financeOrCompliance ? ', one of them Finance or Compliance,' : ''} are needed first (Admin roles, Approvals). Without them the server refuses.`}
            </p>
          ) : (
            <p className="text-sm" style={{ color: 'var(--text-2)' }}>{CEDI_TIER_WORDS}</p>
          )}
        </div>

        <div className="space-y-2">
          <h3 className="i-h2" style={{ fontSize: 13 }}>Account</h3>
          {u ? (
            <div className="space-y-2 rounded-xl p-4" style={{ background: 'var(--surface-sunk)' }}>
              <Line label="Username">{u.username || '—'}</Line>
              <Line label="Email">{u.email || '—'}</Line>
              <Line label="Identity (KYC)"><Tag status={u.kycStatus || 'UNVERIFIED'} /></Line>
              <Line label="Account">{u.banStatus || '—'}</Line>
              <Line label="Strikes">{u.strikeCount == null ? '—' : u.strikeCount}</Line>
              <Line label="Completed trades">{u.tradesCompleted == null ? '—' : u.tradesCompleted}</Line>
            </div>
          ) : <Failed inline title="No account details came with this request." />}
        </div>

        <div className="space-y-2">
          <h3 className="i-h2" style={{ fontSize: 13 }}>Checks</h3>
          {row.review.checks.length === 0 ? (
            <p className="text-sm flex items-center gap-2" style={{ color: 'var(--go)' }}><ShieldCheck className="w-4 h-4" /> Nothing in the record calls for care.</p>
          ) : row.review.checks.map((/** @type {any} */ c) => (
            <div key={c.label} className="flex items-center justify-between rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--surface-sunk)' }}>
              <span style={{ color: TONE_COLOR[/** @type {'stop'|'hold'|'cool'} */ (c.tone)] }}>{c.label}</span>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <h3 className="i-h2" style={{ fontSize: 13 }}>Payment</h3>
          <div className="space-y-2 rounded-xl p-4" style={{ background: 'var(--surface-sunk)' }}>
            <Line label="Method">{row.method || '—'}</Line>
            {row.network && <Line label="Network">{row.network}</Line>}
            <Line label="Destination">{row.destination || '—'}</Line>
            <Line label="Requested">{whenText(row.createdAt)}</Line>
          </div>
        </div>

        {canDecide && (
          <div className="flex gap-3 pt-1">
            <Button variant="primary" block icon={CheckCircle2} disabled={busy} onClick={onApprove}>Approve</Button>
            <Button variant="danger" block icon={XCircle} disabled={busy} onClick={onRefuse}>Refuse</Button>
          </div>
        )}
      </div>
    </>
  );
}
