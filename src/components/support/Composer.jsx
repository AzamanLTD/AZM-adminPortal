/**
 * Write an answer or a note. What was typed stays until the server has it,
 * also while other conversations are open, and trying again after a failure
 * never sends the same words twice.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Send } from '@/components/icons';
import { Button, Field, Segmented, Textarea } from '@/components/forge';
import { Failed } from '@/components/kit';
import { failMessage } from '@/components/system/parts';
import { SUPPORT_KEY, supportApi } from '@/lib/support';
import { draftOf, forgetSent, typeDraft } from '@/lib/supportDrafts';

const MODES = [{ value: 'answer', label: 'Answer' }, { value: 'note', label: 'Note for staff' }];
const MAX = 4000;

/** @param {{ id: string, name: string, heldBy: string|null, solved: boolean }} props   heldBy: who else has it, so only a note can be written */
export default function Composer({ id, name, heldBy, solved }) {
  const qc = useQueryClient();
  const [chosen, setMode] = useState('answer');
  const mode = heldBy ? 'note' : chosen;
  const key = `${id}:${mode}`;
  const [, redraw] = useState(0);
  const draft = draftOf(key);
  const text = draft?.text ?? '';

  const send = useMutation({
    mutationFn: async (/** @type {{ key: string, mode: string, status: 'WAITING'|'SOLVED', draft: import('@/lib/supportDrafts').Draft }} */ { mode: as, status, draft }) => {
      const body = { text: draft.text.trim(), sendOnceId: draft.sendOnceId };
      return as === 'note' ? supportApi.note(id, body) : supportApi.answer(id, { ...body, status });
    },
    // Only what was sent is cleared: words typed meanwhile stay.
    onSuccess: (_res, sent) => forgetSent(sent.key, sent.draft),
    // Also after a failure: the server may have it although its answer was lost.
    onSettled: () => qc.invalidateQueries({ queryKey: SUPPORT_KEY }),
  });
  const submit = (/** @type {'WAITING'|'SOLVED'} */ status) => {
    if (draft?.text.trim() && !send.isPending) send.mutate({ key, mode, status, draft });
  };
  const failed = send.isError && send.variables.key === key;
  const busy = (/** @type {string} */ status) => send.isPending && send.variables.status === status;

  return (
    <div className="i-stack">
      {/* Outside the form, whose buttons send. */}
      {!heldBy && <Segmented options={MODES} value={mode} onChange={setMode} ariaLabel="What to write" />}
      <form className="i-stack" onSubmit={(e) => { e.preventDefault(); submit('WAITING'); }}>
        <Field label={mode === 'note' ? 'Note for staff' : `Answer to ${name}`}
          hint={mode === 'note' ? 'Only staff at this desk see notes.' : 'They get a notice in the app that they have an answer. The notice does not show your words.'}>
          {({ id: field }) => (
            <Textarea id={field} rows={4} maxLength={MAX} value={text} readOnly={send.isPending}
              onChange={(e) => { typeDraft(key, e.target.value); send.reset(); redraw((n) => n + 1); }} />
          )}
        </Field>
        {failed && <Failed inline title={`Not sent: ${failMessage(send.error, 'the server could not be reached.')} Your words are kept here.`} />}
        <div className="i-toolbar">
          <div className="i-toolbar__end">
            {mode === 'answer' && !solved && (
              <Button type="button" disabled={!text.trim() || send.isPending} loading={busy('SOLVED')} onClick={() => submit('SOLVED')}>Send and mark solved</Button>
            )}
            <Button type="submit" variant="primary" icon={Send} disabled={!text.trim() || send.isPending} loading={busy('WAITING')}>
              {mode === 'note' ? 'Save the note' : 'Send'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
