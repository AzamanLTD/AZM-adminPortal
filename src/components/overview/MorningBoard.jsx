// src/components/overview/MorningBoard.jsx
// =============================================================================
// The first thing an administrator sees: what waits for a person, what was
// ordered and where, what businesses were paid, who joined, and whether the
// platform answers. All of it for the days under the window of the strip, and
// each beside as many days before them.
//
// It draws what it is handed and makes no request. A figure that was not read
// is "—" with the reason under it, and has no drawing.
// =============================================================================
import { useMemo, useState } from 'react';
import {
  BeforeNow, Big, Box, Change, DayStrip, Deck, Linked, Ring, Share, UsualDay, dayName, useRoomForDays,
} from '@/components/board/Board';
import {
  before, compare, fit, sum, within,
} from '@/components/board/days';
import { Activity, Building2, Receipt, Users, Wallet } from '@/components/icons';
import { count, money } from '@/lib/readers/ops';
import { everyDay } from '@/lib/readers/paidDirect';
import { VERTICALS } from '@/lib/overview';
import { StateMark } from '@/components/forge/StateMark';
import { forgeLine } from './ForgeHero';

const PERIODS = [{ days: 1, label: 'Today' }, { days: 7, label: '7 days' }, { days: 30, label: '30 days' }];

/** What each queue is, and what is done about it. */
const QUEUE_WORDS = {
  kyb: ['New businesses wait for a person to look at their papers before they are verified.', 'Check the papers'],
  kyc: ['People sent their identity papers and wait to hear.', 'Check identities'],
  withdrawals: ['Payouts wait for an administrator to approve or refuse them.', 'Decide them'],
  review: ['The payout worker stopped on these. A person has to look.', 'Look at them'],
  escrow: ['A payer or a payee disputed the money held. It stays held until somebody rules.', 'Rule on them'],
  disputes: ['Trades where the two sides do not agree.', 'Settle them'],
};

const greeting = (hour) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');
const cedis = (pesewas) => money(pesewas / 100, 'GHS');
/** GH₵ 3,480 with its .50 pale. */
function Cedis({ pesewas }) {
  if (pesewas === null) return <Big value={null} />;
  const [whole, rest] = String(cedis(pesewas)).split('.');
  return <span className="bd-big">{whole}{rest ? <span className="bd-big__pale">.{rest}</span> : null}</span>;
}

/** Why a figure is missing, when it is. @param {{ failed?: boolean, loading?: boolean, error?: any, value?: any }} read */
const whyNot = (read) => (read.value ? '' : read.loading ? 'Loading.' : read.error?.statusCode === 403 ? 'Not available to this admin.'
  : read.error?.statusCode === 404 ? 'This version of the server does not send it yet.' : 'Could not be loaded just now.');

/** What waits for a person, as the deck. @param {{ summary: ReturnType<typeof import('@/lib/overview').needsNow>, onOpen: (to: string) => void }} props */
export function WaitingDeck({ summary, onOpen }) {
  const { waiting, unchecked, loading, allClear } = summary;
  const state = loading ? 'loading' : allClear ? 'clear' : 'waiting';
  const cards = [
    ...waiting.map((q) => ({
      key: q.key, name: q.label, icon: q.icon, count: `${count(q.n)}${q.more ? '+' : ''}`,
      says: QUEUE_WORDS[q.key]?.[0] || '', act: QUEUE_WORDS[q.key]?.[1] || 'Open', onAct: () => onOpen(q.to), testId: `ov-chip-${q.key}`,
    })),
    ...unchecked.map((q) => ({
      key: q.key, name: q.label, icon: q.icon, count: q.state === 'refused' ? 'refused' : 'not checked', quiet: true, says: q.why || '', act: 'Open', onAct: () => onOpen(q.to), testId: `ov-chip-${q.key}`,
    })),
  ];
  return (
    <div className="bd-day__deck" data-tone="wait" data-testid="ov-needs" data-state={state}>
      {cards.length ? <Deck cards={cards} label="Needs a human now" /> : (
        <div className="bd-clear">
          <b>{allClear ? 'Nothing is waiting' : 'Counting the queues'}</b>
          <span>{allClear ? 'Every queue was read and is empty.' : 'One moment.'}</span>
        </div>
      )}
    </div>
  );
}

