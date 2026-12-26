/**
 * QR Forge: print-ready QR codes for one permanent address on the server
 * (/api/qr/go) whose destination an admin can change after printing, plus
 * campaign codes (/api/qr/go/:slug) with their own destinations, and the scans
 * they bring in. Routes: routes/qrRoutes.js; read by src/lib/readers/system.js.
 */
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import QRCode from 'qrcode';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  QrCode, Download, Link2, Check, Printer, Monitor, Shirt, ImageIcon, ExternalLink, Clock,
  BarChart3, Activity, Users, Plus, Copy, Eye, EyeOff, Trash2, ScanLine, CalendarDays,
} from '@/components/icons';
import { toast } from 'sonner';
import api from '@/lib/api';
import {
  readQrDestination, readQrAnalytics, readQrCampaigns, readQrCampaign, fillScanDays,
} from '@/lib/readers/system';
import {
  Button, Input, Field, Tag, Card, Skel, TableSkeleton,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { PageHead, StatCard, Empty, Failed } from '@/components/kit';
import { SectionHead, fmtDate, fmtDateTime, failMessage } from '@/components/system/parts';
import { API_BASE_URL } from '@/lib/apiBase';
import { safeUrl } from '@/lib/safeUrl';

const PERMANENT_QR_URL = `${API_BASE_URL}/api/qr/go`;
const WINDOW_DAYS = 30;

// The printed code's own colours: pixels of the PNG that is downloaded, not
// the page's theme, so they are fixed values.
const INK = '#000000';
const PAPER = '#ffffff';
const CLEAR = '#00000000';

const SCHEMES = [
  { value: 'black-white', label: 'Black on white', dark: INK, light: PAPER, note: 'Best for paper, flyers and light surfaces.' },
  { value: 'white-black', label: 'White on black', dark: PAPER, light: INK, note: 'For dark print runs and stickers on dark packaging.' },
  { value: 'black-clear', label: 'Black, see-through', dark: INK, light: CLEAR, note: 'No background: for garments, merch and coloured surfaces.' },
  { value: 'white-clear', label: 'White, see-through', dark: PAPER, light: CLEAR, note: 'No background, white marks: for dark garments.' },
];

const SIZES = [
  { key: 'sticker', label: 'Sticker', px: 600, Icon: ImageIcon },
  { key: 'shirt', label: 'T-shirt', px: 1200, Icon: Shirt },
  { key: 'banner', label: 'Banner or print', px: 3000, Icon: Printer },
  { key: 'ultra', label: 'Ultra HD', px: 5000, Icon: Monitor },
];

// Destinations used from this browser: a convenience kept on this device
// only, not the server's history (the server keeps none).
const HISTORY_KEY = 'azm_qr_dest_history';
function loadHistory() {
  try { const v = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
/** @param {string} url @param {string|null} label */
function saveHistory(url, label) {
  try {
    const h = loadHistory().filter((e) => e && e.url !== url);
    h.unshift({ url, label, ts: Date.now() });
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(0, 5)));
  } catch { /* storage unavailable: nothing kept */ }
}

/** @param {HTMLCanvasElement} canvas @param {string} url @param {{ size: number, dark: string, light: string }} o */
async function renderQR(canvas, url, { size, dark, light }) {
  await QRCode.toCanvas(canvas, url, { width: size, margin: light === CLEAR ? 1 : 2, color: { dark, light }, errorCorrectionLevel: 'H' });
}

/** @param {string} url @param {number} px @param {{ value: string, dark: string, light: string }} scheme @param {string} name */
async function downloadQR(url, px, scheme, name) {
  const canvas = document.createElement('canvas');
  await renderQR(canvas, url, { size: px, dark: scheme.dark, light: scheme.light });
  const a = document.createElement('a');
  a.download = `${name}_${px}px_${scheme.value}.png`;
  a.href = canvas.toDataURL('image/png');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** @param {string} text @param {string} what */
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast.success(`${what} copied.`); } catch { toast.error('This browser would not copy it; select the address and copy it by hand.'); }
}

