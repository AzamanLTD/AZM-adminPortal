// Who has the support right, when each of them works, and the hours nobody does.
// Everyone at the desk reads it; an admin with users.role_change edits it.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, Trash2, Users } from '@/components/icons';
import { Button, Card, CardBody, Skel, Tag } from '@/components/forge';
import { Empty, PageHead } from '@/components/kit';
import ConfirmDialog from '@/components/ConfirmDialog';
import { sayPresence } from '@/components/support/DeskSwitch';
import GiveSupportRight from '@/components/support/GiveSupportRight';
import { PersonRow, ReadProblem } from '@/components/support/parts';
import ShiftForm from '@/components/support/ShiftForm';
import Week from '@/components/support/Week';
import { SectionHead, failMessage, fmtDate } from '@/components/system/parts';
import { useAuth } from '@/lib/AuthContext';
import { whyNot } from '@/lib/rights';
import { PEOPLE_RIGHT, SUPPORT_KEY, sayShift, supportApi } from '@/lib/support';
import { useSupportPeople } from '@/lib/support.hooks';

/** @typedef {import('@/lib/support').Agent} Agent */
/** @typedef {import('@/lib/support').Shift} Shift */

export default function SupportPeople() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const people = useSupportPeople();
  const [giving, setGiving] = useState(false);
  const [adding, setAdding] = useState(/** @type {Agent|null} */ (null));
  const [removing, setRemoving] = useState(/** @type {{ agent: Agent, shift?: Shift }|null} */ (null));
  const blocked = whyNot(user, PEOPLE_RIGHT);
  // Someone who is not an admin is not shown admin controls at all.
  const admin = /** @type {any} */ (user)?.access !== 'support';
  const onSettled = () => qc.invalidateQueries({ queryKey: SUPPORT_KEY });

  const add = useMutation({
    mutationFn: (/** @type {{ userId: number, shift: import('@/lib/support').ShiftTimes }} */ v) => supportApi.addShift(v.userId, v.shift),
    onSuccess: (res) => { toast.success(res?.added === false ? 'This shift was already set.' : 'Shift added.'); setAdding(null); },
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (/** @type {{ agent: Agent, shift?: Shift }} */ { agent, shift }) => (
      shift ? supportApi.removeShift(agent.person.id, shift.id) : supportApi.remove(agent.person.id)),
    onSuccess: (_res, { shift }) => { toast.success(shift ? 'Shift removed.' : 'Support right removed.'); setRemoving(null); },
    onError: (e) => toast.error(failMessage(e, 'Nothing was removed.')),
    onSettled,
  });
  const edit = blocked ? null : { onAdd: (/** @type {Agent} */ a) => { add.reset(); setAdding(a); }, onRemove: setRemoving };

  return (
    <div className="i-stack i-stack--lg sup-page" data-testid="support-people">
      <PageHead title="Support people" lede="Who answers what people write to Azaman, and when. All times are Ghana time."
        actions={people.data && admin && <Button variant="primary" icon={Plus} disabled={!edit} title={blocked || undefined} onClick={() => setGiving(true)}>Add a support person</Button>} />
      {people.data && admin && blocked && <p className="i-small">You can read this page. Changing it: {blocked}</p>}
      {people.isPending ? <Skel h={200} /> : !people.data ? <Card><ReadProblem query={people} what="The support people" /></Card> : (
        <>
          <ReadProblem query={people} what="This list" />
          <Card>
            {people.data.length === 0
              ? <Empty icon={Users} title="Nobody has the support right yet" body="Messages people write are kept and wait here until someone is added and is on." />
              : (
                <CardBody>
                  {people.data.map((a) => <SupportPerson key={a.person.id} agent={a} edit={edit} />)}
                </CardBody>
              )}
          </Card>
          <section className="i-section" aria-labelledby="sup-week">
            <SectionHead id="sup-week" title="The week" lede="A message that arrives when nobody is on waits for the next person on." />
            <Card><CardBody><Week people={people.data} /></CardBody></Card>
          </section>
        </>
      )}

      {giving && <GiveSupportRight onClose={() => setGiving(false)} />}
      {adding && (
        <ShiftForm name={adding.person.name} pending={add.isPending} error={add.error} onClose={() => setAdding(null)}
          onAdd={(shift) => add.mutate({ userId: adding.person.id, shift })} />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        title={removing?.shift ? `Remove ${sayShift(removing.shift)} from ${removing.agent.person.name}?` : `Remove the support right from ${removing?.agent.person.name}?`}
        message={removing?.shift
          ? 'It is removed from every week. You can add it again.'
          : 'They can no longer open the support desk, their shifts are removed, and the conversations they have go to others. What they wrote stays.'}
        confirmLabel={removing?.shift ? 'Remove the shift' : 'Remove the right'}
        variant="destructive"
        isPending={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
}

/** @param {{ agent: Agent, edit: null | { onAdd: (a: Agent) => void, onRemove: (r: { agent: Agent, shift?: Shift }) => void } }} props */
function SupportPerson({ agent, edit }) {
  const { person, shifts, active, on, unanswered, givenAt, givenBy } = agent;
  return (
    <div className="sup-person">
      <PersonRow person={person} meta={`${active ? sayPresence(agent) : 'This account is suspended or closed, so nothing goes to it.'} ${unanswered} waiting for an answer. Given ${fmtDate(givenAt)} by ${givenBy || '—'}.`}>
        <Tag tone={on ? 'ok' : 'neutral'}>{on ? 'On' : 'Off'}</Tag>
        {edit && <Button size="sm" aria-label={`Remove the support right from ${person.name}`} onClick={() => edit.onRemove({ agent })}>Remove</Button>}
      </PersonRow>
      <div className="sup-shifts">
        {shifts.map((s) => (edit
          ? <Button key={s.id} size="sm" icon={Trash2} aria-label={`Remove the shift ${sayShift(s)} from ${person.name}`} onClick={() => edit.onRemove({ agent, shift: s })}>{sayShift(s)}</Button>
          : <Tag key={s.id} dot={false}>{sayShift(s)}</Tag>))}
        {shifts.length === 0 && <span className="i-small">No shifts</span>}
        {edit && <Button size="sm" variant="ghost" icon={Plus} aria-label={`Add a shift for ${person.name}`} onClick={() => edit.onAdd(agent)}>Add a shift</Button>}
      </div>
    </div>
  );
}
