import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AXIS, Card, CardBody, CardHead, CardTitle, ChartTooltip, EmptyState, GRID, KpiCard, PageHeader, Segmented, Tag,
} from '@/components/forge';
import { useGlobalSettings, useProfitBreakdown } from '@/lib/useAdminData';
import { formatUsdc } from '@/lib/feeLabModel';
import { PERIODS, PERIOD_LABELS, readRevenueBreakdown } from '@/lib/revenueBreakdown';

/**
 * Revenue: what Azaman kept in the period, per source and per day, from
 * GET /api/admin/profit-breakdown. Revenue is fees net of refunds. Rows in the
 * profit log that are not Azaman's money (a cash-out's principal, profit moved
 * to the fiat pool, the referrer's half of an exit fee) are listed apart, not
 * counted. Cedi amounts use the live rate from settings and are hidden when it
 * cannot be read.
 */

const PERIOD_OPTIONS = PERIODS.map((p) => ({ value: p, label: p }));

/** $1.2k / $850 for an axis. @param {number} v */
const axisUsdc = (v) => (Math.abs(v) >= 1000 ? `$${Number((v / 1000).toFixed(1))}k` : `$${Number(v.toFixed(2))}`);

/** @param {number} usd @param {number | null} rate */
const ghs = (usd, rate) => (rate ? `GHS ${(usd * rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null);

export default function Profits() {
  const [period, setPeriod] = useState('30d');
  const breakdown = useProfitBreakdown(period);
  const settings = useGlobalSettings();
  const liveRate = Number(settings.data?.liveUsdToGhs);
  const rate = Number.isFinite(liveRate) && liveRate > 0 ? liveRate : null;

  const r = useMemo(() => readRevenueBreakdown(breakdown.data, period), [breakdown.data, period]);
  const chartData = useMemo(() => r.daily.map((d) => ({ date: d.date.slice(5), Revenue: d.profitUsdc })), [r]);
  const maxSource = Math.max(...r.sources.map((s) => s.totalUsdc), 0);
  const loading = breakdown.isLoading;

  const header = (
    <PageHeader
      title="Revenue"
      subtitle="What Azaman keeps: fees net of refunds. Money that passes through (cash-out principal, profit moved to the fiat pool, referrer payouts) is shown apart, not counted."
      meta={rate ? <Tag tone="neutral" dot={false}>{`1 USDC = GHS ${rate.toFixed(2)} (live rate)`}</Tag> : null}
      actions={<Segmented ariaLabel="Period" options={PERIOD_OPTIONS} value={period} onChange={(/** @type {string} */ v) => setPeriod(v)} />}
    />
  );

  if (breakdown.isError) {
    const err = /** @type {any} */ (breakdown.error);
    return (
      <div className="space-y-5">
        {header}
        <EmptyState
          title={err?.statusCode === 403 ? 'You need fee permissions' : 'Revenue could not load'}
          body={err?.statusCode === 403 ? 'Ask a super admin for fees.manage.' : (err?.message || 'Try again in a moment.')}
          primary={{ children: 'Try again', onClick: () => breakdown.refetch() }}
          secondary={null}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard label={`Revenue, ${PERIOD_LABELS[period].toLowerCase()}`} value={loading ? '…' : r.totalUsdc} format={formatUsdc} />
        <KpiCard label="Average per day" value={loading ? '…' : r.avgDailyUsdc} format={formatUsdc} />
        <KpiCard label="Charges" value={loading ? '…' : r.transactions} />
        <KpiCard label="Refunded" value={loading ? '…' : r.reversals.totalUsdc} format={formatUsdc} />
      </div>
      {rate && !loading && (
        <p className="text-xs text-ink-3">
          {`${formatUsdc(r.totalUsdc)} ≈ ${ghs(r.totalUsdc, rate)} · ${formatUsdc(r.avgDailyUsdc)} ≈ ${ghs(r.avgDailyUsdc, rate)} a day`}
        </p>
      )}

      <Card>
        <CardHead><CardTitle>Revenue per day</CardTitle></CardHead>
        <CardBody>
          {loading ? (
            <div className="h-[240px] rounded-lg animate-pulse" style={{ background: 'var(--f-surface-sunken)' }} aria-label="Loading revenue per day" />
          ) : r.totalUsdc === 0 && r.reversals.totalUsdc === 0 ? (
            <p className="text-sm text-ink-3">No revenue in this period.</p>
          ) : (
            <div style={{ height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="date" {...AXIS} minTickGap={12} />
                  <YAxis {...AXIS} tickFormatter={axisUsdc} width={56} />
                  <Tooltip
                    content={(/** @type {any} */ p) => (
                      <ChartTooltip {...p} format={(/** @type {number} */ v) => (rate ? `${formatUsdc(v)} · ${ghs(v, rate)}` : formatUsdc(v))} />
                    )}
                    cursor={{ fill: 'var(--f-line)' }}
                  />
                  <Bar dataKey="Revenue" fill="var(--az-orange, #f97316)" radius={[3, 3, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="mt-2 text-xs text-ink-3">Days are UTC (Ghana time). A day with a refund larger than its fees shows below zero.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHead><CardTitle>Revenue by source</CardTitle></CardHead>
        <CardBody>
          {!loading && r.sources.length === 0 && <p className="text-sm text-ink-3">No revenue in this period.</p>}
          <div className="space-y-4">
            {r.sources.map((s) => {
              const width = maxSource > 0 ? Math.max(0, Math.round((s.totalUsdc / maxSource) * 100)) : 0;
              const share = r.totalUsdc > 0 ? Math.round((s.totalUsdc / r.totalUsdc) * 100) : 0;
              return (
                <div key={s.source}>
                  <div className="flex justify-between items-baseline gap-3 mb-1.5">
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-ink">{s.label}</span>
                      <span className="text-xs text-ink-3 ml-2">
                        {`${s.count.toLocaleString()} charge${s.count === 1 ? '' : 's'}`}
                        {s.reversedUsdc > 0 ? ` · ${formatUsdc(s.reversedUsdc)} refunded (${s.reversalCount})` : ''}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-bold text-ink f-num">{formatUsdc(s.totalUsdc)}</span>
                      {rate && <span className="text-xs text-ink-3 ml-2">{ghs(s.totalUsdc, rate)}</span>}
                      <span className="text-xs text-ink-3 ml-2 w-10 inline-block">{`${share}%`}</span>
                    </div>
                  </div>
                  <div className="w-full rounded-full h-2" style={{ background: 'var(--f-surface-sunken)' }}>
                    <div className="h-2 rounded-full" style={{ width: `${width}%`, background: 'var(--az-orange, #f97316)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHead>
          <CardTitle>Not counted as revenue</CardTitle>
          {!loading && r.excluded.count > 0 && <span className="text-sm text-ink-2 f-num">{formatUsdc(r.excluded.totalUsdc)}</span>}
        </CardHead>
        <CardBody>
          {!loading && r.excluded.items.length === 0 && <p className="text-sm text-ink-3">Nothing left out in this period.</p>}
          <div className="divide-y divide-[var(--f-line)]">
            {r.excluded.items.map((it) => (
              <div key={it.key} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{it.label}</p>
                  <p className="text-xs text-ink-3 mt-0.5">{it.reason}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm text-ink f-num">{formatUsdc(it.totalUsdc)}</p>
                  <p className="text-xs text-ink-3">{`${it.count.toLocaleString()} row${it.count === 1 ? '' : 's'}`}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-ink-3">These rows are in the profit log but are not Azaman&apos;s money, so they are not in the totals above.</p>
        </CardBody>
      </Card>
    </div>
  );
}
