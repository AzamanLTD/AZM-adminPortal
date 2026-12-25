/** Pieces the support pages share. */
import { Avatar, Tag } from '@/components/forge';
import { Failed } from '@/components/kit';
import { failMessage } from '@/components/system/parts';
import { STATUS } from '@/lib/support';

/** @typedef {import('@/lib/support').Person} Person */

/** @param {{ person: Person, meta?: import('react').ReactNode, children?: import('react').ReactNode }} props */
export function PersonRow({ person, meta, children }) {
  return (
    <div className="i-row">
      <Avatar name={person.name} src={person.picture} size={36} />
      <div className="i-row__main">
        <span className="i-row__title">{person.name}</span>
        <span className="i-row__meta">{[person.username && `@${person.username}`, person.azamanId].filter(Boolean).join(' · ')}</span>
        {meta && <span className="i-row__meta">{meta}</span>}
      </div>
      {children && <div className="i-row__end">{children}</div>}
    </div>
  );
}

/** @param {{ status: string }} props */
export const StatusTag = ({ status }) => <Tag tone={STATUS[status].tone}>{STATUS[status].label}</Tag>;

/**
 * A read that failed: on its own when there is nothing to show, or a line
 * above what was read before. An older server is said as one.
 * @param {{ query: { error: any, data?: unknown, refetch: () => unknown }, what: string }} props
 */
export function ReadProblem({ query, what }) {
  const { error, data, refetch } = query;
  if (!error) return null;
  if (data) return <Failed inline title={`${what} could not be refreshed, so this may be out of date.`} onRetry={() => refetch()} />;
  if (error.statusCode === 404 && !error.code) return <Failed title="Support is not on this server yet" body="It appears here once the server is updated." />;
  if (error.statusCode === 403) return <Failed title="This is not open to you" body={failMessage(error, '')} />;
  return <Failed title={`${what} could not be loaded.`} body={failMessage(error, '')} onRetry={() => refetch()} />;
}
