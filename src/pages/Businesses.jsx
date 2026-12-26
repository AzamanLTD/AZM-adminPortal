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
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { keepWhilePaging } from '@/lib/readers/ops.hooks';
import { toast } from 'sonner';
import {
  Ban, Building2, Copy, Eye, FileSearch, FlaskConical, RefreshCw, ShieldCheck,
} from '@/components/icons';
import { businesses as bizApi } from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import { PLACES } from '@/lib/places';
import { Button, Card, Segmented, TableSkeleton, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, refusedBy } from '@/components/kit';
import {
  Do, Dots, Find, Over, Pages, Pair, Row, Rows, Says, Sift, Who,
} from '@/components/rows/Rows';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { TestingBusinesses, standingWords } from '@/components/compliance/TestingBusinesses';
import { useRights } from '@/components/compliance/useRights';
import {
  CONTACTS_HIDDEN, countLabel, day, failureText, ownerContacts, readBusinessCount, readBusinessesPage, refusalOf, usdc,
} from '@/lib/readers/compliance';

/**
 * A business's owner: their account, or who is shown it.
 * @param {{ row: any, mayViewUsers: boolean }} props
 */
export function OwnerCell({ row, mayViewUsers }) {
  const c = ownerContacts(row, mayViewUsers);
  if (c.hidden) return <Pair sub={CONTACTS_HIDDEN} title="The server leaves owners' contacts out for your role" />;
  return <Pair main={c.username ? `@${c.username}` : 'Owner not sent'} sub={c.email} />;
}

/** What each of the views asks the server for. @type {Record<string, Record<string, string>>} */
const VIEWS = { all: {}, waiting: { kybStatus: 'PENDING' }, suspended: { suspended: 'true' } };
const KYB_FILTERS = [
  { value: '', label: 'Any' }, { value: 'VERIFIED', label: 'Verified' }, { value: 'REJECTED', label: 'Refused' }, { value: 'UNVERIFIED', label: 'Not sent' },
];
const KIND_FILTERS = [{ value: '', label: 'Every kind' }, { value: 'false', label: 'Real' }, { value: 'true', label: 'Testing' }];
const COUNTS = [
  { key: 'all', params: VIEWS.all }, { key: 'verified', params: { kybStatus: 'VERIFIED' } },
  { key: 'waiting', params: VIEWS.waiting }, { key: 'suspended', params: VIEWS.suspended },
];

/**
 * How things stand, in one sentence. A figure that is not known is not said.
 * @param {{ all: number | null, verified: number | null, waiting: number | null, suspended: number | null }} n
 */
export function says({ all, verified, waiting, suspended }) {
  if (all == null) return 'Every business on Azaman, its papers, and whether it may trade.';
  if (all === 0) return 'No business has been set up yet.';
  const many = (/** @type {number} */ n) => n.toLocaleString('en-US');
  const first = verified == null ? `${many(all)} ${all === 1 ? 'business' : 'businesses'}.` : `${many(all)} ${all === 1 ? 'business' : 'businesses'}, ${many(verified)} verified.`;
  const then = [
    waiting ? `${many(waiting)} ${waiting === 1 ? 'waits' : 'wait'} for you to read ${waiting === 1 ? 'its' : 'their'} papers` : null,
    suspended ? `${many(suspended)} ${suspended === 1 ? 'is' : 'are'} suspended` : null,
  ].filter(Boolean).join(' and ');
  if (then) return `${first} ${then}.`;
  return waiting === 0 ? `${first} No papers are waiting.` : first;
}

/** @param {string} number */
const copy = (number) => {
  const no = () => toast.error('This browser would not copy it.');
  if (!navigator.clipboard) no();
  else navigator.clipboard.writeText(number).then(() => toast.success(`${number} copied`), no);
};

