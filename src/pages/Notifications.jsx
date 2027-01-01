/**
 * Notifications (/notifications): everything waiting on an operator, gathered
 * from each queue. There is no admin notification table on the server, so the
 * feed is built from the queues themselves (src/lib/readers/ops.js buildFeed).
 * A queue that fails or refuses is named as such; the page never calls the
 * feed "clear" while a queue could not be checked.
 *
 *   GET /api/admin/withdrawals/pending?page=1&limit=100     withdrawals.review
 *   GET /api/admin/payouts/needs-review?page=1&limit=100    withdrawals.review
 *   GET /api/admin/disputes?page=1&limit=100                disputes.view
 *   GET /api/admin/disputes/resolutions?limit=20            disputes.view
 *   GET /api/admin/escrow-disputes?page=1&limit=100         disputes.view
 *   GET /api/admin/war-room/alerts?acknowledged=false|true  admin
 *   GET /api/admin/kyc/pending?page=1&limit=100             users.view
 *   GET /api/vendor/applications?status=PENDING&limit=50    admin
 *   GET /api/admin/proof-of-residency/queue                 admin
 *
 *   GET /api/admin/system-health/attention                  admin: the To do list,
 *     one line for each queue with somebody waiting, the longest wait first
 *
 * "Read" marks are kept in this browser only (they are not on the server).
 */
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, CheckCheck, ChevronDown, ChevronUp, ChevronRight, Wallet, Swords, Lock, PiggyBank,
  ShieldCheck, Store, Home, Circle, RefreshCw, CloudOff,
} from '@/components/icons';
import { AnnouncementAction } from '@/components/system/AnnouncementAction';
import { PageHead, Empty, Failed } from '@/components/kit';
import { Button, Card, CardBody, Tag, Segmented } from '@/components/forge';
import {
  useWithdrawalFeed, useNeedsReviewFeed, useDisputeQueue, useResolutionFeed, useEscrowDisputeList,
  useSusuAlertFeed, useKycFeed, useVendorFeed, useResidencyFeed,
} from '@/lib/readers/ops.hooks';
import { buildFeed, failureOf, count } from '@/lib/readers/ops';
import { Ago, Notice, sayEnum } from '@/components/ops/OpsBits';
import { QueueRow } from '@/components/system/SystemParts';
import { useAttention } from '@/lib/readers/systemView.hooks';
import { queueLines } from '@/lib/systemView';
import { usdcOn } from '@/lib/cryptoScope';
import { momentText } from '@/lib/dates';

const READ_KEY = 'admin_notifications_read';
const READ_CAP = 500;

function loadRead() {
  try { const raw = window.localStorage.getItem(READ_KEY); return raw ? JSON.parse(raw) || {} : {}; } catch { return {}; }
}
function saveRead(map) {
  try {
    let entries = Object.entries(map);
    if (entries.length > READ_CAP) entries = entries.sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, READ_CAP);
    window.localStorage.setItem(READ_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* private mode or full storage: the marks last this visit only */ }
}

const SOURCE_META = {
  WITHDRAWAL: { label: 'Withdrawals', icon: Wallet },
  DISPUTE: { label: 'Trade disputes', icon: Swords },
  ESCROW: { label: 'Escrow', icon: Lock },
  SUSU: { label: 'Susu', icon: PiggyBank },
  KYC: { label: 'Identity', icon: ShieldCheck },
  VENDOR: { label: 'Vendors', icon: Store },
  RESIDENCY: { label: 'Residency', icon: Home },
};
const SEVERITY = { CRITICAL: ['bad', 'Critical'], HIGH: ['warn', 'High'], MEDIUM: ['info', 'Medium'], LOW: ['neutral', 'Low'] };
const STATUS_FILTERS = [{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'all', label: 'All' }];
const ROUTE_WORDS = {
  '/withdrawals': 'Open withdrawals', '/war-room': 'Open the war room', '/escrow-disputes': 'Open escrow disputes',
  '/susu-incidents': 'Open Susu incidents', '/users': 'Open users and KYC', '/residency-queue': 'Open residency',
};

