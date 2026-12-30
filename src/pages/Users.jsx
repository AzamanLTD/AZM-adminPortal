/**
 * Users & KYC: the people on Azaman, and the checks waiting on them.
 *
 *   GET  /api/admin/users?page=&search=&role=&kycStatus=&banStatus=   users.view
 *   GET  /api/admin/kyc/pending                         users.view
 *   POST /api/admin/kyc/approve   { userId }            users.kyc_approve
 *   POST /api/admin/kyc/reject    { userId, reason? }   users.kyc_reject
 *   GET  /api/vendor/applications?status=PENDING        users.view (each carries the applicant's account)
 *   POST /api/vendor/applications/:id/review { decision: APPROVED|REJECTED, reason? }  admin
 *   GET  /api/admin/trade-accounts/pending              trades.view
 *   POST /api/admin/trade-accounts/:id/approve|reject   trades.account_approve
 * A person's own page is pages/Person.jsx; what an administrator does to the
 * account is the drawer (components/UserDetailDrawer.jsx).
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { keepWhilePaging } from '@/lib/readers/ops.hooks';
import { toast } from 'sonner';
import {
  BadgeCheck, Copy, CreditCard, Eye, History, RefreshCw, ShieldCheck, ShieldX,
  Store, UserCheck, UserCog, Users as UsersIcon, UserX,
} from '@/components/icons';
import api from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import { Button, Card, Segmented, Skel, Tag, TableSkeleton } from '@/components/forge';
import { Empty, Failed, PageHead, refusedBy } from '@/components/kit';
import {
  Do, Dots, Find, Over, Pages, Pair, Row, Rows, Says, Sift, Who,
} from '@/components/rows/Rows';
import UserDetailDrawer from '@/components/UserDetailDrawer';
import { DocPreview } from '@/components/compliance/DocPreview';
import { PaperPreview } from '@/components/compliance/PaperPreview';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import {
  BAN_LABELS, countLabel, day, failureText, readKycPending, readTradeAccounts, readUsersPage,
  readVendorApplications, refusalOf, usdc,
} from '@/lib/readers/compliance';
import { age } from '@/lib/readers/ops';
import { refreshQueueBadges } from '@/lib/readers/queueCounts';

const TABS = ['users', 'kyc'];
const LEGACY_TABS = [...TABS, 'vendors', 'trade-accounts'];
const ROLE_LABEL = { USER: 'User', VENDOR: 'Vendor', ADMIN: 'Admin' };
/** Server words a person reads that do not come out right as a sentence. */
const SAID = {
  MTN_MOMO: 'MTN MoMo', VODAFONE_CASH: 'Vodafone Cash', AIRTELTIGO_MONEY: 'AirtelTigo Money', TELECEL_CASH: 'Telecel Cash',
  GHANA_CARD: 'Ghana Card', NATIONAL_ID: 'National ID', DRIVERS_LICENSE: "Driver's licence", DRIVERS_LICENCE: "Driver's licence",
};
/**
 * A server enum as words: `BANK_TRANSFER` becomes "Bank transfer". Anything
 * that is not an enum is shown as it was sent.
 * @param {unknown} v
 */
const words = (v) => {
  if (v == null || v === '') return null;
  const s = String(v);
  if (SAID[s]) return SAID[s];
  if (!/^[A-Z][A-Z0-9_]*$/.test(s)) return s;
  const t = s.replace(/_/g, ' ').toLowerCase();
  return t[0].toUpperCase() + t.slice(1);
};
/** An account detail's name as words: `accountNumber` becomes "Account number". @param {string} k */
const keyWords = (k) => {
  const t = k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : k;
};
const KYC_TAG = { UNVERIFIED: ['neutral', 'Not checked'], PENDING: ['warn', 'Waiting'], VERIFIED: ['ok', 'Verified'], REJECTED: ['bad', 'Rejected'] };
const BAN_TONE = { ACTIVE: 'ok', BANNED_24H: 'warn', BANNED_1W: 'warn', BANNED_INDEF: 'bad' };

/** @param {{ status: string | null }} props */
const KycTag = ({ status }) => {
  const [tone, label] = KYC_TAG[status] || ['neutral', status || 'Not sent'];
  return <Tag tone={tone}>{label}</Tag>;
};

/** @param {string} text @param {string} what */
const copy = (text, what) => {
  const no = () => toast.error('This browser would not copy it.');
  if (!navigator.clipboard) no();
  else navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), no);
};

