/**
 * One person on Azaman, found by email or Azaman ID and shown before anything is
 * done to the account. Used to add a developer and to give a special number.
 */
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Search } from '@/components/icons';
import { Avatar, Button, Field, Input } from '@/components/forge';
import { Failed } from '@/components/kit';
import { lookupFrom, readFound, teamApi } from '@/lib/azamanTeam';
import { failMessage, fmtDate } from './parts';

/** @typedef {import('@/lib/azamanTeam').Person} Person */
/** @typedef {import('@/lib/azamanTeam').Lookup} Lookup */
/** @typedef {{ person: Person, roles: string[], by: Lookup }} Found `by` is how to name this same account again. */

/** @param {{ person: Person, meta?: string, children?: import('react').ReactNode }} props */
export function PersonRow({ person, meta, children }) {
  return (
    <div className={children ? 'i-row i-row--acts' : 'i-row'}>
      <Avatar name={person.name} src={person.picture} size={36} />
      <div className="i-row__main">
        <span className="i-row__title">{person.name}</span>
        <span className="i-row__meta">{[person.username && `@${person.username}`, person.azamanId, meta].filter(Boolean).join(' · ')}</span>
      </div>
      {children && <div className="i-row__end">{children}</div>}
    </div>
  );
}

/** @param {{ found: Found|null, onFound: (found: Found|null) => void }} props */
export default function FindPerson({ found, onFound }) {
  const [typed, setTyped] = useState('');
  const by = lookupFrom(typed);
  const find = useMutation({
    mutationFn: async (/** @type {Lookup} */ lookup) => {
      const read = readFound(await teamApi.find(lookup));
      if (!read) throw new Error('The server sent a person this page could not read.');
      return { ...read, by: read.person.azamanId ? { azamanId: read.person.azamanId } : lookup };
    },
    onSuccess: onFound,
  });
  const search = () => { if (by && !find.isPending) find.mutate(by); };

  return (
    <>
      <form className="i-stack" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <Field label="Email or Azaman ID" hint="An Azaman ID looks like AZM-123456789" required>
          {({ id }) => (
            <Input id={id} value={typed} autoComplete="off" spellCheck={false} maxLength={254}
              onChange={(/** @type {any} */ e) => { setTyped(e.target.value); find.reset(); onFound(null); }} />
          )}
        </Field>
        {!found && <Button type="submit" icon={Search} loading={find.isPending} disabled={!by}>Find the person</Button>}
      </form>
      {find.isError && <Failed inline title={failMessage(find.error, 'The person could not be looked up.')} />}
      {found && <PersonRow person={found.person} meta={`joined ${fmtDate(found.person.joinedAt)}`} />}
    </>
  );
}
