/** The weekly timetable of everyone together, with the hours nobody covers. */
import { DAYS, WEEK, clock, gapsOn, partsOf } from '@/lib/support';

/** @param {{ people: import('@/lib/support').Agent[] }} props */
export default function Week({ people }) {
  // A suspended account cannot work, so its shifts cover nothing.
  const working = people.filter((a) => a.active);
  const all = working.flatMap((a) => a.shifts);
  return (
    <dl className="sup-week">
      {WEEK.map((day) => {
        const on = working
          .flatMap((a) => a.shifts.flatMap(partsOf).filter((p) => p.day === day).map((p) => ({ ...p, name: a.person.name, id: a.person.id })))
          .sort((a, b) => a.from - b.from || a.to - b.to);
        const gaps = gapsOn(all, day);
        const none = on.length === 0;
        return (
          <div key={day}>
            <dt>{DAYS[day]}</dt>
            <dd>
              {on.map((p) => <span key={`${p.id}-${p.from}-${p.to}`}>{clock(p.from)} to {clock(p.to)} · {p.name}</span>)}
              {none ? <span className="sup-gap">Nobody all day</span>
                : gaps.length > 0 ? <span className="sup-gap">Nobody {gaps.map((g) => `${clock(g.from)} to ${clock(g.to)}`).join(', ')}</span>
                  : <span>Covered all day</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
