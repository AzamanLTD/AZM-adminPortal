/**
 * What may be wrong for a person, the worst first, each with the thing to do
 * beside it. The server works it out from the records; the words are in
 * lib/people.js.
 */
import { AlertTriangle, CheckCircle2, Clock, Info } from '@/components/icons';
import { Do } from '@/components/rows/Rows';
import { Ago } from '@/components/ops/OpsBits';
import { fmtDateTime } from '@/components/system/parts';

const LOOK = /** @type {const} */ ({ STOPS: [AlertTriangle, 'stop'], CARE: [Clock, 'hold'], KNOW: [Info, 'cool'] });

/**
 * @param {object} props
 * @param {import('@/lib/people').Wrong[]} props.wrong
 * @param {(act: import('@/lib/people').Act) => void} props.onAct   to write, or to sign out
 * @param {(act: import('@/lib/people').Act) => boolean} [props.may]
 * @param {number} [props.most]   how many to show
 */
export default function MayBeWrong({ wrong, onAct, may = () => true, most = Infinity }) {
  if (!wrong.length) {
    return (
      <p className="mw-none"><CheckCircle2 size={20} strokeWidth={1.75} aria-hidden /><span><b>Nothing looks wrong.</b> No refused sign-in, no payment waiting, nothing owed.</span></p>
    );
  }
  return (
    <ul className="mw" data-testid="may-be-wrong">
      {wrong.slice(0, most).map((w, i) => {
        const [Picture, on] = LOOK[w.weight];
        const act = w.act && may(w.act) ? w.act : null;
        return (
          <li key={`${w.code}${i}`} className="mw__one" data-weight={w.weight}>
            <span className="mw__picture" data-on={on}><Picture size={18} strokeWidth={1.9} aria-hidden /></span>
            <div className="mw__words">
              <p className="mw__title">{w.title}</p>
              <p className="mw__says">
                {w.says}
                {w.until ? <> Until {fmtDateTime(w.until)}.</> : w.at ? <span className="mw__at"> <Ago iso={w.at} /></span> : null}
              </p>
            </div>
            {act ? (act.kind === 'open' ? <Do to={act.to} tone={on}>{act.label}</Do> : <Do tone={on} onClick={() => onAct(act)}>{act.label}</Do>) : null}
          </li>
        );
      })}
      {wrong.length > most ? <li className="mw__more">and {wrong.length - most} more</li> : null}
    </ul>
  );
}
