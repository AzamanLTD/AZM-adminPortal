import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, CalendarDays, Receipt, Undo2 } from 'lucide-react';
import { AXIS, Card, CardBody, CardHead, CardTitle, ChartTooltip, GRID, Segmented } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import { useProfitBreakdown } from '@/lib/useAdminData';
import { PERIODS, PERIOD_LABELS } from '@/lib/revenueBreakdown';
import { formatMoney, refusalOf, revenueForPeriod } from '@/lib/readers/finance';
import { refusedBy } from '@/components/kit';

/**
 * Revenue: what Azaman kept in the period, per source and per day, from
 * GET /api/admin/profit-breakdown (fees.manage). Revenue is fees net of
 * refunds, booked in USDC. Rows in the profit log that are not Azaman's money
 * (a cash-out's principal, profit moved to the fiat pool, the referrer's half
 * of an exit fee) are listed apart, not counted.
 */

const PERIOD_OPTIONS = PERIODS.map((p) => ({ value: p, label: p }));

/** $1.2k / $850 for an axis. @param {number} v */
const axisUsdc = (v) => (Math.abs(v) >= 1000 ? `$${Number((v / 1000).toFixed(1))}k` : `$${Number(v.toFixed(2))}`);
/** @param {unknown} v */
const usdc = (v) => formatMoney(v, 'USDC');