function useInvalidate() {
  const qc = useQueryClient();
  return (/** @type {string[]} */ ...keys) => {
    keys.forEach((k) => qc.invalidateQueries({ queryKey: ['compliance', k] }));
    qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
    // An identity decision changes what the menu's KYC badge counts.
    if (keys.includes('kyc')) refreshQueueBadges(qc, 'kyc');
  };
}

/**
 * A failed list: a refusal says so and names the right it needs (the
 * server's own, else `right`), anything else can be tried again.
 * @param {{ query: { error: any, refetch: () => void }, what: string, right?: string }} props
 */
export function ListFailed({ query, what, right }) {
  const refused = refusalOf(query.error);
  return (
    <Card><Failed title={refused ? `You cannot see ${what}. ${refusedBy(query.error, right)}` : `${what[0].toUpperCase()}${what.slice(1)} could not be loaded.`}
      body={failureText(query.error)} onRetry={refused ? undefined : () => query.refetch()} /></Card>
  );
}

// ── People ───────────────────────────────────────────────────────────────────

const ROLE_MARK = { VENDOR: [Store, 'trade', 'Vendor'], ADMIN: [ShieldCheck, 'system', 'Azaman administrator'] };
const NO_FILTER = { role: '', kycStatus: '', banStatus: '' };

/** What is out of the ordinary about somebody, and what waits on us. @param {{ u: any, onIds: () => void }} props */
function StandingOf({ u, onIds }) {
  const banned = u.banStatus && u.banStatus !== 'ACTIVE';
  const until = banned && u.banStatus !== 'BANNED_INDEF' ? day(u.banUntil) : null;
  return (
    <Says>
      {u.kycStatus === 'PENDING' && <Do icon={BadgeCheck} tone="hold" onClick={onIds} label={`Check the ID of ${u.username}`}>Check ID</Do>}
      {banned && <Tag tone="bad">{until ? `Banned until ${until}` : (BAN_LABELS[u.banStatus] || words(u.banStatus))}</Tag>}
      {u.kycStatus === 'REJECTED' && <Tag tone="neutral">ID refused</Tag>}
    </Says>
  );
}

/**
 * @param {object} props
 * @param {any} props.query
 * @param {number} props.page
 * @param {(p: number) => void} props.setPage
 * @param {string} props.search
 * @param {(s: string) => void} props.setSearch
 * @param {typeof NO_FILTER} props.only
 * @param {(o: typeof NO_FILTER) => void} props.setOnly
 * @param {(u: any) => void} props.onOpen
 * @param {(u: any) => void} props.onManage
 * @param {() => void} props.onIds
 */
