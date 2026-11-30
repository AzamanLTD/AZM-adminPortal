/**
 * Storefronts: the custom storefronts businesses have published.
 *
 *   GET   /api/admin/storefront?page=&limit=20                 admin → { success, data: { storefronts, pagination, analytics } }
 *   GET   /api/admin/storefront/:businessProfileId/media       admin → { success, data: { businessName, media, publishedAt } }
 *   PATCH /api/admin/storefront/:businessProfileId/disable     admin
 *   PATCH /api/admin/storefront/:businessProfileId/enable      admin
 *   GET   /api/storefront/me/history  + x-admin-business-id    the business's published versions (admin acting for it)
 *   POST  /api/admin/storefront/:businessProfileId/revert/:versionId   admin
 *         puts that version into the owner's DRAFT; what customers see changes
 *         only when the storefront is published again.
 */
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, History, Image as ImageIcon, Lock, RefreshCw, RotateCcw, Store, Unlock, Activity } from 'lucide-react';
import { storefronts as sfApi } from '@/lib/api';
import { Button, Card, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Skel, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import {
  CATEGORY_LABELS, countLabel, day, failureText, moment, readStorefrontHistory, readStorefrontMedia, readStorefrontsPage, refusalOf,
} from '@/lib/readers/compliance';
import { safeUrl } from '@/lib/safeUrl';

/** @param {{ target: any, onClose: () => void }} props */
function MediaDialog({ target, onClose }) {
  const q = useQuery({ queryKey: ['compliance', 'storefront-media', target.businessProfileId], queryFn: () => sfApi.getMedia(target.businessProfileId) });
  const read = readStorefrontMedia(q.data);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Pictures and video: {target.businessName}</DialogTitle>
          <DialogDescription>Everything the published storefront and the owner's draft show, with the logo and cover.</DialogDescription>
        </DialogHeader>
        {q.isLoading ? <Skel h={160} />
          : q.isError ? <Failed inline title={failureText(q.error)} onRetry={() => q.refetch()} />
          : !read ? <Failed inline title="The media came back in a shape this page does not read." onRetry={() => q.refetch()} />
          : read.media.length === 0 ? <Empty icon={ImageIcon} title="No pictures or video" />
          : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {read.media.map((m, i) => {
                const what = (m.widgetType || 'media').replace(/_/g, ' ');
                const href = safeUrl(m.url);
                // The owner wrote this address: anything but a web address is not opened.
                if (!href) {
                  return (
                    <div key={`${i}-${m.url}`} role="status" className="grid h-[8.5rem] place-items-center rounded-[10px] border border-dashed border-[var(--stop-edge)] px-2 text-center text-[11.5px] text-[var(--stop)]">
                      {`${what}: not shown, its link is not a web address`}
                    </div>
                  );
                }
                return (
                  <a key={`${i}-${m.url}`} href={href} target="_blank" rel="noopener noreferrer" className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-sunk)] hover:border-[var(--line-firm)]">
                    {m.isVideo ? <video src={href} className="h-28 w-full object-cover" muted /> : <img src={href} alt="" referrerPolicy="no-referrer" className="h-28 w-full object-cover" />}
                    <span className="block truncate px-2 py-1 text-[11.5px] text-[var(--text-2)]">{what}</span>
                  </a>
                );
              })}
            </div>
          )}
      </DialogContent>
    </Dialog>
  );
}

