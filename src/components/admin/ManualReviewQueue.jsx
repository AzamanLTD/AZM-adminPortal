// Payouts parked in NEEDS_MANUAL_REVIEW, and the way out of the queue.
//
//   GET  /api/admin/payouts/needs-review                (withdrawals.review)
//   POST /api/admin/withdrawals/:id/resolve-review      (withdrawals.approve)
//
// Every action is confirmed first, in words that say exactly what the server
// will do, and goes out once: the confirmation holds a gate, so a second press
// while the first is on its way sends nothing. The server proves at resolve
// time whether a payout may be resumed or refunded; the portal never guesses.
// A refusal keeps the dialog open with the server's reasons; no answer is told
// as unknown, never as done or failed. Shapes: lib/readers/manualReview.js.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowUpRight, PlayCircle, ShieldAlert, XCircle } from '@/components/icons';
import {
  Button, Card, CardBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Field, Textarea,
} from '@/components/forge';
import { Empty, Failed, refusedBy } from '@/components/kit';
import { financialApi } from '@/lib/financialApi';
import { useGate, sendOnce } from '@/lib/inFlight';
import { formatHeld, formatMoney } from '@/lib/readers/finance';
import { hidesCurrency } from '@/lib/cryptoScope';
import { sayCode } from '@/lib/codeWords';
import {
  checkReason, readResolveOutcome, resolveFailure, resolvePlan, REASON_MAX, REASON_MIN,
} from '@/lib/readers/manualReview';
import { momentText } from '@/lib/dates';

const RIGHT = 'withdrawals.approve';

/**
 * @typedef {import('@/lib/readers/manualReview').ManualReviewRow} ManualReviewRow
 * @typedef {import('@/lib/readers/manualReview').ResolveAction} ResolveAction
 * @typedef {import('@/lib/readers/manualReview').ResolveFailure} ResolveFailure
 * @typedef {{
 *   value: { rows: ManualReviewRow[], total: number | null, more: boolean } | undefined,
 *   loading: boolean,
 *   failed: boolean,
 *   error: any,
 *   refetch: () => unknown,
 * }} QueueRead
 * @typedef {{
 *   can: (permission: string) => boolean,
 *   why: (permission: string) => string | null,
 *   heard: (permission: string, error: any) => boolean,
 * }} Rights
 */

const ACTION_BUTTON = /** @type {Record<ResolveAction, { label: string, icon: import('@/components/icons').AppIcon, variant: 'secondary' | 'danger' }>} */ ({
  RESUME: { label: 'Resume', icon: PlayCircle, variant: 'secondary' },
  REJECT: { label: 'Reject and refund', icon: XCircle, variant: 'danger' },
  ESCALATE: { label: 'Escalate', icon: ArrowUpRight, variant: 'secondary' },
});

/** The order the buttons stand in: the ones that refund nothing first. @type {ResolveAction[]} */
const ORDER = ['RESUME', 'ESCALATE', 'REJECT'];

/** @param {ManualReviewRow} row */
const who = (row) => row.user?.username || row.user?.email || (row.user?.id != null ? `User #${row.user.id}` : 'Unknown account');
/** @param {ManualReviewRow} row */
const money = (row) => (row.amount ? formatMoney(row.amount.value, row.amount.currency) : 'Amount not readable');
/** The amount in the currency it is held in, for the confirmation. @param {ManualReviewRow} row */
const held = (row) => (row.amount ? formatHeld(row.amount.value, row.amount.currency) : 'Amount not readable');
/** @param {ManualReviewRow} row */
const howPaid = (row) => `${row.method ? sayCode(row.method) : 'Method not stated'}${row.network ? ` · ${sayCode(row.network)}` : ''}`;
/** The rail on the list: one that is not in cedis is named in full only in the confirmation. @param {ManualReviewRow} row */
const railOf = (row) => (hidesCurrency(row.amount?.currency) && row.method === 'CRYPTO' ? 'Outside wallet' : howPaid(row));
/** @param {string | null} at */
const whenText = (at) => (at ? momentText(at) : 'time not sent');

