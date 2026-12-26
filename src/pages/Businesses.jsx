/**
 * Businesses: every business on Azaman, its KYB and its standing.
 *
 *   GET  /api/admin/businesses?page=&limit=&q=&kybStatus=&suspended=&testing=&category=   every admin role
 *        (the counts are the same list asked with limit=1: its `total`)
 *        Owners' contacts (username, email) come only to an admin with
 *        users.view; for any other the server leaves them out (contactsHidden)
 *        and the page says who is shown them, never "none". A server that
 *        still asks users.view for the whole list is shown as a refusal
 *        naming the right.
 *   POST /api/admin/businesses/:bizId/suspend    business.manage   { reason }
 *   POST /api/admin/businesses/:bizId/unsuspend  business.manage
 * Azaman's own testing businesses have a section of their own (TestingBusinesses).
 * `q` also finds the owner: by name or Azaman ID, and by email or phone number
 * for an admin who may see them.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { keepWhilePaging } from '@/lib/readers/ops.hooks';
import { toast } from 'sonner';
import { Ban, Building2, CheckCircle2, ChevronLeft, ChevronRight, Clock, RefreshCw, Search, ShieldCheck } from '@/components/icons';
import { businesses as bizApi } from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import { Button, Card, Input, Segmented, TableSkeleton, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { TestingBusinesses, TestingTag, standingWords } from '@/components/compliance/TestingBusinesses';
import { useRights } from '@/components/compliance/useRights';
import {
  CONTACTS_HIDDEN, countLabel, day, failureText, ownerContacts, readBusinessCount, readBusinessesPage, refusalOf, usdc,
} from '@/lib/readers/compliance';

/**
 * The owner column of one business: the owner's account, or who is shown it.
 * @param {{ row: any, mayViewUsers: boolean }} props
 */
export function OwnerCell({ row, mayViewUsers }) {
  const c = ownerContacts(row, mayViewUsers);
  if (c.hidden) return <span className="i-small block" title="The server leaves owners' contacts out for your role">{CONTACTS_HIDDEN}</span>;
  return (
    <>
      <span className="block text-[14px] text-[var(--text-2)]">{c.username ? `@${c.username}` : 'Owner not sent'}</span>
      {c.email && <span className="i-small block">{c.email}</span>}
    </>
  );
}

const KYB_FILTERS = [
  { value: '', label: 'All' }, { value: 'PENDING', label: 'Waiting' }, { value: 'VERIFIED', label: 'Verified' },
  { value: 'REJECTED', label: 'Rejected' }, { value: 'UNVERIFIED', label: 'Not sent' },
];
/** The part of Azaman a business belongs to, by its category on the server. */
export const PLACES = [
  { value: '', label: 'Everywhere' }, { value: 'FOOD_BEVERAGE', label: 'Eat' }, { value: 'RETAIL', label: 'Shop' },
  { value: 'HOSPITALITY', label: 'Stay' }, { value: 'LOGISTICS', label: 'Ride' }, { value: 'FUEL', label: 'Fuel' },
];
const STANDING_FILTERS = [{ value: '', label: 'Any standing' }, { value: 'false', label: 'Active' }, { value: 'true', label: 'Suspended' }];
const KIND_FILTERS = [{ value: '', label: 'Every kind' }, { value: 'false', label: 'Real' }, { value: 'true', label: 'Testing' }];
const COUNTS = [
  { key: 'all', params: {}, label: 'All businesses', icon: Building2 },
  { key: 'verified', params: { kybStatus: 'VERIFIED' }, label: 'Verified', icon: CheckCircle2 },
  { key: 'waiting', params: { kybStatus: 'PENDING' }, label: 'Waiting for KYB', icon: Clock },
  { key: 'suspended', params: { suspended: 'true' }, label: 'Suspended', icon: Ban },
];