/** A line the server built from its own words: each enum in it said as words. @param {string} s */
const sayLine = (s) => String(s).split(' · ').map(sayEnum).join(' · ');

function NotificationRow({ n, onRead, onOpen }) {
  const [open, setOpen] = useState(false);
  const meta = SOURCE_META[n.source] || { label: n.source, icon: Circle };
  const Icon = meta.icon;
  const [tone, sev] = SEVERITY[n.severity] || ['neutral', n.severity];
  const unread = !n.read && n.status === 'open';
  const toggle = () => { if (!open && !n.read) onRead(n.id); setOpen(!open); };
  const details = (n.details || []).filter(([, v]) => v !== null && v !== undefined && v !== '');
  return (
    <Card data-testid={`note-${n.id}`} data-unread={unread || undefined}>
      <button type="button" onClick={toggle} aria-expanded={open} aria-label={`${n.title}${unread ? ', unread' : ''}`}
        className="w-full text-left flex items-start gap-3" style={{ padding: '14px 16px', cursor: 'pointer' }}>
        <span style={{ width: 32, height: 32, flex: 'none', display: 'grid', placeItems: 'center', borderRadius: 'var(--r2)', background: 'var(--surface-sunk)', color: 'var(--text-2)' }}>
          <Icon size={16} strokeWidth={1.75} aria-hidden />
        </span>
        <span className="flex-1 min-w-0">
          <span style={{ display: 'block', font: `${unread ? 600 : 500} 14px/1.4 var(--font)`, color: 'var(--text)' }}>{n.title}</span>
          {n.description && <span className="i-small" style={{ display: 'block', marginTop: 2, color: 'var(--text-2)', overflowWrap: 'anywhere' }}>{sayLine(n.description)}</span>}
          <span className="flex items-center gap-2 flex-wrap" style={{ marginTop: 8 }}>
            {unread && <span style={{ font: '600 13px/1 var(--font)', color: 'var(--accent-ink)' }}>New</span>}
            <Tag tone={tone}>{sev}</Tag>
            <Tag tone="neutral">{meta.label}</Tag>
            {n.status === 'resolved' && <Tag tone="ok">Resolved</Tag>}
            <span className="i-small">
              {n.createdAt ? <Ago iso={n.createdAt} /> : n.accountCreatedAt ? <Ago iso={n.accountCreatedAt} prefix="account made " /> : 'time not sent'}
            </span>
          </span>
        </span>
        {open
          ? <ChevronUp size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none' }} aria-hidden />
          : <ChevronDown size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none' }} aria-hidden />}
      </button>
      {open && (
        <div style={{ borderTop: '1px solid var(--line)', padding: '16px 16px 16px 60px' }} className="grid gap-4">
          {details.length > 0 && (
            <dl className="i-kv">
              {details.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt>{k}</dt>
                  <dd>{/^\d{4}-\d{2}-\d{2}T/.test(String(v)) ? momentText(v) : sayEnum(v)}</dd>
                </div>
              ))}
            </dl>
          )}
          {n.route && (
            <div><Button size="sm" iconRight={ChevronRight} onClick={() => onOpen(n.route)}>{ROUTE_WORDS[n.route] || 'Open the page'}</Button></div>
          )}
        </div>
      )}
    </Card>
  );
}

/**
 * Every queue with somebody waiting, the longest wait first. A queue that could
 * not be counted is named, so an empty list always means nothing is waiting.
 * @param {{ items: import('@/lib/readers/systemView.hooks').Attention | undefined, failed: boolean, onRetry: () => void }} props
 */
