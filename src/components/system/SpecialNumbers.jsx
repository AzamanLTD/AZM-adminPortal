/**
 * Special Azaman numbers: the first ones (up to 9,999) and those that are easy
 * to remember. No new account gets one by chance; staff give one by hand and it
 * is recorded. A number is only a nicer number and gives no right. One that was
 * given before is never given to somebody else. Drawn on Staff and access,
 * under the Azaman team. Routes and shapes: src/lib/azamanTeam.js.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, Plus } from '@/components/icons';
import {
  Button, Card, CardBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input,
} from '@/components/forge';
import { Empty, Failed, refusedBy } from '@/components/kit';
import { useAuth } from '@/lib/AuthContext';
import { whyNot } from '@/lib/rights';
import { NUMBERS_KEY, TEAM_KEY, TEAM_RIGHT, notOnThisServer, numberFrom, readNumberGiven, readNumbers, teamApi } from '@/lib/azamanTeam';
import FindPerson, { PersonRow } from './FindPerson';
import { SectionHead, failMessage } from './parts';

/** A number is never broken over two lines. @param {string} number */
const whole = (number) => <strong style={{ whiteSpace: 'nowrap' }}>{number}</strong>;

/**
 * Find the person, choose the number, then give it. The old number stops
 * working at once, so both are shown before the button is pressed.
 * @param {{ next: string|null, onClose: () => void }} props
 */
export function GiveNumber({ next, onClose }) {
  const qc = useQueryClient();
  const [found, setFound] = useState(/** @type {import('./FindPerson').Found|null} */ (null));
  const [typed, setTyped] = useState(next ? String(Number(next.slice(4))) : '');
  const number = numberFrom(typed);
  const give = useMutation({
    mutationFn: async (/** @type {{ by: import('@/lib/azamanTeam').Lookup, number: string }} */ v) => {
      const read = readNumberGiven(await teamApi.giveNumber(v.by, v.number));
      if (!read) throw new Error('The server sent an answer this page could not read. Look at the list before you try again.');
      return read;
    },
    onSuccess: ({ person, given }) => {
      toast.success(given ? `${person.name} is now ${person.azamanId}.` : `${person.name} already had this number.`);
      onClose();
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: NUMBERS_KEY }); qc.invalidateQueries({ queryKey: TEAM_KEY }); },
  });
  const person = found?.person;
  const same = Boolean(person && person.azamanId === number);

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Give a special number</DialogTitle>
          <DialogDescription>The person must already have an Azaman account. The number changes nothing they can do.</DialogDescription>
        </DialogHeader>
        <div className="i-stack">
          <FindPerson found={found} onFound={(f) => { setFound(f); give.reset(); }} />
          {found && (
            <Field label="Number" hint="From 2 to 9,999, or one that is easy to remember" required
              error={typed.trim() && !number ? 'Use digits only, nine at most.' : undefined}>
              {({ id }) => (
                <Input id={id} value={typed} inputMode="numeric" autoComplete="off" maxLength={13}
                  onChange={(/** @type {any} */ e) => { setTyped(e.target.value); give.reset(); }} />
              )}
            </Field>
          )}
          {person && number && (
            <p className="i-small">
              {same
                ? <>{person.name} already has {whole(number)}.</>
                : <>{person.name} changes from {person.azamanId ? whole(person.azamanId) : 'no number'} to {whole(number)}. The old number stops working at once, so tell them first.</>}
            </p>
          )}
          {give.isError && <Failed inline title={failMessage(give.error, 'The number was not given.')} />}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={give.isPending} disabled={!found || !number || same}
            onClick={() => found && number && give.mutate({ by: found.by, number })}>Give this number</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function SpecialNumbers() {
  const { user } = useAuth();
  const [giving, setGiving] = useState(false);
  const numbers = useQuery({
    queryKey: NUMBERS_KEY,
    queryFn: async () => {
      const read = readNumbers(await teamApi.numbers());
      if (!read) throw new Error('The server sent a list of numbers this page could not read.');
      return read;
    },
  });
  if (numbers.isPending || notOnThisServer(numbers.error)) return null;

  const refused = refusedBy(numbers.error, TEAM_RIGHT);
  const blocked = whyNot(user, TEAM_RIGHT);
  const { people = [], next = null } = numbers.data || {};

  return (
    <section className="i-section" aria-labelledby="special-numbers">
      <SectionHead id="special-numbers" title="Special numbers"
        lede="Numbers up to 9,999, and the ones that are easy to remember, are kept back. Nobody gets one by joining; you give one here."
        actions={numbers.data && <Button icon={Plus} disabled={Boolean(blocked)} title={blocked || undefined} onClick={() => setGiving(true)}>Give a number</Button>} />
      {!numbers.data ? (
        <Card>
          {refused
            ? <Failed title="The numbers were refused for this admin." body={refused} />
            : <Failed title="The numbers could not be loaded." body={failMessage(numbers.error, '')} onRetry={() => numbers.refetch()} />}
        </Card>
      ) : (
        <div className="i-stack">
          {numbers.isError && <Failed inline title="This list could not be refreshed, so it may be out of date." onRetry={() => numbers.refetch()} />}
          <Card>
            {people.length === 0
              ? <Empty icon={BadgeCheck} title="Nobody has one yet" body="Give the first one to somebody who already has an account." />
              : <CardBody className="i-rows">{people.map((p) => <PersonRow key={p.id} person={p} />)}</CardBody>}
          </Card>
          <p className="i-small">{next ? `The lowest free number is ${next}. ` : ''}A number that was given once is never given to somebody else.</p>
        </div>
      )}
      {giving && <GiveNumber next={next} onClose={() => setGiving(false)} />}
    </section>
  );
}