/** @param {{ queue: QueueRead, rights: Rights }} props */
export default function ManualReviewQueue({ queue, rights }) {
  const [target, setTarget] = useState(/** @type {{ row: ManualReviewRow, action: ResolveAction } | null} */ (null));
  const may = rights.can(RIGHT);
  const rows = queue.value?.rows ?? [];

  return (
    <section className="i-section" data-testid="manual-review">
      <div className="i-section__head">
        <div>
          <h2 className="i-h2 flex items-center gap-2">
            Parked for manual review
            {queue.value && <span className="i-count">{queue.value.total ?? rows.length}</span>}
          </h2>
          <p className="i-section__lede">
            Payouts the payout worker stopped on because it could not prove what happened at the provider. The server decides at resolve time whether one may be resumed or refunded, and says why when it refuses.
          </p>
        </div>
      </div>

      {queue.failed ? (
        <Failed
          title={refusedBy(queue.error, 'withdrawals.review') || 'The manual-review queue could not be loaded just now.'}
          body={queue.error?.message}
          onRetry={() => queue.refetch()}
        />
      ) : queue.loading ? (
        <Card><CardBody className="grid gap-3">{[0, 1].map((i) => <div key={i} className="i-skel" style={{ height: 56 }} />)}</CardBody></Card>
      ) : rows.length === 0 ? (
        <Card><Empty icon={ShieldAlert} title="No payout is parked for manual review." body="A payout the worker cannot settle safely appears here." /></Card>
      ) : (
        <>
          {!may && (
            <Failed inline title={`You can read this queue. ${rights.why(RIGHT) || 'Resolving a parked payout needs the withdrawals.approve permission.'}`} />
          )}
          {queue.value?.more && (
            <div className="i-banner i-banner--hold" role="status" style={{ marginBottom: 12 }}>
              <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
              <div className="i-banner__body">{`Showing ${rows.length} parked payouts: the server holds more than this page loads. Do not read this as the whole queue.`}</div>
            </div>
          )}
          <Card>
            <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
              <div className="i-rows">
                {rows.map((r) => (
                  <ParkedRow key={String(r.id)} row={r} may={may} onAsk={(a) => setTarget({ row: r, action: a })} />
                ))}
              </div>
            </CardBody>
          </Card>
        </>
      )}

      {target && (
        <ResolveDialog
          key={`${target.row.id}-${target.action}`}
          row={target.row}
          action={target.action}
          rights={rights}
          onClose={() => setTarget(null)}
        />
      )}
    </section>
  );
}

