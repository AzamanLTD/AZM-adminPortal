/**
 * Paid to businesses (/paid-direct): what customers paid straight to a
 * business from their own mobile money or bank, and the business confirmed.
 * None of it passed through Azaman, so nothing on this page can be moved,
 * paid out or refunded from here.
 *
 *   GET /api/admin/outside-payments/totals?from=&to=         reports.view
 *   GET /api/admin/outside-payments/rows?from=&to=&page=     reports.view
 *   GET /api/admin/outside-refunds?page=                     disputes.view
 *
 * The server adds the figures up from the payments themselves. Testing
 * businesses and test payments are left out there, not here.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { paidDirect } from '@/lib/api';
import { AXIS, Button, Card, CardBody, GRID, Segmented, Tag } from '@/components/forge';
import { Empty, PageHead, StatCard, refusedBy } from '@/components/kit';
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, HandCoins, RefreshCw, RotateCcw, Undo2 } from '@/components/icons';
import { Ago, ReadFailed } from '@/components/ops/OpsBits';
import { SectionHead } from '@/components/system/parts';
import { readAs, useRead } from '@/lib/readers/ops.hooks';
import { count, money } from '@/lib/readers/ops';
import { everyDay, kindWord, methodWord, periodDays, readPaidRefunds, readPaidRows, readPaidTotals, verticalWord } from '@/lib/readers/paidDirect';

const PERIODS = [{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }];
const LISTS = [{ value: 'businesses', label: 'Businesses' }, { value: 'payments', label: 'Payments' }, { value: 'refunds', label: 'To be given back' }];

const cedis = (/** @type {unknown} */ v) => money(v, 'GHS');
const payments = (/** @type {number} */ n) => `${count(n)} payment${n === 1 ? '' : 's'}`;
const dayWords = (/** @type {string} */ iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const business = (/** @type {{ bizId: string | null, name: string | null }} */ b) => (
  b.bizId ? <Link className="i-link" to={`/businesses/${encodeURIComponent(b.bizId)}`}>{b.name || b.bizId}</Link> : b.name || '—'
);

/** @param {{ active?: boolean, payload?: Array<{ payload: { day: string, amount: number, payments: number } }> }} props */
function DayTip({ active, payload }) {
  const d = active && payload?.length ? payload[0].payload : null;
  return d ? (
    <div className="f-card f-card--raised" style={{ padding: '8px 12px' }}>
      <div className="i-small">{dayWords(d.day)}</div>
      <div className="i-num i-strong" style={{ fontSize: 14 }}>{cedis(d.amount)}</div>
      <div className="i-small">{payments(d.payments)}</div>
    </div>
  ) : null;
}

/** Where the money went, largest first, each with its part of the whole. */
export function Parts({ title, rows, word }) {
  const total = rows.reduce((/** @type {number} */ s, /** @type {{ amountGhs: string }} */ r) => s + Number(r.amountGhs), 0);
  return (
    <Card>
      <CardBody>
        <h3 className="i-strong" style={{ margin: '0 0 12px', fontSize: 15 }}>{title}</h3>
        <ul className="i-stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map((r) => {
            const part = total > 0 ? (Number(r.amountGhs) / total) * 100 : 0;
            return (
              <li key={r.key}>
                <div className="flex justify-between gap-3 flex-wrap">
                  <span>{word(r.key)} <span className="i-small">{payments(r.payments)}</span></span>
                  <span className="i-num">{cedis(r.amountGhs)}</span>
                </div>
                <div aria-hidden style={{ height: 6, borderRadius: 3, background: 'var(--line)', marginTop: 6, overflow: 'hidden' }}>
                  <div style={{ width: `${part}%`, height: '100%', borderRadius: 3, background: 'var(--text-2)' }} />
                </div>
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
}

/** One page of a list the server cuts into pages. */
function Pages({ query, ask, read, what, empty, head, row, testId }) {
  const [page, setPage] = useState(0);
  const q = useRead(useQuery({
    queryKey: ['admin', 'paid-direct', ...query, page],
    queryFn: () => readAs(() => ask(page), read, what),
    placeholderData: keepPreviousData,
  }));
  const v = q.value;
  return (
    <>
      <Card>
        {q.loading ? <CardBody><div className="i-skel" style={{ height: 180 }} /></CardBody>
          : q.failed || !v ? <ReadFailed error={q.error} what={what} onRetry={() => q.refetch()} testId={`${testId}-failed`} />
            : v.rows.length === 0 && page === 0 ? empty
              : (
                <div className="i-table-wrap" data-testid={testId} aria-busy={q.fetching}>
                  <table className="i-table">
                    <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                    <tbody>{v.rows.map((r) => <tr key={r.id}>{row(r).map((cell, i) => <td key={head[i]}>{cell}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
      </Card>
      {v && (page > 0 || v.more) && (
        <div className="flex items-center justify-between gap-3">
          <span className="i-small">Page {page + 1}</span>
          <div className="flex gap-2">
            <Button size="sm" icon={ChevronLeft} disabled={page === 0 || q.fetching} onClick={() => setPage(page - 1)}>Back</Button>
            <Button size="sm" iconRight={ChevronRight} disabled={!v.more || q.fetching} onClick={() => setPage(page + 1)}>More</Button>
          </div>
        </div>
      )}
    </>
  );
}

const amount = (/** @type {unknown} */ v) => <span className="i-num" style={{ whiteSpace: 'nowrap' }}>{cedis(v)}</span>;

export default function PaidDirect() {
  const [days, setDays] = useState('30');
  const [list, setList] = useState('businesses');
  const period = periodDays(Number(days));
  const q = useRead(useQuery({
    queryKey: ['admin', 'paid-direct', 'totals', period.from, period.to],
    queryFn: () => readAs(() => paidDirect.totals(period), readPaidTotals, 'the confirmed payments'),
  }));
  const t = q.value;
  const refused = refusedBy(q.error, 'reports.view');
  /** A figure the answer did not carry says so; it is never a 0. */
  const stat = (sum) => ({ loading: q.loading, failed: q.failed && !refused, refused, value: sum ? cedis(sum.amountGhs) : null });
  const quiet = t && t.confirmed.payments === 0;
  const when = days === '1' ? 'Today' : `The last ${days} days`;
  return (
    <div className="space-y-6" data-testid="paid-direct">
      <PageHead title="Paid to businesses"
        lede="What customers paid a business from their own mobile money or bank, and the business confirmed. This money never was in Azaman. Testing businesses are left out."
        actions={<Button icon={RefreshCw} onClick={() => q.refetch()}>Refresh</Button>} />
      <div className="max-w-full overflow-x-auto no-scrollbar"><Segmented options={PERIODS} value={days} onChange={setDays} ariaLabel="Period" /></div>
      <div className="i-stat-row">
        <StatCard testId="paid-confirmed" label="Confirmed" icon={CheckCircle2} {...stat(t?.confirmed)} hint={t ? `${when}, ${payments(t.confirmed.payments)}` : undefined} />
        <StatCard testId="paid-waiting" label="Waiting for an answer" icon={Clock} {...stat(t?.waiting)} tone={t?.waiting?.payments ? 'hold' : 'neutral'} hint={t?.waiting ? `Now, ${payments(t.waiting.payments)}. Not counted as confirmed.` : undefined} />
        <StatCard testId="paid-owed" label="To be given back" icon={RotateCcw} {...stat(t?.owed)} tone={t?.owed?.payments ? 'hold' : 'neutral'} hint={t?.owed ? `Now, ${payments(t.owed.payments)}` : undefined} />
        <StatCard testId="paid-taken-back" label="Confirmation taken back" icon={Undo2} {...stat(t?.takenBack)} hint={t?.takenBack ? `${when}, ${payments(t.takenBack.payments)}` : undefined} />
      </div>
      {t && !quiet && (
        <>
          {t.from !== t.to && (
            <Card>
              <CardBody>
                <h3 className="i-strong" style={{ margin: '0 0 12px', fontSize: 15 }}>Confirmed each day</h3>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={everyDay(t)} barCategoryGap="24%">
                    <CartesianGrid {...GRID} />
                    <XAxis dataKey="day" {...AXIS} minTickGap={16} tickFormatter={dayWords} />
                    <YAxis {...AXIS} width={52} tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k` : String(v))} />
                    <Tooltip content={<DayTip />} cursor={{ fill: 'var(--line)' }} />
                    <Bar dataKey="amount" name="Confirmed" fill="var(--text-2)" radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </CardBody>
            </Card>
          )}
          <div className="i-grid-2">
            <Parts title="Where" rows={t.byVertical} word={verticalWord} />
            <Parts title="How" rows={t.byMethod} word={methodWord} />
          </div>
        </>
      )}
      <section className="i-section">
        <SectionHead title="The payments behind it" actions={<Segmented options={LISTS} value={list} onChange={setList} ariaLabel="Which list" />} />
        {list === 'businesses' && (
          <Card>
            {q.loading ? <CardBody><div className="i-skel" style={{ height: 180 }} /></CardBody>
              : q.failed || !t ? <ReadFailed error={q.error} what="the confirmed payments" onRetry={() => q.refetch()} testId="paid-failed" />
                : t.businesses.length === 0 ? <Empty icon={HandCoins} title="No payment was confirmed in this period" body="When a business confirms that a customer paid it, the payment is counted here." />
                  : (
                    <div className="i-table-wrap" data-testid="paid-businesses">
                      <table className="i-table">
                        <thead><tr><th>Business</th><th data-numeric>Payments</th><th data-numeric>Confirmed</th></tr></thead>
                        <tbody>{t.businesses.map((b) => <tr key={b.bizId}><td>{business(b)}</td><td data-numeric className="i-num">{count(b.payments)}</td><td data-numeric>{amount(b.amountGhs)}</td></tr>)}</tbody>
                      </table>
                    </div>
                  )}
          </Card>
        )}
        {list === 'payments' && (
          <Pages key={days} query={['rows', period.from, period.to]} ask={(page) => paidDirect.rows({ ...period, page })} read={readPaidRows} what="the payments" testId="paid-rows"
            empty={<Empty icon={HandCoins} title="No payment was confirmed in this period" body="When a business confirms that a customer paid it, the payment appears here." />}
            head={['Business', 'For', 'How', 'Amount', 'Confirmed']}
            row={(r) => [business({ bizId: r.bizId, name: r.business }), kindWord(r.kind), methodWord(r.method),
              <span key="a">{amount(r.amountGhs)} {r.takenBack && <Tag tone="warn">Taken back</Tag>}</span>, <Ago key="t" iso={r.at} />]} />
        )}
        {list === 'refunds' && (
          <Pages query={['refunds']} ask={(page) => paidDirect.refunds({ page })} read={readPaidRefunds} what="the money to be given back" testId="paid-refunds"
            empty={<Empty icon={CheckCircle2} title="No business owes money back" body="When money arrives for a bill that was already closed, the business has to give it back. It stays here until the customer says it arrived." />}
            head={['Business', 'Customer', 'For', 'Amount', 'State', 'Since']}
            row={(r) => [business({ bizId: r.bizId, name: r.business }), r.customer ? `@${r.customer}` : '—', <>{kindWord(r.kind)} {r.reference ? <span className="i-small" style={{ whiteSpace: 'nowrap' }}>{r.reference}</span> : null}</>, amount(r.amountGhs),
              <Tag key="s" tone={r.long ? 'bad' : 'warn'}>{r.state === 'SENT' ? 'Sent, not yet arrived' : r.long ? 'Late' : 'To be sent'}</Tag>, <Ago key="t" iso={r.owedAt} />]} />
        )}
      </section>
    </div>
  );
}
