/** Give a conversation to someone else with the support right, on or off. */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Skel } from '@/components/forge';
import { Empty, Failed } from '@/components/kit';
import { RulingChoice } from '@/components/ops/OpsBits';
import { failMessage } from '@/components/system/parts';
import { SUPPORT_KEY, supportApi } from '@/lib/support';
import { useSupportPeople } from '@/lib/support.hooks';
import { sayPresence } from './DeskSwitch';
import { ReadProblem } from './parts';

/** @param {{ conversation: import('@/lib/support').Conversation, onClose: () => void }} props */
export default function HandOver({ conversation, onClose }) {
  const qc = useQueryClient();
  const people = useSupportPeople();
  const [to, setTo] = useState(/** @type {number|null} */ (null));
  const give = useMutation({
    mutationFn: (/** @type {number} */ userId) => supportApi.handOver(conversation.id, userId),
    onSuccess: () => { toast.success('Handed over.'); onClose(); },
    onSettled: () => qc.invalidateQueries({ queryKey: SUPPORT_KEY }),
  });
  // Whoever has it already, the person who wrote it, and suspended accounts are not offered.
  const others = (people.data || []).filter((a) => a.active && a.person.id !== conversation.holder?.id && a.person.id !== conversation.person.id)
    .sort((a, b) => Number(b.on) - Number(a.on));

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Hand over {conversation.reference}</DialogTitle>
          <DialogDescription>They get a notice. Someone who is off keeps it until they have been on.</DialogDescription>
        </DialogHeader>
        {people.isPending ? <Skel h={64} /> : <ReadProblem query={people} what="The support people" />}
        {people.data && (others.length === 0
          ? <Empty title="There is nobody else to give it to" body="An admin can add support people." />
          : (
            <div className="i-stack sup-choices" role="radiogroup" aria-label="Who gets it">
              {others.map((a) => (
                <RulingChoice key={a.person.id} on={to === a.person.id} label={`${a.person.name}, ${a.on ? 'on' : 'off'}`}
                  desc={`${sayPresence(a)} ${a.unanswered} waiting for an answer.`} onPick={() => setTo(a.person.id)} />
              ))}
            </div>
          ))}
        {give.isError && <Failed inline title={failMessage(give.error, 'It was not handed over.')} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={to === null} loading={give.isPending} onClick={() => to !== null && give.mutate(to)}>Hand over</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