function People({ query, page, setPage, search, setSearch, only, setOnly, onOpen, onManage, onIds }) {
  const read = readUsersPage(query.data);
  const sifted = Boolean(search || Object.values(only).some(Boolean));
  const group = (/** @type {keyof typeof NO_FILTER} */ key, /** @type {string} */ name, /** @type {Array<[string, string]>} */ options) => ({
    key, name, value: only[key], options: options.map(([value, label]) => ({ value, label })),
    onChange: (/** @type {string} */ v) => { setOnly({ ...only, [key]: v }); setPage(1); },
  });
  return (
    <div className="i-stack">
      <Over>
        <Find value={search} name="Search people" placeholder="Name, email or Azaman ID" onChange={(v) => { setSearch(v); setPage(1); }} />
        <Sift groups={[
          group('role', 'What they are', [['', 'Anyone'], ['USER', 'Customers'], ['VENDOR', 'Vendors'], ['ADMIN', 'Administrators']]),
          group('kycStatus', 'Identity', [['', 'Any'], ['VERIFIED', 'Checked'], ['PENDING', 'Waiting'], ['REJECTED', 'Refused'], ['UNVERIFIED', 'Not sent']]),
          group('banStatus', 'Standing', [['', 'Any'], ['ACTIVE', 'Not banned'], ['BANNED_24H', 'Banned a day'], ['BANNED_1W', 'Banned a week'], ['BANNED_INDEF', 'Banned for good']]),
        ]} />
      </Over>
      {query.isError && !query.data ? <ListFailed query={query} what="people" />
        : query.isLoading ? <Card><TableSkeleton rows={8} cols={4} /></Card>
        : !read ? <Card><Failed title="The list of people came back in a shape this page does not read." onRetry={() => query.refetch()} /></Card>
        : read.users.length === 0 ? (
          <Card><Empty icon={UsersIcon} title={sifted ? 'Nobody matches that' : 'Nobody has signed up yet'}
            body={sifted ? 'Try part of a name, an email or an Azaman ID, or take a filter away.' : undefined} /></Card>
        ) : (
          <Rows name="People" testId="users-table" busy={query.isPlaceholderData} head={['Person', 'On Azaman', usdcOn() && 'Balance', 'To do'].filter(Boolean)}>
            {read.users.map((u) => {
              const [mark, tone, markName] = ROLE_MARK[u.role] || [];
              const here = age(u.lastLoginAt);
              return (
                <Row key={u.id} onOpen={() => onOpen(u)}>
                  <Who name={u.displayName || `@${u.username}`} letters={u.displayName || u.username} src={u.picture} mark={mark} tone={tone} markName={markName}
                    onOpen={() => onOpen(u)}
                    detail={u.email || 'No email'} after={u.displayName ? <span className="rw-who__also">@{u.username}</span> : null} />
                  <Pair main={here ? `Here ${here} ago` : null} sub={`Joined ${day(u.createdAt) ?? '—'}`} />
                  {usdcOn() && <Pair figure main={usdc(u.availableBalance) ?? '—'} />}
                  <StandingOf u={u} onIds={onIds} />
                  <Dots of={u.displayName || `@${u.username}`} items={[
                    { label: 'Everything under them', icon: Eye, onClick: () => onOpen(u) },
                    { label: 'Manage the account', icon: UserCog, onClick: () => onManage(u) },
                    { label: 'What was done to it', icon: History, to: `/audit-log?about=${u.id}` },
                    u.azamanId && { label: 'Copy the Azaman ID', why: u.azamanId, icon: Copy, onClick: () => copy(u.azamanId, 'Azaman ID') },
                    u.email && { label: 'Copy the email', why: u.email, icon: Copy, onClick: () => copy(u.email, 'Email') },
                  ]} />
                </Row>
              );
            })}
          </Rows>
        )}
      {read && read.users.length > 0 && (
        <Pages page={read.page} pages={read.totalPages} busy={query.isFetching} onPage={setPage}
          says={`${read.total.toLocaleString('en-US')} ${sifted ? 'found' : read.total === 1 ? 'person' : 'people'}${read.totalPages > 1 ? ` · page ${read.page} of ${read.totalPages}` : ''}`} />
      )}
    </div>
  );
}

// ── KYC ──────────────────────────────────────────────────────────────────────