/** @param {{ target: any, onClose: () => void }} props */
function VersionsDialog({ target, onClose }) {
  const qc = useQueryClient();
  const [pick, setPick] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const history = useQuery({ queryKey: ['compliance', 'storefront-history', target.businessProfileId], queryFn: () => sfApi.history(target.businessProfileId), retry: false });
  const versions = readStorefrontHistory(history.data);
  const revert = useMutation({
    mutationFn: /** @param {string} versionId */ (versionId) => sfApi.revert(target.businessProfileId, versionId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['compliance', 'storefronts'] });
      setPick(null);
      toast.success(`Version ${pick?.version} is now in ${target.businessName}'s draft`);
      onClose();
    },
    onError: (e) => setError(e.message),
  });

  return (
    <>
      <Dialog open={!pick} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Earlier versions: {target.businessName}</DialogTitle>
            <DialogDescription>Putting a version back replaces the owner's unpublished draft with it. What customers see changes only when the storefront is published again.</DialogDescription>
          </DialogHeader>
          {history.isLoading ? <Skel h={120} />
            : history.isError ? (
              <Failed inline title={`The versions could not be loaded: ${failureText(history.error)}. A version can only be put back from this list.`}
                onRetry={() => history.refetch()} />
            ) : !versions ? <Failed inline title="The versions came back in a shape this page does not read." onRetry={() => history.refetch()} />
            : versions.length === 0 ? <Empty icon={History} title="No published versions" body="Versions are kept each time the owner publishes." />
            : (
              <div className="grid gap-2">
                {versions.map((v, i) => (
                  <div key={v.id} className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] px-3 py-2">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--text)]">Version {v.version}{i === 0 ? ' (latest)' : ''}</div>
                      <div className="text-[12px] text-[var(--text-3)]">Published {moment(v.publishedAt || v.createdAt) ?? '—'}</div>
                    </div>
                    <Button size="sm" icon={RotateCcw} onClick={() => { setError(null); setPick(v); }}>Put back</Button>
                  </div>
                ))}
              </div>
            )}
        </DialogContent>
      </Dialog>
      <DecisionDialog
        open={!!pick}
        onClose={() => setPick(null)}
        title={`Put version ${pick?.version} into the draft`}
        body={`${target.businessName}'s unpublished draft is replaced by version ${pick?.version}. The live storefront does not change until it is published.`}
        confirmLabel="Put it back"
        tone="danger"
        pending={revert.isPending}
        error={error}
        onConfirm={() => pick && revert.mutateAsync(pick.id).catch(() => undefined)}
      />
    </>
  );
}