export function ToDo({ items, failed, onRetry }) {
  if (!items && !failed) return null;
  const lines = queueLines(items);
  const age = (/** @type {typeof lines[number]} */ q) => (q.oldestAt ? Date.parse(q.oldestAt) : Infinity);
  const waiting = lines.filter((q) => q.state === 'waiting').sort((a, b) => age(a) - age(b));
  const unread = lines.filter((q) => q.state === 'unread');
  return (
    <section className="i-section" aria-labelledby="to-do" data-testid="to-do" style={{ marginBottom: 32 }}>
      <div className="i-section__head"><h2 className="i-h2" id="to-do">To do</h2></div>
      <Card style={{ maxWidth: 860 }}>
        {!items ? <Failed title="What is waiting could not be counted." onRetry={onRetry} />
          : waiting.length === 0 && unread.length === 0 ? <Empty icon={CheckCheck} title="Nothing is waiting for you" />
            : (
              <CardBody style={{ padding: '4px 20px' }}>
                <div className="i-rows">
                  {waiting.map((q) => <QueueRow key={q.key} queue={q} />)}
                  {unread.length > 0 && (
                    <div className="i-row"><span className="i-row__main">
                      <span className="i-row__title">Could not be counted</span>
                      <span className="i-row__meta">{unread.map((q) => q.label).join(' · ')}</span>
                    </span></div>
                  )}
                </div>
              </CardBody>
            )}
      </Card>
    </section>
  );
}

