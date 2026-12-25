/**
 * A business, from the admin's side: who owns it, its checks and standing,
 * its escrow record, where it trades and what it sells.
 *
 *   GET  /api/admin/businesses?q=<bizId>              every admin role   the row with exactly this BIZ id (works while suspended);
 *        the owner's contacts only with users.view (otherwise contactsHidden, and the page says who is shown them)
 *   GET  /api/admin/marketplace-businesses/:id        users.view   the full profile (by the uuid from that row)
 *   POST /api/admin/businesses/:bizId/suspend         business.manage   { reason }
 *   POST /api/admin/businesses/:bizId/unsuspend       business.manage
 *   PUT  /api/admin/businesses/:bizId/featured        business.manage   { featured, featuredUntil? }
 *   PUT  /api/admin/businesses/:bizId/testing         business.manage   { testing }  (TestingCard)
 *   PATCH /api/admin/businesses/:bizId/name           business.manage   { businessName }, a testing business only
 *   GET  /api/admin/businesses/:bizId/{orders,employees,hotel/…,restaurant/…,transit/…}
 *        the operations tabs: the server has none of these yet (404), and the
 *        tabs say so.
 * (GET /api/business/:bizId is the public profile: it hides a suspended
 * business, so the admin page does not use it.)
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft, Ban, Building2, ChevronRight, Construction, Globe, MapPin, Package, RefreshCw, ShieldCheck, Star, TrendingUp, Users,
} from '@/components/icons';
import { businesses as bizApi } from '@/lib/api';
import { Button, Card, STATUS, Segmented, Skel, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { FeaturedCard } from '@/components/compliance/FeaturedCard';
import { TestingCard, TestingTag, standingWords } from '@/components/compliance/TestingBusinesses';
import { useRights } from '@/components/compliance/useRights';
import {
  CATEGORY_LABELS, CONTACTS_HIDDEN, day, failureText, findBusinessRow, isMissingRoute, moment, ownerContacts, price, readBusinessProfile,
  readOpsList, refusalOf, usdc,
} from '@/lib/readers/compliance';
import { usdcOn } from '@/lib/cryptoScope';
import { safeUrl } from '@/lib/safeUrl';

/**
 * A server enum as words: `ROOM_SERVICE` becomes "Room service". Anything that
 * is not an enum is shown as it was sent.
 * @param {unknown} v
 */
const words = (v) => {
  if (v == null || v === '') return null;
  const s = String(v);
  if (!/^[A-Z][A-Z0-9_]*$/.test(s)) return s;
  const t = s.replace(/_/g, ' ').toLowerCase();
  return t[0].toUpperCase() + t.slice(1);
};
/** A category as words. @param {string | null} c */
const categoryWords = (c) => (c ? CATEGORY_LABELS[c] || words(c) : null);

/** A status as a tag: the house's word for it, or the server's, as words. @param {{ status: string | null | undefined }} props */
const StatusTag = ({ status }) => (
  <Tag status={status || undefined}>{status && !STATUS[status] ? words(status) : undefined}</Tag>
);

/** A code a person may copy (an order reference, a plate). @param {{ children: import('react').ReactNode }} props */
const Code = ({ children }) => <span className="i-code text-[var(--text-2)]">{children}</span>;

/**
 * The business's website, as its owner typed it: a link only when it is a web
 * address (lib/safeUrl), otherwise the words alone.
 * @param {{ value: string }} props
 */
function Website({ value }) {
  const href = safeUrl(value);
  if (!href) return <span title="Not a web address, so not linked">{value}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="i-link inline-flex items-center gap-1.5">
      <Globe size={14} strokeWidth={1.75} aria-hidden />{value}
    </a>
  );
}

