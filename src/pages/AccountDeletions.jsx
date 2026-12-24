/**
 * Account deletions (/account-deletions): people who asked for their account
 * to be deleted, what still stops each one, and money that arrived for an
 * account already erased.
 *
 *   GET  /api/account-deletions/admin/requests[?status=]        users.view
 *   GET  /api/account-deletions/admin/requests/:id              users.view   what blocks it, asked now
 *   GET  /api/account-deletions/admin/settings                  platform.settings
 *   GET  /api/account-deletions/admin/inbound-funds[?status=]   users.view
 *   POST /api/account-deletions/admin/inbound-funds/:id/resolve platform.settings and a second factor; audited
 *
 * Settling a held amount records what a person already did by hand. It moves
 * no money. The switch for real erasure is shown and not offered here: it
 * needs two different admins and is the owner's decision.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { accountDeletions } from '@/lib/api';
import { Button, Card, CardBody, Field, Input, Segmented, Tag } from '@/components/forge';
import { Empty, PageHead } from '@/components/kit';
import { CheckCircle2, ChevronDown, ChevronUp, RefreshCw, UserX } from '@/components/icons';
import { Ago, ReadFailed, sayEnum } from '@/components/ops/OpsBits';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import { SectionHead, fmtDate } from '@/components/system/parts';
import { readAs, useRead } from '@/lib/readers/ops.hooks';
import { count, moneyHeld } from '@/lib/readers/ops';
import { readDeletionDetail, readDeletionSettings, readDeletions, readHeldMoney } from '@/lib/readers/controls';

const FILTERS = [
  { value: 'PENDING', label: 'Waiting' }, { value: 'PROCESSING', label: 'Being erased' },
  { value: 'COMPLETED', label: 'Erased' }, { value: 'CANCELLED', label: 'Cancelled' },
];
const TONE = { PENDING: 'warn', PROCESSING: 'info', COMPLETED: 'neutral', CANCELLED: 'neutral' };
const WORDS = Object.fromEntries(FILTERS.map((f) => [f.value, f.label]));
const LIMIT = 200;

/** What stops one deletion now. Asked only when a person opens the row. */
function Blockers({ id }) {
  const q = useRead(useQuery({ queryKey: ['ops', 'deletion', id], queryFn: () => readAs(() => accountDeletions.one(id), readDeletionDetail, 'this request'), retry: false }));
  if (q.loading) return <div className="i-skel" style={{ height: 40 }} role="img" aria-label="Checking what stops it" />;
  if (q.failed || !q.value) return <ReadFailed inline error={q.error} what="what stops this deletion" onRetry={() => q.refetch()} />;
  const { blockers } = q.value;
  if (!blockers) return <p className="i-small" style={{ margin: 0 }}>— The server does not check this for a request in this state.</p>;
  if (!blockers.length) return <p className="i-text" style={{ margin: 0 }}>Nothing stops it. It goes ahead when its waiting time is over.</p>;
  return (
    <ul className="i-text" style={{ margin: 0, paddingLeft: 18 }}>
      {blockers.map((b) => <li key={b.code}>{b.message || sayEnum(b.code)}{b.count ? ` (${count(b.count)})` : ''}</li>)}
    </ul>
  );
}

function Request({ r }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid={`deletion-${r.id}`} className="sys-block">
      <div className="i-row sys-wrap">
        <div className="i-row__main">
          <div className="i-row__title">User #{r.userId ?? '—'}</div>
          <div className="i-row__meta">
            Asked <Ago iso={r.requestedAt} />{r.why ? ` · ${sayEnum(r.why)}` : ''}
            {r.status === 'PENDING' ? ` · due ${fmtDate(r.scheduledFor)}` : r.completedAt ? ` · erased ${fmtDate(r.completedAt)}` : r.cancelledAt ? ` · cancelled ${fmtDate(r.cancelledAt)}` : ''}
          </div>
          {r.lastError && <div className="i-row__meta" style={{ overflowWrap: 'anywhere' }}>The last try failed: {r.lastError}</div>}
        </div>
        <div className="i-row__end">
          <Tag tone={r.lastError ? 'bad' : TONE[r.status] || 'neutral'}>{WORDS[r.status] || sayEnum(r.status) || 'Not known'}</Tag>
          {r.status === 'PENDING' && (
            <Button size="sm" variant="ghost" aria-expanded={open} iconRight={open ? ChevronUp : ChevronDown} onClick={() => setOpen(!open)}>What stops it</Button>
          )}
        </div>
      </div>
      {open && <div style={{ padding: '0 0 16px' }}><Blockers id={r.id} /></div>}
    </div>
  );
}