/** @param {{ query: any, rights: ReturnType<typeof useRights> }} props */
function KycQueue({ query, rights }) {
  const invalidate = useInvalidate();
  const [target, setTarget] = useState(/** @type {null | { app: any, decision: 'approve' | 'reject' }} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const decide = useMutation({
    mutationFn: /** @param {{ id: number, decision: 'approve' | 'reject', reason?: string }} v */ (v) => (
      v.decision === 'approve' ? api.kyc.approve(v.id) : api.kyc.reject(v.id, v.reason)),
    onSuccess: (data, v) => {
      invalidate('kyc', 'users');
      setTarget(null);
      toast.success(data?.message || (v.decision === 'approve' ? 'KYC approved' : 'KYC rejected'));
    },
    onError: (e, v) => { rights.heard(v.decision === 'approve' ? 'users.kyc_approve' : 'users.kyc_reject', e); setError(e.message); },
  });
  const read = readKycPending(query.data);

  if (query.isError && !query.data) return <ListFailed query={query} what="the KYC queue" />;
  if (query.isLoading) return <div className="grid gap-3">{[0, 1].map((i) => <Skel key={i} h={180} />)}</div>;
  if (!read) return <Card><Failed title="The KYC queue came back in a shape this page does not read." onRetry={() => query.refetch()} /></Card>;
  if (!read.rows.length) return <Card><Empty icon={BadgeCheck} title="Nobody is waiting for a KYC check" body="People appear here when they send their ID." /></Card>;

  const app = target?.app;
  return (
    <div className="grid gap-3" data-testid="kyc-queue">
      {read.rows.map((k) => (
        <Card key={k.id} className="grid gap-4 p-5 md:grid-cols-[1fr_auto]">
          <div className="grid min-w-0 gap-4">
            <div className="grid gap-1">
              <h3 className="i-h3">{k.legalName || 'Legal name not sent'}</h3>
              <p className="i-small">@{k.username}{k.email ? ` · ${k.email}` : ''} · account made {day(k.createdAt) ?? '—'}</p>
              <p className="i-text">
                {words(k.idType) || 'ID type not sent'} · {k.idNumber ? <span className="i-code">{k.idNumber}</span> : 'number not sent'}
              </p>
            </div>
            <div className="grid max-w-md grid-cols-2 gap-2">
              <PaperPreview of={`user:${k.id}:front`} url={k.idImageFront} label={`${k.legalName || k.username}: ID front`} height={110} />
              <PaperPreview of={`user:${k.id}:back`} url={k.idImageBack} label={`${k.legalName || k.username}: ID back`} height={110} />
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-2 md:flex-col md:items-stretch">
            {rights.can('users.kyc_approve')
              ? <Button icon={ShieldCheck} onClick={() => { setError(null); setTarget({ app: k, decision: 'approve' }); }}>Approve</Button>
              : <span className="i-small max-w-[220px]">{rights.why('users.kyc_approve')}</span>}
            {rights.can('users.kyc_reject')
              ? <Button variant="danger" icon={ShieldX} onClick={() => { setError(null); setTarget({ app: k, decision: 'reject' }); }}>Reject</Button>
              : <span className="i-small max-w-[220px]">{rights.why('users.kyc_reject')}</span>}
          </div>
        </Card>
      ))}
      {read.hasMore && <p className="i-small">Showing the newest {read.rows.length}; more are waiting behind them.</p>}
      <DecisionDialog
        open={target?.decision === 'approve'}
        onClose={() => setTarget(null)}
        title={`Approve ${app?.legalName || `@${app?.username}`}`}
        body="Their identity is marked verified. They are signed out everywhere and will need to sign in again."
        confirmLabel="Approve KYC"
        pending={decide.isPending}
        error={error}
        onConfirm={() => app && decide.mutateAsync({ id: app.id, decision: 'approve' }).catch(() => undefined)}
      />
      <DecisionDialog
        open={target?.decision === 'reject'}
        onClose={() => setTarget(null)}
        title={`Reject ${app?.legalName || `@${app?.username}`}`}
        body="They are told it was not approved, with your reason, and can send their ID again."
        reason="required"
        reasonLabel="Why it is rejected (they will read this)"
        confirmLabel="Reject KYC"
        tone="danger"
        pending={decide.isPending}
        error={error}
        onConfirm={(reason) => app && decide.mutateAsync({ id: app.id, decision: 'reject', reason }).catch(() => undefined)}
      />
    </div>
  );
}

// ── Vendor applications ──────────────────────────────────────────────────────

