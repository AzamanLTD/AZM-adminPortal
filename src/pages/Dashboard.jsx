/**
 * Command center (/): what is waiting on an operator, and how the platform is
 * running. Every answer is read in src/lib/readers/ops.js; a figure that did
 * not load says so and is never shown as 0.
 *
 *   GET /api/admin/stats                       admin            users, disputes, 24h volumes
 *   GET /api/admin/profit-breakdown?period=    fees.manage      revenue (USDC) by day
 *   GET /api/admin/system-health               reports.view     server, rate, pools
 *   GET /api/admin/system-health/operations    reports.view     every 20 s in view, when the server offers it
 *   GET /api/admin/system-health/traces        reports.view     only when the admin loads the sample
 *   GET /api/admin/dine-in/overview            admin            dine-in tabs (USDC tabs only)
 *   GET /api/admin/disputes?page=1&limit=100   disputes.view    the newest disputes
 *   GET /api/admin/escrow-disputes?status=X&limit=1   disputes.view    escrow queue totals
 *   GET /api/admin/withdrawals/pending?page=1&limit=1 withdrawals.review
 *   GET /api/admin/payouts/needs-review?page=1&limit=1 withdrawals.review
 *   GET /api/admin/kyc/pending?page=1&limit=1  users.view
 *   GET /api/admin/business-kyb?status=PENDING&limit=50 users.view
 *
 * While USDC is out of the portal (lib/cryptoScope) the figures the server
 * sends only in USDC are left out, and trade disputes show only while one is
 * waiting or the queue was not checked.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
  Swords, Users, Banknote, Coins, TrendingUp, Lock, Wallet, ShieldCheck, FileCheck, RefreshCw,
  ChevronRight, Utensils, Activity, CheckCircle2, ScanSearch,
} from '@/components/icons';
import { PageHead, StatCard, Empty, refusedBy } from '@/components/kit';
import { Button, Card, CardBody, Segmented, Tag, AXIS, GRID } from '@/components/forge';
import { useStats, useSystemHealth, useProfitBreakdown, useDineInOverview } from '@/lib/useAdminData';
import {
  useRead, useDisputeQueue, useEscrowStatusCounts, usePendingWithdrawalCount, useNeedsReviewCount,
  usePendingKycCount, useKybWaiting,
} from '@/lib/readers/ops.hooks';
import { readStats, readHealth, readProfit, readDineIn, money, count, failureOf, profitForPeriod } from '@/lib/readers/ops';
import { ReadFailed, Ago, Fact, Who, sayEnum } from '@/components/ops/OpsBits';
import { usdcOn } from '@/lib/cryptoScope';
import { LiveOperations } from '@/components/ops/LiveOperations';
import { ServicePerformance } from '@/components/ops/ServicePerformance';

/** Two sections side by side, or one alone at full width. */
const pairedGrid = (two) => (two ? 'grid grid-cols-1 xl:grid-cols-3 gap-6' : 'grid grid-cols-1 gap-6');

const TAB_TONE = { OPEN: 'ok', FINALIZED: 'warn' };