export default function Notifications() {
  const navigate = useNavigate();
  const legacy = usdcOn();
  const withdrawals = useWithdrawalFeed();
  const needsReview = useNeedsReviewFeed();
  const disputes = useDisputeQueue();
  const resolutions = useResolutionFeed();
  const escrow = useEscrowDisputeList(undefined, 1, 100);
  const susu = useSusuAlertFeed();
  const kyc = useKycFeed();
  const vendors = useVendorFeed();
  const residency = useResidencyFeed();
  const attention = useAttention();

  const sources = [
    { key: 'withdrawals', label: 'Withdrawals waiting', read: withdrawals },
    { key: 'needsReview', label: 'Payouts needing a manual review', read: needsReview },
    { key: 'disputes', label: 'Trade disputes', read: disputes },
    { key: 'resolutions', label: 'Recent rulings', read: resolutions },
    { key: 'escrow', label: 'Escrow disputes', read: escrow },
    { key: 'susu', label: 'Susu incidents', read: susu },
    { key: 'kyc', label: 'Identity checks', read: kyc },
    ...(legacy ? [{ key: 'vendors', label: 'Vendor applications', read: vendors }] : []),
    { key: 'residency', label: 'Proof of residency', read: residency },
  ];

  const [readMap, setReadMap] = useState(loadRead);
  const [status, setStatus] = useState('open');
  const [source, setSource] = useState('ALL');

  const values = sources.map((s) => s.read.value);
  const feed = useMemo(() => {
    const byKey = Object.fromEntries(sources.map((s, i) => [s.key, s.read.failed ? null : values[i]]));
    return buildFeed(byKey).map((n) => ({ ...n, read: !!readMap[n.id] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...values, ...sources.map((s) => s.read.failed), readMap]);

  const markRead = useCallback((ids) => {
    setReadMap((prev) => {
      const next = { ...prev };
      const at = new Date().toISOString();
      (Array.isArray(ids) ? ids : [ids]).forEach((id) => { next[id] = at; });
      saveRead(next);
      return next;
    });
  }, []);

  const failed = sources.filter((s) => s.read.failed);
  const loading = sources.some((s) => s.read.loading);
  const cut = sources.filter((s) => s.read.value && s.read.value.total !== null && s.read.value.total !== undefined && s.read.value.total > s.read.value.items.length);
  const openItems = feed.filter((n) => n.status === 'open');
  const unread = openItems.filter((n) => !n.read).length;
  const shown = feed
    .filter((n) => status === 'all' || n.status === status)
    .filter((n) => source === 'ALL' || n.source === source);
  const sourceOptions = [{ value: 'ALL', label: 'Every source' }, ...Object.entries(SOURCE_META)
    .filter(([key]) => legacy || key !== 'VENDOR')
    .map(([k, m]) => ({ value: k, label: m.label }))];

  return (
    <div>
      <PageHead
        title="Notifications"
        lede="Everything waiting on an operator, gathered from each queue, most urgent first."
        actions={(
          <>
            <AnnouncementAction />
            <Button icon={RefreshCw} onClick={() => { attention.refetch(); sources.forEach((s) => s.read.refetch()); }}>Refresh</Button>
            <Button icon={CheckCheck} disabled={unread === 0} onClick={() => markRead(openItems.map((n) => n.id))}>Mark all read</Button>
          </>
        )}
      />

      <ToDo items={attention.data} failed={attention.isError} onRetry={() => attention.refetch()} />

      <div className="grid gap-3" style={{ marginBottom: failed.length > 0 || cut.length > 0 ? 24 : 0 }}>
        {failed.length > 0 && (
          <Notice tone="stop" icon={CloudOff} testId="notes-failed">
            <div className="i-banner__title">{failed.length === 1 ? 'One queue could not be checked' : `${failed.length} queues could not be checked`}, so this feed is not complete:</div>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {failed.map((s) => {
                const f = failureOf(s.read.error, s.label.toLowerCase());
                return (
                  <li key={s.key}>
                    {s.label}: {f.refused ? `no access${f.body ? ` (${f.body})` : ''}` : (f.body || 'could not be loaded')}
                  </li>
                );
              })}
            </ul>
          </Notice>
        )}
        {cut.length > 0 && (
          <Notice tone="cool" icon={Bell}>
            Only the newest are listed for {cut.map((s) => `${s.label.toLowerCase()} (${s.read.value.items.length} of ${count(s.read.value.total)})`).join(', ')}.
          </Notice>
        )}
      </div>

      <section className="i-section" data-testid="notes-feed">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">{status === 'open' ? 'Waiting' : status === 'resolved' ? 'Resolved' : 'Everything'}</h2>
            <p className="i-section__lede">
              {loading ? 'Checking the queues…' : `${count(openItems.length)} open${unread ? `, ${count(unread)} unread` : ''}. Read marks are kept in this browser.`}
            </p>
          </div>
          <Segmented options={STATUS_FILTERS} value={status} onChange={setStatus} ariaLabel="Which notifications" />
        </div>
        <div className="i-tabs" role="tablist" aria-label="Source" style={{ justifySelf: 'start' }}>
          {sourceOptions.map((o) => (
            <button key={o.value} type="button" role="tab" aria-selected={source === o.value} data-on={source === o.value || undefined}
              className="i-tabs__tab" onClick={() => setSource(o.value)}>
              {source === o.value && <span className="i-tabs__lift" aria-hidden />}
              <span className="i-tabs__words">{o.label}</span>
            </button>
          ))}
        </div>

        {shown.length > 0 ? (
          <div className="grid gap-2" style={{ maxWidth: 860 }}>
            {shown.map((n) => <NotificationRow key={n.id} n={n} onRead={markRead}
              onOpen={(r) => navigate(n.source === 'VENDOR' ? '/users?tab=vendors' : r)} />)}
          </div>
        ) : loading ? (
          <div className="grid gap-2" style={{ maxWidth: 860 }}>{[0, 1, 2].map((i) => <div key={i} className="i-skel" style={{ height: 96, borderRadius: 'var(--r5)' }} />)}</div>
        ) : (
          <Card>
            <Empty icon={Bell}
              title={failed.length > 0
                ? 'Nothing here from the queues that answered'
                : status === 'resolved' ? 'Nothing was resolved recently' : 'Nothing is waiting'}
              body={failed.length > 0
                ? 'Some queues could not be checked (see above), so there may be work this list cannot show.'
                : 'New withdrawals, disputes, incidents and checks appear here as they arrive.'} />
          </Card>
        )}
      </section>
    </div>
  );
}
