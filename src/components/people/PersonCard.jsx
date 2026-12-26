/**
 * Who one is helping, beside their conversation: the person, what may be wrong
 * for them, and the way to everything under them. Until the server has
 * answered, or when it cannot, only what the conversation itself says.
 */
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronDown, ChevronRight } from '@/components/icons';
import { Skel } from '@/components/forge';
import { Do, Face } from '@/components/rows/Rows';
import { useRights } from '@/components/compliance/useRights';
import { onPhone } from '@/lib/motion';
import { personPath, usePerson } from '@/lib/people';
import MayBeWrong from './MayBeWrong';

const MOST = 3;

/**
 * @param {object} props
 * @param {import('@/lib/support').Person} props.person
 * @param {string} props.reference   this conversation's own number: that it waits is known here
 * @param {string} props.meta
 * @param {boolean} props.staff      a support person who is not an administrator
 */
export default function PersonCard({ person, reference, meta, staff }) {
  const navigate = useNavigate();
  const rights = useRights();
  const full = !staff && rights.can('users.view');
  const q = usePerson(person.id, { full });
  const to = personPath(person.id, full);
  const wrong = (q.data?.wrong ?? []).filter((w) => !(w.code === 'WE_OWE_AN_ANSWER' && w.title.startsWith(reference)));
  // What asks for words is answered here; the rest is done on their own page.
  const may = (/** @type {import('@/lib/people').Act} */ act) => act.kind === 'open' && (full || act.to.startsWith('/support/'));
  return (
    <div className="pc" data-testid="person-card">
      <div className="pc__top">
        <Face name={person.name} src={person.picture} />
        <span className="pf__words">
          <span className="pf__name">{person.name}</span>
          <span className="pf__also">{[person.username && person.username !== person.name ? `@${person.username}` : null, person.azamanId].filter(Boolean).join(' · ')}</span>
          <span className="pf__also">{meta}</span>
        </span>
        {q.data || q.isPending ? <Do icon={ChevronRight} to={to}>Everything under them</Do> : null}
      </div>
      {q.isPending ? <Skel h={64} /> : null}
      {q.data && wrong.length ? (
        // On a phone the words that were written come first, so this is one line until pressed.
        <details className="pc__wrong" open={!onPhone()}>
          <summary data-stops={wrong.some((w) => w.weight === 'STOPS') || undefined}>
            <AlertTriangle size={17} strokeWidth={1.9} aria-hidden />
            <span>{wrong.length === 1 ? 'One thing may be wrong' : `${wrong.length} things may be wrong`}</span>
            <ChevronDown size={16} strokeWidth={2} aria-hidden />
          </summary>
          <MayBeWrong wrong={wrong} most={MOST} may={may} onAct={() => navigate(to)} />
        </details>
      ) : null}
      {q.data && !wrong.length ? <MayBeWrong wrong={wrong} onAct={() => navigate(to)} /> : null}
    </div>
  );
}
