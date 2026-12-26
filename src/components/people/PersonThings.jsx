/** What somebody bought and booked, in all five parts of Azaman, the newest first. */
import { useState } from 'react';
import { Bed, Car, FileText, Receipt, ShoppingBag, Utensils } from '@/components/icons';
import { Segmented, Tag } from '@/components/forge';
import { Over, Pair, Row, Rows, Says, Who } from '@/components/rows/Rows';
import { words } from '@/components/system/parts';
import { cedis } from '@/lib/people';
import { day } from '@/lib/readers/compliance';

/** @type {Record<string, { one: string, many: string, icon: any, tone: string }>} */
const KINDS = {
  ORDER: { one: 'Order', many: 'Orders', icon: ShoppingBag, tone: 'trade' },
  TABLE: { one: 'Table bill', many: 'Tables', icon: Utensils, tone: 'wait' },
  TABLE_BOOKING: { one: 'Table booking', many: 'Table bookings', icon: Utensils, tone: 'wait' },
  STAY: { one: 'Stay', many: 'Stays', icon: Bed, tone: 'people' },
  SEAT: { one: 'Trip', many: 'Trips', icon: Car, tone: 'system' },
  INVOICE: { one: 'Bill', many: 'Bills', icon: Receipt, tone: 'money' },
};
/** @type {Record<string, ['ok' | 'warn' | 'bad' | 'neutral', string]>} */
const PAID = { WAITING: ['warn', 'Payment waits for the shop'], PROBLEM: ['bad', 'Payment not found'], CONFIRMED: ['ok', 'Paid'] };
/** @type {Record<string, ['ok' | 'warn' | 'bad' | 'neutral', string]>} */
const BACK = { OWED: ['bad', 'Money back owed'], SENT: ['warn', 'Money back sent'], RECEIVED: ['neutral', 'Money back received'] };

/** @param {{ things: import('@/lib/people').PersonPage['things'], counts: Record<string, number> }} props */
export default function PersonThings({ things, counts }) {
  const [kind, setKind] = useState('ALL');
  if (!things.length) return <p className="i-muted">Nothing bought or booked yet.</p>;
  const has = Object.keys(KINDS).filter((k) => (counts[k] ?? 0) > 0);
  const total = has.reduce((n, k) => n + counts[k], 0);
  const shown = kind === 'ALL' ? things : things.filter((t) => t.kind === kind);
  const whole = kind === 'ALL' ? total : counts[kind];
  return (
    <div className="i-stack">
      {has.length > 1 ? (
        <Over>
          <div className="max-w-full overflow-x-auto no-scrollbar">
            <Segmented ariaLabel="What to show" value={kind} onChange={setKind}
              options={[{ value: 'ALL', label: 'All', count: total }, ...has.map((k) => ({ value: k, label: KINDS[k].many, count: counts[k] }))]} />
          </div>
        </Over>
      ) : null}
      <Rows name="What they bought and booked" dots={false} head={['What and where', 'When', 'Amount', 'How it stands']} testId="person-things">
        {shown.map((t) => {
          const look = KINDS[t.kind] || { one: words(t.kind), icon: FileText, tone: 'system' };
          const back = t.payment?.refund ? BACK[t.payment.refund] : null;
          const paid = !back && t.payment?.status ? PAID[t.payment.status] : null;
          return (
            <Row key={`${t.kind}${t.id}`} quiet={/CANCEL|REFUND|NO_SHOW|VOID/.test(t.status || '')}>
              <Who name={t.title || look.one} letters={t.business?.name || look.one} src={t.business?.logo} mark={look.icon} tone={look.tone} markName={look.one}
                detail={[t.business?.name, t.reference].filter(Boolean).join(' · ') || null} />
              <Pair main={day(t.at) ?? '—'} sub={t.starts ? `For ${day(t.starts)}${t.ends ? ` to ${day(t.ends)}` : ''}` : null} />
              <Pair figure main={cedis(t.amountGhs) ?? (t.kind === 'TABLE_BOOKING' ? null : '—')} sub={t.kind === 'TABLE_BOOKING' && t.people ? `${t.people} people` : null} />
              <Says>
                <Tag tone="neutral">{words(t.stage || t.status)}</Tag>
                {paid ? <Tag tone={paid[0]}>{paid[1]}</Tag> : null}
                {back ? <Tag tone={back[0]}>{back[1]}</Tag> : null}
              </Says>
            </Row>
          );
        })}
      </Rows>
      {whole > shown.length ? <p className="i-small">The newest {shown.length} of {whole}.</p> : null}
    </div>
  );
}
