/**
 * The Azaman team: the developers, added and removed here, and the admins, who
 * follow their account's role. The apps show "Dev" or "Admin" beside their
 * names. Drawn on Staff and access. Routes and shapes: src/lib/azamanTeam.js.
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
import { TEAM_KEY, TEAM_RIGHT, lookupFrom, notOnThisServer, readFound, readTeam, teamApi } from '@/lib/azamanTeam';
import { SectionHead, failMessage, fmtDate, words } from './parts';

/** @typedef {import('@/lib/azamanTeam').Person} Person */

const DEV = 'DEV';
/** @param {string} role */
const roleName = (role) => (role === DEV ? 'Developer' : words(role));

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
 * Find the person, check who it is, then add. The role goes to the account that
 * was shown, by its Azaman ID.
 * @param {{ onClose: () => void }} props
 */
export function AddDeveloper({ onClose }) {
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const by = lookupFrom(typed);

  const find = useMutation({
    mutationFn: async (/** @type {import('@/lib/azamanTeam').Lookup} */ lookup) => {
      const found = readFound(await teamApi.find(lookup));
      if (!found) throw new Error('The server sent a person this page could not read.');
      return found;
    },
  });
  const give = useMutation({
    mutationFn: (/** @type {import('@/lib/azamanTeam').Lookup} */ by) => teamApi.give(by, DEV),
    onSuccess: (res) => {
      toast.success(res?.given === false ? 'This person was already a developer.' : 'Developer added to the team.');
      qc.invalidateQueries({ queryKey: TEAM_KEY });
      onClose();
    },
  });

  const found = find.data;
  const person = found?.person;
  const already = Boolean(found?.roles.includes(DEV));
  const lookup = person?.azamanId ? { azamanId: person.azamanId } : find.variables;
  const search = () => { if (by && !find.isPending) { give.reset(); find.mutate(by); } };

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add a developer</DialogTitle>
          <DialogDescription>The person must already have an Azaman account. The apps then show Dev beside their name. It changes nothing they can do.</DialogDescription>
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
              {already
                ? 'This person is already a developer on the team.'
                : 'Check with the person that this is their Azaman ID. An email alone does not prove whose account it is.'}
            </p>
          </div>
        )}
        {give.isError && <Failed inline title={failMessage(give.error, 'The developer was not added.')} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={give.isPending} disabled={!person || already}
            onClick={() => lookup && give.mutate(lookup)}>Add to the team</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function AzamanTeam() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(/** @type {{ person: Person, role: string }|null} */ (null));

  const team = useQuery({
    queryKey: TEAM_KEY,
    queryFn: async () => {
      const read = readTeam(await teamApi.list());
      if (!read) throw new Error('The server sent a team list this page could not read.');
      return read;
    },
  });
  const remove = useMutation({
    mutationFn: (/** @type {{ person: Person, role: string }} */ v) => teamApi.remove(v.person.id, v.role),
    onSuccess: (res) => {
      toast.success(res?.removed === false ? 'This person no longer had that role.' : 'Removed from the team.');
      qc.invalidateQueries({ queryKey: TEAM_KEY });
      setRemoving(null);
    },
    onError: (e) => toast.error(failMessage(e, 'The person was not removed.')),
  });

  if (team.isPending || notOnThisServer(team.error)) return null;

  const { members = [], admins = [] } = team.data || {};
  const refused = refusedBy(team.error, TEAM_RIGHT);
  const blocked = whyNot(user, TEAM_RIGHT);

  return (
    <section className="i-section" aria-labelledby="azaman-team">
      <SectionHead id="azaman-team" title="Azaman team"
        lede="The people who show Admin or Dev beside their name in chats and search, so others know who they are talking to. The badge gives no rights."
        actions={team.data && <Button icon={Plus} disabled={Boolean(blocked)} title={blocked || undefined} onClick={() => setAdding(true)}>Add a developer</Button>} />
      {!team.data ? (
        <Card>
          {refused
            ? <Failed title="The team was refused for this admin." body={refused} />
            : <Failed title="The team could not be loaded." body={failMessage(team.error, '')} onRetry={() => team.refetch()} />}
        </Card>
      ) : (
        <div className="i-stack">
          {team.isError && <Failed inline title="This list could not be refreshed, so it may be out of date." onRetry={() => team.refetch()} />}
          <Card>
            {members.length === 0 ? (
              <Empty icon={BadgeCheck} title="Nobody has been added yet" body="Add an Azaman developer who already has an account." />
            ) : (
              <CardBody className="i-rows">
                {members.flatMap(({ person, shows, roles }) => roles.map(({ role, givenAt, givenBy }) => (
                  <PersonRow key={`${person.id}:${role}`} person={person} meta={`${roleName(role)} since ${fmtDate(givenAt)}, added by ${givenBy || '—'}`}>
                    {role === DEV && <Shows shows={shows} />}
                    <Button size="sm" disabled={Boolean(blocked)} title={blocked || undefined}
                      aria-label={`Remove ${person.name} as ${roleName(role)}`} onClick={() => setRemoving({ person, role })}>Remove</Button>
                  </PersonRow>
                )))}
              </CardBody>
            )}
          </Card>
          {members.some((m) => !m.shows) && <p className="i-small">A badge does not show while its account is suspended or closed.</p>}
          <h3 className="i-caption">Admins, automatic from their role</h3>
          <Card>
            {admins.length === 0
              ? <Empty icon={BadgeCheck} title="No active admins" />
              : <CardBody className="i-rows">{admins.map((p) => <PersonRow key={p.id} person={p}><Tag tone="neutral">Automatic</Tag></PersonRow>)}</CardBody>}
          </Card>
        </div>
      )}

      {adding && <AddDeveloper onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.person.name} as ${roleName(removing?.role || DEV)}?`}
        message="The badge for this role stops showing beside the name. The account and its rights stay as they are, and you can add the person again."
        confirmLabel="Remove"
        variant="destructive"
        isPending={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </section>
  );
}