export default function Businesses() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rights = useRights();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [view, setView] = useState('all');
  const [kyb, setKyb] = useState('');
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
  const params = { page: String(page), limit: '20', ...VIEWS[view] };
  if (search) params.q = search;
  if (kyb && !params.kybStatus) params.kybStatus = kyb;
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
  const filtered = Boolean(search || view !== 'all' || kyb || kind || place);
  const n = Object.fromEntries(COUNTS.map((c, i) => [c.key, readBusinessCount(counts[i].data)]));
  /** @param {(v: string) => void} set */
  const from1 = (set) => (/** @type {string} */ v) => { set(v); setPage(1); };
  const bringBack = (/** @type {any} */ b) => { setError(null); setTarget({ biz: b, act: 'unsuspend' }); };

  return (
    <>
      <PageHead
        title="Businesses"
        lede={says(/** @type {any} */ (n))}
        actions={<Button icon={RefreshCw} onClick={() => { list.refetch(); counts.forEach((c) => c.refetch()); }}>Refresh</Button>}
      />

      <TestingBusinesses rights={rights} onBringBack={bringBack} />

      <section className="i-section" style={{ marginTop: 26 }} data-part-count={n.all ?? undefined} data-part-note={n.waiting ? `${n.waiting} ${n.waiting === 1 ? 'needs' : 'need'} you` : undefined}>
        <div className="i-section__head">
          <h2 className="i-h2">All businesses</h2>
        </div>
        <Over>
          <Segmented ariaLabel="Which businesses" value={view} onChange={(v) => { setView(v); setKyb(''); setPage(1); }} options={[
            { value: 'all', label: 'All', count: countLabel(n.all) },
            { value: 'waiting', label: 'Needs you', count: countLabel(n.waiting) },
            { value: 'suspended', label: 'Suspended', count: countLabel(n.suspended) },
          ]} />
          <Find name="Search businesses" placeholder="Business, BIZ number or owner" value={searchInput} onChange={setSearchInput} />
          <Sift groups={[
            { key: 'place', name: 'Part of Azaman', value: place, onChange: from1(setPlace), options: [{ value: '', label: 'Everywhere' }, ...Object.entries(PLACES).map(([value, p]) => ({ value, label: p.name }))] },
            ...(view === 'waiting' ? [] : [{ key: 'kyb', name: 'Papers', value: kyb, onChange: from1(setKyb), options: KYB_FILTERS }]),
            { key: 'kind', name: 'Kind', value: kind, onChange: from1(setKind), options: KIND_FILTERS },
          ]} />
        </Over>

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
          <Rows name="Businesses" testId="businesses-table" busy={list.isPlaceholderData}
            head={['Business', 'Owner', usdcOn() && 'Escrow volume', 'On Azaman', 'To do'].filter(Boolean)}>
            {read.rows.map((b) => {
              const to = `/businesses/${encodeURIComponent(b.bizId)}`;
              const part = PLACES[b.category || ''];
              const said = standingWords(b);
              return (
                <Row key={b.id} onOpen={() => navigate(to)} quiet={b.isSuspended}>
                  <Who to={to} name={b.businessName} src={b.logoUrl} mark={part?.icon} tone={part?.tone} markName={part?.name}
                    detail={[part?.name, b.bizId].filter(Boolean).join(' · ')}
                    after={b.isTesting ? <Tag tone="info" dot={false}><FlaskConical size={12} strokeWidth={2} aria-hidden /> Testing</Tag> : null} />
                  <OwnerCell row={b} mayViewUsers={mayViewUsers} />
                  {usdcOn() && <Pair figure main={usdc(b.totalVolumeUsdc) ?? '—'} />}
                  <Pair main={`Since ${day(b.createdAt) ?? '—'}`} sub={b.totalEscrows ? `${b.completedEscrows ?? '—'} of ${b.totalEscrows} escrows done` : null} />
                  <Says>
                    {b.kybStatus === 'PENDING' && <Do icon={FileSearch} tone="hold" to="/business-kyb" label={`Read the papers of ${b.businessName}`}>Read papers</Do>}
                    {b.isSuspended && <span title={b.suspendReason || undefined}><Tag tone="bad">{said.suspended}</Tag></span>}
                    {b.kybStatus === 'REJECTED' && <Tag tone="bad">Papers refused</Tag>}
                    {b.kybStatus === 'UNVERIFIED' && !b.isTesting && <Tag tone="neutral">No papers yet</Tag>}
                  </Says>
                  <Dots of={b.businessName} items={[
                    { label: 'Open the business', icon: Eye, to },
                    { label: 'Copy its number', why: b.bizId, icon: Copy, onClick: () => copy(b.bizId) },
                    may && b.isSuspended && { label: said.back, icon: ShieldCheck, onClick: () => bringBack(b) },
                    may && !b.isSuspended && { label: said.suspend, icon: Ban, danger: true, onClick: () => { setError(null); setTarget({ biz: b, act: 'suspend' }); } },
                  ]} />
                </Row>
              );
            })}
          </Rows>
        )}
        {!may && <p className="i-small">Suspending: {rights.why('business.manage')}</p>}

        {read && read.rows.length > 0 && (
          <Pages page={read.page} pages={read.totalPages} busy={list.isFetching} onPage={setPage}
            says={`${read.total.toLocaleString('en-US')} ${filtered ? 'found' : read.total === 1 ? 'business' : 'businesses'}${read.totalPages > 1 ? ` · page ${read.page} of ${read.totalPages}` : ''}`} />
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
