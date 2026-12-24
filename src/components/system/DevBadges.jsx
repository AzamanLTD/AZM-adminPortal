/**
 * Badges in the apps: who shows "Dev" beside their name, given and removed
 * here, and the admins, who show "Admin" by their role. Drawn on Staff and
 * access. Routes and shapes: src/lib/devBadges.js.
 *
 * Nothing is drawn until the server has answered, and nothing at all when it
 * is an older one without these routes.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, Plus, Search } from '@/components/icons';
import {
  Avatar, Button, Card, CardBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Tag,
} from '@/components/forge';
import { Empty, Failed, refusedBy } from '@/components/kit';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useAuth } from '@/lib/AuthContext';
import { whyNot } from '@/lib/rights';
import {
  BADGE_RIGHT, DEV_BADGES_KEY, devBadgesApi, lookupFrom, notOnThisServer, readDevBadges, readFound,
} from '@/lib/devBadges';
import { SectionHead, failMessage, fmtDate } from './parts';

/** @typedef {import('@/lib/devBadges').Person} Person */

/** @param {{ person: Person, meta?: string, children?: import('react').ReactNode }} props */
function PersonRow({ person, meta, children }) {
  return (
    <div className="i-row">
      <Avatar name={person.name} src={person.picture} size={36} />
      <div className="i-row__main">
        <span className="i-row__title">{person.name}</span>
        <span className="i-row__meta">{[person.username && `@${person.username}`, person.azamanId, meta].filter(Boolean).join(' · ')}</span>
      </div>
      {children && <div className="i-row__end">{children}</div>}
    </div>
  );
}

/** What people see beside this name now. @param {{ shows: 'ADMIN'|'DEV'|null }} props */
function Shows({ shows }) {
  if (shows === 'DEV') return <Tag tone="ok">Shows Dev</Tag>;
  if (shows === 'ADMIN') return <Tag tone="ok">Shows Admin</Tag>;
  return <Tag tone="warn">Not showing</Tag>;
}

/**
 * Find the person, check who it is, then give. The badge goes to the account
 * that was shown, by its Azaman ID.
 * @param {{ onClose: () => void }} props
 */
