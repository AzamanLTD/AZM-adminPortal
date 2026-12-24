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
 * While USDC is out of the portal (lib/cryptoScope) a payout that is not in
 * cedis stays in the queue and says so, and its real amount is stated where
 * it is decided: its record, its confirmation and its refusal.
 * Every approval is confirmed first (who is paid what, in which currency),
 * and goes out once: a second press while it is on its way does nothing.
 * The checks beside each request are the portal's reading of the person's
 * record, not a server verdict.
 *
 * Below them, the payouts parked in NEEDS_MANUAL_REVIEW
 * (GET /api/admin/payouts/needs-review, withdrawals.review) and their one way
 * out, POST /withdrawals/:id/resolve-review (withdrawals.approve):
 * components/admin/ManualReviewQueue.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle, CheckCircle2, CheckSquare, ChevronRight, Clock3, Coins, Inbox, RefreshCw, ShieldAlert, ShieldCheck,
  Snowflake, Square, Wallet, XCircle,
} from '@/components/icons';
import {
  Button, Card, CardBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Field, Segmented, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, STATUS, Tag, Textarea,
} from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import { MoneyConfirmDialog } from '@/components/MoneyConfirmDialog';
import ManualReviewQueue from '@/components/admin/ManualReviewQueue';
import { useRights } from '@/components/compliance/useRights';
import { useAuth } from '@/lib/AuthContext';
import { useGate, sendOnce } from '@/lib/inFlight';
import { approveEach, batchApprovalPlan, batchToSend, withdrawalApprovalPlan } from '@/lib/moneyConfirm';
import { whyNot } from '@/lib/rights';
import { useWithdrawals } from '@/lib/useAdminData';
import { useManualReviewQueue } from '@/lib/readers/ops.hooks';
import { financialApi } from '@/lib/financialApi';
import { captureWithdrawal, patchWithdrawal, rollbackWithdrawal } from '@/lib/optimisticWithdrawalCache';
import { hasOwnWords, sayCode } from '@/lib/codeWords';
import {
  approvalTier, batchSelectable, cediTierWords, formatHeld, formatMoney, holdsRight, isRefusal, readWithdrawalDecision,
  readWithdrawalQueue, refusalOf, reviewChecks, totalsByCurrency,
} from '@/lib/readers/finance';
import { hidesCurrency, usdcOn } from '@/lib/cryptoScope';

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
const TONE_ICON = { stop: AlertTriangle, hold: AlertTriangle, cool: Clock3 };

/** Short method and network codes that are words, not names (longer codes come from lib/codeWords). */
const SHORT = /** @type {Record<string, string>} */ ({ BANK: 'Bank', CRYPTO: 'Crypto', TELECEL: 'Telecel', VODAFONE: 'Vodafone' });
/**
 * A server code as words a person reads: MTN_MOMO → MTN MoMo, BANNED → Banned.
 * A short code without a separator (MTN, GCB) is a name, and stays.
 * @param {string | null | undefined} code
 */
function words(code) {
  if (!code) return '';
  const k = String(code);
  if (SHORT[k]) return SHORT[k];
  if (hasOwnWords(k)) return sayCode(k);
  if (!/^[A-Z0-9_]+$/.test(k) || (!k.includes('_') && k.length <= 4)) return k;
  return sayCode(k);
}
/** A check's words, with any server code in them as words. @param {string} label */
const checkWords = (label) => label.replace(/\(([A-Z][A-Z_]+)\)/g, (_, c) => `(${words(c).toLowerCase()})`);
/**
 * The rail, on the list. One that is not in cedis is named in full only in its record.
 * @param {{ method: string | null, network: string | null, amount: import('@/lib/readers/finance').Money | null }} r
 */
const howPaid = (r) => (hidesCurrency(r.amount?.currency) && r.method === 'CRYPTO' ? 'Outside wallet'
  : `${words(r.method) || 'Method not stated'}${r.network ? ` · ${words(r.network)}` : ''}`);

/** @param {import('@/lib/readers/finance').Money | null} m */
const money = (m) => (m ? formatMoney(m.value, m.currency) : 'Amount not readable');
/** The amount in the currency it is held in, where the payout is decided. @param {import('@/lib/readers/finance').Money | null} m */
const held = (m) => (m ? formatHeld(m.value, m.currency) : 'Amount not readable');
/** @param {string | null} at */
const whenText = (at) => (at ? new Date(at).toLocaleString() : '—');
/** @param {any} row */
const who = (row) => row.user?.username || row.user?.email || (row.user?.id != null ? `User #${row.user.id}` : 'Unknown account');
/** An optimistic status this page set while the server answers. @param {string | null} s */
const sending = (s) => s === 'approved' || s === 'rejected';