export default function Profits() {
  const [period, setPeriod] = useState('30d');
  const breakdown = useProfitBreakdown(period);
  // Only this period's answer is shown under this period's label: while the
  // new period loads, the tiles say so (never the last period's figures).
  const { revenue: r, loading } = revenueForPeriod(breakdown, period);
  // A request that failed, or an answer this page cannot read: never zeros.
  const failed = breakdown.isError || (!loading && !r);
  const err = refusalOf(breakdown.error);
  const refused = refusedBy(breakdown.error, 'fees.manage');

  const chartData = useMemo(() => (r ? r.daily.map((d) => ({ date: d.date.slice(5), Revenue: d.profitUsdc })) : []), [r]);
  const maxSource = r ? Math.max(...r.sources.map((s) => s.totalUsdc), 0) : 0;
  const label = PERIOD_LABELS[period].toLowerCase();

  return (
    <div>
      <PageHead
        title="Revenue"
        lede="What Azaman keeps from fees, net of refunds, in USDC; money that only passes through is listed apart."
        actions={<Segmented ariaLabel="Period" options={PERIOD_OPTIONS} value={period} onChange={(/** @type {string} */ v) => setPeriod(v)} />}
      />

      <div className="i-stat-row">
        <StatCard label={`Revenue, ${label}`} value={r ? usdc(r.totalUsdc) : null} icon={BarChart3} loading={loading} failed={failed} refused={refused} />
        <StatCard label="Average per day" value={r ? usdc(r.avgDailyUsdc) : null} icon={CalendarDays} loading={loading} failed={failed} refused={refused} />
        <StatCard label="Charges" value={r ? r.transactions.toLocaleString() : null} icon={Receipt} loading={loading} failed={failed} refused={refused} />
        <StatCard
          label="Refunded"
          value={r ? usdc(r.reversals.totalUsdc) : null}
          hint={r && r.reversals.count > 0 ? `${r.reversals.count.toLocaleString()} refund${r.reversals.count === 1 ? '' : 's'}` : undefined}
          icon={Undo2}
          loading={loading}
          failed={failed}
          refused={refused}
        />
      </div>

      {failed ? (
        <section className="i-section">
          <Failed
            title={err.status === 403 ? 'The server refused: this needs the fees.manage permission.' : 'Revenue could not be loaded just now.'}
            body={breakdown.isError ? err.message : 'The answer was not in the shape this page reads.'}
            onRetry={() => breakdown.refetch()}
          />
        </section>
      ) : (
        <>
          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Revenue per day</h2>
                <p className="i-section__lede">Days are UTC, which is Ghana time. A day with a refund larger than its fees shows below zero.</p>
              </div>
            </div>
            <Card>
              <CardBody>
                {loading || !r ? (
                  <div className="i-skel" style={{ height: 240 }} aria-label="Loading revenue per day" />
                ) : r.totalUsdc === 0 && r.reversals.totalUsdc === 0 ? (
                  <Empty icon={BarChart3} title="No revenue in this period." body="No fee was booked in these days." />
                ) : (
                  <div style={{ height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                        <CartesianGrid {...GRID} />
                        <XAxis dataKey="date" {...AXIS} minTickGap={12} />
                        <YAxis {...AXIS} tickFormatter={axisUsdc} width={56} />
                        <Tooltip
                          content={(/** @type {any} */ p) => <ChartTooltip {...p} format={usdc} />}
                          cursor={{ fill: 'var(--line)' }}
                        />
                        <Bar dataKey="Revenue" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={18} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardBody>
            </Card>
          </section>

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Revenue by source</h2>
                <p className="i-section__lede">Each source net of its refunds, and its share of the period&apos;s revenue.</p>
              </div>
            </div>
            <Card>
              <CardBody>
                {loading || !r ? (
                  <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="i-skel" style={{ height: 30 }} />)}</div>
                ) : r.sources.length === 0 ? (
                  <Empty icon={Receipt} title="No fee was charged in this period." />
                ) : (
                  <div className="space-y-4">
                    {r.sources.map((s) => {
                      const width = maxSource > 0 ? Math.max(0, Math.round((s.totalUsdc / maxSource) * 100)) : 0;
                      const share = r.totalUsdc > 0 ? Math.round((s.totalUsdc / r.totalUsdc) * 100) : 0;
                      return (
                        <div key={s.source}>
                          <div className="flex justify-between items-baseline gap-3 mb-1.5">
                            <div className="min-w-0">
                              <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>{s.label}</span>
                              <span className="text-xs ml-2" style={{ color: 'var(--text-3)' }}>
                                {`${s.count.toLocaleString()} charge${s.count === 1 ? '' : 's'}`}
                                {s.reversedUsdc > 0 ? ` · ${usdc(s.reversedUsdc)} refunded (${s.reversalCount})` : ''}
                              </span>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-sm font-bold f-num" style={{ color: 'var(--text)' }}>{usdc(s.totalUsdc)}</span>
                              <span className="text-xs ml-2 w-10 inline-block" style={{ color: 'var(--text-3)' }}>{`${share}%`}</span>
                            </div>
                          </div>
                          <div className="w-full rounded-full h-2" style={{ background: 'var(--surface-sunk)' }}>
                            <div className="h-2 rounded-full" style={{ width: `${width}%`, background: 'var(--accent)' }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardBody>
            </Card>
          </section>

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Not counted as revenue</h2>
                <p className="i-section__lede">Rows in the profit log that are not Azaman&apos;s money, so they are not in the totals above.</p>
              </div>
              {r && r.excluded.count > 0 && <span className="text-sm f-num" style={{ color: 'var(--text-2)' }}>{usdc(r.excluded.totalUsdc)}</span>}
            </div>
            <Card>
              <CardHead><CardTitle>Passed through</CardTitle></CardHead>
              <CardBody>
                {loading || !r ? (
                  <div className="i-skel" style={{ height: 40 }} />
                ) : r.excluded.items.length === 0 ? (
                  <Empty title="Nothing left out in this period." />
                ) : (
                  <div className="divide-y divide-line">
                    {r.excluded.items.map((it) => (
                      <div key={it.key} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{it.label}</p>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--text-3)' }}>{it.reason}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm f-num" style={{ color: 'var(--text)' }}>{usdc(it.totalUsdc)}</p>
                          <p className="text-xs" style={{ color: 'var(--text-3)' }}>{`${it.count.toLocaleString()} row${it.count === 1 ? '' : 's'}`}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
