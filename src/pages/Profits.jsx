import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, CalendarDays, Receipt, Undo2 } from '@/components/icons';
import { AXIS, Card, CardBody, CardHead, CardTitle, ChartTooltip, GRID, Segmented } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import { useProfitBreakdown } from '@/lib/useAdminData';
import { PERIODS, PERIOD_LABELS } from '@/lib/revenueBreakdown';
import { formatMoney, refusalOf, revenueForPeriod } from '@/lib/readers/finance';
import { refusedBy } from '@/components/kit';
import { usdcOn } from '@/lib/cryptoScope';

/**
 * Revenue: what Azaman kept in the period, per source and per day, from
 * GET /api/admin/profit-breakdown (fees.manage). Revenue is fees net of
 * refunds, booked in USDC. Rows in the profit log that are not Azaman's money
 * (a cash-out's principal, profit moved to the fiat pool, the referrer's half
 * of an exit fee) are listed apart, not counted.
 *
 * The answer carries no cedi amount. While USDC is out of the portal
 * (lib/cryptoScope) the page says so, and shows what is true without a
 * currency: how many charges and refunds there were, and each source's share.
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
  const amounts = usdcOn();

  return (
    <div>
      <PageHead
        title="Revenue"
        lede={amounts ? 'What Azaman keeps from fees, net of refunds, in USDC; money that only passes through is listed apart.'
          : 'Where the fees Azaman keeps come from; money that only passes through is listed apart.'}
        actions={<Segmented ariaLabel="Period" options={PERIOD_OPTIONS} value={period} onChange={(/** @type {string} */ v) => setPeriod(v)} />}
      />

      <section className="i-section">
        <div className="i-stat-row">
          {amounts && <StatCard label={`Revenue, ${label}`} value={r ? usdc(r.totalUsdc) : null} icon={BarChart3} loading={loading} failed={failed} refused={refused} />}
          {amounts && <StatCard label="Average per day" value={r ? usdc(r.avgDailyUsdc) : null} icon={CalendarDays} loading={loading} failed={failed} refused={refused} />}
          <StatCard label={amounts ? 'Charges' : `Charges, ${label}`} value={r ? r.transactions.toLocaleString() : null} icon={Receipt} loading={loading} failed={failed} refused={refused} />
          <StatCard
            label={amounts ? 'Refunded' : `Refunds, ${label}`}
            value={r ? (amounts ? usdc(r.reversals.totalUsdc) : r.reversals.count.toLocaleString()) : null}
            hint={amounts && r && r.reversals.count > 0 ? `${r.reversals.count.toLocaleString()} refund${r.reversals.count === 1 ? '' : 's'}` : undefined}
            icon={Undo2}
            loading={loading}
            failed={failed}
            refused={refused}
          />
        </div>
      </section>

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
          {!amounts && (
            <section className="i-section">
              <div className="i-banner i-banner--cool" role="status" data-testid="revenue-no-cedis">
                <BarChart3 size={16} strokeWidth={1.75} aria-hidden />
                <div className="i-banner__body">Amounts are not shown: the server does not report revenue in cedis yet. The counts and shares below are exact.</div>
              </div>
            </section>
          )}
          {amounts && <section className="i-section">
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
                        <Bar dataKey="Revenue" fill="var(--text-2)" radius={[3, 3, 0, 0]} maxBarSize={18} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardBody>
            </Card>
          </section>}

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
                  <div className="grid gap-4">{[0, 1, 2].map((i) => <div key={i} className="i-skel" style={{ height: 36 }} />)}</div>
                ) : r.sources.length === 0 ? (
                  <Empty icon={Receipt} title="No fee was charged in this period." />
                ) : (
                  <div className="grid gap-5">
                    {r.sources.map((s) => {
                      const width = maxSource > 0 ? Math.max(0, Math.round((s.totalUsdc / maxSource) * 100)) : 0;
                      const share = r.totalUsdc > 0 ? Math.round((s.totalUsdc / r.totalUsdc) * 100) : 0;
                      return (
                        <div key={s.source}>
                          <div className="flex justify-between items-baseline gap-3 mb-2">
                            <div className="min-w-0">
                              <span style={{ color: 'var(--text)', fontWeight: 500 }}>{s.label}</span>
                              <span className="i-small ml-2">
                                {`${s.count.toLocaleString()} charge${s.count === 1 ? '' : 's'}`}
                                {s.reversedUsdc > 0 ? (amounts ? ` · ${usdc(s.reversedUsdc)} refunded (${s.reversalCount})` : ` · ${s.reversalCount.toLocaleString()} refunded`) : ''}
                              </span>
                            </div>
                            <div className="text-right shrink-0">
                              {amounts && <span className="i-num" style={{ color: 'var(--text)', fontWeight: 600 }}>{usdc(s.totalUsdc)}</span>}
                              <span className="i-small i-num ml-2 w-10 inline-block">{`${share}%`}</span>
                            </div>
                          </div>
                          <div className="w-full h-2" style={{ background: 'var(--surface-sunk)', borderRadius: 'var(--r1)' }}>
                            <div className="h-2" style={{ width: `${width}%`, background: 'var(--text-2)', borderRadius: 'var(--r1)' }} />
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
              {amounts && r && r.excluded.count > 0 && <span className="i-text i-num">{usdc(r.excluded.totalUsdc)}</span>}
            </div>
            <Card>
              <CardHead><CardTitle>Passed through</CardTitle></CardHead>
              <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
                {loading || !r ? (
                  <div className="i-skel" style={{ height: 40, margin: '12px 0' }} />
                ) : r.excluded.items.length === 0 ? (
                  <Empty title="Nothing left out in this period." />
                ) : (
                  <div className="i-rows">
                    {r.excluded.items.map((it) => (
                      <div key={it.key} className="i-row" style={{ alignItems: 'flex-start' }}>
                        <div className="i-row__main">
                          <span className="i-row__title">{it.label}</span>
                          <span className="i-row__meta">{it.reason}</span>
                        </div>
                        <div className="i-row__end" style={{ flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                          {amounts && <span className="i-num" style={{ color: 'var(--text)' }}>{usdc(it.totalUsdc)}</span>}
                          <span className="i-small">{`${it.count.toLocaleString()} row${it.count === 1 ? '' : 's'}`}</span>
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
