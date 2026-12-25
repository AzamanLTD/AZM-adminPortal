/**
 * Escrow Disputes (/escrow-disputes): smart-escrow disputes raised by
 * customers, and the rulings that move their funds, in the currency each
 * escrow holds (cedis, or USDC). Answers are read in src/lib/readers/ops.js.
 *
 *   GET  /api/admin/escrow-disputes?status=&page=&limit=   disputes.view
 *        → { disputes, pagination: { page, limit, total, totalPages } }
 *   POST /api/admin/escrow-disputes/:id/resolve            disputes.resolve
 *        { ruling: FULL_RELEASE|FULL_REFUND|SPLIT, rulingNotes, payerPct, payeePct }
 *        409 when already resolved or the escrow is no longer resolvable
 *   POST /api/admin/escrow-disputes/:id/assign             disputes.resolve
 *        { assignedToId } (must be an ADMIN user)
 *
 * Every ruling moves money and cannot be undone, so each one (a release, a
 * refund, any split) is confirmed first with who gets what, exactly, in the
 * currency held (lib/moneyConfirm), and goes out once.
 *
 * Two admins can rule on the same dispute at once. The server then answers
 * the second with the first one's result, so the page reads the answer
 * (moneyConfirm.readEscrowRulingOutcome) and tells the second admin the
 * dispute was already ruled, never that their own ruling went through.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usdcOn } from '@/lib/cryptoScope';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MoneyConfirmDialog } from '@/components/MoneyConfirmDialog';
import { useGate, sendOnce } from '@/lib/inFlight';
import { escrowRulingPlan, readEscrowRulingOutcome } from '@/lib/moneyConfirm';
import { whyNot } from '@/lib/rights';
import { toast } from 'sonner';
import {
  Lock, Hourglass, UserCheck, Search, CheckCircle2, RefreshCw, ChevronDown, ChevronUp, ArrowRight,
  Scale, ShieldAlert, AlertTriangle, ChevronLeft, ChevronRight,
} from '@/components/icons';
import { PageHead, StatCard, Empty, refusedBy } from '@/components/kit';
import { Button, Card, Tag, Segmented, Input, Textarea } from '@/components/forge';
import { financialApi } from '@/lib/financialApi';
import { useAuth } from '@/lib/AuthContext';
import { useEscrowDisputeList, useEscrowStatusCounts } from '@/lib/readers/ops.hooks';
import { money, moneyHeld, count, adminMay, escrowRulingBody, isExtremeSplit, toNumber } from '@/lib/readers/ops';
import { safeUrl } from '@/lib/safeUrl';
import { ReadFailed, Ago, Fact, Notice, Who, RulingChoice, sayEnum } from '@/components/ops/OpsBits';

const PAGE_SIZE = 25;

const FILTERS = [
  { value: 'all', label: 'All' }, { value: 'PENDING', label: 'Waiting' }, { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'UNDER_REVIEW', label: 'Under review' }, { value: 'RESOLVED', label: 'Resolved' },
];
const STATUS = {
  PENDING: ['warn', 'Waiting'], ASSIGNED: ['info', 'Assigned'], UNDER_REVIEW: ['info', 'Under review'], RESOLVED: ['ok', 'Resolved'],
};
const RULINGS = [
  { value: 'FULL_RELEASE', label: 'Release to the payee', desc: 'All of it goes to the seller.' },
  { value: 'FULL_REFUND', label: 'Refund the payer', desc: 'All of it goes back to the buyer.' },
  { value: 'SPLIT', label: 'Split', desc: 'Share it by percent.' },
];
const RULING_WORDS = { FULL_RELEASE: 'Released to the payee', FULL_REFUND: 'Refunded to the payer', SPLIT: 'Split' };

const ABOUT = { ORDER: 'An order', RESERVATION: 'A stay or booking', TRIP: 'A trip', TABLE: 'A table', AGREEMENT: 'An agreement between two people' };

/** The pictures sent with a dispute, each opened whole in its own tab. @param {{ pictures: string[] }} props */
function Pictures({ pictures }) {
  if (!pictures.length) return <p className="i-small" style={{ margin: 0 }}>No picture was sent with it.</p>;
  return (
    <ul className="flex flex-wrap gap-2" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
      {pictures.map((raw, i) => {
        const url = safeUrl(raw);
        if (!url) return <li key={i} className="i-small">Picture {i + 1} is not a web address, so it is not opened.</li>;
        return (
          <li key={i}>
            <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open picture ${i + 1} of ${pictures.length}`}
              style={{ display: 'block', width: 88, height: 88, borderRadius: 'var(--r3)', overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--surface-sunk)' }}>
              <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function EscrowDisputeCard({ d, mayResolve, resolveOff, me }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [ruling, setRuling] = useState('');
  const [notes, setNotes] = useState('');
  const [payerPct, setPayerPct] = useState(50);
  const [confirm, setConfirm] = useState(false);
  const e = d.escrow;
  const held = e?.held ?? null;
  const refresh = () => qc.invalidateQueries({ queryKey: ['escrow-disputes'] });

  const gate = useGate();
  const planned = escrowRulingBody({ ruling, notes, payerPct });
  const plan = escrowRulingPlan({ ruling, payerPct, held, payer: e?.payer, payee: e?.payee });
  const resolve = useMutation({
    /** @param {{ ruling: string, rulingNotes: string, payerPct: number, payeePct: number }} b */
    mutationFn: (b) => financialApi.escrow.resolve(d.id, b.ruling, b.rulingNotes, b.payerPct, b.payeePct),
    onSuccess: (res, sent) => {
      setConfirm(false);
      const outcome = readEscrowRulingOutcome(res, sent);
      if (outcome.kind === 'ours') toast.success(outcome.message);
      else if (outcome.kind === 'already') toast.error(outcome.message, { duration: 15_000 });
      else toast.warning(outcome.message, { duration: 15_000 });
      refresh();
    },
    onError: (err) => {
      setConfirm(false);
      const status = /** @type {any} */ (err)?.statusCode;
      if (status === 409) {
        toast.error(`This dispute was already ruled, or its escrow can no longer be ruled on: ${err.message} Your ruling was not applied. The queue was refreshed.`, { duration: 15_000 });
        refresh();
        return;
      }
      if (typeof status === 'number' && status < 500) {
        toast.error(status === 403 ? `Refused: ${err.message}` : err.message || 'The ruling was not issued.');
        return;
      }
      // No answer, or a server failure: the funds may or may not have moved.
      toast.warning(`No answer came back (${err.message || 'the request failed'}). The ruling may or may not have been made: the queue was refreshed, read where it stands before ruling again.`, { duration: 15_000 });
      refresh();
    },
  });
  const assign = useMutation({
    mutationFn: () => financialApi.escrow.assign(d.id, me),
    onSuccess: () => { toast.success('Assigned to you.'); refresh(); },
    onError: (err) => toast.error(/** @type {any} */ (err)?.statusCode === 403 ? `Refused: ${err.message}` : err.message || 'Not assigned.'),
  });

  // Every ruling is confirmed first: who gets what, in the currency held.
  const issue = () => {
    if (planned.error || !plan.ok) return;
    setConfirm(true);
  };
  const send = () => { if (planned.body) sendOnce(gate, resolve, planned.body); };
  const [tone, label] = STATUS[d.status] || ['neutral', d.status || 'Unknown'];

  return (
    <Card data-testid={`escrow-dispute-${d.id}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="w-full text-left flex items-start gap-3" style={{ padding: '14px 16px', cursor: 'pointer' }}>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Tag tone={tone}>{label}</Tag>
            <span className="i-num" style={{ font: '600 15px/1.3 var(--font)', color: 'var(--text)' }}>{money(held?.amount, held?.currency)}</span>
            {e?.ticketName && <span style={{ font: '500 14px/1.3 var(--font)', color: 'var(--text-2)' }}>{e.ticketName}</span>}
            <span className="i-small">raised <Ago iso={d.createdAt} /></span>
          </div>
          <div className="i-small flex items-center gap-2 flex-wrap" style={{ marginTop: 6, color: 'var(--text-2)' }}>
            <Who party={e?.payer} fallback="Payer not named" /> <ArrowRight size={14} strokeWidth={1.75} style={{ color: 'var(--text-3)' }} /> <Who party={e?.payee} fallback="Payee not named" />
            {d.assignedTo && <span style={{ color: 'var(--text-3)' }}>· with <Who party={d.assignedTo} /></span>}
          </div>
        </div>
        {open
          ? <ChevronUp size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none' }} aria-hidden />
          : <ChevronDown size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none' }} aria-hidden />}
      </button>

      {open && (
        <div style={{ borderTop: '1px solid var(--line)', padding: 16 }} className="grid gap-5 lg:grid-cols-2">
          <div className="grid gap-4 content-start">
            <dl className="i-kv">
              {d.about && (
                <Fact label="About">{[ABOUT[d.about.kind] || sayEnum(d.about.kind), d.about.businessName].filter(Boolean).join(' at ')}{d.about.reference && <> <span className="i-code">{d.about.reference}</span></>}</Fact>
              )}
              <Fact label="Held in escrow"><span className="i-num">{moneyHeld(held?.amount, held?.currency)}</span></Fact>
              <Fact label="Escrow fee"><span className="i-num">{moneyHeld(held?.fee, held?.currency)}</span></Fact>
              <Fact label="Payer (buyer)"><Who party={e?.payer} /></Fact>
              <Fact label="Payee (seller)"><Who party={e?.payee} /></Fact>
              <Fact label="Funded">{e?.fundedAt ? new Date(e.fundedAt).toLocaleString() : '—'}</Fact>
              <Fact label="Raised by"><Who party={d.raisedBy} /> {d.createdAt ? `on ${new Date(d.createdAt).toLocaleString()}` : ''}</Fact>
              <Fact label="Escrow state">{e?.status ? sayEnum(e.status) : '—'}</Fact>
              <Fact label="Assigned to">{d.assignedTo ? <Who party={d.assignedTo} /> : 'Nobody yet'}</Fact>
            </dl>
            <div className="i-well" style={{ padding: '12px 14px' }}>
              <p className="i-caption">Why it was disputed</p>
              <p style={{ margin: '4px 0 0', font: '400 14px/1.5 var(--font)', color: 'var(--text)' }}>{d.reason || 'No reason was given.'}</p>
            </div>
            <div className="grid gap-2">
              <p className="i-caption">Pictures sent with it</p>
              <Pictures pictures={d.pictures} />
            </div>
          </div>

          <div className="grid gap-3 content-start">
            {d.status === 'RESOLVED' ? (
              <Notice tone="go" icon={CheckCircle2}>
                <div className="i-banner__title">{RULING_WORDS[d.ruling] || (d.ruling ? sayEnum(d.ruling) : 'Ruled')}{d.resolvedAt ? ` · ${new Date(d.resolvedAt).toLocaleString()}` : ''}</div>
                {d.ruling === 'SPLIT' && <div>Payer {d.payerPct ?? '—'}% · payee {d.payeePct ?? '—'}%</div>}
                {d.rulingNotes && <div style={{ color: 'var(--text-2)' }}>{d.rulingNotes}</div>}
              </Notice>
            ) : !mayResolve ? (
              <Notice tone="cool" icon={ShieldAlert}>{resolveOff || 'Your role can see this dispute but cannot rule on it (disputes.resolve).'}</Notice>
            ) : (
              <>
                {me != null && d.assignedTo?.id !== me && (
                  <div><Button size="sm" icon={UserCheck} loading={assign.isPending} onClick={() => assign.mutate()}>Assign to me</Button></div>
                )}
                <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Ruling">
                  {RULINGS.map((r) => (
                    <RulingChoice key={r.value} on={ruling === r.value} label={r.label} desc={r.desc} onPick={() => setRuling(r.value)} />
                  ))}
                </div>
                {ruling === 'SPLIT' && (
                  <div className="grid gap-2">
                    <div className="grid grid-cols-2 gap-3">
                      <label className="i-field">
                        <span className="i-label">Payer %</span>
                        <Input type="number" min={0} max={100} value={payerPct}
                          onChange={(ev) => setPayerPct(Math.min(100, Math.max(0, parseInt(ev.target.value, 10) || 0)))} />
                      </label>
                      <label className="i-field">
                        <span className="i-label">Payee %</span>
                        <Input type="number" value={100 - payerPct} readOnly />
                      </label>
                    </div>
                    {plan.ok && (
                      <p className="i-text" style={{ margin: 0 }}>
                        {plan.lines.slice(0, 2).join(' ')}
                      </p>
                    )}
                    {isExtremeSplit(payerPct) && <Notice tone="hold" icon={AlertTriangle}>Outside 5–95%: an extreme split. Read the confirmation with care.</Notice>}
                  </div>
                )}
                <Textarea value={notes} onChange={(ev) => setNotes(ev.target.value)} rows={3} maxLength={2000} aria-label="Ruling notes"
                  placeholder="Ruling notes (kept with the ruling and in the ticket)" />
                <Button variant="primary" icon={Scale} loading={resolve.isPending} disabled={!!planned.error || !plan.ok} onClick={issue}>Issue ruling</Button>
                {!plan.ok && ruling && <p style={{ margin: 0, font: '500 13px/1.45 var(--font)', color: 'var(--stop)' }}>{plan.lines[0] || plan.title}</p>}
              </>
            )}
          </div>
        </div>
      )}

      <MoneyConfirmDialog
        open={confirm}
        plan={plan}
        tone="danger"
        confirmLabel={ruling === 'SPLIT' ? 'Confirm the split' : ruling === 'FULL_REFUND' ? 'Refund the payer' : 'Release to the payee'}
        pending={resolve.isPending}
        onClose={() => setConfirm(false)}
        onConfirm={send}
      >
        {ruling === 'SPLIT' && isExtremeSplit(payerPct) && (
          <p style={{ margin: 0, color: 'var(--hold)' }}>This split is outside 5–95%.</p>
        )}
      </MoneyConfirmDialog>
    </Card>
  );
}

export default function EscrowDisputes() {
  const { user } = useAuth();
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const counts = useEscrowStatusCounts();
  const list = useEscrowDisputeList(filter === 'all' ? undefined : filter, page, PAGE_SIZE);
  const mayResolve = adminMay(user, 'disputes.resolve');
  const resolveOff = whyNot(user, 'disputes.resolve');
  const me = toNumber(/** @type {any} */ (user)?.id);
  const c = counts.value;
  const v = list.value;

  return (
    <div>
      <PageHead
        title="Escrow disputes"
        lede="Smart-escrow disputes raised by customers, and the rulings that move their funds."
        actions={<Button icon={RefreshCw} onClick={() => { counts.refetch(); list.refetch(); }}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard testId="escrow-pending" label="Waiting" icon={Hourglass} loading={counts.loading} refused={refusedBy(counts.error)} failed={counts.failed}
          value={c ? count(c.PENDING) : null} tone={c && c.PENDING > 0 ? 'hold' : 'neutral'} hint="Raised, nobody on it yet" />
        <StatCard testId="escrow-assigned" label="Assigned" icon={UserCheck} loading={counts.loading} refused={refusedBy(counts.error)} failed={counts.failed}
          value={c ? count(c.ASSIGNED) : null} hint="With an admin" />
        <StatCard testId="escrow-review" label="Under review" icon={Search} loading={counts.loading} refused={refusedBy(counts.error)} failed={counts.failed}
          value={c ? count(c.UNDER_REVIEW) : null} />
        <StatCard testId="escrow-resolved" label="Resolved" icon={CheckCircle2} loading={counts.loading} refused={refusedBy(counts.error)} failed={counts.failed}
          value={c ? count(c.RESOLVED) : null} hint="All time" />
      </div>

      <section className="i-section" style={{ marginTop: 32 }} data-testid="escrow-list">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Disputes</h2>
            <p className="i-section__lede">
              {v && v.total !== null ? `${count(v.total)} ${filter === 'all' ? 'in all' : FILTERS.find((f) => f.value === filter)?.label.toLowerCase()}, newest first.` : 'Newest first.'}
            </p>
          </div>
          <Segmented options={FILTERS} value={filter} onChange={(x) => { setFilter(x); setPage(1); }} ariaLabel="Which disputes" />
        </div>

        {list.loading ? <div className="grid gap-3">{[0, 1].map((i) => <div key={i} className="i-skel" style={{ height: 80, borderRadius: 'var(--r5)' }} />)}</div>
          : list.failed || !v ? <Card><ReadFailed error={list.error} what="the escrow dispute queue" onRetry={() => list.refetch()} testId="escrow-list-failed" /></Card>
            : v.items.length === 0 ? (
              <Card>
                <Empty icon={Lock} title={filter === 'all' ? 'No escrow has been disputed' : `No dispute is ${FILTERS.find((f) => f.value === filter)?.label.toLowerCase()}`}
                  body="When a payer or payee disputes a smart escrow, it appears here." />
              </Card>
            ) : (
              <div className="grid gap-3">
                {v.items.map((d) => <EscrowDisputeCard key={d.id} d={d} mayResolve={mayResolve} resolveOff={resolveOff} me={me} />)}
              </div>
            )}

        {v && v.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="i-small">Page {v.page} of {v.totalPages}</span>
            <div className="flex gap-2">
              <Button size="sm" icon={ChevronLeft} disabled={page <= 1 || list.fetching} onClick={() => setPage((x) => x - 1)}>Newer</Button>
              <Button size="sm" iconRight={ChevronRight} disabled={page >= v.totalPages || list.fetching} onClick={() => setPage((x) => x + 1)}>Older</Button>
            </div>
          </div>
        )}
      </section>

      {!usdcOn() && (
        // The war room is off the menu while it has nothing waiting: this is the way to it.
        <p className="i-small" style={{ marginTop: 24 }} data-testid="escrow-to-war-room">
          Looking for a trade between two customers? <Link to="/war-room" className="i-link">Open the war room</Link>
        </p>
      )}
    </div>
  );
}
