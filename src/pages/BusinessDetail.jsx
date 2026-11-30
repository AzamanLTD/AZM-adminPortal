/**
 * A business, from the admin's side: who owns it, its checks and standing,
 * its escrow record, where it trades and what it sells.
 *
 *   GET  /api/admin/businesses?q=<bizId>              every admin role   the row with exactly this BIZ id (works while suspended);
 *        the owner's contacts only with users.view (otherwise contactsHidden, and the page says who is shown them)
 *   GET  /api/admin/marketplace-businesses/:id        users.view   the full profile (by the uuid from that row)
 *   POST /api/admin/businesses/:bizId/suspend         business.manage   { reason }
 *   POST /api/admin/businesses/:bizId/unsuspend       business.manage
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
  ArrowLeft, Ban, Building2, Construction, FileCheck, Globe, MapPin, Package, RefreshCw, ShieldCheck, Star, TrendingUp, Users,
} from 'lucide-react';
import { businesses as bizApi } from '@/lib/api';
import { Button, Card, Segmented, Skel, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import {
  CATEGORY_LABELS, CONTACTS_HIDDEN, day, failureText, findBusinessRow, ghs, isMissingRoute, moment, ownerContacts, readBusinessProfile,
  readOpsList, refusalOf, usdc,
} from '@/lib/readers/compliance';
import { safeUrl } from '@/lib/safeUrl';

/**
 * The business's website, as its owner typed it: a link only when it is a web
 * address (lib/safeUrl), otherwise the words alone.
 * @param {{ value: string }} props
 */
function Website({ value }) {
  const href = safeUrl(value);
  if (!href) return <span title="Not a web address, so not linked">{value}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[var(--accent-ink)] hover:underline">
      <Globe size={12} />{value}
    </a>
  );
}

/** @typedef {{ label: string, cell: (r: any) => import('react').ReactNode }} Col */
/** @type {Record<string, { label: string, fetch: (bizId: string) => Promise<any>, key: string, cols: Col[] }>} */
const OPS = {
  orders: {
    label: 'Orders', fetch: (b) => bizApi.orders(b), key: 'orders',
    cols: [
      { label: 'Order', cell: (r) => <span className="font-mono">{r.orderRef || r.id}</span> },
      { label: 'What', cell: (r) => r.title || '—' },
      { label: 'Amount', cell: (r) => (r.amountGhs != null ? ghs(r.amountGhs) : usdc(r.amountUsdc)) ?? '—' },
      { label: 'Status', cell: (r) => <Tag tone="neutral">{r.status}</Tag> },
      { label: 'Placed', cell: (r) => moment(r.createdAt) ?? '—' },
    ],
  },
  employees: {
    label: 'Staff', fetch: (b) => bizApi.employees(b), key: 'employees',
    cols: [
      { label: 'Role', cell: (r) => r.title || r.role || '—' },
      { label: 'Department', cell: (r) => r.department || '—' },
      { label: 'Status', cell: (r) => <Tag tone="neutral">{r.status}</Tag> },
      { label: 'Hired', cell: (r) => day(r.hireDate) ?? '—' },
    ],
  },
  rooms: {
    label: 'Rooms', fetch: (b) => bizApi.hotelRooms(b), key: 'rooms',
    cols: [
      { label: 'Room', cell: (r) => r.roomNumber },
      { label: 'Type', cell: (r) => r.roomType || '—' },
      { label: 'Status', cell: (r) => <Tag tone="neutral">{r.status}</Tag> },
      { label: 'Night', cell: (r) => usdc(r.basePriceUsdc) ?? '—' },
    ],
  },
  housekeeping: {
    label: 'Housekeeping', fetch: (b) => bizApi.housekeeping(b), key: 'tasks',
    cols: [
      { label: 'Task', cell: (r) => r.taskType || '—' },
      { label: 'Status', cell: (r) => <Tag tone="neutral">{r.status}</Tag> },
      { label: 'Made', cell: (r) => moment(r.createdAt) ?? '—' },
    ],
  },
  kitchen: {
    label: 'Kitchen', fetch: (b) => bizApi.kitchenOrders(b), key: 'orders',
    cols: [
      { label: 'Ticket', cell: (r) => `#${r.ticketNumber ?? '?'}` },
      { label: 'Table', cell: (r) => r.tableNumber || '—' },
      { label: 'Status', cell: (r) => <Tag tone="neutral">{r.status}</Tag> },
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
      { label: 'Plate', cell: (r) => <span className="font-mono">{r.licensePlate || '—'}</span> },
      { label: 'Vehicle', cell: (r) => [r.make, r.model].filter(Boolean).join(' ') || r.type || '—' },
      { label: 'Seats', cell: (r) => r.capacity ?? '—' },
      { label: 'In service', cell: (r) => (r.isActive === false ? 'No' : 'Yes') },
    ],
  },
  drivers: {
    label: 'Drivers', fetch: (b) => bizApi.drivers(b), key: 'drivers',
    cols: [
      { label: 'Route', cell: (r) => r.routeName || '—' },
      { label: 'Shift', cell: (r) => r.shiftLabel || '—' },
      { label: 'Status', cell: (r) => <Tag tone="neutral">{r.status}</Tag> },
      { label: 'Day', cell: (r) => day(r.assignmentDate) ?? '—' },
    ],
  },
  trips: {
    label: 'Trips', fetch: (b) => bizApi.trips(b), key: 'trips',
    cols: [
      { label: 'Route', cell: (r) => r.routeName || `${r.origin || '?'} to ${r.destination || '?'}` },
      { label: 'Leaves', cell: (r) => moment(r.departureAt) ?? '—' },
      { label: 'Fare', cell: (r) => usdc(r.fareUsdc) ?? '—' },
      { label: 'Status', cell: (r) => <Tag tone="neutral">{r.status}</Tag> },
    ],
  },
};
/** The extra tabs a business of a category has (BusinessCategory values). */
const VERTICAL = { HOSPITALITY: ['rooms', 'housekeeping'], FOOD_BEVERAGE: ['kitchen', 'tables'], LOGISTICS: ['fleet', 'drivers', 'trips'] };