const HELD_KEY = ['ops', 'held-money'];

/** Record a held amount as given back, or as needing nothing. */
function SettleDialog({ fund, how, onClose }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState(/** @type {'totp' | 'password'} */ ('totp'));
  const [factor, setFactor] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const refunded = how === 'REFUNDED';
  const save = useMutation({
    mutationFn: async (/** @type {string} */ note) => {
      const body = await accountDeletions.settleHeld(fund.id, {
        resolution: how, ...(refunded ? { refundReference: reference.trim() } : {}), ...(note ? { note } : {}),
        ...(mode === 'totp' ? { totpToken: factor.trim() } : { password: factor }),
      });
      if (body?.fund?.status !== how) throw new Error('The server answered without confirming this. Refresh to see how it stands.');
    },
    onSuccess: () => {
      toast.success(refunded ? 'Recorded as given back.' : 'Recorded as needing nothing.');
      qc.invalidateQueries({ queryKey: HELD_KEY });
      onClose();
    },
    onError: (/** @type {any} */ e) => {
      if (e?.code === '2FA_REQUIRED') setMode('totp');
      if (e?.code === 'PASSWORD_REQUIRED') setMode('password');
      setError(e?.message || 'Not saved.');
      if (e?.code === 'ALREADY_RESOLVED') qc.invalidateQueries({ queryKey: HELD_KEY });
    },
    // A code or a password is good for one try.
    onSettled: () => setFactor(''),
  });
  return (
    <DecisionDialog open onClose={onClose}
      title={refunded ? 'Record that this was given back?' : 'Record that nothing is owed?'}
      body={`${moneyHeld(fund.amount, fund.currency)} that arrived for user #${fund.userId}. This only writes down what was already done. It sends no money.`}
      reason={refunded ? 'optional' : 'required'} reasonLabel={refunded ? 'Note' : 'Why nothing is owed'} maxLength={300}
      confirmLabel={refunded ? 'Record it as given back' : 'Record it'} pending={save.isPending} error={error}
      disabled={!factor.trim() || (refunded && !reference.trim())} onConfirm={(note) => save.mutateAsync(note).catch(() => undefined)}>
      {refunded && (
        <Field label="Reference of the refund" hint="From the payment company or the bank." required>
          {({ id }) => <Input id={id} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} />}
        </Field>
      )}
      <Field label={mode === 'totp' ? 'Authenticator code' : 'Your password'} hint={mode === 'totp' ? 'The six digits from your authenticator app.' : 'Asked because this account has no authenticator.'} required>
        {({ id }) => (
          <Input id={id} type={mode === 'totp' ? 'text' : 'password'} inputMode={mode === 'totp' ? 'numeric' : undefined}
            autoComplete={mode === 'totp' ? 'one-time-code' : 'current-password'} value={factor} onChange={(e) => setFactor(e.target.value)} />
        )}
      </Field>
      <button type="button" className="i-link" style={{ justifySelf: 'start' }} onClick={() => { setMode(mode === 'totp' ? 'password' : 'totp'); setFactor(''); }}>
        {mode === 'totp' ? 'This account has no authenticator' : 'Use an authenticator code'}
      </button>
    </DecisionDialog>
  );
}

