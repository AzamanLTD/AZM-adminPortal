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
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Swords, Clock, Coins, Activity, RefreshCw, ChevronDown, ChevronUp, MessageSquare, Scale,
  ShieldAlert, CheckCircle2, XCircle, AlertTriangle, Paperclip, Send,
} from 'lucide-react';
import { PageHead, StatCard, Empty, refusedBy } from '@/components/kit';
import {
  Button, Card, CardBody, Tag, Segmented, Input, Textarea,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { financialApi } from '@/lib/financialApi';
import { useAuth } from '@/lib/AuthContext';
import { useDisputeQueue, useLiveTrades } from '@/lib/readers/ops.hooks';
import {
  money, count, moneyList, sumByCurrency, hoursSince, age, adminMay, disputePatterns,
  checkTradeRuling, isExtremeSplit,
} from '@/lib/readers/ops';
import { ReadFailed, Ago, Notice, Who } from '@/components/ops/OpsBits';
import { MoneyConfirmDialog } from '@/components/MoneyConfirmDialog';
import { useGate, sendOnce } from '@/lib/inFlight';
import { tradeRulingPlan } from '@/lib/moneyConfirm';
import { whyNot } from '@/lib/rights';
import { safeUrl } from '@/lib/safeUrl';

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

const ROLE = {
  buyer: { label: 'Buyer', bg: 'var(--surface-sunk)', align: 'flex-start' },
  vendor: { label: 'Vendor', bg: 'var(--accent-soft)', align: 'flex-end' },
  admin: { label: 'Admin', bg: 'var(--hold-bg)', align: 'center' },
  system: { label: 'System', bg: 'transparent', align: 'center' },
  other: { label: 'Someone else', bg: 'var(--surface-sunk)', align: 'flex-start' },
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

// ── A reason, asked for before a forced action ───────────────────────────────
function ForceDialog({ open, kind, trade, busy, onCancel, onConfirm }) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (!open) setReason(''); }, [open]);
  const release = kind === 'release';
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{release ? `Force release trade #${trade?.id}` : `Force cancel trade #${trade?.id}`}</DialogTitle>
          <DialogDescription>
            {release
              ? 'Completes the trade and releases the crypto to the party receiving it. This moves money and cannot be undone here.'
              : 'Cancels the trade and returns the escrowed crypto to whoever locked it. This moves money and cannot be undone here.'}
          </DialogDescription>
        </DialogHeader>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={3}
          placeholder="Why (kept in the trade chat and the audit log)" aria-label="Reason" />
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onCancel}>Keep the trade as it is</Button>
          <Button variant={release ? 'primary' : 'danger'} loading={busy} disabled={!reason.trim()} onClick={() => onConfirm(reason.trim())}>
            {release ? 'Release the crypto' : 'Cancel the trade'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── One dispute ──────────────────────────────────────────────────────────────
function DisputeCard({ trade, all, now, mayResolve, mayInject, resolveOff }) {
  const qc = useQueryClient();
  const gate = useGate();
  const [open, setOpen] = useState(false);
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
  // Every ruling is confirmed first (`extreme` holds the confirmation open).
  const issue = () => {
    if (problem || !plan.ok) return;
    setExtreme(true);
  };
  // An extreme split was confirmed above, so it goes with the server's override.
  const sendRuling = () => sendOnce(gate, resolve, { override: ruling === 'SPLIT' && isExtremeSplit(buyerPct) ? true : undefined });

  const tabs = [
    ...(mayResolve ? [{ value: 'rule', label: 'Rule' }] : []),
    ...(mayInject ? [{ value: 'message', label: 'Message the parties' }] : []),
    ...(mayResolve ? [{ value: 'force', label: 'Override' }] : []),
  ];
  const current = tabs.some((t) => t.value === tab) ? tab : tabs[0]?.value;

  return (
    <Card data-testid={`dispute-${trade.id}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="w-full text-left flex items-start gap-3" style={{ padding: 14, background: 'transparent', border: 0, cursor: 'pointer' }}>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="f-num" style={{ color: 'var(--text-2)', fontSize: 12.5 }}>#{trade.id}</span>
            <span style={{ font: '640 15px/1.2 var(--mono)', color: 'var(--text)' }}>{money(trade.amountFiat, trade.currency)}</span>
            <span style={{ font: '500 12.5px/1.2 var(--mono)', color: 'var(--text-3)' }}>{money(trade.amountCrypto, trade.crypto)}</span>
            {trade.paymentMethod && <Tag tone="neutral" dot={false}>{trade.paymentMethod}</Tag>}
            <AgeTag iso={trade.createdAt} now={now} />
          </div>
          <div className="flex gap-4 flex-wrap" style={{ marginTop: 6, font: '400 12.5px/1.4 var(--font)', color: 'var(--text-3)' }}>
            <span>Buyer <span style={{ color: 'var(--text-2)' }}><Who party={trade.buyer} /></span></span>
            <span>Vendor <span style={{ color: 'var(--text-2)' }}><Who party={trade.vendor} /></span></span>
            {trade.type && <span>{trade.type === 'SELL' ? 'Sell ad' : trade.type === 'BUY' ? 'Buy ad' : trade.type}</span>}
          </div>
        </div>
        {open ? <ChevronUp size={16} style={{ color: 'var(--text-3)' }} /> : <ChevronDown size={16} style={{ color: 'var(--text-3)' }} />}
      </button>

      {open && (
        <div style={{ borderTop: '1px solid var(--line)', padding: 14 }} className="grid gap-4 lg:grid-cols-2">
          <div className="grid gap-3 content-start">
            {patterns.map((p) => <Notice key={p.label} tone={p.level} icon={AlertTriangle}>{p.label}</Notice>)}
            <div>
              <div className="flex items-center gap-2" style={{ font: '620 12px/1 var(--font)', color: 'var(--text-2)', marginBottom: 8 }}>
                <MessageSquare size={13} /> Trade chat
                {trade.proofUrl && (safeUrl(trade.proofUrl) ? (
                  <a href={/** @type {string} */ (safeUrl(trade.proofUrl))} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 'auto', color: 'var(--accent-ink)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <Paperclip size={12} /> Payment proof
                  </a>
                ) : (
                  <span style={{ marginLeft: 'auto', color: 'var(--stop)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <Paperclip size={12} /> Payment proof not opened: its link is not a web address
                  </span>
                ))}
              </div>
              <div className="grid gap-2" style={{ maxHeight: 280, overflowY: 'auto', padding: 10, borderRadius: 'var(--r3)', background: 'var(--surface-sunk)' }}>
                {trade.messages.length === 0
                  ? <p style={{ margin: 0, font: '400 12.5px/1.5 var(--font)', color: 'var(--text-3)' }}>No message was written in this trade.</p>
                  : trade.messages.map((m) => {
                    const r = ROLE[m.who] || ROLE.other;
                    return (
                      <div key={m.id} style={{ display: 'flex', justifyContent: r.align }}>
                        <div style={{ maxWidth: '85%', padding: '6px 10px', borderRadius: 10, background: r.bg === 'transparent' ? 'transparent' : r.bg, border: m.who === 'system' ? '1px dashed var(--line-firm)' : 'none' }}>
                          <div style={{ font: '620 11px/1.3 var(--font)', color: 'var(--text-3)' }}>{r.label}{m.at ? ` · ${new Date(m.at).toLocaleString()}` : ''}</div>
                          <div style={{ font: '400 12.5px/1.45 var(--font)', color: 'var(--text)', overflowWrap: 'anywhere' }}>
                            {m.text}
                            {m.mediaUrl && (safeUrl(m.mediaUrl)
                              ? <> <a href={/** @type {string} */ (safeUrl(m.mediaUrl))} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-ink)' }}>Open file</a></>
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
              <Segmented options={tabs} value={current} onChange={setTab} ariaLabel="What to do" />
            )}

            {mayResolve && current === 'rule' && (
              <div className="grid gap-3">
                <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Ruling">
                  {RULINGS.map((r) => (
                    <button key={r.value} type="button" role="radio" aria-checked={ruling === r.value} onClick={() => setRuling(r.value)}
                      style={{
                        textAlign: 'left', padding: 10, borderRadius: 'var(--r3)', cursor: 'pointer',
                        border: `1px solid ${ruling === r.value ? 'var(--accent)' : 'var(--line)'}`,
                        background: ruling === r.value ? 'var(--accent-soft)' : 'var(--surface)', color: 'var(--text)',
                      }}>
                      <div style={{ font: '620 12.5px/1.3 var(--font)' }}>{r.label}</div>
                      <div style={{ font: '400 11.5px/1.4 var(--font)', color: 'var(--text-3)', marginTop: 2 }}>{r.desc}</div>
                    </button>
                  ))}
                </div>
                {ruling === 'SPLIT' && (
                  <div>
                    <label htmlFor={`split-${trade.id}`} style={{ font: '500 12px/1.4 var(--font)', color: 'var(--text-2)' }}>
                      Buyer {buyerPct}% · vendor {100 - buyerPct}%
                    </label>
                    <input id={`split-${trade.id}`} type="range" min={0} max={100} step={1} value={buyerPct}
                      onChange={(e) => setBuyerPct(parseInt(e.target.value, 10))} className="w-full" style={{ accentColor: 'var(--accent)' }} />
                    {isExtremeSplit(buyerPct) && <Notice tone="hold" icon={AlertTriangle}>Outside 5–95%: an extreme split. Read the confirmation with care.</Notice>}
                  </div>
                )}
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} aria-label="Reason for the ruling"
                  placeholder="Reason for the ruling (at least 10 characters; the parties are told)" />
                <Notice tone="cool" icon={Scale}>
                  The server settles from the dispute balance it holds for whoever escrowed. If that party has another dispute open, rule with care.
                </Notice>
                {ruling && problem && reason.length > 0 && <p style={{ margin: 0, font: '500 12px/1.4 var(--font)', color: 'var(--stop)' }}>{problem}</p>}
                <Button variant="primary" icon={Scale} loading={resolve.isPending} disabled={!!problem} onClick={issue}>Issue ruling</Button>
              </div>
            )}

            {mayInject && current === 'message' && (
              <div className="grid gap-2">
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Message to both parties, as Admin" aria-label="Message" />
                <Button icon={Send} loading={inject.isPending} disabled={!note.trim()} onClick={() => sendOnce(gate, inject, note.trim())}>Send to the trade chat</Button>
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
          <p style={{ margin: 0, color: 'var(--hold)' }}>This split is outside 5–95%: it is sent as an override the server records.</p>
        )}
        <p style={{ margin: 0, color: 'var(--text-2)' }}>{`Reason the parties are told: ${reason.trim()}`}</p>
      </MoneyConfirmDialog>

      <ForceDialog open={!!force} kind={force} trade={trade} busy={release.isPending || cancel.isPending}
        onCancel={() => setForce(null)}
        onConfirm={(why) => (force === 'release' ? sendOnce(gate, release, why) : sendOnce(gate, cancel, why))} />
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
        title="War Room"
        lede="Trades in dispute, waiting for a ruling, and every trade that has not finished."
        actions={<Button size="sm" icon={RefreshCw} onClick={() => { disputes.refetch(); live.refetch(); }}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard testId="war-disputes" label="In dispute" icon={Swords} loading={disputes.loading} refused={refusedBy(disputes.error)} failed={disputes.failed}
          value={count(total)} tone={total ? 'stop' : 'neutral'}
          hint={disputes.value && total !== null && total > items.length ? `Showing the newest ${items.length}` : 'Trades waiting for a ruling'} />
        <StatCard testId="war-older" label="Began over 4 h ago" icon={Clock} loading={disputes.loading} refused={refusedBy(disputes.error)} failed={disputes.failed}
          value={count(older)} tone={older ? 'hold' : 'neutral'} hint="Counted from when the trade began" />
        <StatCard testId="war-held" label="Crypto in these disputes" icon={Coins} loading={disputes.loading} refused={refusedBy(disputes.error)} failed={disputes.failed}
          value={held} hint={total !== null && total > items.length ? 'In the disputes shown' : 'Per currency, never added together'} />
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

      <section className="i-section" style={{ marginTop: 26 }} data-testid="war-dispute-list">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Disputes</h2>
            <p className="i-section__lede">Newest first. Open one to read its chat and rule on it.</p>
          </div>
        </div>
        {disputes.loading ? <div className="grid gap-3">{[0, 1].map((i) => <div key={i} className="i-skel" style={{ height: 76 }} />)}</div>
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
                  <div className="overflow-x-auto">
                    <table className="f-tab">
                      <thead>
                        <tr><th>Trade</th><th>Status</th><th className="text-right">Fiat</th><th className="text-right">Crypto</th><th>Buyer</th><th>Vendor</th><th className="text-right">Began</th></tr>
                      </thead>
                      <tbody>
                        {liveItems.map((t) => {
                          const [tone, label] = TRADE_STATUS[t.status] || ['neutral', t.status || 'Unknown'];
                          return (
                            <tr key={t.id}>
                              <td className="f-num">#{t.id}</td>
                              <td><Tag tone={tone}>{label}</Tag></td>
                              <td className="f-num text-right">{money(t.amountFiat, t.currency)}</td>
                              <td className="f-num text-right">{money(t.amountCrypto, t.crypto)}</td>
                              <td><Who party={t.buyer} /></td>
                              <td><Who party={t.vendor} /></td>
                              <td className="text-right" style={{ color: 'var(--text-3)' }}><Ago iso={t.createdAt} /></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {live.value.total !== null && live.value.total > liveItems.length && (
                      <p style={{ margin: 0, padding: '10px 12px', font: '400 12px/1.4 var(--font)', color: 'var(--text-3)' }}>
                        Showing the newest {liveItems.length} of {count(live.value.total)}.
                      </p>
                    )}
                  </div>
                )}
        </Card>
      </section>
    </div>
  );
}
