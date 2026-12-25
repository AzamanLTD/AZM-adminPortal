/**
 * Users & KYC: the people on Azaman, and the checks waiting on them.
 *
 *   GET  /api/admin/users?page=&search=                 users.view
 *   GET  /api/admin/kyc/pending                         users.view
 *   POST /api/admin/kyc/approve   { userId }            users.kyc_approve  (also makes the person a vendor)
 *   POST /api/admin/kyc/reject    { userId, reason? }   users.kyc_reject
 *   GET  /api/vendor/applications?status=PENDING        users.view (each carries the applicant's account)
 *   POST /api/vendor/applications/:id/review { decision: APPROVED|REJECTED, reason? }  admin
 *   GET  /api/admin/trade-accounts/pending              trades.view
 *   POST /api/admin/trade-accounts/:id/approve|reject   trades.account_approve
 * A person's own page is the drawer (components/UserDetailDrawer.jsx).
 */
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { keepWhilePaging } from '@/lib/readers/ops.hooks';
import { toast } from 'sonner';
import {
  BadgeCheck, ChevronLeft, ChevronRight, CreditCard, FileSearch, RefreshCw, Search, ShieldCheck, ShieldX,
  Store, UserCheck, Users as UsersIcon, UserX,
} from '@/components/icons';
import api from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import { Button, Card, Input, Segmented, Skel, Tag, TableSkeleton } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import UserDetailDrawer from '@/components/UserDetailDrawer';
import { DocPreview } from '@/components/compliance/DocPreview';
import { PaperPreview } from '@/components/compliance/PaperPreview';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import {
  BAN_LABELS, countLabel, day, failureText, readKycPending, readTradeAccounts, readUsersPage,
  readVendorApplications, refusalOf, usdc,
} from '@/lib/readers/compliance';
import { refreshQueueBadges } from '@/lib/readers/queueCounts';

const TABS = ['users', 'kyc', 'vendors', 'trade-accounts'];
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

/**
 * @param {object} props
 * @param {any} props.query
 * @param {number} props.page
 * @param {(p: number) => void} props.setPage
 * @param {string} props.search
 * @param {(s: string) => void} props.setSearch
 * @param {(u: any) => void} props.onOpen
 */