/**
 * @param {object} props
 * @param {ReturnType<typeof import('@/lib/overview').needsNow>} props.summary
 * @param {any} props.days        the platform by day (readers/platformDays)
 * @param {any} props.paid        confirmed payments over the same days (readers/paidDirect)
 * @param {(from?: string, to?: string) => any} props.useSpan   confirmed payments for the days chosen
 * @param {'loading'|'answering'|'refused'|'unreachable'} props.platform
 * @param {string|null} [props.uptime]
 * @param {Record<string, any>} props.icons   each vertical's icon
 * @param {(to: string) => void} props.onOpen
 * @param {import('react').ReactNode} [props.actions]
 */
export function MorningBoard({
  summary, days, paid, useSpan, platform, uptime, icons, onOpen, actions,
}) {
  const [box, room] = useRoomForDays();
  const [ago, setAgo] = useState({ last: 0, long: 7 });
  const d = days.value;
  const p = paid.value;

  // Money by day, in pesewas, against the same days; the server names only days with a payment.
  const money60 = useMemo(() => (p ? everyDay(p).map((x) => Math.round(x.amount * 100)) : null), [p]);
  const names = d?.days || (p ? everyDay(p).map((x) => x.day) : []);
  const all = names.length;
  const shownFrom = Math.max(0, all - room);
  // The window is kept as "how long, ending how long ago": it stays where it
  // was put when a new day begins or the screen turns.
  const span = fit({ from: all - ago.last - ago.long, to: all - ago.last - 1 }, Math.max(1, all));
  const [rest, setRest] = useState(ago);
  const restSpan = fit({ from: all - rest.last - rest.long, to: all - rest.last - 1 }, Math.max(1, all));
  const spanRead = useSpan(names[restSpan.from], names[restSpan.to]);
  const split = spanRead.value?.byVertical;

  const put = (to) => setAgo({ last: all - 1 - (to.to + shownFrom), long: to.to - to.from + 1 });
  const settle = (to) => setRest({ last: all - 1 - (to.to + shownFrom), long: to.to - to.from + 1 });
  const choose = (long) => { setAgo({ last: 0, long }); setRest({ last: 0, long }); };

  const figure = (list) => { const now = within(list, span); const then = before(list, span); return { now, then, total: now ? sum(now) : null, old: then ? sum(then) : null }; };
  const joined = figure(d?.people.joined || null);
  const opened = figure(d?.businesses.joined || null);
  const orders = figure(d?.orders.byDay || null);
  const cash = figure(money60 && money60.length === all ? money60 : null);
  const ordersChange = compare(orders.total, orders.old, span);
  const cashChange = compare(cash.total, cash.old, span, cedis);
  const joinedChange = compare(joined.total, joined.old, span);

  const line = forgeLine(summary);
  const chosen = !all ? '' : span.to === span.from ? (ago.last === 0 ? 'Today' : dayName(names[span.from])) : `${dayName(names[span.from])} to ${dayName(names[span.to])}`;
  const dates = names.map(dayName);
  const answers = { answering: 'The server is answering', loading: 'Asking the server', refused: 'Not available to this admin', unreachable: 'The server did not answer' }[platform];

  return (
    <div className="bd" ref={box} data-part-front data-testid="morning-board">
      <header className="bd-hello">
        <div>
          <h1 className="bd-hello__title">{greeting(new Date().getHours())}</h1>
          <p className="bd-hello__says" data-testid="forge-line" data-kind={line.kind}><b>{line.text}</b>{chosen ? <> · {chosen}</> : null}</p>
        </div>
        <div className="bd-hello__end">
          <div className="bd-periods" role="group" aria-label="Days shown">
            {PERIODS.map((x) => <button key={x.days} type="button" aria-pressed={ago.last === 0 && ago.long === x.days} onClick={() => choose(x.days)}>{x.label}</button>)}
          </div>
          {actions}
        </div>
      </header>

      <div className="bd-day">
        <WaitingDeck summary={summary} onOpen={onOpen} />

        <div className="bd-day__flow">
          <Linked
            start={(
              <Box name="Orders" icon={Receipt} testId="bd-orders" className="bd-orders" end={<Change change={ordersChange} />}
                figure={<Big value={orders.total === null ? null : count(orders.total)} small={orders.total === 1 ? 'order' : 'orders and bookings'} />}
                why={d ? '' : whyNot(days)} says={ordersChange?.words}>
                <BeforeNow now={orders.now} then={orders.then} />
              </Box>
            )}
            rows={VERTICALS.map((v) => {
              const own = within(d?.orders.byVertical[v.key] || null, span);
              const n = own ? sum(own) : null;
              const got = split?.find((/** @type {{ key: string }} */ x) => x.key === v.key.toUpperCase());
              return {
                key: v.key, name: v.label, icon: icons[v.key], on: Boolean(n), count: n === null ? '—' : `×${count(n)}`,
                more: got ? String(money(got.amountGhs, 'GHS')) : split ? 'none paid' : '—', onOpen: () => onOpen('/businesses'), testId: `bd-row-${v.key}`,
              };
            })}
            end={(
              <Box name="Paid to businesses" tone="money" icon={Wallet} testId="bd-paid" onOpen={() => onOpen('/paid-direct')} openName="Open Paid to businesses"
                figure={<Cedis pesewas={cash.total} />} why={p ? '' : whyNot(paid)} says={cashChange?.words}>
                <UsualDay days={money60 ? money60.slice(shownFrom) : null} names={dates.slice(shownFrom)} span={{ from: Math.max(0, span.from - shownFrom), to: Math.max(0, span.to - shownFrom) }} say={cedis} />
              </Box>
            )}
          />
        </div>

        <div className="bd-day__three">
          <Box name="New people" tone="people" icon={Users} testId="bd-people" end={<Change change={joinedChange} />}
            figure={<Big value={joined.total === null ? null : count(joined.total)} small={d?.people.total != null ? `of ${count(d.people.total)}` : null} />}
            why={d ? '' : whyNot(days)} says={joinedChange?.words}>
            <BeforeNow now={joined.now} then={joined.then} />
          </Box>
          <Box name="Businesses" tone="trade" icon={Building2} testId="bd-businesses" onOpen={() => onOpen('/businesses')}
            figure={<Big value={d?.businesses.total != null ? count(d.businesses.total) : null} small={opened.total ? `${count(opened.total)} new` : null} />}
            why={d ? '' : whyNot(days)}
            says={d?.businesses.total != null && d.businesses.verified !== null ? (d.businesses.total === 0 ? 'None has joined yet' : `${count(d.businesses.verified)} verified, ${count(d.businesses.total - d.businesses.verified)} not yet`) : ''}>
            {d?.businesses.total ? <Share part={d.businesses.verified || 0} whole={d.businesses.total} /> : null}
          </Box>
          <Box name="Here in the last day" tone="ink" icon={Activity} testId="bd-now" onOpen={() => onOpen('/system')} openName="Open System" className="bd-now"
            figure={(
              <div className="bd-now__row">
                <div>
                  <Big value={d?.people.seenToday != null ? count(d.people.seenToday) : null} small={d?.people.seenToday === 1 ? 'person' : 'people'} />
                  <p className="bd-now__state" data-state={platform}>{platform === 'answering' ? <StateMark of="live" /> : platform === 'unreachable' ? <StateMark of="stopped" /> : null}{answers}{platform === 'answering' && uptime ? <small>up {uptime}</small> : null}</p>
                </div>
                {d?.people.total && d.people.seenToday !== null ? <Ring part={d.people.seenToday} whole={d.people.total}><b>{Math.round((d.people.seenToday / d.people.total) * 100)}%</b></Ring> : null}
              </div>
            )}
            why={d ? '' : whyNot(days)} />
        </div>

        {all ? (
          <div className="bd-day__days">
            <DayStrip days={names.slice(shownFrom)} bars={d ? d.orders.byDay.slice(shownFrom) : null} span={{ from: Math.max(0, span.from - shownFrom), to: Math.max(0, span.to - shownFrom) }}
              onSpan={put} onRest={settle} label="Days shown on the board. The bars are orders." />
          </div>
        ) : null}
      </div>
    </div>
  );
}
