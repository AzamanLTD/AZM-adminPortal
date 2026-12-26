/**
 * One person: what the list already said about them, their full record when
 * the server sends it, and what an admin may do to their account.
 *
 *   GET  /api/admin/users/:id/detail       users.view  → { success, data: { user, recent… } }
 *   GET  /api/admin/users/:id/activity     users.view  (components/ops/PersonActivity)
 *   POST /api/admin/users/:id/credit       fees.manage + Idempotency-Key   { amount (exact decimal text), reason }
 *        one key per credit until its outcome is known (lib/creditFlow)
 *   POST /api/admin/users/:id/role         users.role_change               { role, reason }
 *   POST /api/admin/users/:id/ban          users.ban / users.unban         { action, reason? }
 *   POST /api/admin/users/:id/risk-tier    users.risk_tier                 { tier }
 *
 * While USDC is out of the portal (lib/cryptoScope) the balances and the
 * credit, which are USDC only, are left out. A credit already sent whose
 * outcome is not known keeps its button, because it still has to be settled.
 *
 * The record route fails at main (it selects fields Trade, Withdrawal,
 * DisputeResolution and Ad do not have), so the drawer says so and keeps what
 * the list sent, and the actions, which do not depend on it.
 */
import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ban, Clock, Copy, Gauge, HandCoins, ShieldCheck, UserCog } from '@/components/icons';
import { Link } from 'react-router-dom';
import api from '@/lib/api';
import { Button, Input, STATUS, Segmented, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Skel, Tag } from '@/components/forge';
import { Failed } from '@/components/kit';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import PersonActivity from '@/components/ops/PersonActivity';
import { useRights } from '@/components/compliance/useRights';
import { BAN_LABELS, RISK_TIERS, ROLES, day, failureText, moment, readUserDetail, usdc } from '@/lib/readers/compliance';
import { usdcOn } from '@/lib/cryptoScope';
import { safeUrl } from '@/lib/safeUrl';
import { hasOwnWords, sayCode } from '@/lib/codeWords';
import { beginCredit, creditAmount, creditLabel, creditOutcome, pendingCredit, settleCredit } from '@/lib/creditFlow';

const KYC_TAG = { UNVERIFIED: ['neutral', 'KYC not checked'], PENDING: ['warn', 'KYC waiting'], VERIFIED: ['ok', 'KYC verified'], REJECTED: ['bad', 'KYC rejected'] };
const BAN_TONE = { ACTIVE: 'ok', BANNED_24H: 'warn', BANNED_1W: 'warn', BANNED_INDEF: 'bad' };
const RISK_LABEL = { STANDARD: 'Standard', TRUSTED: 'Trusted', HIGH_RISK: 'High risk' };
const ROLE_LABEL = { USER: 'User', VENDOR: 'Vendor', ADMIN: 'Admin' };
/**
 * A server enum as words: `SET_USER_RISK_TIER` becomes "Set user risk tier".
 * Anything that is not an enum is shown as it was sent.
 * @param {unknown} v
 */
const words = (v) => {
  if (v == null || v === '') return null;
  const s = String(v);
  if (hasOwnWords(s)) return sayCode(s);
  if (!/^[A-Z][A-Z0-9_]*$/.test(s)) return s;
  return sayCode(s);
};
/** A status as a tag: the house's word for it, or the server's, as words. @param {{ status: string | null | undefined }} props */
const StatusTag = ({ status }) => (
  <Tag status={status || undefined}>{status && !STATUS[status] ? words(status) : undefined}</Tag>
);
const BAN_CHOICES = [
  { value: 'BAN_24H', label: '24 hours' },
  { value: 'BAN_1W', label: '1 week' },
  { value: 'BAN_INDEF', label: 'Until lifted' },
];