function People({ query, page, setPage, search, setSearch, onOpen }) {
  const read = readUsersPage(query.data);
  return (
    <div className="i-stack">
      <div className="relative w-full max-w-md">
        <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]" aria-hidden />
        <Input className="pl-9" placeholder="Search by username, email or legal name" value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search people" />
      </div>
      {query.isError && !query.data ? <ListFailed query={query} what="people" />
        : query.isLoading ? <Card><TableSkeleton rows={8} cols={6} /></Card>
        : !read ? <Card><Failed title="The list of people came back in a shape this page does not read." onRetry={() => query.refetch()} /></Card>
        : read.users.length === 0 ? (
          <Card><Empty icon={UsersIcon} title={search ? 'Nobody matches that search' : 'Nobody has signed up yet'}
            body={search ? 'Try part of a username, an email or a legal name.' : undefined} /></Card>
        ) : (
          <Card>
            <div className="i-table-wrap rounded-[inherit]">
              <table className="i-table" data-testid="users-table">
                <thead>
                  <tr><th>Person</th><th>Role</th><th>KYC</th><th>Account</th>{usdcOn() && <th data-numeric>Balance</th>}<th>Joined</th></tr>
                </thead>
                <tbody>
                  {read.users.map((u) => (
                    <tr key={u.id} className="cursor-pointer" onClick={() => onOpen(u)}>
                      <td className="py-2.5">
                        <button type="button" className="block min-w-0 text-left" onClick={(e) => { e.stopPropagation(); onOpen(u); }}>
                          <span className="block text-[14px] font-medium text-[var(--text)]">@{u.username}</span>
                          <span className="i-small block">{u.email || 'No email'}</span>
                        </button>
                      </td>
                      <td>{ROLE_LABEL[u.role] || words(u.role) || '—'}</td>
                      <td><KycTag status={u.kycStatus} /></td>
                      <td><Tag tone={BAN_TONE[u.banStatus] || 'neutral'}>{BAN_LABELS[u.banStatus] || words(u.banStatus) || '—'}</Tag></td>
                      {usdcOn() && <td data-numeric>{usdc(u.availableBalance) ?? '—'}</td>}
                      <td className="whitespace-nowrap">{day(u.createdAt) ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      {read && read.users.length > 0 && (
        <div className="i-small flex items-center justify-between gap-3">
          <span className="i-num">Page {read.page} of {read.totalPages} · {read.total.toLocaleString('en-US')} {search ? 'matching' : 'people'}</span>
          <div className="flex gap-2">
            <Button size="sm" icon={ChevronLeft} disabled={!read.hasPrev || query.isFetching} onClick={() => setPage(page - 1)} aria-label="Previous page" />
            <Button size="sm" icon={ChevronRight} disabled={!read.hasNext || query.isFetching} onClick={() => setPage(page + 1)} aria-label="Next page" />
          </div>
        </div>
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
        body="Their identity is marked verified and they become a vendor. They are signed out everywhere and sign in again with the new role."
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

// ── The page ─────────────────────────────────────────────────────────────────

export default function Users() {
  const rights = useRights();
  const [searchParams] = useSearchParams();
  const asked = searchParams.get('tab');
  const [tab, setTab] = useState(asked && TABS.includes(asked) ? asked : 'users');
  const [page, setPage] = useState(1);
  // A link can name the tab and the person (/users?tab=kyc, /users?q=ama).
  const wanted = searchParams.get('q') || '';
  const [search, setSearch] = useState(wanted);
  const [debounced, setDebounced] = useState(wanted);
  const [open, setOpen] = useState(/** @type {any} */ (null));

  // The page may already lie on the desk when such a link is followed.
  useEffect(() => { if (asked && TABS.includes(asked)) setTab(asked); }, [asked]);
  useEffect(() => { if (wanted) { setTab('users'); setPage(1); setSearch(wanted); } }, [wanted]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const usersKey = ['compliance', 'users', page, debounced];
  const users = useQuery({
    queryKey: usersKey,
    queryFn: () => api.users.list(page, debounced),
    // Kept only while paging the same search: another search shows loading.
    placeholderData: keepWhilePaging(usersKey, 2),
  });
  const kyc = useQuery({ queryKey: ['compliance', 'kyc'], queryFn: () => api.kyc.pending() });
  const vendors = useQuery({ queryKey: ['compliance', 'vendor-apps'], queryFn: () => api.vendors.applications('PENDING') });
  const accounts = useQuery({ queryKey: ['compliance', 'trade-accounts'], queryFn: () => api.tradeAccounts.pending() });

  const people = readUsersPage(users.data);
  const kycRead = readKycPending(kyc.data);
  const vendorRead = readVendorApplications(vendors.data);
  const accountRows = readTradeAccounts(accounts.data);
  const kycCount = kycRead ? (kycRead.total ?? kycRead.rows.length) : null;

  const tabs = useMemo(() => [
    { value: 'users', label: 'People' },
    { value: 'kyc', label: kycCount != null ? `KYC waiting (${countLabel(kycCount, kycRead?.total == null && kycRead?.hasMore)})` : 'KYC waiting' },
    { value: 'vendors', label: vendorRead ? `Vendor applications (${vendorRead.total})` : 'Vendor applications' },
    { value: 'trade-accounts', label: accountRows ? `Trade accounts (${accountRows.length})` : 'Trade accounts' },
  ], [kycCount, kycRead, vendorRead, accountRows]);

  return (
    <>
      <PageHead
        title="Users and KYC"
        lede="Find a person and look at their account, and decide the identity checks, vendor applications and trade accounts waiting on you."
        actions={<Button icon={RefreshCw} onClick={() => { users.refetch(); kyc.refetch(); vendors.refetch(); accounts.refetch(); }}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard label={debounced ? 'Matching people' : 'People'} icon={UsersIcon}
          value={people ? people.total.toLocaleString('en-US') : null}
          loading={users.isLoading} refused={refusedBy(users.error)} failed={users.isError || (users.isSuccess && !people)} />
        <StatCard label="KYC waiting" icon={FileSearch} tone={kycCount ? 'hold' : 'neutral'}
          value={countLabel(kycCount, kycRead?.total == null && kycRead?.hasMore)}
          loading={kyc.isLoading} refused={refusedBy(kyc.error)} failed={kyc.isError || (kyc.isSuccess && !kycRead)} />
        <StatCard label="Vendor applications" icon={Store} tone={vendorRead?.total ? 'hold' : 'neutral'}
          value={vendorRead ? countLabel(vendorRead.total) : null}
          loading={vendors.isLoading} refused={refusedBy(vendors.error, 'users.view')} failed={vendors.isError || (vendors.isSuccess && !vendorRead)} />
        <StatCard label="Trade accounts waiting" icon={CreditCard} tone={accountRows?.length ? 'hold' : 'neutral'}
          value={accountRows ? countLabel(accountRows.length) : null}
          loading={accounts.isLoading} refused={refusedBy(accounts.error)} failed={accounts.isError || (accounts.isSuccess && !accountRows)} />
      </div>

      <section className="i-section" style={{ marginTop: 26 }}>
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">{tab === 'users' ? 'People' : tab === 'kyc' ? 'Identity checks' : tab === 'vendors' ? 'Vendor applications' : 'Trade accounts'}</h2>
            <p className="i-section__lede">
              {tab === 'users' ? 'Newest first. Open a person to see their account and act on it.'
                : tab === 'kyc' ? 'Compare the ID with the name and number before deciding.'
                : tab === 'vendors' ? 'People asking to trade as vendors, newest first.'
                : 'Payment accounts vendors want to trade with.'}
            </p>
          </div>
          <Segmented ariaLabel="What to show" options={tabs} value={tab} onChange={setTab} />
        </div>

        {tab === 'users' && <People query={users} page={page} setPage={setPage} search={search} setSearch={setSearch} onOpen={setOpen} />}
        {tab === 'kyc' && <KycQueue query={kyc} rights={rights} />}
        {tab === 'vendors' && <VendorQueue query={vendors} />}
        {tab === 'trade-accounts' && <TradeAccountQueue query={accounts} rights={rights} />}
      </section>

      {open && <UserDetailDrawer userId={open.id} summary={open} onClose={() => setOpen(null)} />}
    </>
  );
}