export default function Businesses() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rights = useRights();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [kyb, setKyb] = useState('');
  const [standing, setStanding] = useState('');
  const [kind, setKind] = useState('');
  const [place, setPlace] = useState('');
  const [target, setTarget] = useState(/** @type {null | { biz: any, act: 'suspend' | 'unsuspend' }} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  const counts = useQueries({
    queries: COUNTS.map((c) => ({
      queryKey: ['compliance', 'biz-count', c.params],
      queryFn: () => bizApi.find({ ...c.params, limit: '1' }),
    })),
  });

  /** @type {Record<string, string>} */
  const params = { page: String(page), limit: '20' };
  if (search) params.q = search;
  if (kyb) params.kybStatus = kyb;
  if (standing) params.suspended = standing;
  if (kind) params.testing = kind;
  if (place) params.category = place;
  const { page: _page, ...terms } = params;
  const listKey = ['compliance', 'businesses', page, terms];
  const list = useQuery({
    queryKey: listKey,
    queryFn: () => bizApi.find(params),
    // The rows shown stay while the next page of the same search loads; a new
    // search or filter shows that it is loading.
    placeholderData: keepWhilePaging(listKey, 2),
  });
  const read = readBusinessesPage(list.data);

  const biz = target?.biz;
  const words = standingWords(biz);
  const act = useMutation({
    mutationFn: /** @param {{ bizId: string, act: 'suspend' | 'unsuspend', reason?: string }} v */ (v) => (
      v.act === 'suspend' ? bizApi.suspend(v.bizId, v.reason) : bizApi.unsuspend(v.bizId)),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['compliance', 'businesses'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'biz-count'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'business'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'testing'] });
      setTarget(null);
      toast.success(v.act === 'suspend' ? words.suspendDone : words.backDone);
    },
    onError: (e) => { rights.heard('business.manage', e); setError(e.message); },
  });
  const may = rights.can('business.manage');
  const mayViewUsers = rights.can('users.view');
  const filtered = Boolean(search || kyb || standing || kind || place);
  const bringBack = (/** @type {any} */ b) => { setError(null); setTarget({ biz: b, act: 'unsuspend' }); };

  return (
    <>
      <PageHead
        title="Businesses"
        lede="Every business on Azaman: its identity check, its escrow record, and whether it may trade."
        actions={<Button icon={RefreshCw} onClick={() => { list.refetch(); counts.forEach((c) => c.refetch()); }}>Refresh</Button>}
      />

      <div className="i-stat-row">
        {COUNTS.map((c, i) => {
          const q = counts[i];
          const n = readBusinessCount(q.data);
          return (
            <StatCard key={c.key} label={c.label} icon={c.icon} value={countLabel(n)}
              tone={(c.key === 'waiting' || c.key === 'suspended') && n ? 'hold' : 'neutral'}
              loading={q.isLoading} refused={refusedBy(q.error)} failed={q.isError || (q.isSuccess && n == null)} />
          );
        })}
      </div>

      <TestingBusinesses rights={rights} onBringBack={bringBack} />

      <section className="i-section" style={{ marginTop: 26 }}>
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">All businesses</h2>
            <p className="i-section__lede">Newest first. Open one for its profile, places and products.</p>
          </div>
        </div>
        <div className="i-toolbar items-center">
          <div className="relative min-w-[220px] flex-1">
            <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]" aria-hidden />
            <Input className="pl-9" placeholder="Business, BIZ id or owner" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} aria-label="Search businesses" />
          </div>
          <Segmented ariaLabel="Part of Azaman" options={PLACES} value={place} onChange={(v) => { setPlace(v); setPage(1); }} />
          <Segmented ariaLabel="KYB" options={KYB_FILTERS} value={kyb} onChange={(v) => { setKyb(v); setPage(1); }} />
          <Segmented ariaLabel="Standing" options={STANDING_FILTERS} value={standing} onChange={(v) => { setStanding(v); setPage(1); }} />
          <Segmented ariaLabel="Kind" options={KIND_FILTERS} value={kind} onChange={(v) => { setKind(v); setPage(1); }} />
        </div>

        {list.isError && !list.data ? (
          <Card><Failed title={refusalOf(list.error) ? `You cannot see the businesses. ${refusedBy(list.error)}` : 'The businesses could not be loaded.'}
            body={failureText(list.error)} onRetry={refusalOf(list.error) ? undefined : () => list.refetch()} /></Card>
        ) : list.isLoading ? (
          <Card><TableSkeleton rows={8} cols={6} /></Card>
        ) : !read ? (
          <Card><Failed title="The businesses came back in a shape this page does not read." onRetry={() => list.refetch()} /></Card>
        ) : read.rows.length === 0 ? (
          <Card><Empty icon={Building2} title={filtered ? 'No business matches' : 'No businesses yet'}
            body={filtered ? 'Clear the search or a filter to see more.' : 'Businesses appear here when owners set them up.'} /></Card>
        ) : (
          <Card>
            <div className="i-table-wrap rounded-[inherit]">
              <table className="i-table" data-testid="businesses-table">
                <thead>
                  <tr>
                    <th>Business</th><th>Owner</th><th>KYB</th><th data-numeric>Escrows</th>
                    {usdcOn() && <th data-numeric>Escrow volume</th>}<th>Standing</th><th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {read.rows.map((b) => (
                    <tr key={b.id} className="cursor-pointer" onClick={() => navigate(`/businesses/${encodeURIComponent(b.bizId)}`)}>
                      <td className="py-2.5">
                        <span className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-[var(--text)]"><Link to={`/businesses/${encodeURIComponent(b.bizId)}`} onClick={(e) => e.stopPropagation()} className="i-name-link">{b.businessName}</Link>{b.isTesting && <TestingTag />}</span>
                        <span className="i-small block whitespace-nowrap"><span className="i-code text-[var(--text-2)]">{b.bizId}</span> · since {day(b.createdAt) ?? '—'}</span>
                      </td>
                      <td className="py-2.5"><OwnerCell row={b} mayViewUsers={mayViewUsers} /></td>
                      <td><Tag status={b.kybStatus || undefined} /></td>
                      <td data-numeric className="whitespace-nowrap">{b.completedEscrows ?? '—'} / {b.totalEscrows ?? '—'}</td>
                      {usdcOn() && <td data-numeric>{usdc(b.totalVolumeUsdc) ?? '—'}</td>}
                      <td title={b.suspendReason || undefined}>
                        {b.isSuspended ? <Tag tone="bad">{standingWords(b).suspended}</Tag> : <Tag tone="ok">Active</Tag>}
                      </td>
                      <td onClick={(e) => e.stopPropagation()} className="text-right">
                        {may && (b.isSuspended
                          ? <Button size="sm" icon={ShieldCheck} onClick={() => { setError(null); setTarget({ biz: b, act: 'unsuspend' }); }}>{standingWords(b).back}</Button>
                          : <Button size="sm" variant="ghost" icon={Ban} onClick={() => { setError(null); setTarget({ biz: b, act: 'suspend' }); }}>{standingWords(b).suspend}</Button>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
        {!may && <p className="i-small">Suspending: {rights.why('business.manage')}</p>}

        {read && read.rows.length > 0 && (
          <div className="i-small flex items-center justify-between gap-3">
            <span className="i-num">Page {read.page} of {read.totalPages} · {read.total.toLocaleString('en-US')} {filtered ? 'matching' : 'businesses'}</span>
            <div className="flex gap-2">
              <Button size="sm" icon={ChevronLeft} aria-label="Previous page" disabled={page <= 1 || list.isFetching} onClick={() => setPage(page - 1)} />
              <Button size="sm" icon={ChevronRight} aria-label="Next page" disabled={page >= read.totalPages || list.isFetching} onClick={() => setPage(page + 1)} />
            </div>
          </div>
        )}
      </section>

      <DecisionDialog
        open={target?.act === 'suspend'}
        onClose={() => setTarget(null)}
        title={words.suspendTitle}
        body={words.suspendBody}
        reason={words.reason}
        reasonLabel="Reason (kept with the business)"
        confirmLabel={words.suspend}
        tone="danger"
        pending={act.isPending}
        error={error}
        onConfirm={(reason) => biz && act.mutateAsync({ bizId: biz.bizId, act: 'suspend', reason }).catch(() => undefined)}
      />
      <DecisionDialog
        open={target?.act === 'unsuspend'}
        onClose={() => setTarget(null)}
        title={words.backTitle}
        body={biz?.suspendReason ? `It was suspended because: ${biz.suspendReason}` : 'It can take orders and bookings again straight away.'}
        confirmLabel={words.back}
        pending={act.isPending}
        error={error}
        onConfirm={() => biz && act.mutateAsync({ bizId: biz.bizId, act: 'unsuspend' }).catch(() => undefined)}
      />
    </>
  );
}
