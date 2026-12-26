/**
 * Write to somebody first. It opens a conversation at the desk that is the
 * writer's; the person gets a notice that says there is an answer, and none of
 * the words.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Textarea } from '@/components/forge';
import { Failed } from '@/components/kit';
import { failMessage } from '@/components/system/parts';
import { PERSON_KEY, peopleApi } from '@/lib/people';
import { SUPPORT_KEY, TOPIC } from '@/lib/support';

/** @param {{ person: { id: number, name: string }, start?: { topic: string, text: string }, onClose: () => void }} props */
export default function WriteTo({ person, start, onClose }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [topic, setTopic] = useState(start?.topic || 'ACCOUNT');
  const [text, setText] = useState(start?.text || '');
  // One id for this message, so a second try after a lost answer is the same one.
  const [sendOnceId] = useState(() => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const send = useMutation({
    mutationFn: () => peopleApi(false).write(person.id, { text: text.trim(), topic, sendOnceId }),
    onSuccess: (/** @type {any} */ res) => {
      qc.invalidateQueries({ queryKey: SUPPORT_KEY });
      qc.invalidateQueries({ queryKey: PERSON_KEY });
      toast.success(`Sent to ${person.name}.`);
      onClose();
      if (res?.conversation?.id) navigate(`/support/${encodeURIComponent(res.conversation.id)}?view=all`);
    },
  });
  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o && !send.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Write to {person.name}</DialogTitle>
          <DialogDescription>It comes from Azaman support, in their app. The conversation is yours when they answer.</DialogDescription>
        </DialogHeader>
        <form className="i-stack" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !send.isPending) send.mutate(); }}>
          <div className="pn-topics" role="group" aria-label="What it is about">
            {Object.entries(TOPIC).map(([value, label]) => (
              <button key={value} type="button" className="rw-chip" aria-pressed={topic === value} onClick={() => setTopic(value)}>{label}</button>
            ))}
          </div>
          <Field label="Your message">
            {({ id }) => <Textarea id={id} rows={5} maxLength={4000} value={text} autoFocus onChange={(e) => { setText(e.target.value); send.reset(); }} />}
          </Field>
          {send.isError && <Failed inline title={`Not sent: ${failMessage(send.error, 'the server could not be reached.')} Your words are kept here.`} />}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!text.trim()} loading={send.isPending}>Send</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