/** @param {{ row: ManualReviewRow, may: boolean, onAsk: (action: ResolveAction) => void }} props */
function ParkedRow({ row: r, may, onAsk }) {
  return (
    <div className="i-row" data-testid={`review-${r.id}`} style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: 12, padding: '12px 0' }}>
      <div className="i-row__main" style={{ flex: '1 1 260px' }}>
        <span className="i-row__title flex flex-wrap items-center gap-2">
          <span className="i-code" style={{ color: 'var(--text-2)' }}>{`#${r.id}`}</span>
          <span>{who(r)}</span>
          <span className="i-num i-strong">{money(r)}</span>
        </span>
        <span className="i-row__meta flex flex-wrap" style={{ gap: '2px 12px' }}>
          <span>{railOf(r)}</span>
          {r.destination && <span className="i-code">{r.destination}</span>}
          <span>{`Requested ${whenText(r.createdAt)}`}</span>
        </span>
        {r.evidence.length === 0 ? (
          <p className="i-small" style={{ margin: '6px 0 0', color: 'var(--hold)' }}>
            No parking record names this payout, so the server can only prove Escalate for it. Do not treat it as safe to refund.
          </p>
        ) : (
          <ul className="i-small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {r.evidence.map((ev, i) => (
              <li key={`${ev.reason}-${i}`}>
                {sayCode(ev.reason)}
                {` · ${ev.phase ? `phase ${sayCode(ev.phase)}` : 'phase not recorded'}`}
                {ev.lastSeenAt ? ` · last seen ${whenText(ev.lastSeenAt)}` : ''}
                {ev.failedSteps.length > 0 ? ` · failed: ${ev.failedSteps.map(sayCode).join(', ')}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
      {r.blockers.length > 0 && r.options.length < ORDER.length && (
        <div className="i-small" data-testid={`review-blockers-${r.id}`} style={{ flex: '1 1 100%', color: 'var(--text-2)' }}>
          <span>{`Not offered: ${ORDER.filter((a) => !r.options.includes(a)).map((a) => ACTION_BUTTON[a].label).join(', ')}. The server says:`}</span>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            {r.blockers.map((b) => <li key={b}>{b}</li>)}
          </ul>
        </div>
      )}
      {may && (
        <div className="i-row__end flex flex-wrap gap-2" style={{ marginLeft: 'auto' }}>
          {ORDER.filter((a) => r.options.includes(a)).map((a) => (
            <Button key={a} size="sm" variant={ACTION_BUTTON[a].variant} icon={ACTION_BUTTON[a].icon} onClick={() => onAsk(a)}>
              {ACTION_BUTTON[a].label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The confirmation for one action on one parked payout. It says what the
 * server will do, takes the reason, and sends once.
 * @param {{ row: ManualReviewRow, action: ResolveAction, rights: Rights, onClose: () => void, initialReason?: string }} props
 */
export function ResolveDialog({ row, action, rights, onClose, initialReason = '' }) {
  const qc = useQueryClient();
  const gate = useGate();
  const [reason, setReason] = useState(initialReason);
  const [failure, setFailure] = useState(/** @type {ResolveFailure | null} */ (null));

  const resolve = useMutation({
    mutationFn: /** @param {string} why */ (why) => financialApi.withdrawals.resolveReview(row.id, action, why),
    onSuccess: (res) => {
      const ok = readResolveOutcome(res, row.id, action);
      if (ok) toast.success(ok.message);
      else toast.warning(`The server answered without confirming the decision on withdrawal #${row.id}. The queue is being refreshed: check where it stands before deciding again.`, { duration: 15_000 });
      onClose();
    },
    onError: (e) => {
      const f = resolveFailure(e);
      if (f.kind === 'refused') {
        // Nothing changed: the dialog stays open with the server's reasons.
        setFailure(f);
        return;
      }
      if (f.kind === 'right') rights.heard(RIGHT, e);
      if (f.kind === 'unknown') toast.warning(f.message, { duration: 15_000 });
      else toast.error(f.message);
      onClose();
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'payouts', 'needs-review'] });
      // A resumed payout goes back to the pending queue.
      qc.invalidateQueries({ queryKey: ['admin', 'withdrawals'] });
    },
  });

  const plan = resolvePlan(row, action);
  const checked = checkReason(reason);
  const typed = reason.trim().length > 0;
  const close = () => { if (!resolve.isPending) onClose(); };

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{plan.title}</DialogTitle>
          <DialogDescription>{`${who(row)} · ${held(row)} · ${howPaid(row)}`}</DialogDescription>
        </DialogHeader>
        <ul className="i-text grid gap-2" style={{ margin: 0, paddingLeft: 18 }} data-testid="resolve-plan">
          {plan.steps.map((s) => <li key={s}>{s}</li>)}
        </ul>
        <Field
          label="Reason"
          hint={`${plan.reasonGoesTo} ${REASON_MIN} to ${REASON_MAX} characters.`}
          error={typed && 'error' in checked ? checked.error : undefined}
        >
          {({ id }) => (
            <Textarea id={id} rows={3} value={reason} maxLength={REASON_MAX + 50}
                      onChange={(e) => { setReason(e.target.value); setFailure(null); }}
                      placeholder="Why this payout is resolved this way" />
          )}
        </Field>
        {failure && (
          <div className="i-banner i-banner--stop" role="alert" data-testid="resolve-refused">
            <ShieldAlert size={16} strokeWidth={1.75} aria-hidden />
            <div className="i-banner__body">
              <p style={{ margin: 0 }}>{`The server refused, and nothing changed: ${failure.message}`}</p>
              {failure.blockers.length > 0 && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {failure.blockers.map((b) => <li key={b}>{b}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={resolve.isPending} onClick={close}>Cancel</Button>
          <Button
            variant={plan.danger ? 'danger' : 'primary'}
            loading={resolve.isPending}
            disabled={!checked.ok}
            onClick={() => {
              if (!('reason' in checked)) return;
              sendOnce(gate, resolve, checked.reason);
            }}
          >
            {plan.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