export function GiveDevBadge({ onClose }) {
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const by = lookupFrom(typed);

  const find = useMutation({
    mutationFn: async (/** @type {import('@/lib/devBadges').Lookup} */ lookup) => {
      const found = readFound(await devBadgesApi.find(lookup));
      if (!found) throw new Error('The server sent a person this page could not read.');
      return found;
    },
  });
  const give = useMutation({
    mutationFn: devBadgesApi.give,
    onSuccess: (res) => {
      toast.success(res?.given === false ? 'This person already had the Dev badge.' : 'Dev badge given.');
      qc.invalidateQueries({ queryKey: DEV_BADGES_KEY });
      onClose();
    },
  });

  const found = find.data;
  const person = found?.person;
  const lookup = person?.azamanId ? { azamanId: person.azamanId } : find.variables;
  const search = () => { if (by && !find.isPending) { give.reset(); find.mutate(by); } };

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Give a Dev badge</DialogTitle>
          <DialogDescription>The person must already have an Azaman account. The badge changes nothing they can do.</DialogDescription>
        </DialogHeader>
        <form className="i-stack" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <Field label="Email or Azaman ID" hint="An Azaman ID looks like AZM-123456789" required>
            {({ id }) => (
              <Input id={id} value={typed} autoComplete="off" spellCheck={false} maxLength={254}
                onChange={(/** @type {any} */ e) => { setTyped(e.target.value); find.reset(); give.reset(); }} />
            )}
          </Field>
          {!person && <Button type="submit" icon={Search} loading={find.isPending} disabled={!by}>Find the person</Button>}
        </form>
        {find.isError && <Failed inline title={failMessage(find.error, 'The person could not be looked up.')} />}
        {person && (
          <div className="i-stack">
            <PersonRow person={person} meta={`joined ${fmtDate(person.joinedAt)}`} />
            <p className="i-small">
              {found.hasDevBadge
                ? 'This person already has the Dev badge.'
                : 'Check with the person that this is their Azaman ID. An email alone does not prove whose account it is.'}
            </p>
          </div>
        )}
        {give.isError && <Failed inline title={failMessage(give.error, 'The badge was not given.')} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={give.isPending} disabled={!person || found.hasDevBadge}
            onClick={() => lookup && give.mutate(lookup)}>Give the Dev badge</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DevBadges() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [giving, setGiving] = useState(false);
  const [removing, setRemoving] = useState(/** @type {Person|null} */ (null));

  const badges = useQuery({
    queryKey: DEV_BADGES_KEY,
    queryFn: async () => {
      const read = readDevBadges(await devBadgesApi.list());
      if (!read) throw new Error('The server sent a list of badges this page could not read.');
      return read;
    },
  });
  const remove = useMutation({
    mutationFn: (/** @type {Person} */ person) => devBadgesApi.remove(person.id),
    onSuccess: (res) => {
      toast.success(res?.removed === false ? 'This person no longer had the Dev badge.' : 'Dev badge removed.');
      qc.invalidateQueries({ queryKey: DEV_BADGES_KEY });
      setRemoving(null);
    },
    onError: (e) => toast.error(failMessage(e, 'The badge was not removed.')),
  });

  if (badges.isPending || notOnThisServer(badges.error)) return null;

  const { devs = [], admins = [] } = badges.data || {};
  const refused = refusedBy(badges.error, BADGE_RIGHT);
  const blocked = whyNot(user, BADGE_RIGHT);

  return (
    <section className="i-section" aria-labelledby="dev-badges">
      <SectionHead id="dev-badges" title="Badges in the apps"
        lede="The Admin or Dev mark people see beside a name in chats and search. It tells people who they are talking to and gives no rights."
        actions={badges.data && <Button icon={Plus} disabled={Boolean(blocked)} title={blocked || undefined} onClick={() => setGiving(true)}>Give a Dev badge</Button>} />
      {!badges.data ? (
        <Card>
          {refused
            ? <Failed title="The badges were refused for this admin." body={refused} />
            : <Failed title="The badges could not be loaded." body={failMessage(badges.error, '')} onRetry={() => badges.refetch()} />}
        </Card>
      ) : (
        <div className="i-stack">
          {badges.isError && <Failed inline title="This list could not be refreshed, so it may be out of date." onRetry={() => badges.refetch()} />}
          <Card>
            {devs.length === 0 ? (
              <Empty icon={BadgeCheck} title="Nobody has a Dev badge" body="Give it to an Azaman developer who already has an account." />
            ) : (
              <CardBody className="i-rows">
                {devs.map((d) => (
                  <PersonRow key={d.person.id} person={d.person} meta={`given ${fmtDate(d.givenAt)} by ${d.givenBy || '—'}`}>
                    <Shows shows={d.shows} />
                    <Button size="sm" disabled={Boolean(blocked)} title={blocked || undefined}
                      aria-label={`Remove the Dev badge from ${d.person.name}`} onClick={() => setRemoving(d.person)}>Remove</Button>
                  </PersonRow>
                ))}
              </CardBody>
            )}
          </Card>
          {devs.some((d) => !d.shows) && <p className="i-small">A badge does not show while its account is suspended or closed.</p>}
          <h3 className="i-caption">Admins, automatic from their role</h3>
          <Card>
            {admins.length === 0
              ? <Empty icon={BadgeCheck} title="No active admins" />
              : <CardBody className="i-rows">{admins.map((p) => <PersonRow key={p.id} person={p}><Tag tone="neutral">Automatic</Tag></PersonRow>)}</CardBody>}
          </Card>
        </div>
      )}

      {giving && <GiveDevBadge onClose={() => setGiving(false)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove the Dev badge from ${removing?.name}?`}
        message="People stop seeing Dev beside this name. The account and its rights stay as they are, and you can give the badge again."
        confirmLabel="Remove the badge"
        variant="destructive"
        isPending={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </section>
  );
}
