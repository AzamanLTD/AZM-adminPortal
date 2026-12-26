/**
 * Overview (/): the control room. What needs a person now, how the platform
 * is running, where the money moved, what waits to be verified, the disputes,
 * each of the five verticals, and the last things admins changed.
 *
 * Every figure is read in src/lib/readers/ and arranged in src/lib/overview.js.
 * A figure that did not load says so and is never shown as 0; money keeps the
 * currency the server sent it in and is never converted or added across
 * currencies. This page makes no request the Command center did not already
 * make, apart from the audit log (the same list the Audit log page reads) and
 * the service figures (live operations, and a sample asked for on a press).
 *
 *   GET /api/admin/stats                       admin            users, 24h volumes
 *   GET /api/admin/profit-breakdown?period=    fees.manage      revenue (USDC) by day
 *   GET /api/admin/system-health               reports.view     server, rate, pools
 *   GET /api/admin/system-health/operations    reports.view     every 20 s in view, when the server offers it
 *   GET /api/admin/system-health/traces        reports.view     only when the admin loads the sample
 *   GET /api/admin/dine-in/overview            admin            the Eat tile
 *   GET /api/admin/outside-payments/totals     reports.view     what businesses confirmed: today, by day, and for the days chosen
 *   GET /api/admin/platform-days?days=60       reports.view     people, businesses and orders by day
 *   GET /api/admin/disputes?page=1&limit=100   disputes.view    newest disputes (and the count)
 *   GET /api/admin/escrow-disputes?status=X&limit=1   disputes.view
 *   GET /api/admin/withdrawals/pending?limit=1 withdrawals.review
 *   GET /api/admin/payouts/needs-review?limit=1 withdrawals.review
 *   GET /api/admin/kyc/pending?limit=1         users.view
 *   GET /api/admin/business-kyb?status=PENDING users.view
 *   GET /api/admin/audit-log/general?page=1&limit=50  audit.view  the newest events
 *
 * While USDC is out of the portal (lib/cryptoScope) the figures the server
 * sends only in USDC are left out: revenue amounts, the crypto volume, the
 * rate and every pool but the cedi one. Trade disputes, which are held in
 * crypto, are shown only while one is waiting or the queue was not checked.
 *
 * The old landing page is src/pages/Dashboard.jsx; lib/overview.js
 * classicOverviewOn() chooses between them (see App.jsx).
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
  Bed, Car, FileCheck, Fuel, Lock, RefreshCw, ScanSearch, ShieldCheck, ShoppingBag, Swords, Utensils, Wallet, Activity,
  CheckCircle2, ChevronRight,
} from '@/components/icons';
import { Empty, refusedBy } from '@/components/kit';
import { Button, Card, CardBody, Segmented, AXIS, GRID } from '@/components/forge';
import { useStats, useSystemHealth, useProfitBreakdown, useDineInOverview, usePaidToday } from '@/lib/useAdminData';
import {
  useRead, useDisputeQueue, useOpenDisputeCount, useEscrowStatusCounts, usePendingWithdrawalCount,
  useNeedsReviewCount, usePendingKycCount, useKybWaiting, useAuditPage,
} from '@/lib/readers/ops.hooks';
import { readStats, readHealth, readProfit, readDineIn, money, count, profitForPeriod } from '@/lib/readers/ops';
import { Ago, ReadFailed, Who } from '@/components/ops/OpsBits';
import { LiveOperations } from '@/components/ops/LiveOperations';
import { ServicePerformance } from '@/components/ops/ServicePerformance';
import { getAdminSocket } from '@/lib/adminSocket';
import { needsNow, queueLine, platformState, verticalFigures, VERTICALS } from '@/lib/overview';
import { MorningBoard } from '@/components/overview/MorningBoard';
import { usePaidDays, usePaidSpan, usePlatformDays } from '@/lib/readers/board.hooks';
import { useMotionTier } from '@/lib/motionTier';
import { usdcOn } from '@/lib/cryptoScope';
import {
  Panel, Figures, PlatformCard, QueueList, VerticalTile, AuditList,
} from '@/components/overview/OverviewParts';

const PERIODS = [
  { value: '24h', label: '24 h' }, { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' }, { value: '90d', label: '90 days' },
];
const PERIOD_WORDS = { '24h': 'the last 24 hours', '7d': 'the last 7 days', '30d': 'the last 30 days', '90d': 'the last 90 days' };
const VERTICAL_ICON = { eat: Utensils, shop: ShoppingBag, stay: Bed, ride: Car, fuel: Fuel };
/** @type {Record<string, string>} */
const EMPTY_FILTERS = {};