/** A status the server sent, as a tag with words. @param {{ code: string }} props */
function StatusTag({ code }) {
  return STATUS[/** @type {keyof typeof STATUS} */ (code)] ? <Tag status={code} /> : <Tag tone="neutral">{words(code)}</Tag>;
}

/** A quiet well inside the record's sheet. */
const WELL = { background: 'var(--surface-sunk)', borderRadius: 'var(--r4)', padding: 16 };
/** Rows of a list inside a card, with room for a selected row's tint. */
const ROW = { margin: '0 -12px', padding: '12px', borderRadius: 'var(--r2)', flexWrap: /** @type {const} */ ('wrap') };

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
  const parked = useManualReviewQueue();
  const rights = useRights();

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
  const notInCedis = rows.filter((r) => hidesCurrency(r.amount?.currency)).length;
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
  // The method and network are named in words; the amount, the person and
  // the destination are the request's own.
  const approvePlan = approveTarget
    ? withdrawalApprovalPlan({ ...approveTarget, method: words(approveTarget.method) || null, network: words(approveTarget.network) || null })
    : null;
  /** @param {any} r */
  const askApprove = (r) => setApproveTarget(r);

  return (
    <div>
      <PageHead
        title="Withdrawals"
        lede="Payouts waiting for an admin's decision: read the person's record, then approve the payout or refuse it with a reason."
        actions={<Button icon={RefreshCw} onClick={() => query.refetch()} loading={query.isFetching && !loading}>Refresh</Button>}
      />

      <section className="i-section">
        <div className="i-stat-row">
          <StatCard
            label="Waiting"
            value={queue ? rows.length.toLocaleString() : null}
            hint={queue?.total != null && queue.total > rows.length ? `${queue.total.toLocaleString()} in the backlog` : undefined}
            icon={Inbox} loading={loading} refused={refusedBy(query.error)} failed={failed}
          />
          {usdcOn() && <StatCard label="In USDC" value={queue ? formatMoney(totals.USDC, 'USDC') : null} icon={Wallet} loading={loading} refused={refusedBy(query.error)} failed={failed} />}
          <StatCard label="In cedis" value={queue ? formatMoney(totals.GHS, 'GHS') : null} hint={usdcOn() ? 'Native GHS payouts' : 'Every cedi payout waiting'} icon={Coins} loading={loading} refused={refusedBy(query.error)} failed={failed} />
          {notInCedis > 0 && <StatCard label="Not in cedis" value={notInCedis.toLocaleString()} hint="Open one to read its amount" icon={Wallet} tone="hold" />}
          <StatCard
            label="Needs care"
            value={queue ? careCount.toLocaleString() : null}
            tone={careCount > 0 ? 'stop' : 'neutral'}
            icon={ShieldAlert} loading={loading} refused={refusedBy(query.error)} failed={failed}
          />
        </div>
      </section>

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
              <div className="i-banner i-banner--hold" role="status">
                <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                <div className="i-banner__body">{`Showing the newest ${rows.length} requests: the backlog is longer than this page loads. Do not read this as the whole queue.`}</div>
              </div>
            </section>
          )}

          {queue && queue.frozen.length > 0 && (
            <section className="i-section">
              <div className="i-section__head">
                <div>
                  <h2 className="i-h2 flex items-center gap-2">Frozen payouts <span className="i-count">{queue.frozen.length}</span></h2>
                  <p className="i-section__lede">
                    Payouts frozen in a dispute mid-flight at the provider. They are settled through reconciliation in the control plane; approving or refusing here does not apply to them.
                  </p>
                </div>
              </div>
              <Card>
                <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
                  <div className="i-rows">
                    {queue.frozen.map((f) => (
                      <div key={String(f.id)} className="i-row" style={ROW}>
                        <span className="grid place-items-center shrink-0" style={{ width: 32, height: 32, borderRadius: 'var(--r2)', background: 'var(--surface-sunk)', color: 'var(--text-2)' }}>
                          <Snowflake size={16} strokeWidth={1.75} aria-hidden />
                        </span>
                        <div className="i-row__main" style={{ flex: '1 1 180px' }}>
                          <span className="i-row__title">{who(f)}</span>
                          {f.type && <span className="i-row__meta">{words(f.type)}</span>}
                        </div>
                        <div className="i-row__end" style={{ flexDirection: 'column', alignItems: 'flex-end', gap: 2, marginLeft: 'auto' }}>
                          <span className="i-num i-strong">{money(f.amount)}</span>
                          <span className="i-small">{whenText(f.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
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
              <Card>
                <CardBody className="grid gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="i-skel" style={{ height: 56 }} />)}</CardBody>
              </Card>
            ) : rows.length === 0 ? (
              <Card><Empty icon={Inbox} title="No payout is waiting for a decision." body="New withdrawal requests appear here as they come in." /></Card>
            ) : shown.length === 0 ? (
              <Card><Empty title="None in this view." body="Choose All to see every waiting request." /></Card>
            ) : (
              <Card>
                <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
                  <div className="i-rows">
                    {shown.map((r) => {
                      const lvl = LEVELS[r.review.level];
                      const isOn = selected.has(r.id);
                      const busy = sending(r.status);
                      return (
                        <div
                          key={String(r.id)}
                          className="i-row"
                          data-selected={isOn || undefined}
                          style={{ ...ROW, background: isOn ? 'var(--accent-soft)' : undefined }}
                        >
                          {canDecide && (
                            <Button variant="ghost" size="sm" icon={isOn ? CheckSquare : Square} onClick={() => toggle(r.id)} disabled={busy}
                                    style={{ color: isOn ? 'var(--accent-ink)' : 'var(--text-3)' }}
                                    aria-label={isOn ? 'Leave out of the batch' : 'Add to the batch'} aria-pressed={isOn} />
                          )}
                          <button type="button" className="i-row__main text-left" style={{ flex: '1 1 200px' }} onClick={() => setDetail(r)}>
                            <span className="i-row__title flex flex-wrap items-center gap-2">
                              <span>{who(r)}</span>
                              <span className="i-num i-strong">{money(r.amount)}</span>
                              <Tag tone={lvl.tone}>{lvl.label}</Tag>
                              {r.tier && r.tier.approvals > 1 && <Tag tone="info">{`Needs ${r.tier.approvals} approvals`}</Tag>}
                              {busy && <Tag tone="neutral">Sending…</Tag>}
                            </span>
                            <span className="i-row__meta flex flex-wrap" style={{ gap: '2px 12px' }}>
                              <span>{howPaid(r)}</span>
                              <span>{whenText(r.createdAt)}</span>
                              {r.review.checks.filter((c) => c.weight > 0).slice(0, 2).map((c) => (
                                <span key={c.label} style={{ color: TONE_COLOR[c.tone] }}>{checkWords(c.label)}</span>
                              ))}
                            </span>
                          </button>
                          <div className="i-row__end" style={{ marginLeft: 'auto' }}>
                            {canDecide && (
                              <>
                                <Button size="sm" icon={CheckCircle2} disabled={busy || approve.isPending} onClick={() => askApprove(r)}>Approve</Button>
                                <Button size="sm" variant="danger" icon={XCircle} disabled={busy || refuse.isPending} onClick={() => { setReason(''); setRefuseTarget(r); }}>Refuse</Button>
                              </>
                            )}
                            <Button size="sm" variant="ghost" icon={ChevronRight} aria-label="Details" onClick={() => setDetail(r)} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardBody>
              </Card>
            )}
          </section>
        </>
      )}

      <ManualReviewQueue queue={parked} rights={rights} />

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
              {refuseTarget ? `${who(refuseTarget)} · ${held(refuseTarget.amount)}. The server refunds the amount to their balance and tells them your reason.` : ''}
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
          <p className="i-text" style={{ margin: 0 }}>{cediTierWords()}</p>
        )}
        {approveTarget?.tier && approveTarget.tier.approvals > 1 && (
          <p className="i-text" style={{ margin: 0 }}>{`The server asks for ${approveTarget.tier.approvals} recorded approvals first; without them it refuses.`}</p>
        )}
      </MoneyConfirmDialog>

      <Dialog open={batchOpen} onOpenChange={(/** @type {boolean} */ o) => { if (!o && !batch.isPending) setBatchOpen(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`Approve ${toSend.ids.length} payout${toSend.ids.length === 1 ? '' : 's'}?`}</DialogTitle>
            <DialogDescription>Each is sent on its own, one after another; the payout worker then pays them out. Any the server refuses stay in the queue.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-base" style={{ color: 'var(--text)' }} data-testid="batch-plan">
            {toSend.dropped.length > 0 && (
              <div role="status" className="i-banner i-banner--hold">
                <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                <div className="i-banner__body">
                  {`${toSend.dropped.length === 1 ? 'One selected payout is' : `${toSend.dropped.length} selected payouts are`} no longer waiting on the list (${toSend.dropped.map((id) => `#${id}`).join(', ')}), so ${toSend.dropped.length === 1 ? 'it is' : 'they are'} left out and not sent.`}
                </div>
              </div>
            )}
            <div style={{ background: 'var(--surface-sunk)', borderRadius: 'var(--r4)', padding: '4px 14px' }}>
              <ul className="i-rows" style={{ maxHeight: 240, overflowY: 'auto', margin: 0, padding: 0, listStyle: 'none' }}>
                {batchPlan.items.map((it) => (
                  <li key={String(it.id)} className="i-row" style={{ minHeight: 0, padding: '9px 0' }}>
                    <span className="truncate"><span className="i-code" style={{ color: 'var(--text-2)' }}>{`#${it.id}`}</span>{` · ${it.who}`}</span>
                    <span className="i-num shrink-0">{it.amount || 'Amount not readable'}</span>
                  </li>
                ))}
              </ul>
            </div>
            {batchPlan.totals.map((t) => (
              <p key={t.currency} className="flex justify-between gap-3" style={{ margin: 0, fontWeight: 600 }}>
                <span>{`Total in ${t.currency === 'GHS' ? 'cedis' : t.currency}`}</span><span className="i-num">{t.amount}</span>
              </p>
            ))}
            <p className="flex items-center gap-2" style={{ margin: 0, color: 'var(--stop)', fontWeight: 600 }}>
              <ShieldAlert size={16} strokeWidth={1.75} className="flex-none" aria-hidden /> {batchPlan.undo}
            </p>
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
  return (
    <>
      <SheetHeader>
        <SheetTitle>{who(row)}</SheetTitle>
        <SheetDescription>Withdrawal <span className="i-code" style={{ color: 'var(--text-2)' }}>{`#${row.id}`}</span>{` · ${lvl.label}`}</SheetDescription>
      </SheetHeader>
      <div className="p-4 i-stack i-stack--lg">
        <div style={WELL}>
          <p className="i-caption">Amount</p>
          <p className="i-num" style={{ margin: '6px 0 0', fontSize: 30, lineHeight: 1.1, fontWeight: 600, letterSpacing: '-0.025em', color: 'var(--text)' }}>{held(row.amount)}</p>
          {row.native && <p className="i-small" style={{ margin: '6px 0 0' }}>{usdcOn() ? 'Paid from the native GHS balance.' : 'Paid from their cedi balance.'}</p>}
        </div>

        <section className="grid gap-2">
          <h3 className="i-h3">Approvals the server asks for</h3>
          {row.tier ? (
            <p className="i-text" style={{ margin: 0 }}>
              {row.tier.approvals <= 1
                ? 'One admin with withdrawals.approve can approve this.'
                : `${row.tier.approvals} recorded approvals from eligible admins${row.tier.financeOrCompliance ? ', one of them Finance or Compliance,' : ''} are needed first (Admin roles, Approvals). Without them the server refuses.`}
            </p>
          ) : (
            <p className="i-text" style={{ margin: 0 }}>{cediTierWords()}</p>
          )}
        </section>

        <section className="grid gap-2">
          <h3 className="i-h3">Account</h3>
          {u ? (
            <dl className="i-kv" style={WELL}>
              <dt>Username</dt><dd>{u.username || '—'}</dd>
              <dt>Email</dt><dd>{u.email || '—'}</dd>
              <dt>Identity (KYC)</dt><dd><StatusTag code={u.kycStatus || 'UNVERIFIED'} /></dd>
              <dt>Account</dt><dd>{u.banStatus ? <StatusTag code={u.banStatus} /> : '—'}</dd>
              <dt>Strikes</dt><dd className="i-num">{u.strikeCount == null ? '—' : u.strikeCount}</dd>
              <dt>Completed trades</dt><dd className="i-num">{u.tradesCompleted == null ? '—' : u.tradesCompleted}</dd>
            </dl>
          ) : <Failed inline title="No account details came with this request." />}
        </section>

        <section className="grid gap-2">
          <h3 className="i-h3">Checks</h3>
          {row.review.checks.length === 0 ? (
            <p className="i-text flex items-center gap-2" style={{ margin: 0 }}>
              <ShieldCheck size={16} strokeWidth={1.75} className="flex-none" style={{ color: 'var(--go)' }} aria-hidden /> Nothing in the record calls for care.
            </p>
          ) : (
            <ul className="i-rows" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {row.review.checks.map((/** @type {any} */ c) => {
                const tone = /** @type {'stop'|'hold'|'cool'} */ (c.tone);
                const Icon = TONE_ICON[tone];
                return (
                  <li key={c.label} className="i-row" style={{ minHeight: 0, padding: '9px 0', justifyContent: 'flex-start', gap: 10 }}>
                    <Icon size={16} strokeWidth={1.75} className="flex-none" style={{ color: TONE_COLOR[tone] }} aria-hidden />
                    <span className="i-text" style={{ color: 'var(--text)' }}>{checkWords(c.label)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="grid gap-2">
          <h3 className="i-h3">Payment</h3>
          <dl className="i-kv" style={WELL}>
            <dt>Method</dt><dd>{words(row.method) || '—'}</dd>
            {row.network && <><dt>Network</dt><dd>{words(row.network)}</dd></>}
            <dt>Destination</dt><dd>{row.destination ? <span className="i-code" style={{ color: 'var(--text-2)' }}>{row.destination}</span> : '—'}</dd>
            <dt>Requested</dt><dd>{whenText(row.createdAt)}</dd>
          </dl>
        </section>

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
