/**
 * War Room (/war-room): trades in dispute, waiting for a ruling, and every
 * trade not yet finished. Answers are read in src/lib/readers/ops.js.
 *
 *   GET  /api/admin/disputes?page=1&limit=100          disputes.view
 *   GET  /api/admin/trades/live?page=1&limit=100       trades.view
 *   POST /api/admin/disputes/:tradeId/resolve          disputes.resolve
 *        { ruling: BUYER_WINS|VENDOR_WINS|SPLIT, reason (≥10), buyerPercent, override? }
 *        422 EXTREME_RULING_REQUIRES_OVERRIDE for a split outside 5–95%
 *   POST /api/admin/disputes/force-release             disputes.resolve   { tradeId, adminNotes }
 *   POST /api/admin/disputes/force-cancel              disputes.resolve   { tradeId, adminNotes }
 *   POST /api/admin/chat/inject                        messages.inject    { tradeId, message }
 *
 * A trade has no "disputed at" time on the server: ages here run from when
 * the trade began, and say so.
 *
 * Every ruling and forced action moves money and cannot be undone: each is
 * confirmed first with who gets what (lib/moneyConfirm) and goes out once.
 * A ruling's confirmation states the exact USDC each party gets, from the
 * frozenAmountUsdc each dispute row carries. Decisions on a trade and
 * messages to its parties are held back apart: a message on its way never
 * swallows a ruling, and a press that is held back says why.
 *
 * Trades in dispute are held in crypto. While USDC is out of the portal
 * (lib/cryptoScope) this page is off the menu unless a dispute is open
 * (lib/nav), and it shows only what each trade was worth in cash; an open
 * card and its confirmations still state the exact amount and currency they
 * would move.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Swords, Clock, Coins, Activity, RefreshCw, ChevronDown, ChevronUp, MessageSquare, Scale,
  ShieldAlert, CheckCircle2, XCircle, AlertTriangle, Paperclip, Send,
} from '@/components/icons';
import { PageHead, StatCard, Empty, refusedBy } from '@/components/kit';
import {
  Button, Card, CardBody, Tag, Segmented, Input, Textarea,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { financialApi } from '@/lib/financialApi';
import { useAuth } from '@/lib/AuthContext';
import { useDisputeQueue, useLiveTrades } from '@/lib/readers/ops.hooks';
import {
  money, moneyHeld, count, moneyList, sumByCurrency, hoursSince, age, adminMay, disputePatterns,
  checkTradeRuling, isExtremeSplit,
} from '@/lib/readers/ops';
import { ReadFailed, Ago, Notice, Who, RulingChoice, sayEnum } from '@/components/ops/OpsBits';
import { MoneyConfirmDialog } from '@/components/MoneyConfirmDialog';
import { useGate, sendOnce } from '@/lib/inFlight';
import { forceTradePlan, readFrozenUsdc, tradeRulingPlan, usdcUnits } from '@/lib/moneyConfirm';
import { whyNot } from '@/lib/rights';
import { safeUrl } from '@/lib/safeUrl';
import { usdcOn } from '@/lib/cryptoScope';
import { momentText } from '@/lib/dates';

const RULINGS = [
  { value: 'BUYER_WINS', label: 'Buyer wins', desc: 'The escrow goes to the buyer.' },
  { value: 'VENDOR_WINS', label: 'Vendor wins', desc: 'The escrow goes to the vendor.' },
  { value: 'SPLIT', label: 'Split', desc: 'Share it by percent.' },
];

const TRADE_STATUS = {
  PENDING: ['neutral', 'Waiting for vendor'],
  PENDING_PAYMENT: ['warn', 'Awaiting payment'],
  PAID: ['info', 'Paid'],
  DISPUTED: ['bad', 'In dispute'],
  AUTO_CANCELLED: ['neutral', 'Auto-cancelled'],
};

// Who wrote a message: the buyer on the left, the vendor on the right, an
// admin and the system in the middle. The words above each message name them.
const ROLE = {
  buyer: { label: 'Buyer', bg: 'var(--surface)', line: '1px solid var(--line)', align: 'flex-start' },
  vendor: { label: 'Vendor', bg: 'var(--surface)', line: '1px solid var(--line)', align: 'flex-end' },
  admin: { label: 'Admin', bg: 'var(--surface)', line: '1px solid var(--line-firm)', align: 'center' },
  system: { label: 'System', bg: 'transparent', line: '1px dashed var(--line-firm)', align: 'center' },
  other: { label: 'Someone else', bg: 'var(--surface)', line: '1px solid var(--line)', align: 'flex-start' },
};

/** Ticks every 30 s so ages stay true while the page is open. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function AgeTag({ iso, now }) {
  const h = hoursSince(iso, now);
  if (h === null) return <Tag tone="neutral">Start time not sent</Tag>;
  return <Tag tone={h >= 4 ? 'bad' : h >= 1 ? 'warn' : 'neutral'}>Trade began {age(iso, now)} ago</Tag>;
}

/** Why a request was refused or failed, for a toast. */
const said = (err, fallback) => (err?.statusCode === 403 ? `Refused: ${err.message}` : err?.message || fallback);