/** @param {{ query: any }} props */
function VendorQueue({ query }) {
  const invalidate = useInvalidate();
  const [target, setTarget] = useState(/** @type {null | { app: any, decision: 'APPROVED' | 'REJECTED' }} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const review = useMutation({
    mutationFn: /** @param {{ id: string, decision: 'APPROVED' | 'REJECTED', reason?: string }} v */ (v) => api.vendors.review(v.id, v.decision, v.reason),
    onSuccess: (_d, v) => { invalidate('vendor-apps', 'users'); setTarget(null); toast.success(v.decision === 'APPROVED' ? 'Vendor application approved' : 'Vendor application rejected'); },
    onError: (e) => setError(e.message),
  });
  const read = readVendorApplications(query.data);

  // The applications carry each applicant's account: the server shows them
  // to admins with users.view only, and a refusal says so.
  if (query.isError && !query.data) return <ListFailed query={query} what="vendor applications" right="users.view" />;
  if (query.isLoading) return <div className="grid gap-3">{[0, 1].map((i) => <Skel key={i} h={190} />)}</div>;
  if (!read) return <Card><Failed title="Vendor applications came back in a shape this page does not read." onRetry={() => query.refetch()} /></Card>;
  if (!read.rows.length) return <Card><Empty icon={Store} title="No vendor applications waiting" /></Card>;

  const app = target?.app;
  return (
    <div className="grid gap-3" data-testid="vendor-queue">
      {read.rows.map((a) => (
        <Card key={a.id} className="grid gap-4 p-5 md:grid-cols-[1fr_auto]">
          <div className="grid min-w-0 gap-4">
            <div className="grid gap-1">
              <h3 className="i-h3">{a.legalName || 'Legal name not sent'}</h3>
              <p className="i-small">
                {a.user?.username ? `@${a.user.username}` : 'Account not sent'}{a.user?.email ? ` · ${a.user.email}` : ''} · applied {day(a.createdAt) ?? '—'}
              </p>
              <div className="i-text flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>{[a.addressCity, a.addressRegion, a.country].filter(Boolean).join(', ') || 'Address not sent'}</span>
                <span>ID: {words(a.idType) || '—'}</span>
                <span>Funds from: {words(a.sourceOfFunds) || '—'}</span>
                <span>Monthly volume: {words(a.monthlyVolumeEstimate) || '—'}</span>
                {a.user?.kycStatus && <span className="inline-flex items-center gap-1.5">KYC: <KycTag status={a.user.kycStatus} /></span>}
              </div>
            </div>
            <div className="grid max-w-2xl grid-cols-2 gap-2 sm:grid-cols-4">
              <PaperPreview of={`application:${a.id}:front`} url={a.idImageFront} label="ID front" height={96} />
              <PaperPreview of={`application:${a.id}:back`} url={a.idImageBack} label="ID back" height={96} />
              <PaperPreview of={`application:${a.id}:selfie`} url={a.selfieWithId} label="Selfie with ID" height={96} />
              <PaperPreview of={`application:${a.id}:address`} url={a.proofOfAddress} label="Proof of address" height={96} />
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-2 md:flex-col md:items-stretch">
            <Button icon={UserCheck} onClick={() => { setError(null); setTarget({ app: a, decision: 'APPROVED' }); }}>Approve</Button>
            <Button variant="danger" icon={UserX} onClick={() => { setError(null); setTarget({ app: a, decision: 'REJECTED' }); }}>Reject</Button>
          </div>
        </Card>
      ))}
      {read.total > read.rows.length && <p className="i-small">Showing {read.rows.length} of {read.total} waiting.</p>}
      <DecisionDialog
        open={target?.decision === 'APPROVED'}
        onClose={() => setTarget(null)}
        title={`Approve ${app?.legalName || 'this application'}`}
        body="They become a vendor and are signed out everywhere, to sign in again with the new role."
        confirmLabel="Approve application"
        pending={review.isPending}
        error={error}
        onConfirm={() => app && review.mutateAsync({ id: app.id, decision: 'APPROVED' }).catch(() => undefined)}
      />
      <DecisionDialog
        open={target?.decision === 'REJECTED'}
        onClose={() => setTarget(null)}
        title={`Reject ${app?.legalName || 'this application'}`}
        body="They are told it was rejected, with your reason, and may apply again."
        reason="required"
        reasonLabel="Why it is rejected (they will read this)"
        confirmLabel="Reject application"
        tone="danger"
        pending={review.isPending}
        error={error}
        onConfirm={(reason) => app && review.mutateAsync({ id: app.id, decision: 'REJECTED', reason }).catch(() => undefined)}
      />
    </div>
  );
}

// ── Trade accounts ───────────────────────────────────────────────────────────