const PERIODS = [
  { value: '24h', label: '24 h' }, { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' }, { value: '90d', label: '90 days' },
];
const PERIOD_WORDS = { '24h': 'the last 24 hours', '7d': 'the last 7 days', '30d': 'the last 30 days', '90d': 'the last 90 days' };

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

/**
 * Two sections side by side: their heads line up at the top, and their cards
 * end level (the card takes the room the taller neighbour makes).
 */
const PAIRED = { marginTop: 0, gridTemplateRows: 'auto 1fr' };

/** The well an icon sits in, at the start of a row. */
const WELL = {
  width: 32, height: 32, flex: 'none', display: 'grid', placeItems: 'center',
  borderRadius: 'var(--r2)', background: 'var(--surface-sunk)', color: 'var(--text-2)',
};

// ── One queue: how many wait, or that it could not be checked ───────────────
/**
 * @param {{ icon: any, label: string, to: string, read: any, figure: (value: any) => { n: number, more?: boolean } | null, testId: string }} props
 */
function QueueRow({ icon: Icon, label, to, read, figure, testId }) {
  const navigate = useNavigate();
  const f = read.value === undefined ? null : figure(read.value);
  const refused = read.failed && failureOf(read.error, '').refused ? refusedBy(read.error) : false;
  // An answer without the figure (a field the server did not send) is not a 0.
  const unread = read.failed || (!read.loading && read.value !== undefined && !f);
  let state = 'loading';
  let shown = null;
  if (unread) { state = refused ? 'refused' : 'failed'; shown = refused ? String(refused).replace(/^Refused: /, 'Refused, ') : 'Not checked'; }
  else if (f) { state = f.n > 0 ? 'waiting' : 'clear'; shown = f.n > 0 ? `${count(f.n)}${f.more ? '+' : ''}` : 'None'; }
  return (
    <button
      type="button" onClick={() => navigate(to)} data-testid={testId} data-state={state}
      title={read.failed ? failureOf(read.error, label.toLowerCase()).body || undefined : undefined}
      className="i-row i-row--link text-left"
    >
      <span style={WELL}><Icon size={16} strokeWidth={1.75} aria-hidden /></span>
      <span className="i-row__main"><span className="i-row__title">{label}</span></span>
      <span className="i-row__end">
        {state === 'loading' ? <span className="i-skel" style={{ width: 56, height: 16 }} />
          : state === 'waiting' ? <Tag tone="warn"><span className="i-num">{shown}</span> waiting</Tag>
            : state === 'clear' ? <Tag tone="ok">{shown}</Tag>
              : <span className="i-small" style={{ maxWidth: 220, textAlign: 'right' }}>{shown}</span>}
        <ChevronRight size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)' }} aria-hidden />
      </span>
    </button>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [range, setRange] = useState('30d');

  const stats = useRead(useStats(), readStats);
  const profit = useRead(useProfitBreakdown(range), readProfit);
  const health = useRead(useSystemHealth(), readHealth);
  const dineIn = useRead(useDineInOverview(), readDineIn);
  const disputes = useDisputeQueue();
  const escrow = useEscrowStatusCounts();
  const withdrawals = usePendingWithdrawalCount();
  const review = useNeedsReviewCount();
  const kyc = usePendingKycCount();
  const kyb = useKybWaiting();

  const s = stats.value;
  // Only the chosen period's revenue is shown under its label: while the new
  // period loads, the tile and the chart say so.
  const shownProfit = profitForPeriod(profit, range);
  const p = shownProfit.value;
  const profitRefused = refusedBy(profit.error, 'fees.manage');
  const statsRefused = refusedBy(stats.error, 'reports.view');

  const usdc = usdcOn();
  // A trade dispute that waits, or could not be counted, is never hidden.
  const showTrades = usdc || stats.failed || (!!s && s.activeDisputes !== 0);

  const queues = [
    ...(showTrades ? [{ key: 'disputes', icon: Swords, label: 'Trade disputes', to: '/war-room', read: stats, figure: (v) => (v.activeDisputes === null ? null : { n: v.activeDisputes }) }] : []),
    { key: 'escrow', icon: Lock, label: 'Escrow disputes not yet ruled', to: '/escrow-disputes', read: escrow, figure: (v) => ({ n: v.PENDING + v.ASSIGNED + v.UNDER_REVIEW }) },
    { key: 'withdrawals', icon: Wallet, label: 'Withdrawals waiting', to: '/withdrawals', read: withdrawals, figure: (v) => ({ n: v }) },
    { key: 'review', icon: ScanSearch, label: 'Payouts needing a manual review', to: '/withdrawals', read: review, figure: (v) => ({ n: v }) },
    { key: 'kyc', icon: ShieldCheck, label: 'Identity checks', to: '/users', read: kyc, figure: (v) => ({ n: v }) },
    { key: 'kyb', icon: FileCheck, label: 'Businesses to verify', to: '/business-kyb', read: kyb, figure: (v) => ({ n: v.count, more: v.more }) },
  ];
  const figures = queues.map((q) => (q.read.value === undefined ? null : q.figure(q.read.value)));
  const unchecked = queues.filter((q, i) => q.read.failed || (!q.read.loading && q.read.value !== undefined && figures[i] === null)).length;
  const loadingQueues = queues.some((q) => q.read.loading);
  const waiting = figures.reduce((sum, f) => sum + (f ? f.n : 0), 0);

  const chartRows = (p?.days || []).map((d) => ({ label: dayLabel(d.date), profit: d.profit }));
  const noRevenue = p && p.days.every((d) => !d.profit);

  const refreshAll = () => {
    [stats, profit, health, dineIn, disputes, escrow, withdrawals, review, kyc, kyb].forEach((q) => q.refetch());
  };

  return (
    <div>
      <PageHead
        title="Command center"
        lede="What is waiting on an operator right now, and how the platform is running."
        actions={<Button icon={RefreshCw} onClick={refreshAll}>Refresh</Button>}
      />

      <div className="i-stat-row" data-testid="dash-figures">
        {showTrades && <StatCard testId="stat-disputes" label="Trade disputes open" icon={Swords} refused={statsRefused}
          loading={stats.loading} failed={stats.failed || (s && s.activeDisputes === null)}
          value={s ? count(s.activeDisputes) : null} tone={s && s.activeDisputes > 0 ? 'stop' : 'neutral'}
          hint="Trades in dispute right now" />}
        <StatCard testId="stat-users" label="Users" icon={Users} refused={statsRefused}
          loading={stats.loading} failed={stats.failed || (s && s.totalUsers === null)}
          value={s ? count(s.totalUsers) : null} hint="Every registered account" />
        <StatCard testId="stat-fiat-24h" label={usdc ? 'Fiat volume, 24 h' : 'Cedi volume, 24 h'} icon={Banknote} refused={statsRefused}
          loading={stats.loading} failed={stats.failed || (s && s.fiatVolume24h === null)}
          value={s ? money(s.fiatVolume24h, s.fiatCurrency) : null}
          hint={s && s.totalFiatVolume !== null ? `Completed trades · all time ${money(s.totalFiatVolume, s.fiatCurrency)}` : 'Completed trades'} />
        {usdc && <StatCard testId="stat-crypto-24h" label="Crypto volume, 24 h" icon={Coins} refused={statsRefused}
          loading={stats.loading} failed={stats.failed || (s && s.cryptoVolume24h === null)}
          value={s ? money(s.cryptoVolume24h, s.cryptoCurrency) : null}
          hint="Completed trades, as the server totals them" />}
        {usdc && <StatCard testId="stat-revenue" label={`Revenue, ${PERIODS.find((x) => x.value === range)?.label}`} icon={TrendingUp}
          loading={shownProfit.loading} failed={shownProfit.failed} refused={profitRefused}
          value={p ? money(p.totalProfit, 'USDC') : null}
          hint={p && p.totalTransactions !== null ? `${count(p.totalTransactions)} charges, after reversals` : 'After reversals'} />}
      </div>

      <div className={pairedGrid(usdc)} style={{ marginTop: 32 }}>
        {usdc && <section className="i-section xl:col-span-2" style={PAIRED} data-testid="dash-revenue">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Revenue by day</h2>
              <p className="i-section__lede">What Azaman kept each day over {PERIOD_WORDS[range]}, in USDC.</p>
            </div>
            <Segmented options={PERIODS} value={range} onChange={setRange} ariaLabel="Revenue period" />
          </div>
          <Card>
            <CardBody>
              {shownProfit.loading ? <div className="i-skel" style={{ height: 230 }} aria-label="Loading revenue" />
                : shownProfit.failed || !p ? <ReadFailed error={profit.error} what="revenue" onRetry={() => profit.refetch()} testId="dash-revenue-failed" />
                  : noRevenue ? <Empty icon={Activity} title="No revenue in this period" body="No fee was kept on any day in this period. A wider period may show some." />
                    : (
                      <>
                        <ResponsiveContainer width="100%" height={230}>
                          <BarChart data={chartRows} barCategoryGap="24%">
                            <CartesianGrid {...GRID} />
                            <XAxis dataKey="label" {...AXIS} minTickGap={12} />
                            <YAxis {...AXIS} width={52} tickFormatter={(v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k` : String(v))} />
                            <Tooltip content={<RevenueTip />} cursor={{ fill: 'var(--line)' }} />
                            <Bar dataKey="profit" name="Revenue" fill="var(--text-2)" radius={[3, 3, 0, 0]} maxBarSize={22} />
                          </BarChart>
                        </ResponsiveContainer>
                        {p && (
                          <p className="i-small" style={{ margin: '12px 0 0' }}>
                            {p.volumeDaysKnown > 0
                              ? `Trade volume was recorded on ${p.volumeDaysKnown} of ${p.days.length} days: ${money(p.volumeKnownTotal, 'USDC')}.`
                              : 'No daily volume snapshot exists for this period, so volume is not shown.'}
                          </p>
                        )}
                      </>
                    )}
            </CardBody>
          </Card>
        </section>}

        <section className="i-section" style={PAIRED} data-testid="dash-queues">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Waiting on an operator</h2>
              <p className="i-section__lede">Each queue counted by the server.</p>
            </div>
            {!loadingQueues && (unchecked > 0
              ? <Tag tone="warn">{unchecked} not checked</Tag>
              : waiting === 0 ? <Tag tone="ok">Nothing waiting</Tag> : <Tag tone="warn">{count(waiting)} waiting</Tag>)}
          </div>
          <Card>
            <CardBody style={{ padding: '4px 20px' }}>
              <div className="i-rows">
                {queues.map((q) => <QueueRow key={q.key} testId={`queue-${q.key}`} icon={q.icon} label={q.label} to={q.to} read={q.read} figure={q.figure} />)}
              </div>
            </CardBody>
          </Card>
        </section>
      </div>

      <div className={pairedGrid(showTrades)} style={{ marginTop: 32 }}>
        {showTrades && <section className="i-section xl:col-span-2" style={PAIRED} data-testid="dash-recent-disputes">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Newest trade disputes</h2>
              <p className="i-section__lede">The five most recent trades in dispute. Rule on them in the war room.</p>
            </div>
            <Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => navigate('/war-room')}>Open the war room</Button>
          </div>
          <Card>
            {disputes.loading ? <CardBody><div className="i-skel" style={{ height: 150 }} /></CardBody>
              : disputes.failed || !disputes.value ? <ReadFailed error={disputes.error} what="the dispute queue" onRetry={() => disputes.refetch()} />
                : disputes.value.items.length === 0 ? <Empty icon={CheckCircle2} title="No trade is in dispute" body="When a buyer or vendor disputes a trade, it appears here." />
                  : (
                    <div className="i-table-wrap">
                      <table className="i-table">
                        <thead><tr><th>Trade</th><th>Buyer</th><th>Vendor</th><th data-numeric>Amount</th><th data-numeric>Trade began</th></tr></thead>
                        <tbody>
                          {disputes.value.items.slice(0, 5).map((t) => (
                            <tr key={t.id} onClick={() => navigate('/war-room')} style={{ cursor: 'pointer' }}>
                              <td><span className="i-code">#{t.id}</span></td>
                              <td><Who party={t.buyer} /></td>
                              <td><Who party={t.vendor} /></td>
                              <td data-numeric className="i-num">{money(t.amountFiat, t.currency)}</td>
                              <td style={{ textAlign: 'right', color: 'var(--text-3)' }}><Ago iso={t.createdAt} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
          </Card>
        </section>}

        <section className="i-section" style={PAIRED} data-testid="dash-health">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Platform</h2>
              <p className="i-section__lede">As the server reports itself.</p>
            </div>
            <Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => navigate('/pools')}>Open pools</Button>
          </div>
          <Card>
            <CardBody>
              {health.loading ? <div className="i-skel" style={{ height: 180 }} />
                : health.failed || !health.value ? <ReadFailed error={health.error} what="the platform status" onRetry={() => health.refetch()} testId="dash-health-failed" />
                  : (() => {
                    const h = health.value;
                    return (
                      <dl className="i-kv">
                        <Fact label="Server answered"><Ago iso={h.answeredAt} />{h.uptime ? ` · up ${h.uptime}` : ''}</Fact>
                        {usdc && <Fact label="Last trade completed"><Ago iso={h.lastTradeCompleted} /></Fact>}
                        <Fact label="Last deposit"><Ago iso={h.lastDeposit} /></Fact>
                        {usdc && <Fact label="Retail rate"><span className="i-num">{h.rate.retailGhsPerUsdc !== null ? `1 USDC = ${money(h.rate.retailGhsPerUsdc, 'GHS')}` : 'Not set'}</span>{h.rate.source ? ` · ${sayEnum(h.rate.source)}` : ''}</Fact>}
                        {usdc && <Fact label="Profit fees pool"><span className="i-num">{money(h.pools.profitFees, 'USDC')}</span></Fact>}
                        {usdc && <Fact label="Hot wallet"><span className="i-num">{money(h.pools.hotWallet, 'USDC')}</span></Fact>}
                        <Fact label={usdc ? 'Fiat pool' : 'Cedi pool'}><span className="i-num">{(usdc ? h.pools.fiatPoolUnit : h.pools.fiatPoolUnit === 'GHS') ? money(h.pools.fiatPool, h.pools.fiatPoolUnit) : '—'}</span></Fact>
                      </dl>
                    );
                  })()}
            </CardBody>
          </Card>
        </section>
      </div>

      <LiveOperations health={health} className="mt-8" />
      <ServicePerformance health={health} className="mt-8" />

      <section className="i-section" style={{ marginTop: 32 }} data-testid="dash-dine-in">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Dine-in</h2>
            <p className="i-section__lede">Restaurant tabs from open to closed. {usdc ? 'Totals count tabs kept in USDC only: the server does not sum tabs kept in cedis.' : 'The server does not send a cedi total for them yet.'}</p>
          </div>
        </div>
        {dineIn.loading ? <div className="i-skel" style={{ height: 120 }} />
          : dineIn.failed || !dineIn.value ? <Card><ReadFailed error={dineIn.error} what="the dine-in figures" onRetry={() => dineIn.refetch()} /></Card>
            : (() => {
              const d = dineIn.value;
              return (
                <>
                  <div className="i-stat-row">
                    <StatCard label="Open tabs" value={count(d.openTabs)} icon={Utensils} failed={d.openTabs === null} />
                    <StatCard label="Waiting to be paid" value={count(d.finalizedTabs)} failed={d.finalizedTabs === null} hint="Finalized tabs" />
                    <StatCard label="Closed today" value={count(d.closedToday)} failed={d.closedToday === null} />
                    {usdc && <StatCard label="Closed in 24 h (USDC tabs)" value={money(d.volumeUsdc, 'USDC')} failed={d.volumeUsdc === null}
                      hint={d.tipsUsdc !== null ? `Tips ${money(d.tipsUsdc, 'USDC')}` : undefined} />}
                  </div>
                  <Card>
                    {d.recent.length === 0 ? <Empty icon={Utensils} title="No dine-in tabs yet" body="Tabs opened at a restaurant's tables appear here." />
                      : (
                        <div className="i-table-wrap">
                          <table className="i-table">
                            <thead><tr><th>Business</th><th>Tab</th><th>Status</th><th>Invoice</th><th data-numeric>Total</th></tr></thead>
                            <tbody>
                              {d.recent.slice(0, 8).map((t) => (
                                <tr key={t.id}>
                                  <td style={{ color: 'var(--text)' }}>{t.business || <span style={{ color: 'var(--text-3)' }}>Not named</span>}</td>
                                  <td><span className="i-code">…{t.id.slice(-6)}</span></td>
                                  <td><Tag tone={TAB_TONE[t.status] || 'neutral'}>{t.status ? sayEnum(t.status) : '—'}</Tag></td>
                                  <td>{t.invoiceStatus ? <Tag tone={t.invoiceStatus === 'PAID' ? 'ok' : 'neutral'}>{sayEnum(t.invoiceStatus)}</Tag> : <span style={{ color: 'var(--text-3)' }}>None</span>}</td>
                                  <td data-numeric className="i-num">{t.total.amount !== null ? money(t.total.amount, t.total.currency) : <span style={{ color: 'var(--text-3)' }}>{t.total.note}</span>}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                  </Card>
                </>
              );
            })()}
      </section>
    </div>
  );
}
