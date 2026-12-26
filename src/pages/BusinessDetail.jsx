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
 * Its orders, people, rooms, tables and vehicles are looked at in the business
 * portal, where an admin opens any business; this page links there.
 * (GET /api/business/:bizId is the public profile: it hides a suspended
 * business, so the admin page does not use it.)
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTabWords } from '@/lib/paneActive';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft, Ban, Building2, ChevronRight, Globe, MapPin, Package, RefreshCw, ShieldCheck, Star, TrendingUp, Users,
} from '@/components/icons';
import { businesses as bizApi } from '@/lib/api';
import { Button, Card, Skel, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { FeaturedCard } from '@/components/compliance/FeaturedCard';
import { TestingCard, TestingTag, standingWords } from '@/components/compliance/TestingBusinesses';
import { useRights } from '@/components/compliance/useRights';
import {
  CATEGORY_LABELS, CONTACTS_HIDDEN, day, failureText, findBusinessRow, ownerContacts, readBusinessProfile, refusalOf, usdc,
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

/** Where a business is looked into: its own portal, opened by an admin on the picker with this business found. */
const portalOf = (bizId) => `https://azm-business-portal.vercel.app/admin-marketplace?find=${encodeURIComponent(bizId)}`;

/** One fact in a list of facts (`<dl className="i-kv">`). @param {{ label: string, value: import('react').ReactNode }} props */
function Fact({ label, value }) {
  return (<><dt>{label}</dt><dd>{value ?? '—'}</dd></>);
}

export default function BusinessDetail() {
  const { bizId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rights = useRights();
  const [dialog, setDialog] = useState(/** @type {null | 'suspend' | 'unsuspend'} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const lookup = useQuery({
    queryKey: ['compliance', 'business', 'row', bizId],
    queryFn: () => bizApi.find({ q: bizId, limit: '50' }),
    enabled: !!bizId,
  });
  const found = findBusinessRow(lookup.data, bizId);
  const row = found?.row ?? null;
  useTabWords(row?.businessName);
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
          {p?.isPausedByOwner && <Tag tone="warn" mark="paused">Paused by owner</Tag>}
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
          <div>
            <h2 className="i-h2">Orders, people and places</h2>
            <p className="i-section__lede">The day-to-day records are kept in the business portal. Sign in there with this same account to look in on them.</p>
          </div>
          <a className="i-btn" href={portalOf(row.bizId)} target="_blank" rel="noopener noreferrer"><Globe size={16} strokeWidth={1.75} aria-hidden />Open this business</a>
        </div>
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