const isUrl = (v) => /^https?:\/\/\S+$/.test(v.trim());

export default function QrForge() {
  const qc = useQueryClient();

  const dest = useQuery({
    queryKey: ['qr', 'destination-read'],
    queryFn: async () => {
      const r = readQrDestination(await api.qr.destination());
      if (!r) throw new Error('The server sent a destination this page could not read.');
      return r;
    },
  });
  const analytics = useQuery({
    queryKey: ['qr', 'analytics-read', WINDOW_DAYS],
    queryFn: async () => {
      const r = readQrAnalytics(await api.qr.analytics(WINDOW_DAYS));
      if (!r) throw new Error('The server sent scan figures this page could not read.');
      return r;
    },
    refetchInterval: 60_000,
  });
  const campaigns = useQuery({
    queryKey: ['qr', 'campaigns-read'],
    queryFn: async () => {
      const r = readQrCampaigns(await api.qr.campaigns());
      if (!r) throw new Error('The server sent campaigns this page could not read.');
      return r;
    },
  });

  // ── The permanent code's destination ─────────────────────────────────────
  const [editUrl, setEditUrl] = useState('');
  const [editLabel, setEditLabel] = useState('');
  const [touched, setTouched] = useState(false);
  const [history, setHistory] = useState(loadHistory);
  useEffect(() => {
    if (dest.data && !touched) { setEditUrl(dest.data.url); setEditLabel(dest.data.label || ''); }
  }, [dest.data, touched]);

  const setDestination = useMutation({
    mutationFn: async (/** @type {{ url: string, label: string }} */ v) => {
      const r = readQrDestination(await api.qr.setDestination(v.url, v.label));
      if (!r) throw new Error('The server answered in a shape this page could not read; reload to see the destination.');
      return r;
    },
    onSuccess: (r) => {
      qc.setQueryData(['qr', 'destination-read'], r);
      saveHistory(r.url, r.label);
      setHistory(loadHistory());
      setTouched(false);
      toast.success('Destination changed. Every printed permanent code now leads there.');
    },
    onError: (e) => toast.error(e.message || 'The destination was not changed.'),
  });

  // ── The preview and downloads ────────────────────────────────────────────
  const [schemeKey, setSchemeKey] = useState('black-white');
  const scheme = SCHEMES.find((s) => s.value === schemeKey) || SCHEMES[0];
  const [downloading, setDownloading] = useState(/** @type {string|null} */ (null));
  const canvasRef = useRef(/** @type {HTMLCanvasElement|null} */ (null));
  const drawPreview = useCallback(async () => {
    if (!canvasRef.current) return;
    try { await renderQR(canvasRef.current, PERMANENT_QR_URL, { size: 320, dark: scheme.dark, light: scheme.light }); } catch { /* the preview stays blank */ }
  }, [scheme]);
  useEffect(() => { drawPreview(); }, [drawPreview]);

  /** @param {string} url @param {number} px @param {string} name @param {string} key */
  const download = async (url, px, name, key) => {
    setDownloading(key);
    try { await downloadQR(url, px, scheme, name); } catch (e) { toast.error(`The image could not be made: ${e instanceof Error ? e.message : 'unknown error'}`); } finally { setDownloading(null); }
  };

  // ── Campaigns ────────────────────────────────────────────────────────────
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [editing, setEditing] = useState(/** @type {{ id: string, name: string, url: string } | null} */ (null));
  const [deleting, setDeleting] = useState(/** @type {{ id: string, name: string } | null} */ (null));
  const refreshCampaigns = () => { qc.invalidateQueries({ queryKey: ['qr', 'campaigns-read'] }); qc.invalidateQueries({ queryKey: ['qr', 'analytics-read'] }); };

  const createCampaign = useMutation({
    mutationFn: async (/** @type {{ name: string, destinationUrl: string }} */ v) => {
      const c = readQrCampaign(await api.qr.createCampaign(v));
      if (!c) throw new Error('The server answered in a shape this page could not read; reload to see the campaign.');
      return c;
    },
    onSuccess: (c) => { refreshCampaigns(); setNewOpen(false); setNewName(''); setNewUrl(''); toast.success(`Campaign created at /${c.slug}.`); },
    onError: (e) => toast.error(e.message || 'The campaign was not created.'),
  });
  const updateCampaign = useMutation({
    mutationFn: async (/** @type {{ id: string, data: Record<string, unknown> }} */ v) => api.qr.updateCampaign(v.id, v.data),
    onSuccess: () => { refreshCampaigns(); setEditing(null); toast.success('Campaign updated.'); },
    onError: (e) => toast.error(e.message || 'The campaign was not updated.'),
  });
  const deleteCampaign = useMutation({
    mutationFn: async (/** @type {string} */ id) => api.qr.deleteCampaign(id),
    onSuccess: () => { refreshCampaigns(); setDeleting(null); toast.success('Campaign deleted.'); },
    onError: (e) => toast.error(e.message || 'The campaign was not deleted.'),
  });

  const days = useMemo(() => (analytics.data ? fillScanDays(analytics.data.daily, WINDOW_DAYS, Date.now()) : []), [analytics.data]);
  const maxDay = Math.max(1, ...days.map((d) => d.count));
  const a = analytics.data;
  const campaignName = useMemo(() => new Map((campaigns.data || []).map((c) => [c.id, c.name])), [campaigns.data]);
  const dirty = editUrl.trim() !== (dest.data?.url || '') || editLabel.trim() !== (dest.data?.label || '');

  return (
    <>
      <PageHead
        title="QR codes"
        lede="Print-ready QR codes whose destination you can change after they are printed, and the scans they bring in."
      />

      <div className="i-stat-row">
        <StatCard label="Scans, all time" icon={ScanLine} value={a?.totalScans?.toLocaleString()} loading={analytics.isLoading} failed={analytics.isError} />
        <StatCard label={`Scans, last ${WINDOW_DAYS} days`} icon={Activity} value={a?.recentScans?.toLocaleString()} loading={analytics.isLoading} failed={analytics.isError} />
        <StatCard label="Different visitors" icon={Users} value={a?.uniqueVisitors?.toLocaleString() ?? '—'} hint={`By IP address, last ${WINDOW_DAYS} days`} loading={analytics.isLoading} failed={analytics.isError} />
        <StatCard label="Scans a day" icon={CalendarDays} value={a && a.recentScans != null ? (a.recentScans / WINDOW_DAYS).toFixed(1) : '—'} hint={`Average over ${WINDOW_DAYS} days`} loading={analytics.isLoading} failed={analytics.isError} />
      </div>

      <section className="i-section" style={{ marginTop: 26 }}>
        <SectionHead title="The permanent code" lede="One address is baked into every printed permanent code. The server sends each scan on to the destination set here." />
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_360px]">
          <div className="grid gap-4">
            <Card className="grid grid-cols-1 gap-3 p-5">
              <h3 className="i-h3">Address in the code</h3>
              <div className="flex min-w-0 items-center gap-2 rounded-[var(--r2)] bg-[var(--surface-sunk)] py-1.5 pl-3 pr-1.5">
                <Link2 size={16} strokeWidth={1.75} className="flex-none text-[var(--text-3)]" aria-hidden />
                <code className="i-code min-w-0 flex-1 truncate text-[14px] text-[var(--text-2)]">{PERMANENT_QR_URL}</code>
                <Button size="sm" variant="ghost" icon={Copy} onClick={() => copy(PERMANENT_QR_URL, 'The code address')}>Copy</Button>
              </div>
            </Card>

            <Card className="grid gap-4 p-5">
              <h3 className="i-h3">Where it leads</h3>
              {dest.isLoading ? <Skel h={40} /> : dest.isError ? (
                <Failed inline title={failMessage(dest.error, 'The current destination could not be loaded.')} onRetry={() => dest.refetch()} />
              ) : dest.data && (
                safeUrl(dest.data.url) ? (
                  <a href={/** @type {string} */ (safeUrl(dest.data.url))} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 rounded-[var(--r2)] bg-[var(--surface-sunk)] px-3 py-2.5 text-[14px] text-[var(--accent-ink)]">
                    <span className="truncate font-medium">{dest.data.label || dest.data.url}</span>
                    <ExternalLink size={14} strokeWidth={1.75} className="shrink-0" aria-hidden />
                    <span className="ml-auto hidden max-w-[260px] truncate text-[13px] text-[var(--text-3)] sm:block">{dest.data.url}</span>
                  </a>
                ) : (
                  <div role="status" className="rounded-[var(--r2)] border border-[var(--stop-edge)] bg-[var(--stop-bg)] px-3 py-2.5 text-[14px] text-[var(--stop)]">
                    {`${dest.data.label || dest.data.url}: not linked, the destination is not a web address`}
                  </div>
                )
              )}
              <Field label="New destination" hint="Must start with http:// or https://" error={editUrl && !isUrl(editUrl) ? 'This is not a web address.' : undefined}>
                {({ id, invalid }) => <Input id={id} invalid={invalid} value={editUrl} placeholder="https://…"
                  onChange={(e) => { setTouched(true); setEditUrl(e.target.value); }} />}
              </Field>
              <Field label="Label (for your records)">
                {({ id }) => <Input id={id} value={editLabel} placeholder="e.g. Accra launch page"
                  onChange={(e) => { setTouched(true); setEditLabel(e.target.value); }} />}
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" icon={Check} loading={setDestination.isPending}
                  disabled={!isUrl(editUrl) || !dirty}
                  onClick={() => setDestination.mutate({ url: editUrl.trim(), label: editLabel.trim() })}>
                  Change destination
                </Button>
                {touched && dest.data && <Button variant="ghost" onClick={() => setTouched(false)}>Undo my edits</Button>}
              </div>
              {history.length > 0 && (
                <div className="grid gap-1">
                  <p className="i-caption flex items-center gap-1.5"><Clock size={14} strokeWidth={1.75} aria-hidden /> Used from this browser</p>
                  <div className="i-rows">
                    {history.map((h) => (
                      <button key={`${h.url}-${h.ts}`} type="button" className="i-row i-row--link min-h-[48px] py-2 text-left"
                        onClick={() => { setTouched(true); setEditUrl(String(h.url || '')); setEditLabel(String(h.label || '')); }}>
                        <span className="i-row__main">
                          <span className="i-row__title truncate">{h.label || h.url}</span>
                          {h.label && <span className="i-row__meta truncate">{h.url}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          <Card className="grid gap-4 p-5">
            <h3 className="i-h3">Preview and download</h3>
            <div className="grid place-items-center rounded-[var(--r4)] p-4"
              style={scheme.light === CLEAR
                ? { backgroundImage: 'repeating-conic-gradient(var(--line) 0% 25%, var(--surface-sunk) 0% 50%)', backgroundSize: '16px 16px' }
                : { background: 'var(--surface-sunk)' }}>
              <canvas ref={canvasRef} className="block max-w-full rounded-[var(--r2)]" aria-label="The permanent QR code" />
            </div>
            {scheme.light === CLEAR && <p className="i-small text-center">The squares show where the image is see-through.</p>}
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Colours">
              {SCHEMES.map((s) => {
                const on = schemeKey === s.value;
                return (
                  <button key={s.value} type="button" aria-pressed={on} onClick={() => setSchemeKey(s.value)}
                    className={`rounded-[var(--r2)] border px-3 py-2 text-left text-[14px] font-medium text-[var(--text)] transition-colors ${on ? '' : 'hover:border-[var(--line-firm)]'}`}
                    style={{ borderColor: on ? 'var(--accent-ink)' : 'var(--line)', background: on ? 'var(--accent-soft)' : 'var(--surface)' }}>
                    {s.label}
                  </button>
                );
              })}
            </div>
            <p className="i-small">{scheme.note} Every size uses the highest error correction, so it still scans with up to 30% covered.</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {SIZES.map(({ key, label, px, Icon }) => (
                <Button key={key} icon={Icon} loading={downloading === key} disabled={!!downloading}
                  onClick={() => download(PERMANENT_QR_URL, px, 'azaman_qr', key)}>
                  {label} <span className="i-num font-normal text-[var(--text-3)]">{px}px</span>
                </Button>
              ))}
            </div>
          </Card>
        </div>
      </section>

      <section className="i-section">
        <SectionHead title="Scans" lede={`Every scan of every code (permanent and campaign), by UTC day, over the last ${WINDOW_DAYS} days.`} />
        {analytics.isLoading ? <Skel h={240} /> : analytics.isError ? (
          <Card><Failed title="The scans could not be loaded." body={failMessage(analytics.error, '')} onRetry={() => analytics.refetch()} /></Card>
        ) : a && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <Card className="grid gap-4 p-5">
              <h3 className="i-h3">Scans a day</h3>
              {a.recentScans === 0 ? (
                <Empty icon={BarChart3} title={`No scans in the last ${WINDOW_DAYS} days`} />
              ) : (
                <div className="grid gap-2">
                  <div className="flex h-44 items-end gap-1" role="img" aria-label={`Scans a day over the last ${WINDOW_DAYS} days`}>
                    {days.map((d) => (
                      <div key={d.date} className="flex h-full flex-1 flex-col justify-end" title={`${d.count} scan(s) on ${d.date}`}>
                        <div className="w-full rounded-t-[3px]" style={{ height: `${(d.count / maxDay) * 100}%`, minHeight: d.count ? 2 : 0, background: 'var(--accent)' }} />
                      </div>
                    ))}
                  </div>
                  <div className="i-small i-num flex justify-between border-t border-[var(--line)] pt-2">
                    <span>{days[0]?.date}</span><span>{days[days.length - 1]?.date}</span>
                  </div>
                </div>
              )}
            </Card>
            <Card>
              <div className="px-5 pb-2 pt-5"><h3 className="i-h3">The last ten scans</h3></div>
              {a.lastScans.length === 0 ? <Empty icon={ScanLine} title="No scans yet" /> : (
                <div className="i-table-wrap rounded-[inherit]">
                  <table className="i-table">
                    <thead><tr><th>When</th><th>Code</th><th>IP address</th><th>Came from</th></tr></thead>
                    <tbody>
                      {a.lastScans.map((s) => (
                        <tr key={s.id}>
                          <td className="whitespace-nowrap">{fmtDateTime(s.createdAt)}</td>
                          <td>{s.campaignId ? (campaignName.get(s.campaignId) || 'A campaign') : 'Permanent'}</td>
                          <td className="whitespace-nowrap">{s.ipAddress ? <span className="i-code text-[var(--text-2)]">{s.ipAddress}</span> : 'Not recorded'}</td>
                          <td className="max-w-[160px] truncate" title={s.referrer || s.userAgent || ''}>{s.referrer || 'Direct'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}
      </section>

      <section className="i-section">
        <SectionHead title="Campaigns"
          lede="Codes with their own address and destination. A campaign that is turned off or deleted redirects its codes to /qr/go, an address the server does not answer today, so those printed codes stop working."
          actions={<Button variant="primary" icon={Plus} onClick={() => setNewOpen(true)}>New campaign</Button>} />
        {campaigns.isLoading ? <Card><TableSkeleton rows={3} cols={5} /></Card> : campaigns.isError ? (
          <Card><Failed title="The campaigns could not be loaded." body={failMessage(campaigns.error, '')} onRetry={() => campaigns.refetch()} /></Card>
        ) : campaigns.data && campaigns.data.length === 0 ? (
          <Card><Empty icon={QrCode} title="No campaigns yet" body="Create one to get a code with its own address and its own scan count."
            action={<Button icon={Plus} onClick={() => setNewOpen(true)}>New campaign</Button>} /></Card>
        ) : (
          <Card>
            <div className="i-table-wrap rounded-[inherit]">
              <table className="i-table">
                <thead><tr><th>Campaign</th><th>Leads to</th><th data-numeric>Scans</th><th>State</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {(campaigns.data || []).map((c) => {
                    const url = `${PERMANENT_QR_URL}/${c.slug}`;
                    return (
                      <tr key={c.id}>
                        <td className="py-2.5">
                          <span className="block font-medium text-[var(--text)]">{c.name}</span>
                          <span className="i-small block whitespace-nowrap"><span className="i-code text-[var(--text-2)]">/{c.slug}</span> · since {fmtDate(c.createdAt)}</span>
                        </td>
                        <td className="max-w-[220px] truncate" title={c.destinationUrl || ''}>{c.destinationUrl || '—'}</td>
                        <td data-numeric>{c.totalScans?.toLocaleString() ?? '—'}</td>
                        <td><Tag tone={c.isActive ? 'ok' : 'neutral'}>{c.isActive ? 'On' : 'Off'}</Tag></td>
                        <td className="whitespace-nowrap text-right">
                          <Button size="sm" variant="ghost" icon={Copy} aria-label={`Copy the address of ${c.name}`} onClick={() => copy(url, 'The campaign address')} />
                          <Button size="sm" variant="ghost" icon={Download} aria-label={`Download the ${c.name} code`} loading={downloading === c.id} disabled={!!downloading}
                            onClick={() => download(url, 1200, `azaman_qr_${c.slug}`, c.id)} />
                          <Button size="sm" variant="ghost" icon={Link2} aria-label={`Change where ${c.name} leads`} onClick={() => setEditing({ id: c.id, name: c.name, url: c.destinationUrl || '' })} />
                          <Button size="sm" variant="ghost" icon={c.isActive ? EyeOff : Eye} aria-label={c.isActive ? `Turn ${c.name} off` : `Turn ${c.name} on`}
                            loading={updateCampaign.isPending && updateCampaign.variables?.id === c.id && !editing}
                            onClick={() => updateCampaign.mutate({ id: c.id, data: { isActive: !c.isActive } })} />
                          <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Delete ${c.name}`} onClick={() => setDeleting({ id: c.id, name: c.name })} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </section>

      <Dialog open={newOpen} onOpenChange={(o) => { if (!o) setNewOpen(false); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New campaign</DialogTitle>
            <DialogDescription>Its address is made from the name; the server adds a few characters if the name is taken.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Name" required>{({ id }) => <Input id={id} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Kumasi market launch" autoFocus />}</Field>
            <Field label="Leads to" required error={newUrl && !isUrl(newUrl) ? 'This is not a web address.' : undefined}>
              {({ id, invalid }) => <Input id={id} invalid={invalid} value={newUrl} onChange={(e) => setNewUrl(e.target.value)} placeholder="https://…" />}
            </Field>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNewOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={createCampaign.isPending} disabled={!newName.trim() || !isUrl(newUrl)}
              onClick={() => createCampaign.mutate({ name: newName.trim(), destinationUrl: newUrl.trim() })}>Create campaign</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Where {editing?.name} leads</DialogTitle>
            <DialogDescription>Its printed codes follow the change at once.</DialogDescription>
          </DialogHeader>
          <Field label="Leads to" error={editing?.url && !isUrl(editing.url) ? 'This is not a web address.' : undefined}>
            {({ id, invalid }) => <Input id={id} invalid={invalid} value={editing?.url || ''} autoFocus
              onChange={(e) => setEditing((v) => (v ? { ...v, url: e.target.value } : v))} placeholder="https://…" />}
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button variant="primary" loading={updateCampaign.isPending} disabled={!editing || !isUrl(editing.url)}
              onClick={() => editing && updateCampaign.mutate({ id: editing.id, data: { destinationUrl: editing.url.trim() } })}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(o) => { if (!o) setDeleting(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {deleting?.name}?</DialogTitle>
            <DialogDescription>
              Its printed codes stop working, and its scans stay in the overall count without their link to it. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Keep it</Button>
            <Button variant="danger" loading={deleteCampaign.isPending} onClick={() => deleting && deleteCampaign.mutate(deleting.id)}>Delete campaign</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
