/** Find the account, check who it is, then give it the support right. */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Search } from '@/components/icons';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input } from '@/components/forge';
import { Failed } from '@/components/kit';
import { failMessage } from '@/components/system/parts';
import { lookupFrom } from '@/lib/azamanTeam';
import { SUPPORT_KEY, readFound, readOr, supportApi } from '@/lib/support';
import { PersonRow } from './parts';

/** @param {{ onClose: () => void }} props */
export default function GiveSupportRight({ onClose }) {
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const by = lookupFrom(typed);
  const find = useMutation({
    mutationFn: (/** @type {import('@/lib/azamanTeam').Lookup} */ lookup) => readOr(supportApi.find(lookup), readFound, 'a person'),
  });
  const give = useMutation({
    mutationFn: supportApi.give,
    onSuccess: (res) => {
      toast.success(res?.given === false ? 'This person already had the support right.' : 'Support right given.');
      onClose();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: SUPPORT_KEY }),
  });
  const person = find.data?.person;
  // To the account that was shown, by its Azaman ID.
  const lookup = person?.azamanId ? { azamanId: person.azamanId } : find.variables;

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add a support person</DialogTitle>
          <DialogDescription>They must already have an Azaman account with a password. They sign in to this portal with it and see the support desk only.</DialogDescription>
        </DialogHeader>
        <form className="i-stack" onSubmit={(e) => { e.preventDefault(); if (by && !find.isPending) { give.reset(); find.mutate(by); } }}>
          <Field label="Email or Azaman ID" hint="An Azaman ID looks like AZM-123456789" required>
            {({ id }) => (
              <Input id={id} value={typed} autoComplete="off" spellCheck={false} maxLength={254}
                onChange={(e) => { setTyped(e.target.value); find.reset(); give.reset(); }} />
            )}
          </Field>
          {!person && <Button type="submit" icon={Search} loading={find.isPending} disabled={!by}>Find the person</Button>}
        </form>
        {find.isError && <Failed inline title={failMessage(find.error, 'The person could not be looked up.')} />}
        {person && (
          <div className="i-stack">
            <PersonRow person={person} />
            <p className="i-small">
              {find.data.hasSupportRight
                ? 'This person already has the support right.'
                : 'Check with the person that this is their Azaman ID. They will be able to read what people write to support.'}
            </p>
          </div>
        )}
        {give.isError && <Failed inline title={failMessage(give.error, 'The right was not given.')} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={give.isPending} disabled={!person || find.data?.hasSupportRight}
            onClick={() => lookup && give.mutate(lookup)}>Give the support right</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