/** @typedef {{ label: string, numeric?: boolean, cell: (r: any) => import('react').ReactNode }} Col */
/** @type {Record<string, { label: string, fetch: (bizId: string) => Promise<any>, key: string, cols: Col[] }>} */
const OPS = {
  orders: {
    label: 'Orders', fetch: (b) => bizApi.orders(b), key: 'orders',
    cols: [
      { label: 'Order', cell: (r) => <Code>{r.orderRef || r.id}</Code> },
      { label: 'What', cell: (r) => r.title || '—' },
      { label: 'Amount', numeric: true, cell: (r) => price(r.amountGhs, r.amountUsdc) ?? '—' },
      { label: 'Status', cell: (r) => <StatusTag status={r.status} /> },
      { label: 'Placed', cell: (r) => moment(r.createdAt) ?? '—' },
    ],
  },
  employees: {
    label: 'Staff', fetch: (b) => bizApi.employees(b), key: 'employees',
    cols: [
      { label: 'Role', cell: (r) => r.title || words(r.role) || '—' },
      { label: 'Department', cell: (r) => words(r.department) || '—' },
      { label: 'Status', cell: (r) => <StatusTag status={r.status} /> },
      { label: 'Hired', cell: (r) => day(r.hireDate) ?? '—' },
    ],
  },
  rooms: {
    label: 'Rooms', fetch: (b) => bizApi.hotelRooms(b), key: 'rooms',
    cols: [
      { label: 'Room', cell: (r) => r.roomNumber },
      { label: 'Type', cell: (r) => words(r.roomType) || '—' },
      { label: 'Status', cell: (r) => <StatusTag status={r.status} /> },
      { label: 'Night', numeric: true, cell: (r) => price(r.basePriceGhs, r.basePriceUsdc) ?? '—' },
    ],
  },
  housekeeping: {
    label: 'Housekeeping', fetch: (b) => bizApi.housekeeping(b), key: 'tasks',
    cols: [
      { label: 'Task', cell: (r) => words(r.taskType) || '—' },
      { label: 'Status', cell: (r) => <StatusTag status={r.status} /> },
      { label: 'Made', cell: (r) => moment(r.createdAt) ?? '—' },
    ],
  },
  kitchen: {
    label: 'Kitchen', fetch: (b) => bizApi.kitchenOrders(b), key: 'orders',
    cols: [
      { label: 'Ticket', cell: (r) => <span className="i-num">#{r.ticketNumber ?? '?'}</span> },
      { label: 'Table', cell: (r) => r.tableNumber || '—' },
      { label: 'Status', cell: (r) => <StatusTag status={r.status} /> },
      { label: 'Sent', cell: (r) => moment(r.sentAt) ?? '—' },
    ],
  },
  tables: {
    label: 'Tables', fetch: (b) => bizApi.tables(b), key: 'tables',
    cols: [
      { label: 'Table', cell: (r) => r.label || '—' },
      { label: 'In use', cell: (r) => (r.isActive === false ? 'No' : 'Yes') },
    ],
  },
  fleet: {
    label: 'Fleet', fetch: (b) => bizApi.fleet(b), key: 'vehicles',
    cols: [
      { label: 'Plate', cell: (r) => (r.licensePlate ? <Code>{r.licensePlate}</Code> : '—') },
      { label: 'Vehicle', cell: (r) => [r.make, r.model].filter(Boolean).join(' ') || words(r.type) || '—' },
      { label: 'Seats', numeric: true, cell: (r) => r.capacity ?? '—' },
      { label: 'In service', cell: (r) => (r.isActive === false ? 'No' : 'Yes') },
    ],
  },
  drivers: {
    label: 'Drivers', fetch: (b) => bizApi.drivers(b), key: 'drivers',
    cols: [
      { label: 'Route', cell: (r) => r.routeName || '—' },
      { label: 'Shift', cell: (r) => r.shiftLabel || '—' },
      { label: 'Status', cell: (r) => <StatusTag status={r.status} /> },
      { label: 'Day', cell: (r) => day(r.assignmentDate) ?? '—' },
    ],
  },
  trips: {
    label: 'Trips', fetch: (b) => bizApi.trips(b), key: 'trips',
    cols: [
      { label: 'Route', cell: (r) => r.routeName || `${r.origin || '?'} to ${r.destination || '?'}` },
      { label: 'Leaves', cell: (r) => moment(r.departureAt) ?? '—' },
      { label: 'Fare', numeric: true, cell: (r) => price(r.fareGhs, r.fareUsdc) ?? '—' },
      { label: 'Status', cell: (r) => <StatusTag status={r.status} /> },
    ],
  },
};
/** The extra tabs a business of a category has (BusinessCategory values). */
const VERTICAL = { HOSPITALITY: ['rooms', 'housekeeping'], FOOD_BEVERAGE: ['kitchen', 'tables'], LOGISTICS: ['fleet', 'drivers', 'trips'] };

/** @param {{ bizId: string, tab: string }} props */
function OpsPanel({ bizId, tab }) {
  const def = OPS[tab];
  const q = useQuery({ queryKey: ['compliance', 'business', 'ops', bizId, tab], queryFn: () => def.fetch(bizId), retry: false });
  if (q.isLoading) return <div className="p-5"><Skel h={120} /></div>;
  if (q.isError) {
    return isMissingRoute(q.error)
      ? <Empty icon={Construction} title="This is not available yet." body={`The server has no admin view of a business's ${def.label.toLowerCase()} yet.`} />
      : <div className="p-5"><Failed inline title={failureText(q.error)} onRetry={() => q.refetch()} /></div>;
  }
  const rows = readOpsList(q.data, def.key);
  if (!rows) return <div className="p-5"><Failed inline title={`The ${def.label.toLowerCase()} came back in a shape this page does not read.`} onRetry={() => q.refetch()} /></div>;
  if (!rows.length) return <Empty icon={Package} title={`No ${def.label.toLowerCase()} yet`} />;
  return (
    <div className="i-table-wrap rounded-[inherit]">
      <table className="i-table">
        <thead><tr>{def.cols.map((c) => <th key={c.label} data-numeric={c.numeric || undefined}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r?.id ?? i}>{def.cols.map((c) => <td key={c.label} data-numeric={c.numeric || undefined}>{c.cell(r)}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** One fact in a list of facts (`<dl className="i-kv">`). @param {{ label: string, value: import('react').ReactNode }} props */
function Fact({ label, value }) {
  return (<><dt>{label}</dt><dd>{value ?? '—'}</dd></>);
}

export default function BusinessDetail() {
  const { bizId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rights = useRights();
  const [tab, setTab] = useState(/** @type {string | null} */ (null));
  const [dialog, setDialog] = useState(/** @type {null | 'suspend' | 'unsuspend'} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const lookup = useQuery({
    queryKey: ['compliance', 'business', 'row', bizId],
    queryFn: () => bizApi.find({ q: bizId, limit: '50' }),
    enabled: !!bizId,
  });
  const found = findBusinessRow(lookup.data, bizId);
  const row = found?.row ?? null;
  const profileQ = useQuery({
    queryKey: ['compliance', 'business', 'profile', row?.id],
    queryFn: () => bizApi.profile(/** @type {string} */ (row?.id)),
    enabled: !!row?.id,
  });
  const p = readBusinessProfile(profileQ.data);

  const words = standingWords(row);
  const act = useMutation({
    mutationFn: /** @param {{ act: 'suspend' | 'unsuspend', reason?: string }} v */ (v) => (
      v.act === 'suspend' ? bizApi.suspend(bizId, v.reason) : bizApi.unsuspend(bizId)),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['compliance', 'business'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'businesses'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'biz-count'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'testing'] });
      setDialog(null);
      toast.success(v.act === 'suspend' ? words.suspendDone : words.backDone);
    },
    onError: (e) => { rights.heard('business.manage', e); setError(e.message); },
  });

  const back = <Button icon={ArrowLeft} variant="ghost" onClick={() => navigate('/businesses')}>All businesses</Button>;
  const idLede = <Code>{bizId}</Code>;

  if (lookup.isLoading) {
    return (<>
      <PageHead title="Business" lede={idLede} actions={back} />
      <div className="grid gap-3">{[0, 1, 2].map((i) => <Skel key={i} h={110} />)}</div>
    </>);
  }
  if (lookup.isError || !found) {
    return (<>
      <PageHead title="Business" lede={idLede} actions={back} />
      <Card><Failed title={lookup.isError ? (refusalOf(lookup.error) ? `You cannot see this business. ${refusedBy(lookup.error)}` : 'This business could not be loaded.') : 'The business came back in a shape this page does not read.'}
        body={lookup.isError ? failureText(lookup.error) : undefined} onRetry={refusalOf(lookup.error) ? undefined : () => lookup.refetch()} /></Card>
    </>);
  }
  if (!row) {
    return (<>
      <PageHead title="Business" lede={idLede} actions={back} />
      <Card><Empty icon={Building2} title="No business has this id" body={`Nothing on Azaman is ${bizId}. It may have been deleted.`} /></Card>
    </>);
  }

  const suspended = p ? p.isSuspended : row.isSuspended;
  const suspendReason = p ? p.suspendReason : row.suspendReason;
  const category = p?.category || null;
  const tabs = ['orders', 'employees', ...(category && VERTICAL[category] ? VERTICAL[category] : [])];
  const currentTab = tab && tabs.includes(tab) ? tab : tabs[0];
  const may = rights.can('business.manage');
  const owner = ownerContacts(row, rights.can('users.view'));

  return (
    <>
      <PageHead
        title={p?.businessName || row.businessName}
        lede={<><Code>{row.bizId}</Code>{[categoryWords(category),
          owner.hidden ? `owner: ${CONTACTS_HIDDEN.toLowerCase()}` : owner.username ? `owned by @${owner.username}` : null].filter(Boolean).map((t) => ` · ${t}`).join('')}</>}
        actions={<>
          {back}
          <Button icon={RefreshCw} onClick={() => { lookup.refetch(); profileQ.refetch(); }}>Refresh</Button>
          {may ? (suspended
            ? <Button variant="primary" icon={ShieldCheck} onClick={() => { setError(null); setDialog('unsuspend'); }}>{words.back}</Button>
            : <Button variant="danger" icon={Ban} onClick={() => { setError(null); setDialog('suspend'); }}>{words.suspend}</Button>) : null}
        </>}
      >
        <div className="flex flex-wrap items-center gap-2">
          {row.isTesting && <TestingTag />}
          <Tag status={row.kybStatus || undefined} />
          {suspended ? <Tag tone="bad">{words.suspended}{suspendReason ? `: ${suspendReason}` : ''}</Tag> : <Tag tone="ok">Active</Tag>}
          {p?.isPausedByOwner && <Tag tone="warn">Paused by owner</Tag>}
          {p?.storefrontDisabled && <Tag tone="bad">Storefront switched off</Tag>}
          {p && p.isPubliclyDiscoverable === false && <Tag tone="neutral">Hidden from discovery</Tag>}
          <Link to="/business-kyb" className="i-link ml-1 inline-flex items-center gap-0.5 text-[14px]">Business verification <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>
          {!may && <span className="i-small">Suspending: {rights.why('business.manage')}</span>}
        </div>
      </PageHead>

      <div className="i-stat-row">
        <StatCard label="Escrows completed" icon={ShieldCheck}
          value={row.completedEscrows != null && row.totalEscrows != null ? `${row.completedEscrows} of ${row.totalEscrows}` : null}
          failed={row.totalEscrows == null} />
        {usdcOn() && <StatCard label="Escrow volume" icon={TrendingUp} value={usdc(row.totalVolumeUsdc)} hint="USDC, all time" failed={row.totalVolumeUsdc == null} />}
        <StatCard label="Rating" icon={Star} loading={profileQ.isLoading} failed={profileQ.isError || (profileQ.isSuccess && !p)}
          value={p ? (p.reviewCount ? (p.averageRating == null ? '—' : `${p.averageRating.toFixed(2)} ★`) : 'No reviews') : null}
          hint={p?.reviewCount ? `${p.reviewCount} review${p.reviewCount === 1 ? '' : 's'}` : undefined} />
        <StatCard label="Followers" icon={Users} loading={profileQ.isLoading} failed={profileQ.isError || (profileQ.isSuccess && (!p || p.counts.followers == null))}
          value={p?.counts.followers != null ? p.counts.followers.toLocaleString('en-US') : null} />
      </div>

      <TestingCard bizId={row.bizId} name={row.businessName} testing={row.isTesting} verified={row.kybStatus === 'VERIFIED'} rights={rights} />

      {profileQ.isError || (profileQ.isSuccess && !p) ? (
        <section className="i-section" style={{ marginTop: 26 }}>
          <Card><Failed title={profileQ.isError
            ? (refusalOf(profileQ.error) ? `The full profile is not shown to you. ${refusedBy(profileQ.error, 'users.view')}` : `The full profile could not be loaded: ${failureText(profileQ.error)}`)
            : 'The full profile came back in a shape this page does not read.'}
            body={refusalOf(profileQ.error) ? failureText(profileQ.error) : undefined}
            onRetry={refusalOf(profileQ.error) ? undefined : () => profileQ.refetch()} /></Card>
        </section>
      ) : profileQ.isLoading || !p ? (
        <section className="i-section" style={{ marginTop: 26 }}><Skel h={160} /></section>
      ) : (
        <>
          <section className="i-section" style={{ marginTop: 26 }}>
            <div className="i-section__head"><div><h2 className="i-h2">About</h2><p className="i-section__lede">What the owner says about the business, and how to reach it.</p></div></div>
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="grid content-start gap-4 p-5">
                {p.description ? <p className="i-text">{p.description}</p> : <p className="i-muted">No description.</p>}
                <dl className="i-kv">
                  <Fact label="Category" value={categoryWords(category)} />
                  <Fact label="Joined" value={day(p.createdAt)} />
                  <Fact label="Verified" value={p.verifiedAt ? day(p.verifiedAt) : 'Not yet'} />
                  <Fact label="Website" value={p.website ? <Website value={p.website} /> : null} />
                </dl>
              </Card>
              <Card className="p-5">
                <dl className="i-kv">
                  <Fact label="Owner" value={owner.hidden ? CONTACTS_HIDDEN : owner.username ? `@${owner.username}` : 'Not sent'} />
                  <Fact label="Owner email" value={owner.hidden ? CONTACTS_HIDDEN : owner.email || 'Not sent'} />
                  <Fact label="Business email" value={p.contactEmail} />
                  <Fact label="Phone" value={p.phoneNumber ? <span className="i-num">{p.phoneNumber}</span> : null} />
                  <Fact label="Address" value={[p.address, p.country].filter(Boolean).join(', ') || null} />
                </dl>
              </Card>
            </div>
          </section>

          {/* A testing business is never featured: the server refuses it. */}
          {!row.isTesting && <FeaturedCard bizId={row.bizId} name={row.businessName} featured={p.isFeatured} until={p.featuredUntil} suspended={suspended} rights={rights} />}

          <section className="i-section">
            <div className="i-section__head"><div><h2 className="i-h2 inline-flex items-center gap-2">Places <span className="i-count">{p.locations.length}</span></h2></div></div>
            {p.locations.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {p.locations.map((l) => (
                  <Card key={l.id} className="flex items-start gap-3 p-4">
                    <span className="grid h-8 w-8 flex-none place-items-center rounded-[var(--r2)] bg-[var(--surface-sunk)] text-[var(--text-2)]">
                      <MapPin size={16} strokeWidth={1.75} aria-hidden />
                    </span>
                    <div className="grid min-w-0 gap-0.5">
                      <h3 className="i-h3">{l.label || 'Unnamed'}{l.isPrimary ? ' (main)' : ''}</h3>
                      <p className="i-small">{[l.address, l.city, l.region].filter(Boolean).join(', ') || 'No address'}</p>
                      {!l.isActive && <div className="mt-1"><Tag tone="neutral">Closed</Tag></div>}
                    </div>
                  </Card>
                ))}
              </div>
            ) : <Card><Empty icon={MapPin} title="No places yet" /></Card>}
          </section>

          <section className="i-section">
            <div className="i-section__head"><div><h2 className="i-h2">Products</h2><p className="i-section__lede">The newest ten.</p></div></div>
            {p.products.length ? (
              <Card>
                <div className="i-table-wrap rounded-[inherit]">
                  <table className="i-table">
                    <thead><tr><th>Product</th>{usdcOn() && <th data-numeric>Price</th>}<th data-numeric>Orders</th><th>On sale</th></tr></thead>
                    <tbody>{p.products.map((pr) => (
                      <tr key={pr.id}>
                        <td className="text-[var(--text)]">{pr.name}</td>
                        {usdcOn() && <td data-numeric>{usdc(pr.priceUsdc) ?? '—'}</td>}
                        <td data-numeric>{pr.totalOrders ?? '—'}</td>
                        <td>{pr.isActive ? <Tag tone="ok">Yes</Tag> : <Tag tone="neutral">No</Tag>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </Card>
            ) : <Card><Empty icon={Package} title="No products yet" /></Card>}
            <p className="i-small i-num">
              {[['ad posts', p.counts.adPosts], ['reservations', p.counts.reservations], ['dine-in tabs', p.counts.dineInTabs], ['transit trips', p.counts.transitTrips], ['showcases', p.counts.showcase]]
                .filter(([, n]) => n != null).map(([l, n]) => `${n} ${l}`).join(' · ')}
            </p>
          </section>
        </>
      )}

      <section className="i-section" style={{ marginTop: 26 }}>
        <div className="i-section__head">
          <div><h2 className="i-h2">Operations</h2><p className="i-section__lede">The business's day-to-day records, as its own staff see them.</p></div>
          <Segmented ariaLabel="Operations" options={tabs.map((t) => ({ value: t, label: OPS[t].label }))} value={currentTab} onChange={setTab} />
        </div>
        <Card><OpsPanel key={currentTab} bizId={bizId} tab={currentTab} /></Card>
      </section>

      <DecisionDialog
        open={dialog === 'suspend'}
        onClose={() => setDialog(null)}
        title={words.suspendTitle}
        body={words.suspendBody}
        reason={words.reason}
        reasonLabel="Reason (kept with the business)"
        confirmLabel={words.suspend}
        tone="danger"
        pending={act.isPending}
        error={error}
        onConfirm={(reason) => act.mutateAsync({ act: 'suspend', reason }).catch(() => undefined)}
      />
      <DecisionDialog
        open={dialog === 'unsuspend'}
        onClose={() => setDialog(null)}
        title={words.backTitle}
        body={suspendReason ? `It was suspended because: ${suspendReason}` : 'It can take orders and bookings again straight away.'}
        confirmLabel={words.back}
        pending={act.isPending}
        error={error}
        onConfirm={() => act.mutateAsync({ act: 'unsuspend' }).catch(() => undefined)}
      />
    </>
  );
}