// ── A forced action: who gets what, and a reason, before it is sent ──────────
function ForceDialog({ open, kind, trade, busy, onCancel, onConfirm }) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (!open) setReason(''); }, [open]);
  const release = kind === 'release';
  const plan = forceTradePlan({ kind, trade });
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{plan.title}</DialogTitle>
          <DialogDescription>
            {release ? 'Completes the trade over the dispute.' : 'Cancels the trade over the dispute.'} Read who gets what before you confirm.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-base" style={{ color: 'var(--text)', marginBottom: 16 }} data-testid="force-confirm">
          {plan.lines.map((line) => <p key={line} style={{ margin: 0 }}>{line}</p>)}
          <p className="flex items-center gap-2" style={{ margin: 0, color: 'var(--stop)', fontWeight: 600 }}>
            <ShieldAlert size={16} strokeWidth={1.75} className="flex-none" /> {plan.undo}
          </p>
        </div>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={3}
          placeholder="Why (kept in the trade chat and the audit log)" aria-label="Reason" />
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onCancel}>Keep the trade as it is</Button>
          <Button variant={release ? 'primary' : 'danger'} loading={busy} disabled={!plan.ok || !reason.trim()} onClick={() => onConfirm(reason.trim())}>
            {release ? (usdcOn() ? 'Release the crypto' : 'Release the escrow') : 'Cancel the trade'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What the rule tab says of the amount a ruling settles. @param {{ frozen: ReturnType<typeof readFrozenUsdc> }} props */
function FrozenNotice({ frozen }) {
  if (frozen.kind === 'known') {
    return <Notice tone="cool" icon={Scale}>{`Frozen for this dispute: ${usdcUnits(frozen.units)} USDC. A ruling settles exactly this, and nothing else the parties hold.`}</Notice>;
  }
  if (frozen.kind === 'nothing') {
    return <Notice tone="stop" icon={AlertTriangle}>Nothing is frozen for this dispute. The server refuses a ruling on it, so none is offered here.</Notice>;
  }
  return (
    <Notice tone="cool" icon={AlertTriangle}>
      {frozen.kind === 'none' ? 'The frozen amount is not known: the server sent none for this trade, and may refuse a ruling on it.'
        : frozen.kind === 'unreadable' ? 'The frozen amount is not known: what the server sent for it is not an amount.'
          : 'The frozen amount is not known: this server does not send it.'} The confirmation names each party&apos;s share.
    </Notice>
  );
}

// ── One dispute ──────────────────────────────────────────────────────────────
/**
 * @param {{ trade: any, all: any[], now: number, mayResolve: boolean, mayInject: boolean, resolveOff: string | null, startOpen?: boolean }} props
 *   startOpen: the card is drawn open (the page draws each closed)
 */
export function DisputeCard({ trade, all, now, mayResolve, mayInject, resolveOff, startOpen = false }) {
  const qc = useQueryClient();
  // Two guards: one for the decisions that move this trade's money (a ruling,
  // a forced release or cancel: only one of them may be on its way), one for
  // messages. A message being sent never holds back a ruling.
  const decisionGate = useGate();
  const messageGate = useGate();
  const [open, setOpen] = useState(startOpen);
  const [tab, setTab] = useState(mayResolve ? 'rule' : mayInject ? 'message' : 'none');
  const [ruling, setRuling] = useState('');
  const [buyerPct, setBuyerPct] = useState(50);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [extreme, setExtreme] = useState(false);
  const [force, setForce] = useState(/** @type {null | 'release' | 'cancel'} */ (null));

  const patterns = useMemo(() => disputePatterns(all, trade), [all, trade]);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'disputes'] });
    qc.invalidateQueries({ queryKey: ['admin', 'live-trades'] });
    qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
  };
  const onActionError = (err, fallback) => {
    if (err?.statusCode === 409 || err?.statusCode === 400) {
      toast.error(`${err.message} The queue was refreshed.`);
      refresh();
      return;
    }
    if (typeof err?.statusCode !== 'number' || err.statusCode >= 500) {
      // No answer, or a server failure: it may have gone through.
      toast.warning(`No answer came back (${err?.message || 'the request failed'}). It may or may not have been done: the queue was refreshed, read where the trade stands before trying again.`, { duration: 15_000 });
      refresh();
      return;
    }
    toast.error(said(err, fallback));
  };

  const resolve = useMutation({
    mutationFn: /** @param {{ override?: boolean }} v */ ({ override }) => financialApi.disputes.resolve(
      String(trade.id), ruling, reason.trim(), ruling === 'SPLIT' ? buyerPct : undefined, override,
    ),
    onSuccess: () => { setExtreme(false); toast.success(`Trade #${trade.id} ruled.`); refresh(); },
    onError: (err) => {
      setExtreme(false);
      onActionError(err, 'The ruling was not made.');
    },
  });
  const release = useMutation({
    mutationFn: /** @param {string} why */ (why) => financialApi.disputes.forceRelease(String(trade.id), why),
    onSuccess: () => { setForce(null); toast.success(`Trade #${trade.id} force-released.`); refresh(); },
    onError: (err) => { setForce(null); onActionError(err, 'The release did not happen.'); },
  });
  const cancel = useMutation({
    mutationFn: /** @param {string} why */ (why) => financialApi.disputes.forceCancel(String(trade.id), why),
    onSuccess: () => { setForce(null); toast.success(`Trade #${trade.id} cancelled; the escrow went back.`); refresh(); },
    onError: (err) => { setForce(null); onActionError(err, 'The cancellation did not happen.'); },
  });
  const inject = useMutation({
    mutationFn: /** @param {string} text */ (text) => financialApi.disputes.injectMessage(trade.id, text),
    onSuccess: () => { setNote(''); toast.success('Message sent to both parties.'); refresh(); },
    onError: (err) => toast.error(said(err, 'The message was not sent.')),
  });

  const problem = checkTradeRuling({ ruling, reason, buyerPercent: buyerPct });
  const plan = tradeRulingPlan({ ruling, buyerPct, trade });
  const frozen = readFrozenUsdc(trade.frozenAmountUsdc);
  // Every ruling is confirmed first (`extreme` holds the confirmation open).
  const issue = () => {
    if (problem || !plan.ok) return;
    setExtreme(true);
  };
  /**
   * Send a decision on this trade once. A press while another decision on it
   * is on its way sends nothing, and says so.
   * @param {{ mutateAsync: (v: any) => Promise<unknown> }} mutation @param {unknown} variables @param {string} what
   */
  const decide = (mutation, variables, what) => {
    if (sendOnce(decisionGate, mutation, variables) === undefined) {
      toast.info(`${what} was not sent: a decision on trade #${trade.id} is already on its way. Wait for its answer.`);
    }
  };
  // An extreme split was confirmed above, so it goes with the server's override.
  const sendRuling = () => decide(resolve, { override: ruling === 'SPLIT' && isExtremeSplit(buyerPct) ? true : undefined }, 'The ruling');
  const sendMessage = () => {
    if (sendOnce(messageGate, inject, note.trim()) === undefined) {
      toast.info('The message was not sent again: the one before it is still on its way.');
    }
  };

  const tabs = [
    ...(mayResolve ? [{ value: 'rule', label: 'Rule' }] : []),
    ...(mayInject ? [{ value: 'message', label: 'Message the parties' }] : []),
    ...(mayResolve ? [{ value: 'force', label: 'Override' }] : []),
  ];
  const current = tabs.some((t) => t.value === tab) ? tab : tabs[0]?.value;

  return (
    <Card data-testid={`dispute-${trade.id}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="w-full text-left flex items-start gap-3" style={{ padding: '14px 16px', cursor: 'pointer' }}>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="i-code" style={{ color: 'var(--text-2)' }}>#{trade.id}</span>
            <span className="i-num" style={{ font: '600 15px/1.3 var(--font)', color: 'var(--text)' }}>{money(trade.amountFiat, trade.currency)}</span>
            {usdcOn() && <span className="i-num i-small">{money(trade.amountCrypto, trade.crypto)}</span>}
            {trade.paymentMethod && <Tag tone="neutral">{trade.paymentMethod}</Tag>}
            <AgeTag iso={trade.createdAt} now={now} />
          </div>
          <div className="i-small flex gap-4 flex-wrap" style={{ marginTop: 6 }}>
            <span>Buyer <span style={{ color: 'var(--text-2)' }}><Who party={trade.buyer} /></span></span>
            <span>Vendor <span style={{ color: 'var(--text-2)' }}><Who party={trade.vendor} /></span></span>
            {trade.type && <span>{trade.type === 'SELL' ? 'Sell ad' : trade.type === 'BUY' ? 'Buy ad' : trade.type}</span>}
          </div>
        </div>
        {open
          ? <ChevronUp size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none' }} aria-hidden />
          : <ChevronDown size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none' }} aria-hidden />}
      </button>

      {open && (
        <div style={{ borderTop: '1px solid var(--line)', padding: 16 }} className="grid gap-5 lg:grid-cols-2">
          <div className="grid gap-3 content-start">
            {!usdcOn() && (
              <Notice tone="cool" icon={Scale} testId={`held-${trade.id}`}>
                {trade.amountCrypto === null ? 'How much this trade holds in escrow was not sent.' : `Held in escrow: ${moneyHeld(trade.amountCrypto, trade.crypto)}. This trade is not in cedis.`}
              </Notice>
            )}
            {patterns.map((p) => <Notice key={p.label} tone={p.level} icon={AlertTriangle}>{p.label}</Notice>)}
            <div>
              <div className="i-caption flex items-center gap-2" style={{ marginBottom: 8 }}>
                <MessageSquare size={16} strokeWidth={1.75} aria-hidden /> Trade chat
                {trade.proofUrl && (safeUrl(trade.proofUrl) ? (
                  <a href={/** @type {string} */ (safeUrl(trade.proofUrl))} target="_blank" rel="noopener noreferrer" className="i-link" style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <Paperclip size={14} strokeWidth={1.75} aria-hidden /> Payment proof
                  </a>
                ) : (
                  <span style={{ marginLeft: 'auto', color: 'var(--stop)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <Paperclip size={14} strokeWidth={1.75} aria-hidden /> Payment proof not opened: its link is not a web address
                  </span>
                ))}
              </div>
              <div className="i-well grid gap-2" style={{ maxHeight: 300, overflowY: 'auto', padding: 12 }}>
                {trade.messages.length === 0
                  ? <p className="i-muted" style={{ margin: 0 }}>No message was written in this trade.</p>
                  : trade.messages.map((m) => {
                    const r = ROLE[m.who] || ROLE.other;
                    return (
                      <div key={m.id} style={{ display: 'flex', justifyContent: r.align }}>
                        <div style={{ maxWidth: '85%', padding: '8px 12px', borderRadius: 'var(--r4)', background: r.bg, border: r.line }}>
                          <div className="i-caption">{r.label}{m.at ? ` · ${momentText(m.at)}` : ''}</div>
                          <div style={{ marginTop: 2, font: '400 14px/1.5 var(--font)', color: 'var(--text)', overflowWrap: 'anywhere' }}>
                            {m.text}
                            {m.mediaUrl && (safeUrl(m.mediaUrl)
                              ? <> <a href={/** @type {string} */ (safeUrl(m.mediaUrl))} target="_blank" rel="noopener noreferrer" className="i-link">Open file</a></>
                              : <> <span style={{ color: 'var(--stop)' }}>(file link refused: not a web address)</span></>)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>

          <div className="grid gap-3 content-start">
            {tabs.length === 0 ? (
              <Notice tone="cool" icon={ShieldAlert}>{resolveOff ? `${resolveOff} ` : ''}Your role can see this dispute but cannot rule on it (disputes.resolve) or message its parties (messages.inject).</Notice>
            ) : (
              <div><Segmented options={tabs} value={current} onChange={setTab} ariaLabel="What to do" /></div>
            )}

            {mayResolve && current === 'rule' && (
              <div className="grid gap-3">
                <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Ruling">
                  {RULINGS.map((r) => (
                    <RulingChoice key={r.value} on={ruling === r.value} label={r.label} desc={r.desc} onPick={() => setRuling(r.value)} />
                  ))}
                </div>
                {ruling === 'SPLIT' && (
                  <div className="i-field">
                    <label htmlFor={`split-${trade.id}`} className="i-label">
                      Buyer {buyerPct}% · vendor {100 - buyerPct}%
                    </label>
                    <input id={`split-${trade.id}`} type="range" min={0} max={100} step={1} value={buyerPct}
                      onChange={(e) => setBuyerPct(parseInt(e.target.value, 10))} className="w-full" style={{ accentColor: 'var(--accent-ink)' }} />
                    {isExtremeSplit(buyerPct) && <Notice tone="hold" icon={AlertTriangle}>Outside 5–95%: an extreme split. Read the confirmation with care.</Notice>}
                  </div>
                )}
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} aria-label="Reason for the ruling"
                  placeholder="Reason for the ruling (at least 10 characters; the parties are told)" />
                <FrozenNotice frozen={frozen} />
                {ruling && problem && reason.length > 0 && <p style={{ margin: 0, font: '500 13px/1.45 var(--font)', color: 'var(--stop)' }}>{problem}</p>}
                <Button variant="primary" icon={Scale} loading={resolve.isPending} disabled={!!problem || frozen.kind === 'nothing'} onClick={issue}>Issue ruling</Button>
              </div>
            )}

            {mayInject && current === 'message' && (
              <div className="grid gap-2">
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Message to both parties, as Admin" aria-label="Message" />
                <Button icon={Send} loading={inject.isPending} disabled={!note.trim()} onClick={sendMessage}>Send to the trade chat</Button>
              </div>
            )}

            {mayResolve && current === 'force' && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Button icon={CheckCircle2} loading={release.isPending} onClick={() => setForce('release')}>Force release</Button>
                <Button variant="danger" icon={XCircle} loading={cancel.isPending} onClick={() => setForce('cancel')}>Force cancel</Button>
              </div>
            )}
          </div>
        </div>
      )}

      <MoneyConfirmDialog
        open={extreme}
        plan={plan}
        tone="danger"
        confirmLabel={ruling === 'SPLIT' ? 'Confirm the split' : 'Confirm the ruling'}
        pending={resolve.isPending}
        onClose={() => setExtreme(false)}
        onConfirm={sendRuling}
      >
        {ruling === 'SPLIT' && isExtremeSplit(buyerPct) && (
          <p style={{ margin: 0, color: 'var(--text-2)' }}>This split is outside 5–95%: it is sent as an override the server records.</p>
        )}
        <p style={{ margin: 0, color: 'var(--text-2)' }}>{`Reason the parties are told: ${reason.trim()}`}</p>
      </MoneyConfirmDialog>

      <ForceDialog open={!!force} kind={force} trade={trade} busy={release.isPending || cancel.isPending}
        onCancel={() => setForce(null)}
        onConfirm={(why) => (force === 'release' ? decide(release, why, 'The release') : decide(cancel, why, 'The cancellation'))} />
    </Card>
  );
}

export default function WarRoom() {
  const { user } = useAuth();
  const now = useNow();
  const disputes = useDisputeQueue();
  const live = useLiveTrades();
  const mayResolve = adminMay(user, 'disputes.resolve');
  const mayInject = adminMay(user, 'messages.inject');
  const resolveOff = whyNot(user, 'disputes.resolve');

  const items = disputes.value?.items || [];
  const total = disputes.value ? (disputes.value.total ?? items.length) : null;
  const older = disputes.value ? items.filter((t) => (hoursSince(t.createdAt, now) ?? 0) >= 4).length : null;
  const held = disputes.value ? moneyList(sumByCurrency(items, (t) => ({ amount: t.amountCrypto, currency: t.crypto }))) : null;
  const liveItems = live.value?.items || [];
  const autoCancelled = liveItems.filter((t) => t.status === 'AUTO_CANCELLED').length;

  return (
    <div>
      <PageHead
        title="War room"
        lede="Trades in dispute, waiting for a ruling, and every trade that has not finished."
        actions={<Button icon={RefreshCw} onClick={() => { disputes.refetch(); live.refetch(); }}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard testId="war-disputes" label="In dispute" icon={Swords} loading={disputes.loading} refused={refusedBy(disputes.error)} failed={disputes.failed}
          value={count(total)} tone="neutral"
          hint={disputes.value && total !== null && total > items.length ? `Showing the newest ${items.length}` : 'Trades waiting for a ruling'} />
        <StatCard testId="war-older" label="Began over 4 h ago" icon={Clock} loading={disputes.loading} refused={refusedBy(disputes.error)} failed={disputes.failed}
          value={count(older)} tone={older ? 'hold' : 'neutral'} hint="Counted from when the trade began" />
        {usdcOn() && <StatCard testId="war-held" label="Crypto in these disputes" icon={Coins} loading={disputes.loading} refused={refusedBy(disputes.error)} failed={disputes.failed}
          value={held} hint={total !== null && total > items.length ? 'In the disputes shown' : 'Per currency, never added together'} />}
        <StatCard testId="war-live" label="Trades not finished" icon={Activity} loading={live.loading} refused={refusedBy(live.error)} failed={live.failed}
          value={live.value ? count(live.value.total ?? liveItems.length) : null}
          hint={autoCancelled ? `${autoCancelled} of those shown were auto-cancelled` : 'Neither completed nor cancelled'} />
      </div>

      {older > 0 && (
        <div style={{ marginTop: 16 }}>
          <Notice tone="stop" icon={AlertTriangle} testId="war-escalation">
            {older === 1 ? 'One disputed trade began' : `${older} disputed trades began`} more than 4 hours ago. They need a ruling.
          </Notice>
        </div>
      )}

      <section className="i-section" style={{ marginTop: 32 }} data-testid="war-dispute-list">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Disputes</h2>
            <p className="i-section__lede">Newest first. Open one to read its chat and rule on it.</p>
          </div>
        </div>
        {disputes.loading ? <div className="grid gap-3">{[0, 1].map((i) => <div key={i} className="i-skel" style={{ height: 80, borderRadius: 'var(--r5)' }} />)}</div>
          : disputes.failed || !disputes.value ? <Card><ReadFailed error={disputes.error} what="the dispute queue" onRetry={() => disputes.refetch()} testId="war-disputes-failed" /></Card>
            : items.length === 0 ? <Card><Empty icon={CheckCircle2} title="No trade is in dispute" body="When a buyer or vendor disputes a trade, it lands here for a ruling." /></Card>
              : (
                <div className="grid gap-3">
                  {items.map((t) => <DisputeCard key={t.id} trade={t} all={items} now={now} mayResolve={mayResolve} mayInject={mayInject} resolveOff={resolveOff} />)}
                  {total !== null && total > items.length && (
                    <Notice tone="cool">Showing the newest {items.length} of {count(total)} disputes. Older ones appear as these are ruled.</Notice>
                  )}
                </div>
              )}
      </section>

      <section className="i-section" data-testid="war-live-trades">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Trades not finished</h2>
            <p className="i-section__lede">Every trade the server has not completed or cancelled, newest first.</p>
          </div>
        </div>
        <Card>
          {live.loading ? <CardBody><div className="i-skel" style={{ height: 160 }} /></CardBody>
            : live.failed || !live.value ? <ReadFailed error={live.error} what="the live trades" onRetry={() => live.refetch()} testId="war-live-failed" />
              : liveItems.length === 0 ? <Empty icon={Activity} title="No trade is in progress" body="Trades appear here from the moment they are opened until they complete or are cancelled." />
                : (
                  <>
                    <div className="i-table-wrap">
                      <table className="i-table">
                        <thead>
                          <tr><th>Trade</th><th>Status</th><th data-numeric>{usdcOn() ? 'Fiat' : 'Amount'}</th>{usdcOn() && <th data-numeric>Crypto</th>}<th>Buyer</th><th>Vendor</th><th data-numeric>Began</th></tr>
                        </thead>
                        <tbody>
                          {liveItems.map((t) => {
                            const [tone, label] = TRADE_STATUS[t.status] || ['neutral', t.status ? sayEnum(t.status) : 'Unknown'];
                            return (
                              <tr key={t.id}>
                                <td><span className="i-code">#{t.id}</span></td>
                                <td><Tag tone={tone}>{label}</Tag></td>
                                <td data-numeric className="i-num">{money(t.amountFiat, t.currency)}</td>
                                {usdcOn() && <td data-numeric className="i-num">{money(t.amountCrypto, t.crypto)}</td>}
                                <td><Who party={t.buyer} /></td>
                                <td><Who party={t.vendor} /></td>
                                <td style={{ textAlign: 'right', color: 'var(--text-3)' }}><Ago iso={t.createdAt} /></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {live.value.total !== null && live.value.total > liveItems.length && (
                      <p className="i-small" style={{ margin: 0, padding: '12px 20px', borderTop: '1px solid var(--line)' }}>
                        Showing the newest {liveItems.length} of {count(live.value.total)}.
                      </p>
                    )}
                  </>
                )}
        </Card>
      </section>
    </div>
  );
}