/** @param {{ bizId: string, tab: string }} props */
function OpsPanel({ bizId, tab }) {
  const def = OPS[tab];
  const q = useQuery({ queryKey: ['compliance', 'business', 'ops', bizId, tab], queryFn: () => def.fetch(bizId), retry: false });
  if (q.isLoading) return <Skel h={120} />;
  if (q.isError) {
    return isMissingRoute(q.error)
      ? <Empty icon={Construction} title="This is not available yet." body={`The server has no admin view of a business's ${def.label.toLowerCase()} yet.`} />
      : <Failed inline title={failureText(q.error)} onRetry={() => q.refetch()} />;
  }
  const rows = readOpsList(q.data, def.key);
  if (!rows) return <Failed inline title={`The ${def.label.toLowerCase()} came back in a shape this page does not read.`} onRetry={() => q.refetch()} />;
  if (!rows.length) return <Empty icon={Package} title={`No ${def.label.toLowerCase()} yet`} />;
  return (
    <div className="overflow-x-auto">
      <table className="f-tab i-table">
        <thead><tr>{def.cols.map((c) => <th key={c.label}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r?.id ?? i}>{def.cols.map((c) => <td key={c.label}>{c.cell(r)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** @param {{ label: string, value: import('react').ReactNode }} props */
function Fact({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-[var(--line)] py-1.5 last:border-0">
      <span className="text-[12px] text-[var(--text-3)]">{label}</span>
      <span className="min-w-0 text-right text-[12.5px] text-[var(--text)]">{value ?? '—'}</span>
    </div>
  );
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

  const act = useMutation({
    mutationFn: /** @param {{ act: 'suspend' | 'unsuspend', reason?: string }} v */ (v) => (
      v.act === 'suspend' ? bizApi.suspend(bizId, v.reason) : bizApi.unsuspend(bizId)),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['compliance', 'business'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'businesses'] });
      qc.invalidateQueries({ queryKey: ['compliance', 'biz-count'] });
      setDialog(null);
      toast.success(v.act === 'suspend' ? 'Business suspended' : 'Business reinstated');
    },
    onError: (e) => { rights.heard('business.manage', e); setError(e.message); },
  });

  const back = <Button icon={ArrowLeft} variant="ghost" onClick={() => navigate('/businesses')}>All businesses</Button>;

  if (lookup.isLoading) {
    return (<>
      <PageHead title="Business" lede={bizId} actions={back} />
      <div className="grid gap-3">{[0, 1, 2].map((i) => <Skel key={i} h={90} />)}</div>
    </>);
  }
  if (lookup.isError || !found) {
    return (<>
      <PageHead title="Business" lede={bizId} actions={back} />
      <Card><Failed title={lookup.isError ? (refusalOf(lookup.error) ? `You cannot see this business. ${refusedBy(lookup.error)}` : 'This business could not be loaded.') : 'The business came back in a shape this page does not read.'}
        body={lookup.isError ? failureText(lookup.error) : undefined} onRetry={refusalOf(lookup.error) ? undefined : () => lookup.refetch()} /></Card>
    </>);
  }
  if (!row) {
    return (<>
      <PageHead title="Business" lede={bizId} actions={back} />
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
        lede={[row.bizId, category ? CATEGORY_LABELS[category] || category : null,
          owner.hidden ? `owner: ${CONTACTS_HIDDEN.toLowerCase()}` : owner.username ? `owned by @${owner.username}` : null].filter(Boolean).join(' · ')}
        actions={<>
          {back}
          <Button icon={RefreshCw} onClick={() => { lookup.refetch(); profileQ.refetch(); }}>Refresh</Button>
          {may ? (suspended
            ? <Button variant="primary" icon={ShieldCheck} onClick={() => { setError(null); setDialog('unsuspend'); }}>Reinstate</Button>
            : <Button variant="danger" icon={Ban} onClick={() => { setError(null); setDialog('suspend'); }}>Suspend</Button>) : null}
        </>}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag status={row.kybStatus || undefined} />
          {suspended ? <Tag tone="bad">Suspended{suspendReason ? `: ${suspendReason}` : ''}</Tag> : <Tag tone="ok">Active</Tag>}
          {p?.isPausedByOwner && <Tag tone="warn">Paused by owner</Tag>}
          {p?.storefrontDisabled && <Tag tone="bad">Storefront switched off</Tag>}
          {p && p.isPubliclyDiscoverable === false && <Tag tone="neutral">Hidden from discovery</Tag>}
          <Link to="/business-kyb" className="ml-1 inline-flex items-center gap-1 text-[12px] text-[var(--accent-ink)] hover:underline"><FileCheck size={12} /> KYB queue</Link>
          {!may && <span className="text-[11.5px] text-[var(--text-3)]">Suspending: {rights.why('business.manage')}</span>}
        </div>
      </PageHead>

      <div className="i-stat-row">
        <StatCard label="Escrows completed" icon={ShieldCheck}
          value={row.completedEscrows != null && row.totalEscrows != null ? `${row.completedEscrows} of ${row.totalEscrows}` : null}
          failed={row.totalEscrows == null} />
        <StatCard label="Escrow volume" icon={TrendingUp} value={usdc(row.totalVolumeUsdc)} hint="USDC, all time" failed={row.totalVolumeUsdc == null} />
        <StatCard label="Rating" icon={Star} loading={profileQ.isLoading} failed={profileQ.isError || (profileQ.isSuccess && !p)}
          value={p ? (p.reviewCount ? `${(p.averageRating ?? 0).toFixed(2)} ★` : 'No reviews') : null}
          hint={p?.reviewCount ? `${p.reviewCount} review${p.reviewCount === 1 ? '' : 's'}` : undefined} />
        <StatCard label="Followers" icon={Users} loading={profileQ.isLoading} failed={profileQ.isError || (profileQ.isSuccess && (!p || p.counts.followers == null))}
          value={p?.counts.followers != null ? p.counts.followers.toLocaleString('en-US') : null} />
      </div>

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
            <div className="grid gap-3 md:grid-cols-2">
              <Card className="p-4">
                {p.description ? <p className="mb-2 text-[13px] text-[var(--text-2)]">{p.description}</p> : <p className="mb-2 text-[12.5px] text-[var(--text-3)]">No description.</p>}
                <Fact label="Category" value={category ? CATEGORY_LABELS[category] || category : null} />
                <Fact label="Joined" value={day(p.createdAt)} />
                <Fact label="Verified" value={p.verifiedAt ? day(p.verifiedAt) : 'Not yet'} />
                <Fact label="Website" value={p.website ? <Website value={p.website} /> : null} />
              </Card>
              <Card className="p-4">
                <Fact label="Owner" value={owner.hidden ? CONTACTS_HIDDEN : owner.username ? `@${owner.username}` : 'Not sent'} />
                <Fact label="Owner email" value={owner.hidden ? CONTACTS_HIDDEN : owner.email || 'Not sent'} />
                <Fact label="Business email" value={p.contactEmail} />
                <Fact label="Phone" value={p.phoneNumber} />
                <Fact label="Address" value={[p.address, p.country].filter(Boolean).join(', ') || null} />
              </Card>
            </div>
          </section>

          <section className="i-section">
            <div className="i-section__head"><div><h2 className="i-h2">Places ({p.locations.length})</h2></div></div>
            {p.locations.length ? (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {p.locations.map((l) => (
                  <Card key={l.id} className="flex items-start gap-2 p-3">
                    <MapPin size={15} className="mt-0.5 flex-none text-[var(--accent-ink)]" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--text)]">{l.label || 'Unnamed'}{l.isPrimary ? ' (main)' : ''}</div>
                      <div className="text-[12px] text-[var(--text-3)]">{[l.address, l.city, l.region].filter(Boolean).join(', ') || 'No address'}</div>
                      {!l.isActive && <Tag tone="neutral">Closed</Tag>}
                    </div>
                  </Card>
                ))}
              </div>
            ) : <Card><Empty icon={MapPin} title="No places yet" /></Card>}
          </section>

          <section className="i-section">
            <div className="i-section__head"><div><h2 className="i-h2">Products</h2><p className="i-section__lede">The newest ten.</p></div></div>
            {p.products.length ? (
              <Card className="overflow-x-auto">
                <table className="f-tab i-table">
                  <thead><tr><th>Product</th><th className="text-right">Price</th><th className="text-right">Orders</th><th>On sale</th></tr></thead>
                  <tbody>{p.products.map((pr) => (
                    <tr key={pr.id}>
                      <td>{pr.name}</td>
                      <td className="f-num text-right">{usdc(pr.priceUsdc) ?? '—'}</td>
                      <td className="f-num text-right">{pr.totalOrders ?? '—'}</td>
                      <td>{pr.isActive ? <Tag tone="ok">Yes</Tag> : <Tag tone="neutral">No</Tag>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </Card>
            ) : <Card><Empty icon={Package} title="No products yet" /></Card>}
            <p className="text-[12px] text-[var(--text-3)]">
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
        <Card className="p-4"><OpsPanel key={currentTab} bizId={bizId} tab={currentTab} /></Card>
      </section>

      <DecisionDialog
        open={dialog === 'suspend'}
        onClose={() => setDialog(null)}
        title={`Suspend ${row.businessName}`}
        body="The business is hidden and takes no new orders or bookings until it is reinstated."
        reason="required"
        reasonLabel="Reason (kept with the business)"
        confirmLabel="Suspend business"
        tone="danger"
        pending={act.isPending}
        error={error}
        onConfirm={(reason) => act.mutateAsync({ act: 'suspend', reason }).catch(() => undefined)}
      />
      <DecisionDialog
        open={dialog === 'unsuspend'}
        onClose={() => setDialog(null)}
        title={`Reinstate ${row.businessName}`}
        body={suspendReason ? `It was suspended because: ${suspendReason}` : 'It can take orders and bookings again straight away.'}
        confirmLabel="Reinstate business"
        pending={act.isPending}
        error={error}
        onConfirm={() => act.mutateAsync({ act: 'unsuspend' }).catch(() => undefined)}
      />
    </>
  );
}