/** @param {{ query: any, rights: ReturnType<typeof useRights> }} props */
function TradeAccountQueue({ query, rights }) {
  const invalidate = useInvalidate();
  const [target, setTarget] = useState(/** @type {null | { acc: any, decision: 'approve' | 'reject' }} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const decide = useMutation({
    mutationFn: /** @param {{ id: string, decision: 'approve' | 'reject', reason?: string }} v */ (v) => (
      v.decision === 'approve' ? api.tradeAccounts.approve(v.id) : api.tradeAccounts.reject(v.id, v.reason)),
    onSuccess: (data, v) => { invalidate('trade-accounts'); setTarget(null); toast.success(data?.message || (v.decision === 'approve' ? 'Trade account approved' : 'Trade account rejected')); },
    onError: (e) => { rights.heard('trades.account_approve', e); setError(e.message); },
  });
  const rows = readTradeAccounts(query.data);

  if (query.isError && !query.data) return <ListFailed query={query} what="trade accounts" />;
  if (query.isLoading) return <div className="grid gap-3">{[0, 1].map((i) => <Skel key={i} h={150} />)}</div>;
  if (!rows) return <Card><Failed title="Trade accounts came back in a shape this page does not read." onRetry={() => query.refetch()} /></Card>;
  if (!rows.length) return <Card><Empty icon={CreditCard} title="No trade accounts waiting" body="Vendors' payment accounts appear here when they add one." /></Card>;

  const may = rights.can('trades.account_approve');
  const acc = target?.acc;
  return (
    <div className="grid gap-3" data-testid="trade-account-queue">
      {rows.map((a) => (
        <Card key={a.id} className="grid gap-4 p-5 md:grid-cols-[1fr_200px_auto]">
          <div className="grid min-w-0 content-start gap-3">
            <div className="grid gap-1">
              <h3 className="i-h3">{words(a.methodType) || 'Method not sent'}</h3>
              <p className="i-small">{a.user?.username ? `@${a.user.username}` : 'Owner not sent'}{a.user?.email ? ` · ${a.user.email}` : ''} · added {day(a.createdAt) ?? '—'}</p>
            </div>
            {a.riskLevel && <div><Tag status={a.riskLevel} /></div>}
            {a.accountDetails ? (
              <dl className="i-kv">
                {Object.entries(a.accountDetails).map(([k, v]) => {
                  const text = typeof v === 'object' ? JSON.stringify(v) : String(v);
                  // Numbers to copy (an account, a phone) are codes; a name or a bank is words.
                  return (
                    <div key={k} className="contents">
                      <dt>{keyWords(k)}</dt>
                      <dd>{/\d/.test(text) ? <span className="i-code text-[var(--text-2)]">{text}</span> : text}</dd>
                    </div>
                  );
                })}
              </dl>
            ) : <p className="i-muted">No account details sent</p>}
          </div>
          <DocPreview url={a.verificationScreenshot} label="Proof screenshot" height={110} />
          <div className="flex flex-wrap items-start gap-2 md:flex-col md:items-stretch">
            {may ? (<>
              <Button icon={UserCheck} onClick={() => { setError(null); setTarget({ acc: a, decision: 'approve' }); }}>Approve</Button>
              <Button variant="danger" icon={UserX} onClick={() => { setError(null); setTarget({ acc: a, decision: 'reject' }); }}>Reject</Button>
            </>) : <span className="i-small max-w-[220px]">{rights.why('trades.account_approve')}</span>}
          </div>
        </Card>
      ))}
      <DecisionDialog
        open={target?.decision === 'approve'}
        onClose={() => setTarget(null)}
        title={`Approve ${words(acc?.methodType) || 'this'} account`}
        body="The vendor can then trade with this account. They are told."
        confirmLabel="Approve account"
        pending={decide.isPending}
        error={error}
        onConfirm={() => acc && decide.mutateAsync({ id: acc.id, decision: 'approve' }).catch(() => undefined)}
      />
      <DecisionDialog
        open={target?.decision === 'reject'}
        onClose={() => setTarget(null)}
        title={`Reject ${words(acc?.methodType) || 'this'} account`}
        body="The vendor is told it was not approved, with your reason."
        reason="optional"
        reasonLabel="Why (the vendor will read this)"
        confirmLabel="Reject account"
        tone="danger"
        pending={decide.isPending}
        error={error}
        onConfirm={(reason) => acc && decide.mutateAsync({ id: acc.id, decision: 'reject', reason }).catch(() => undefined)}
      />
    </div>
  );
}

/**
 * How things stand, in one sentence. A figure that is not known is not said.
 * @param {{ everyone: number | null, ids: number | null, idsWords: string | null, vendors?: number, accounts?: number }} n
 */
export function says({ everyone, ids, idsWords, vendors, accounts }) {
  const waiting = [
    ids ? `${idsWords} ${ids === 1 ? 'ID' : 'IDs'} to check` : null,
    vendors ? `${vendors} asking to be ${vendors === 1 ? 'a vendor' : 'vendors'}` : null,
    accounts ? `${accounts} trade ${accounts === 1 ? 'account' : 'accounts'}` : null,
  ].filter(Boolean);
  const all = everyone == null ? '' : `${everyone.toLocaleString('en-US')} ${everyone === 1 ? 'person' : 'people'}. `;
  if (waiting.length) return `${all}Waiting on you: ${waiting.join(', ')}.`;
  const known = ids != null && (!usdcOn() || (vendors != null && accounts != null));
  return known ? `${all}Nothing is waiting on you.` : all.trim() || 'Find a person, and decide the checks waiting on you.';
}

// ── The page ─────────────────────────────────────────────────────────────────