const dayLabel = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/** @param {{ active?: boolean, payload?: Array<{ value?: number }>, label?: string }} props */
function RevenueTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="f-card f-card--raised" style={{ padding: '8px 12px' }}>
      <div className="i-small">{label}</div>
      <div className="i-num i-strong" style={{ fontSize: 14 }}>{money(payload[0].value, 'USDC')}</div>
    </div>
  );
}

/** Whether the live-update socket is connected: true, false, or null when there is none. */
function useLiveFeed() {
  const [connected, setConnected] = useState(() => { const s = getAdminSocket(); return s ? s.connected === true : null; });
  useEffect(() => {
    const s = getAdminSocket();
    if (!s) { setConnected(null); return undefined; }
    const up = () => setConnected(true);
    const down = () => setConnected(false);
    setConnected(s.connected === true);
    s.on('connect', up); s.on('disconnect', down);
    return () => { s.off('connect', up); s.off('disconnect', down); };
  }, []);
  return connected;
}

export default function Overview() {
  const navigate = useNavigate();
  const [range, setRange] = useState('30d');
  const tier = useMotionTier();

  const stats = useRead(useStats(), readStats);
  const profit = useRead(useProfitBreakdown(range), readProfit);
  const health = useRead(useSystemHealth(), readHealth);
  const dineIn = useRead(useDineInOverview(), readDineIn);
  const paid = useRead(usePaidToday());
  const days = usePlatformDays();
  const paidDays = usePaidDays();
  const disputes = useDisputeQueue();
  const disputeCount = useOpenDisputeCount();
  const escrow = useEscrowStatusCounts();
  const withdrawals = usePendingWithdrawalCount();
  const review = useNeedsReviewCount();
  const kyc = usePendingKycCount();
  const kyb = useKybWaiting();
  const audit = useAuditPage('general', 1, EMPTY_FILTERS);
  const liveFeed = useLiveFeed();

  const s = stats.value;
  const shownProfit = profitForPeriod(profit, range);
  const p = shownProfit.value;
  const statsRefused = refusedBy(stats.error, 'reports.view');
  const profitRefused = refusedBy(profit.error, 'fees.manage');
  /** @returns {'loading' | 'failed' | 'refused' | 'ready'} */
  const stateOf = (r, refused) => (refused ? 'refused' : r.loading ? 'loading' : r.failed || !r.value ? 'failed' : 'ready');

  // Each queue, as a spec the summary and the panels both read.
  const specs = ({
    disputes: { key: 'disputes', label: 'Trade disputes', to: '/war-room', icon: Swords, read: disputeCount, figure: (v) => ({ n: v }) },
    escrow: { key: 'escrow', label: 'Escrow disputes not yet ruled', to: '/escrow-disputes', icon: Lock, read: escrow, figure: (v) => ({ n: v.PENDING + v.ASSIGNED + v.UNDER_REVIEW }) },
    withdrawals: { key: 'withdrawals', label: 'Withdrawals', to: '/withdrawals', icon: Wallet, read: withdrawals, figure: (v) => ({ n: v }) },
    review: { key: 'review', label: 'Payouts needing review', to: '/withdrawals', icon: ScanSearch, read: review, figure: (v) => ({ n: v }) },
    kyc: { key: 'kyc', label: 'Identity checks', to: '/users', icon: ShieldCheck, read: kyc, figure: (v) => ({ n: v }) },
    kyb: { key: 'kyb', label: 'Businesses to verify', to: '/business-kyb', icon: FileCheck, read: kyb, figure: (v) => ({ n: v.count, more: v.more }) },
  });
  const summary = needsNow(Object.values(specs));
  const lineOf = (k) => queueLine(specs[k]);

  const chartRows = (p?.days || []).map((d) => ({ label: dayLabel(d.date), profit: d.profit }));
  const noRevenue = p && p.days.every((d) => !d.profit);
  const vt = verticalFigures(dineIn, paid);
  const open = (to) => navigate(to);

  const refreshAll = () => {
    [stats, profit, health, dineIn, paid, days, paidDays, disputes, disputeCount, escrow, withdrawals, review, kyc, kyb, audit].forEach((q) => q.refetch && q.refetch());
  };

  const usdc = usdcOn();
  const tradeLine = lineOf('disputes');
  const showTrades = usdc || tradeLine.state === 'waiting' || tradeLine.state === 'failed';
  const periodLabel = PERIODS.find((x) => x.value === range)?.label;

  const paidNow = paid.value;
  const paidState = stateOf(paid, refusedBy(paid.error, 'reports.view'));
  const waitingNote = paidNow?.waiting ? (paidNow.waiting.payments ? `${count(paidNow.waiting.payments)} more wait for the business to answer` : 'None waits for an answer') : 'What waits was not sent';
  const money24 = [
    { key: 'paid-today', label: 'Paid to businesses today', state: paidState, value: paidNow ? money(paidNow.confirmed.amountGhs, 'GHS') : null,
      note: paidNow ? `${count(paidNow.confirmed.payments)} confirmed. ${waitingNote}.` : '' },
    // Trades that Azaman itself settled: nothing, until Azaman holds money.
    { key: 'fiat-24h', label: usdc ? 'Fiat volume, 24 h' : 'Cedi trades, 24 h', state: stateOf(stats, statsRefused), value: s && s.fiatVolume24h !== null ? money(s.fiatVolume24h, s.fiatCurrency) : null,
      note: s && s.totalFiatVolume !== null ? `All time ${money(s.totalFiatVolume, s.fiatCurrency)}` : 'Completed trades' },
    ...(usdc ? [
      { key: 'revenue', label: `Revenue, ${periodLabel}`, state: stateOf(shownProfit, profitRefused), value: p ? money(p.totalProfit, 'USDC') : null,
        note: p && p.totalTransactions !== null ? `In USDC, ${count(p.totalTransactions)} charges after reversals` : 'In USDC, after reversals' },
      { key: 'crypto-24h', label: 'USDC volume, 24 h', state: stateOf(stats, statsRefused), value: s && s.cryptoVolume24h !== null ? money(s.cryptoVolume24h, s.cryptoCurrency) : null, note: 'Completed trades' },
    ] : [
      { key: 'charges', label: `Fees charged, ${periodLabel}`, state: stateOf(shownProfit, profitRefused), value: p && p.totalTransactions !== null ? count(p.totalTransactions) : null,
        note: 'How many. The server does not send their cedi amount yet.' },
    ]),
    { key: 'users', label: 'Users', state: stateOf(stats, statsRefused), value: s && s.totalUsers !== null ? count(s.totalUsers) : null, note: 'Every registered account' },
  ];
  const h = health.value;
  const pools = usdc ? [
    { key: 'pool-fees', label: 'Profit fees pool', state: stateOf(health, false), value: h && h.pools.profitFees !== null ? money(h.pools.profitFees, 'USDC') : null },
    { key: 'pool-hot', label: 'Hot wallet', state: stateOf(health, false), value: h && h.pools.hotWallet !== null ? money(h.pools.hotWallet, 'USDC') : null },
    { key: 'pool-fiat', label: 'Fiat pool', state: stateOf(health, false), value: h && h.pools.fiatPoolUnit && h.pools.fiatPool !== null ? money(h.pools.fiatPool, h.pools.fiatPoolUnit) : null },
  ] : [
    { key: 'pool-fiat', label: 'Cedi pool', state: stateOf(health, false), value: h && h.pools.fiatPoolUnit === 'GHS' && h.pools.fiatPool !== null ? money(h.pools.fiatPool, 'GHS') : null,
      note: h && h.pools.fiatPoolUnit !== 'GHS' ? 'This server does not keep the pool in cedis yet.' : 'Held for mobile-money payouts' },
  ];

  return (
    <div className="ov" data-testid="overview" data-tier={tier}>
      <MorningBoard summary={summary} days={days} paid={paidDays} useSpan={usePaidSpan} platform={platformState(health)} uptime={h?.uptime}
        icons={VERTICAL_ICON} onOpen={open} actions={<Button icon={RefreshCw} onClick={refreshAll} aria-label="Refresh" data-testid="ov-refresh" />} />

      <div className="ov-grid">
        <Panel title="Money flow" span="ov-span-8" testId="ov-money"
          lede={`Cedis as the server reports them.${usdc ? ' Revenue is kept in USDC.' : ''} ${PERIOD_WORDS[range][0].toUpperCase()}${PERIOD_WORDS[range].slice(1)} shown.`}
          action={<span className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => open('/paid-direct')}>Paid to businesses</Button>
            <Segmented options={PERIODS} value={range} onChange={setRange} ariaLabel="Revenue period" />
          </span>}>
          <div className="i-stack">
            <Figures items={money24} />
            {usdc && <Card>
              <CardBody>
                {shownProfit.loading ? <div className="i-skel" style={{ height: 200 }} aria-label="Loading revenue" />
                  : shownProfit.failed || !p ? <ReadFailed error={profit.error} what="revenue" onRetry={() => profit.refetch()} testId="ov-revenue-failed" />
                    : noRevenue ? <Empty icon={Activity} title="No revenue in this period" body="No fee was kept on any day in this period. A wider period may show some." />
                      : (
                        <>
                          <ResponsiveContainer width="100%" height={200}>
                            <BarChart data={chartRows} barCategoryGap="24%">
                              <CartesianGrid {...GRID} />
                              <XAxis dataKey="label" {...AXIS} minTickGap={12} />
                              <YAxis {...AXIS} width={52} tickFormatter={(v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k` : String(v))} />
                              <Tooltip content={<RevenueTip />} cursor={{ fill: 'var(--line)' }} />
                              <Bar dataKey="profit" name="Revenue" fill="var(--text-2)" radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                            </BarChart>
                          </ResponsiveContainer>
                          <p className="i-small" style={{ margin: '12px 0 0' }}>
                            {p.volumeDaysKnown > 0
                              ? `Trade volume was recorded on ${p.volumeDaysKnown} of ${p.days.length} days: ${money(p.volumeKnownTotal, 'USDC')}.`
                              : 'No daily volume snapshot exists for this period, so volume is not shown.'}
                          </p>
                        </>
                      )}
              </CardBody>
            </Card>}
            <Figures items={pools} />
            <QueueList lines={[lineOf('withdrawals'), lineOf('review')]} onOpen={open} />
          </div>
        </Panel>

        <Panel title="Platform" span="ov-span-4" testId="ov-platform" lede="As the server reports itself."
          action={<Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => open('/pools')}>Pools</Button>}>
          <PlatformCard read={health} state={platformState(health)} liveFeed={liveFeed} />
        </Panel>

        <Panel title="Verification" span="ov-span-4 ov-top" testId="ov-verification" lede="Who is waiting to be checked.">
          <QueueList lines={[lineOf('kyb'), lineOf('kyc')]} onOpen={open} />
        </Panel>

        <Panel title="Disputes" span="ov-span-8" testId="ov-disputes" lede={showTrades ? 'The newest trades in dispute, and the escrow queue.' : 'Escrows a payer or a payee disputed.'}
          action={showTrades
            ? <Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => open('/war-room')}>War room</Button>
            : <Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => open('/escrow-disputes')}>Escrow disputes</Button>}>
          <div className="i-stack">
            <QueueList lines={showTrades ? [tradeLine, lineOf('escrow')] : [lineOf('escrow')]} onOpen={open} />
            {showTrades && <Card>
              {disputes.loading ? <CardBody><div className="i-skel" style={{ height: 120 }} /></CardBody>
                : disputes.failed || !disputes.value ? <ReadFailed error={disputes.error} what="the dispute queue" onRetry={() => disputes.refetch()} />
                  : disputes.value.items.length === 0 ? <Empty icon={CheckCircle2} title="No trade is in dispute" body="When a buyer or vendor disputes a trade, it appears here." />
                    : (
                      <div className="i-table-wrap">
                        <table className="i-table">
                          <thead><tr><th>Trade</th><th>Buyer</th><th>Vendor</th><th data-numeric>Amount</th><th data-numeric>Began</th></tr></thead>
                          <tbody>
                            {disputes.value.items.slice(0, 5).map((t) => (
                              <tr key={t.id} onClick={() => open('/war-room')} style={{ cursor: 'pointer' }}>
                                <td><span className="i-code">#{t.id}</span></td>
                                <td><Who party={t.buyer} /></td>
                                <td><Who party={t.vendor} /></td>
                                <td data-numeric className="i-num">{money(t.amountFiat, t.currency)}</td>
                                <td data-numeric style={{ color: 'var(--text-3)' }}><Ago iso={t.createdAt} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
            </Card>}
          </div>
        </Panel>

        <Panel title="Verticals" span="ov-span-12" testId="ov-verticals"
          lede="Eat, Shop, Stay, Ride and Fuel. A figure the server does not report for a vertical is shown as —.">
          <div className="ov-verticals">
            {VERTICALS.map((v) => (
              <VerticalTile key={v.key} vertical={{ ...v, icon: VERTICAL_ICON[v.key] }} data={vt[v.key]} onOpen={open} />
            ))}
          </div>
        </Panel>

        <LiveOperations health={health} className="ov-span-12" />
        <ServicePerformance health={health} className="ov-span-12" />

        <Panel title="Recent audit events" span="ov-span-12" testId="ov-audit" lede="The newest changes made by admins and the system."
          action={<Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => open('/audit-log')}>Audit log</Button>}>
          <AuditList read={audit} />
        </Panel>
      </div>
    </div>
  );
}