export default function Storefronts() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [media, setMedia] = useState(/** @type {any} */ (null));
  const [versions, setVersions] = useState(/** @type {any} */ (null));
  const [toggle, setToggle] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const list = useQuery({ queryKey: ['compliance', 'storefronts', page], queryFn: () => sfApi.list(page, 20), placeholderData: keepPreviousData });
  const read = readStorefrontsPage(list.data);

  const flip = useMutation({
    mutationFn: /** @param {{ id: string, off: boolean }} v */ (v) => (v.off ? sfApi.disable(v.id) : sfApi.enable(v.id)),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['compliance', 'storefronts'] });
      setToggle(null);
      toast.success(v.off ? 'Storefront switched off' : 'Storefront switched on');
    },
    onError: (e) => setError(e.message),
  });

  const offHere = read ? read.rows.filter((r) => r.disabled).length : null;

  return (
    <>
      <PageHead
        title="Storefronts"
        lede="The custom storefronts businesses have published: look at what they show, switch one off, or put an earlier version back into the owner's draft."
        actions={<Button icon={RefreshCw} onClick={() => list.refetch()}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard label="Published storefronts" icon={Store} value={read ? countLabel(read.total) : null}
          loading={list.isLoading} failed={list.isError || (list.isSuccess && !read)} />
        <StatCard label="Switched off on this page" icon={Lock} value={offHere != null ? countLabel(offHere) : null}
          hint={read && read.pages > 1 ? `Page ${page} of ${read.pages}` : undefined}
          tone={offHere ? 'hold' : 'neutral'}
          loading={list.isLoading} failed={list.isError || (list.isSuccess && !read)} />
      </div>

      {read?.analytics && read.analytics.length > 0 && (
        <section className="i-section" style={{ marginTop: 26 }}>
          <div className="i-section__head"><div><h2 className="i-h2">Visits and taps</h2><p className="i-section__lede">Every storefront event recorded, all businesses, all time.</p></div></div>
          <div className="i-stat-row">
            {read.analytics.map((a) => (
              <StatCard key={a.eventType} label={a.eventType.replace(/_/g, ' ').toLowerCase()} icon={Activity} value={countLabel(a.count)} />
            ))}
          </div>
        </section>
      )}

      <section className="i-section" style={{ marginTop: 26 }}>
        <div className="i-section__head"><div><h2 className="i-h2">Published</h2><p className="i-section__lede">Newest first.</p></div></div>
        {list.isError && !list.data ? (
          <Card><Failed title={refusalOf(list.error) ? 'You cannot see the storefronts.' : 'The storefronts could not be loaded.'}
            body={failureText(list.error)} onRetry={() => list.refetch()} /></Card>
        ) : list.isLoading ? (
          <div className="grid gap-2">{[0, 1, 2].map((i) => <Skel key={i} h={72} />)}</div>
        ) : !read ? (
          <Card><Failed title="The storefronts came back in a shape this page does not read." onRetry={() => list.refetch()} /></Card>
        ) : read.rows.length === 0 ? (
          <Card><Empty icon={Store} title="No storefront is published yet" body="A storefront appears here when its owner publishes it." /></Card>
        ) : (
          <div className="grid gap-2" data-testid="storefront-list">
            {read.rows.map((s) => (
              <Card key={s.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="grid h-11 w-11 flex-none place-items-center overflow-hidden rounded-[10px] bg-[var(--surface-sunk)]">
                  {safeUrl(s.logoUrl) ? <img src={/** @type {string} */ (safeUrl(s.logoUrl))} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Store size={18} className="text-[var(--text-3)]" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold text-[var(--text)]">{s.businessName}</div>
                  <div className="text-[12px] text-[var(--text-3)]">
                    {[s.category ? CATEGORY_LABELS[s.category] || s.category : null, s.theme ? `theme ${s.theme}` : null, s.publishedAt ? `published ${day(s.publishedAt)}` : null].filter(Boolean).join(' · ') || '—'}
                  </div>
                </div>
                {s.disabled ? <Tag tone="bad">Switched off</Tag> : <Tag tone="ok">Live</Tag>}
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="ghost" icon={ImageIcon} onClick={() => setMedia(s)}>Media</Button>
                  <Button size="sm" variant="ghost" icon={History} onClick={() => setVersions(s)}>Versions</Button>
                  {s.disabled
                    ? <Button size="sm" icon={Unlock} onClick={() => { setError(null); setToggle({ ...s, off: false }); }}>Switch on</Button>
                    : <Button size="sm" variant="danger" icon={Lock} onClick={() => { setError(null); setToggle({ ...s, off: true }); }}>Switch off</Button>}
                </div>
              </Card>
            ))}
          </div>
        )}
        {read && read.pages > 1 && (
          <div className="flex items-center justify-between gap-3 text-[12.5px] text-[var(--text-3)]">
            <span>Page {page} of {read.pages}</span>
            <div className="flex gap-2">
              <Button size="sm" icon={ChevronLeft} aria-label="Previous page" disabled={page <= 1 || list.isFetching} onClick={() => setPage(page - 1)} />
              <Button size="sm" icon={ChevronRight} aria-label="Next page" disabled={page >= read.pages || list.isFetching} onClick={() => setPage(page + 1)} />
            </div>
          </div>
        )}
      </section>

      {media && <MediaDialog target={media} onClose={() => setMedia(null)} />}
      {versions && <VersionsDialog target={versions} onClose={() => setVersions(null)} />}
      <DecisionDialog
        open={!!toggle}
        onClose={() => setToggle(null)}
        title={toggle?.off ? `Switch off ${toggle?.businessName}'s storefront` : `Switch on ${toggle?.businessName}'s storefront`}
        body={toggle?.off
          ? 'Customers can no longer open the custom storefront. The business itself, its listing and its orders are not touched.'
          : 'Customers can open the custom storefront again.'}
        confirmLabel={toggle?.off ? 'Switch off' : 'Switch on'}
        tone={toggle?.off ? 'danger' : 'primary'}
        pending={flip.isPending}
        error={error}
        onConfirm={() => toggle && flip.mutateAsync({ id: toggle.businessProfileId, off: toggle.off }).catch(() => undefined)}
      />
    </>
  );
}