function HeldMoney() {
  const rights = useRights();
  const [settling, setSettling] = useState(/** @type {null | { fund: any, how: 'REFUNDED' | 'DISMISSED' }} */ (null));
  const q = useRead(useQuery({ queryKey: HELD_KEY, queryFn: () => readAs(() => accountDeletions.heldMoney({ status: 'OPEN' }), readHeldMoney, 'the held money') }));
  const may = rights.can('platform.settings');
  return (
    <section className="i-section">
      <SectionHead title="Money held for erased accounts" lede="Money that arrived after an account was erased. Give it back by hand first, then record it here." />
      <Card>
        {q.loading ? <CardBody><div className="i-skel" style={{ height: 90 }} /></CardBody>
          : q.failed || !q.value ? <ReadFailed error={q.error} what="the held money" onRetry={() => q.refetch()} testId="held-failed" />
            : q.value.length === 0 ? <Empty icon={CheckCircle2} title="No money is held" body="Money that arrives for an erased account appears here." />
              : (
                <CardBody style={{ padding: '4px 20px' }}><div className="i-rows">
                  {q.value.map((f) => (
                    <div className="i-row sys-wrap" key={f.id} data-testid={`held-${f.id}`}>
                      <div className="i-row__main">
                        <div className="i-row__title i-num">{moneyHeld(f.amount, f.currency)}</div>
                        <div className="i-row__meta">For user #{f.userId ?? '—'} · {sayEnum(f.source) || 'Source not said'} · <Ago iso={f.createdAt} />{f.reference ? <> · <span className="i-code">{f.reference}</span></> : null}</div>
                      </div>
                      {may && (
                        <div className="i-row__end">
                          <Button size="sm" onClick={() => setSettling({ fund: f, how: 'REFUNDED' })}>Given back</Button>
                          <Button size="sm" variant="ghost" onClick={() => setSettling({ fund: f, how: 'DISMISSED' })}>Nothing owed</Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div></CardBody>
              )}
      </Card>
      {!may && q.value && q.value.length > 0 && <p className="i-small">Recording: {rights.why('platform.settings')}</p>}
      {settling && <SettleDialog {...settling} onClose={() => setSettling(null)} />}
    </section>
  );
}

/** Whether accounts are really erased, in words. */
export function erasureWords(s) {
  if (!s) return null;
  const wait = s.graceDays === null ? '' : ` People have ${count(s.graceDays)} days to change their mind.`;
  if (!s.enabled) return { tone: 'neutral', tag: 'Off', text: `Deletion is switched off on the server: requests wait and nothing is erased.${wait}` };
  if (s.dryRun) return { tone: 'warn', tag: 'Rehearsal only', text: `The server checks each request and writes down what it would erase, but erases nothing yet.${wait}` };
  return { tone: 'ok', tag: 'On', text: `Accounts are erased when their waiting time is over and nothing stops them.${wait}` };
}

export default function AccountDeletions() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('PENDING');
  const q = useRead(useQuery({ queryKey: ['ops', 'deletions', status], queryFn: () => readAs(() => accountDeletions.list({ status, limit: LIMIT }), readDeletions, 'the deletion requests') }));
  const settings = useRead(useQuery({ queryKey: ['ops', 'deletion-settings'], queryFn: () => readAs(accountDeletions.settings, readDeletionSettings, 'the deletion setting'), retry: false }));
  const words = erasureWords(settings.value);
  const rows = q.value;
  return (
    <div className="space-y-6" data-testid="account-deletions">
      <PageHead title="Account deletions" lede="People who asked for their account to be deleted, and what still stops each one."
        actions={<Button icon={RefreshCw} onClick={() => { q.refetch(); settings.refetch(); qc.invalidateQueries({ queryKey: HELD_KEY }); }}>Refresh</Button>} />
      <Card><CardBody style={{ padding: '4px 20px' }}>
        <div className="i-row sys-wrap">
          <div className="i-row__main">
            <div className="i-row__title">Erasing accounts</div>
            <div className="i-row__meta">{words ? words.text : settings.loading ? 'Asking the server.' : settings.error?.statusCode === 403 ? '— Your admin role does not include this setting.' : '— The setting could not be read.'}</div>
          </div>
          {words && <div className="i-row__end"><Tag tone={words.tone}>{words.tag}</Tag></div>}
        </div>
      </CardBody></Card>
      <section className="i-section">
        <SectionHead title="Requests" lede={rows && rows.length >= LIMIT ? `The newest ${LIMIT}.` : 'Newest first.'}
          actions={<div className="max-w-full overflow-x-auto no-scrollbar"><Segmented options={FILTERS} value={status} onChange={setStatus} ariaLabel="Which requests" /></div>} />
        <Card>
          {q.loading ? <CardBody><div className="i-skel" style={{ height: 160 }} /></CardBody>
            : q.failed || !rows ? <ReadFailed error={q.error} what="the deletion requests" onRetry={() => q.refetch()} testId="deletions-failed" />
              : rows.length === 0 ? <Empty icon={UserX} title={status === 'PENDING' ? 'Nobody is waiting to be deleted' : `None ${WORDS[status].toLowerCase()}`} />
                : <CardBody style={{ padding: '4px 20px' }}>{rows.map((r) => <Request key={r.id} r={r} />)}</CardBody>}
        </Card>
      </section>
      <HeldMoney />
    </div>
  );
}