export default function Users() {
  const rights = useRights();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const legacy = usdcOn();
  const available = legacy ? LEGACY_TABS : TABS;
  const asked = searchParams.get('tab');
  const [selected, setTab] = useState(asked && available.includes(asked) ? asked : 'users');
  const tab = available.includes(selected) ? selected : 'users';
  const [page, setPage] = useState(1);
  // A link can name the tab and the person (/users?tab=kyc, /users?q=ama).
  const wanted = searchParams.get('q') || '';
  const [search, setSearch] = useState(wanted);
  const [debounced, setDebounced] = useState(wanted);
  const [only, setOnly] = useState(NO_FILTER);
  const [open, setOpen] = useState(/** @type {any} */ (null));

  // The page may already lie on the desk when such a link is followed.
  useEffect(() => { if (asked) setTab(available.includes(asked) ? asked : 'users'); }, [asked, available]);
  useEffect(() => { if (wanted) { setTab('users'); setPage(1); setOnly(NO_FILTER); setSearch(wanted); } }, [wanted]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const usersKey = ['compliance', 'users', page, debounced, only];
  const users = useQuery({
    queryKey: usersKey,
    queryFn: () => api.users.list(page, debounced, only),
    // Kept only while paging the same search: another search shows loading.
    placeholderData: keepWhilePaging(usersKey, 2),
  });
  const kyc = useQuery({ queryKey: ['compliance', 'kyc'], queryFn: () => api.kyc.pending() });
  const vendors = useQuery({ queryKey: ['compliance', 'vendor-apps'], enabled: legacy, queryFn: () => api.vendors.applications('PENDING') });
  const accounts = useQuery({ queryKey: ['compliance', 'trade-accounts'], enabled: legacy, queryFn: () => api.tradeAccounts.pending() });

  const people = readUsersPage(users.data);
  const kycRead = readKycPending(kyc.data);
  // Disabled queries may still expose cached results from an older build.
  const vendorRead = legacy ? readVendorApplications(vendors.data) : null;
  const accountRows = legacy ? readTradeAccounts(accounts.data) : null;
  const kycCount = kycRead ? (kycRead.total ?? kycRead.rows.length) : null;

  const plain = !debounced && !Object.values(only).some(Boolean);
  // How many there are in all, kept while the list is searched.
  const [everyone, setEveryone] = useState(/** @type {number | null} */ (null));
  useEffect(() => { if (plain && people && !users.isPlaceholderData) setEveryone(people.total); }, [plain, people, users.isPlaceholderData]);

  const idsWaiting = countLabel(kycCount, kycRead?.total == null && kycRead?.hasMore);
  const tabs = useMemo(() => [
    { value: 'users', label: 'People', count: everyone?.toLocaleString('en-US') },
    { value: 'kyc', label: 'IDs to check', count: idsWaiting },
    ...(legacy ? [
      { value: 'vendors', label: 'Vendors to be', count: vendorRead?.total },
      { value: 'trade-accounts', label: 'Trade accounts', count: accountRows?.length },
    ] : []),
  ], [everyone, idsWaiting, vendorRead, accountRows, legacy]);

  const refresh = () => {
    users.refetch();
    kyc.refetch();
    // Manual refetch bypasses the automatic query's enabled setting.
    if (legacy) {
      vendors.refetch();
      accounts.refetch();
    }
  };

  return (
    <>
      <PageHead
        title="Users and KYC"
        lede={says({ everyone, ids: kycCount, idsWords: idsWaiting, vendors: vendorRead?.total, accounts: accountRows?.length })}
        actions={<Button icon={RefreshCw} onClick={refresh}>Refresh</Button>}
      />

      <div className="i-stack">
        <Segmented ariaLabel="What to show" options={tabs} value={tab} onChange={setTab} />
        {tab === 'users' && (
          <People query={users} page={page} setPage={setPage} search={search} setSearch={setSearch} only={only} setOnly={setOnly}
            onOpen={(u) => navigate(`/users/${u.id}`)} onManage={setOpen} onIds={() => setTab('kyc')} />
        )}
        {tab === 'kyc' && <KycQueue query={kyc} rights={rights} />}
        {tab === 'vendors' && <VendorQueue query={vendors} />}
        {tab === 'trade-accounts' && <TradeAccountQueue query={accounts} rights={rights} />}
      </div>

      {open && <UserDetailDrawer userId={open.id} summary={open} onClose={() => setOpen(null)} />}
    </>
  );
}