const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `credit-${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** One fact in a block's list of facts. @param {{ label: string, value: import('react').ReactNode }} props */
function Fact({ label, value }) {
  return (<><dt>{label}</dt><dd>{value ?? '—'}</dd></>);
}

/**
 * A group of facts (`facts`) or a list of things (otherwise), under its name.
 * @param {{ title: string, facts?: boolean, children: import('react').ReactNode }} props
 */
function Block({ title, facts = false, children }) {
  return (
    <section className="grid gap-2">
      <h3 className="i-caption">{title}</h3>
      <div className={`rounded-[var(--r4)] border border-[var(--line)] bg-[var(--surface)] ${facts ? 'p-4' : 'px-4 py-1'}`}>
        {facts ? <dl className="i-kv">{children}</dl> : children}
      </div>
    </section>
  );
}

/** One thing in a block's list. @param {{ title: import('react').ReactNode, meta?: import('react').ReactNode, end?: import('react').ReactNode }} props */
function Item({ title, meta, end }) {
  return (
    <div className="i-row">
      <div className="i-row__main">
        <span className="i-row__title">{title}</span>
        {meta && <span className="i-row__meta">{meta}</span>}
      </div>
      {end && <div className="i-row__end">{end}</div>}
    </div>
  );
}

/**
 * @param {object} props
 * @param {number} props.userId
 * @param {any} [props.summary]   the row from the list of people
 * @param {() => void} props.onClose
 */
/** "5 good · 2 bad"; a count the server did not send is a dash, never 0; null when no review figures came at all. */
export function reviewsText(user) {
  return user.positiveReviews != null ? `${user.positiveReviews} good · ${user.negativeReviews ?? '—'} bad` : null;
}

export default function UserDetailDrawer({ userId, summary = null, onClose }) {
  const qc = useQueryClient();
  const rights = useRights();
  const [dialog, setDialog] = useState(/** @type {null | 'credit' | 'role' | 'ban' | 'unban' | 'risk'} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [part, setPart] = useState(/** @type {'record' | 'activity'} */ ('record'));
  const [changed, setChanged] = useState(/** @type {Record<string, any>} */ ({}));
  const [amount, setAmount] = useState('');
  const [role, setRole] = useState('USER');
  // Once somebody leads the team, the server sends administrators to its page.
  const [onTeamPage, setOnTeamPage] = useState(false);
  const [banAction, setBanAction] = useState('BAN_24H');
  const [tier, setTier] = useState('STANDARD');
  // A credit sent whose outcome is not known yet: resent only as it was (same
  // key, amount and reason), even after the drawer was closed and opened.
  const [pending, setPending] = useState(() => pendingCredit(userId));
  const amountId = useId();

  const detail = useQuery({
    queryKey: ['compliance', 'user-detail', userId],
    queryFn: () => api.users.detail(userId),
    enabled: !!userId,
    retry: false,
  });
  const record = readUserDetail(detail.data);
  /** What is known now: the list's row, the full record, then what this drawer changed. */
  const who = { ...(summary || {}), ...(record?.user || {}), ...changed };

  const done = (/** @type {string} */ message, /** @type {Record<string, any>} */ facts = {}) => {
    setChanged((c) => ({ ...c, ...facts }));
    setDialog(null);
    qc.invalidateQueries({ queryKey: ['compliance', 'users'] });
    qc.invalidateQueries({ queryKey: ['compliance', 'user-detail', userId] });
    toast.success(message);
  };
  const failed = (/** @type {string} */ permission) => (/** @type {any} */ e) => { rights.heard(permission, e); setError(e.message); };

  const credit = useMutation({
    mutationFn: /** @param {import('@/lib/creditFlow').CreditAttempt} a */ (a) => api.users.credit(userId, a.amount, { reason: a.reason, idempotencyKey: a.key }),
    onSuccess: (data) => {
      const o = creditOutcome({ body: data });
      if (o.kind === 'done') {
        settleCredit(userId);
        setPending(null);
        setAmount('');
        done(o.message);
      } else {
        setPending(pendingCredit(userId));
        setError(o.message);
      }
    },
    onError: (e) => {
      const o = creditOutcome({ error: e });
      if (o.settled) { settleCredit(userId); setPending(null); } else setPending(pendingCredit(userId));
      if (o.kind === 'refused') rights.heard('fees.manage', e);
      setError(o.message);
    },
  });
  /** @param {string} reason */
  const sendCredit = (reason) => {
    const amountText = pending ? pending.amount : creditAmount(amount);
    if (!amountText) return undefined;
    const attempt = beginCredit(userId, amountText, pending ? pending.reason : reason, newKey);
    setPending(attempt);
    return credit.mutateAsync(attempt).catch(() => undefined);
  };
  const changeRole = useMutation({
    mutationFn: /** @param {string} reason */ (reason) => api.users.changeRole(userId, role, reason),
    onSuccess: (data) => done(data?.message || 'Role changed', { role: data?.data?.newRole || role }),
    onError: (e) => { setOnTeamPage(/** @type {any} */ (e)?.code === 'USE_AZAMAN_TEAM'); failed('users.role_change')(e); },
  });
  const ban = useMutation({
    mutationFn: /** @param {{ action: string, reason?: string }} v */ (v) => api.users.ban(userId, v.action, v.reason),
    onSuccess: (data, v) => done(data?.message || 'Done', {
      banStatus: data?.data?.banStatus ?? (v.action === 'UNBAN' ? 'ACTIVE' : who.banStatus),
      banUntil: data?.data?.banUntil ?? null,
    }),
    onError: (e, v) => failed(v.action === 'UNBAN' ? 'users.unban' : 'users.ban')(e),
  });
  const risk = useMutation({
    mutationFn: () => api.users.setRiskTier(userId, tier),
    onSuccess: (data) => done(data?.message || 'Risk tier set', { withdrawalRiskTier: data?.user?.withdrawalRiskTier || tier }),
    onError: failed('users.risk_tier'),
  });

  const open = (/** @type {'credit' | 'role' | 'ban' | 'unban' | 'risk'} */ d) => {
    setError(null);
    setOnTeamPage(false);
    if (d === 'role') setRole(who.role || 'USER');
    if (d === 'risk') setTier(who.withdrawalRiskTier || 'STANDARD');
    if (d === 'ban') setBanAction('BAN_24H');
    setDialog(d);
  };
  const usdcShown = usdcOn();
  const name = who.displayName || (who.username ? `@${who.username}` : `User ${userId}`);
  const banned = who.banStatus && who.banStatus !== 'ACTIVE';
  const [kycTone, kycLabel] = KYC_TAG[who.kycStatus] || ['neutral', who.kycStatus ? `KYC ${who.kycStatus}` : 'KYC not sent'];
  const amountText = pending ? pending.amount : creditAmount(amount);

  /** @type {Array<{ key: 'credit' | 'role' | 'ban' | 'unban' | 'risk', label: string, icon: any, perm: string, danger?: boolean }>} */
  const ACTIONS = [
    ...(usdcShown || pending ? [{ key: /** @type {const} */ ('credit'), label: usdcShown ? 'Credit USDC' : 'Finish an earlier credit', icon: HandCoins, perm: 'fees.manage' }] : []),
    { key: 'role', label: 'Change role', icon: UserCog, perm: 'users.role_change' },
    { key: 'risk', label: 'Set risk tier', icon: Gauge, perm: 'users.risk_tier' },
    banned
      ? { key: 'unban', label: 'Lift ban', icon: ShieldCheck, perm: 'users.unban' }
      : { key: 'ban', label: 'Ban', icon: Ban, perm: 'users.ban', danger: true },
  ];
  const refusedNotes = ACTIONS.filter((a) => !rights.can(a.perm)).map((a) => `${a.label}: ${rights.why(a.perm)}`);

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="!max-w-lg flex flex-col overflow-y-auto">
        <SheetHeader className="gap-3 p-5 pr-12">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 flex-none place-items-center overflow-hidden rounded-full bg-[var(--surface-sunk)] text-[15px] font-semibold text-[var(--text-2)]">
              {safeUrl(record?.user.profilePictureUrl)
                ? <img src={/** @type {string} */ (safeUrl(record?.user.profilePictureUrl))} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                : (who.username || '?')[0]?.toUpperCase()}
            </div>
            <div className="min-w-0">
              <SheetTitle className="truncate">{name}</SheetTitle>
              <SheetDescription className="truncate">{[who.email, who.azamanId, `ID ${userId}`].filter(Boolean).join(' · ')}</SheetDescription>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {who.role && <Tag tone="neutral" dot={false}>{ROLE_LABEL[who.role] || words(who.role)}</Tag>}
            <Tag tone={kycTone}>{kycLabel}</Tag>
            {who.banStatus && <Tag tone={BAN_TONE[who.banStatus] || 'neutral'}>{BAN_LABELS[who.banStatus] || words(who.banStatus)}{who.banUntil ? ` until ${moment(who.banUntil)}` : ''}</Tag>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ACTIONS.filter((a) => rights.can(a.perm)).map((a) => (
              <Button key={a.key} size="sm" icon={a.icon} variant={a.danger ? 'danger' : 'secondary'} onClick={() => open(a.key)}>{a.label}</Button>
            ))}
            <Button size="sm" variant="ghost" icon={Copy} onClick={() => { navigator.clipboard?.writeText(String(userId)).then(() => toast.success('User ID copied'), () => toast.error('Could not copy')); }}>Copy ID</Button>
          </div>
          <Segmented ariaLabel="About this person" options={[{ value: 'record', label: 'Record' }, { value: 'activity', label: 'Activity' }]} value={part} onChange={(/** @type {string} */ x) => setPart(x === 'activity' ? 'activity' : 'record')} />
          {refusedNotes.length > 0 && <p className="i-small">{refusedNotes.join(' ')}</p>}
        </SheetHeader>

        <div className="grid flex-1 content-start gap-5 p-5">
          {part === 'activity' ? <PersonActivity userId={userId} /> : detail.isLoading ? (
            <div className="grid gap-2">{[0, 1, 2].map((i) => <Skel key={i} h={70} />)}</div>
          ) : detail.isError || !record ? (
            <>
              <Failed inline title={detail.isError ? `Their full record could not be loaded: ${failureText(detail.error)}` : 'Their full record came back in a shape this page does not read.'}
                onRetry={() => detail.refetch()} />
              {summary && (
                <Block title="From the list" facts>
                  {usdcShown && <Fact label="Available balance" value={usdc(summary.availableBalance)} />}
                  <Fact label="AZM points" value={summary.azmBalance != null ? summary.azmBalance.toLocaleString('en-US') : null} />
                  <Fact label="Trades completed" value={summary.tradesCompleted} />
                  <Fact label="Completion rate" value={summary.completionRate != null ? `${summary.completionRate.toFixed(1)}%` : null} />
                  <Fact label="Strikes" value={summary.strikeCount} />
                  <Fact label="Joined" value={day(summary.createdAt)} />
                  <Fact label="Last signed in" value={moment(summary.lastLoginAt) || 'Never'} />
                </Block>
              )}
            </>
          ) : (
            <>
              <Block title={usdcShown ? 'Balances (USDC)' : 'Balances'} facts>
                {usdcShown ? <>
                  <Fact label="Available" value={usdc(record.user.availableBalance)} />
                  <Fact label="Held in escrow" value={usdc(record.user.escrowLockedBalance)} />
                  <Fact label="Held in disputes" value={usdc(record.user.disputeEscrowBalance)} />
                </> : <Fact label="Cedi balance" value={null} />}
                <Fact label="AZM points" value={record.user.azmBalance != null ? record.user.azmBalance.toLocaleString('en-US') : null} />
              </Block>
              <Block title="Risk" facts>
                <Fact label="Withdrawal risk tier" value={RISK_LABEL[who.withdrawalRiskTier] || who.withdrawalRiskTier} />
                <Fact label="Strikes" value={record.user.strikeCount} />
                <Fact label="Cancellation abuse" value={record.user.cancellationAbuseCount} />
                <Fact label="Completion rate" value={record.user.completionRate != null ? `${record.user.completionRate.toFixed(1)}%` : null} />
              </Block>
              <Block title="Identity" facts>
                <Fact label="Legal name" value={record.user.legalName || 'Not sent'} />
                <Fact label="ID" value={record.user.idType
                  ? <>{words(record.user.idType)}{record.user.idNumber ? <> <span className="i-code text-[var(--text-2)]">····{record.user.idNumber.slice(-4)}</span></> : null}</>
                  : 'Not sent'} />
                <Fact label="Phone" value={record.user.phoneNumber ? `${record.user.phoneNumber}${record.user.phoneVerified ? ' (verified)' : ' (not verified)'}` : 'Not sent'} />
                <Fact label="Country" value={record.user.country} />
                <Fact label="Joined" value={day(record.user.createdAt)} />
                <Fact label="Last signed in" value={moment(record.user.lastLoginAt) || 'Never'} />
              </Block>
              <Block title="Trading" facts>
                <Fact label="Trades completed" value={record.user.tradesCompleted} />
                <Fact label="Reviews" value={reviewsText(record.user)} />
                {(who.role === 'VENDOR' || who.role === 'ADMIN') && <>
                  <Fact label="Vendor level" value={words(record.user.vendorLevel)} />
                  {usdcShown && <Fact label="Volume" value={usdc(record.user.totalVolumeUsdc)} />}
                  {usdcShown && <Fact label="Profit" value={usdc(record.user.totalProfitUsdc)} />}
                </>}
              </Block>
              {record.transactions && (
                <Block title={`Recent transactions (${record.transactions.length})`}>
                  {record.transactions.length ? (
                    <div className="i-rows">
                      {record.transactions.map((t) => (
                        <Item key={t.id} title={words(t.type) || 'Transaction'} meta={moment(t.createdAt)}
                          end={<><span className="i-num text-[14px] font-medium text-[var(--text)]">{usdcShown ? usdc(t.amountUsdc) ?? '—' : '—'}</span> <StatusTag status={t.status} /></>} />
                      ))}
                    </div>
                  ) : <p className="i-small py-3">None.</p>}
                </Block>
              )}
              {record.disputes && (
                <Block title={`Disputes (${record.disputes.length})`}>
                  {record.disputes.length ? (
                    <div className="i-rows">
                      {record.disputes.map((d) => (
                        <Item key={d.id} title={<>Trade <span className="i-num">#{d.tradeId ?? '?'}</span></>}
                          meta={[day(d.createdAt), d.reason].filter(Boolean).join(' · ') || undefined}
                          end={<Tag tone="neutral">{words(d.status) || 'Unknown'}</Tag>} />
                      ))}
                    </div>
                  ) : <p className="i-small py-3">None.</p>}
                </Block>
              )}
              {record.actions && (
                <Block title={`What admins did (${record.actions.length})`}>
                  {record.actions.length ? (
                    <div className="i-rows">
                      {record.actions.map((a) => (
                        <Item key={a.id} title={words(a.action) || 'An action'} meta={moment(a.createdAt)}
                          end={a.adminName ? <span className="i-small">by {a.adminName}</span> : null} />
                      ))}
                    </div>
                  ) : <p className="i-small py-3">Nothing recorded.</p>}
                </Block>
              )}
            </>
          )}
        </div>

        <DecisionDialog
          open={dialog === 'credit'}
          onClose={() => setDialog(null)}
          title={`Credit ${name}`}
          body="Adds USDC to their available balance, funded from platform equity. It is written to the ledger and the audit log, and cannot be undone here."
          reason={pending ? null : 'required'}
          reasonLabel="Why"
          confirmLabel={pending ? `Send the same credit of ${creditLabel(pending.amount)} USDC again` : amountText ? `Credit ${creditLabel(amountText)} USDC` : 'Credit'}
          disabled={!amountText}
          pending={credit.isPending}
          error={error}
          onConfirm={sendCredit}
        >
          {pending ? (
            <div role="status" className="i-banner i-banner--hold">
              <Clock size={16} strokeWidth={1.75} aria-hidden />
              <div className="i-banner__body grid gap-1">
                <span>{`A credit of ${creditLabel(pending.amount)} USDC to ${name} was sent and its outcome is not known yet.`}</span>
                <span>{`Reason sent: ${pending.reason}`}</span>
                <span>Sending it again uses the same key, amount and reason, so the server can never credit it twice.</span>
              </div>
            </div>
          ) : (
            <div className="f-field">
              <label htmlFor={amountId}>Amount in USDC</label>
              <Input id={amountId} className="i-num" inputMode="decimal" placeholder="50.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          )}
        </DecisionDialog>

        <DecisionDialog
          open={dialog === 'role'}
          onClose={() => setDialog(null)}
          title={`Change ${name}'s role`}
          body={role === 'ADMIN'
            ? 'The admin role opens the admin portal to them. They are signed out everywhere and sign in again with the new role.'
            : 'They are signed out everywhere and sign in again with the new role.'}
          confirmLabel={`Make ${(ROLE_LABEL[role] || words(role) || role).toLowerCase()}`}
          tone={role === 'ADMIN' ? 'danger' : 'primary'}
          reason="required"
          reasonLabel="Why"
          disabled={role === who.role}
          pending={changeRole.isPending}
          error={error}
          onConfirm={(reason) => changeRole.mutateAsync(reason).catch(() => undefined)}
        >
          <Segmented ariaLabel="Role" options={ROLES.map((r) => ({ value: r, label: r === who.role ? `${ROLE_LABEL[r] || r} (now)` : ROLE_LABEL[r] || r }))} value={role} onChange={(/** @type {string} */ r) => { setRole(r); setError(null); setOnTeamPage(false); }} />
          {onTeamPage && <Link to="/control-plane/workforce" className="i-link">Open Staff and access</Link>}
        </DecisionDialog>

        <DecisionDialog
          open={dialog === 'ban'}
          onClose={() => setDialog(null)}
          title={`Ban ${name}`}
          body="They cannot use Azaman while banned and are disconnected now. They are told, with your reason."
          reason="optional"
          reasonLabel="Reason (they will read this)"
          confirmLabel="Ban"
          tone="danger"
          pending={ban.isPending}
          error={error}
          onConfirm={(reason) => ban.mutateAsync({ action: banAction, reason }).catch(() => undefined)}
        >
          <Segmented ariaLabel="How long" options={BAN_CHOICES} value={banAction} onChange={setBanAction} />
        </DecisionDialog>

        <DecisionDialog
          open={dialog === 'unban'}
          onClose={() => setDialog(null)}
          title={`Lift the ban on ${name}`}
          body="They can use Azaman again straight away and are told."
          confirmLabel="Lift ban"
          pending={ban.isPending}
          error={error}
          onConfirm={() => ban.mutateAsync({ action: 'UNBAN' }).catch(() => undefined)}
        />

        <DecisionDialog
          open={dialog === 'risk'}
          onClose={() => setDialog(null)}
          title={`Withdrawal risk tier for ${name}`}
          body={who.withdrawalRiskTier
            ? `Now ${RISK_LABEL[who.withdrawalRiskTier] || who.withdrawalRiskTier}. The tier changes how their withdrawals are checked.`
            : 'Their current tier is not known here (their full record did not load). The tier changes how their withdrawals are checked.'}
          confirmLabel="Set tier"
          disabled={tier === who.withdrawalRiskTier}
          pending={risk.isPending}
          error={error}
          onConfirm={() => risk.mutateAsync().catch(() => undefined)}
        >
          <Segmented ariaLabel="Risk tier" options={RISK_TIERS.map((t) => ({ value: t, label: RISK_LABEL[t] }))} value={tier} onChange={setTier} />
        </DecisionDialog>
      </SheetContent>
    </Sheet>
  );
}
