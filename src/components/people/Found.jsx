/** People a search found, each a line that opens everything under them. */
import { Link } from 'react-router-dom';
import { ChevronRight } from '@/components/icons';
import { Tag } from '@/components/forge';
import { Face } from '@/components/rows/Rows';
import { personPath } from '@/lib/people';

const BY = /** @type {Record<string, string>} */ ({ ORDER: 'Order', BILL: 'Bill', STAY: 'Stay', TRIP: 'Trip', TABLE: 'Table booking', BUSINESS: 'Owner of', SUPPORT: 'Wrote', OLD_USERNAME: 'Was' });

/** Why they were found, when it was not by their name. @param {{ what: string|null, reference: string|null }} by */
export const foundBy = (by) => (by.what && BY[by.what] && by.reference ? `${BY[by.what]} ${by.reference}` : null);
/** What tells them from another. @param {import('@/lib/people').Found} p */
export const alsoKnown = (p) => [p.displayName && p.username ? `@${p.username}` : null, p.azamanId, p.email].filter(Boolean).join(' · ');

/** @param {{ people: Array<import('@/lib/people').Found & { by: { what: string|null, reference: string|null } }>, full: boolean, name?: string }} props */
export default function FoundPeople({ people, full, name = 'People found' }) {
  if (!people.length) return null;
  return (
    <ul className="pf" aria-label={name} data-testid="found-people">
      {people.map((p) => (
        <li key={p.id}>
          <Link className="pf__one" to={personPath(p.id, full)}>
            <Face name={p.displayName || p.username} src={p.picture} />
            <span className="pf__words">
              <span className="pf__name">{p.name}{p.banned ? <Tag tone="bad">Banned</Tag> : null}{p.gone ? <Tag>Deleted</Tag> : null}</span>
              <span className="pf__also">{alsoKnown(p)}</span>
              {foundBy(p.by) ? <span className="pf__by">{foundBy(p.by)}</span> : null}
            </span>
            <ChevronRight size={18} strokeWidth={2} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
