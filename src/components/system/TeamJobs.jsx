/**
 * Who runs Azaman from this portal, and what each person's job lets them do.
 * Drawn first on Staff and access. Only somebody whose job is Everything sees
 * the list and changes it. Routes and shapes: src/lib/azamanJobs.js.
 */
import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Plus, ShieldCheck, X } from '@/components/icons';
import {
  Button, Card, CardBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Tag,
} from '@/components/forge';
import { Empty, Failed } from '@/components/kit';
import { useAuth } from '@/lib/AuthContext';
import { TEAM_KEY, notOnThisServer } from '@/lib/azamanTeam';
import { JOBS_KEY, JOB_LIST_KEY, jobsApi, readAdmins, readJobs, refusedList } from '@/lib/azamanJobs';
import FindPerson, { PersonRow } from './FindPerson';
import SecondStep, { EMPTY_STEP, factorOf, stepAfter } from './SecondStep';
import { SectionHead, failMessage, fmtDate } from './parts';

/** @typedef {import('@/lib/azamanJobs').Admin} Admin */
/** @typedef {import('@/lib/azamanJobs').Job} Job */

const LEADER = 'SUPER_ADMIN';
const REASON_LEAST = 5;

/** What one job allows and does not, in the server's words. @param {{ job: Job }} props */
function JobWords({ job }) {
  return (
    <ul className="i-small" style={{ display: 'grid', gap: 6, margin: 0, padding: 0, listStyle: 'none' }}>
      {job.can.map((w) => <li key={w} className="flex gap-2"><Check size={15} aria-hidden style={{ flex: 'none', marginTop: 2, color: 'var(--go)' }} /><span>{w}</span></li>)}
      {job.cannot.map((w) => <li key={w} className="flex gap-2"><X size={15} aria-hidden style={{ flex: 'none', marginTop: 2, color: 'var(--text-3)' }} /><span><span className="sr-only">Not: </span>{w}</span></li>)}
    </ul>
  );
}

/** Choose one job; the chosen one opens to say what it allows. @param {{ jobs: Job[], role: string|null, now?: string|null, onPick: (role: string) => void }} props */
export function JobPicker({ jobs, role, now = null, onPick }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id} className="i-stack" style={{ gap: 'var(--s-2)' }}>
      <span id={id} className="i-caption">Their job</span>
      {jobs.map((job) => {
        const on = job.role === role;
        return (
          <div key={job.role} style={{
            borderRadius: 'var(--r3)', border: `1px solid ${on ? 'var(--accent-ink)' : 'var(--line-firm)'}`,
            background: on ? 'var(--accent-soft)' : 'var(--surface)',
          }}>
            <button type="button" role="radio" aria-checked={on} onClick={() => onPick(job.role)}
              className="flex w-full items-center justify-between gap-2"
              style={{ minHeight: 44, padding: '8px 14px', textAlign: 'left', color: 'var(--text)', font: '500 var(--t-md)/1.4 var(--font)', cursor: 'pointer' }}>
              <span>{job.job}</span>
              {job.role === now && <Tag tone="neutral" dot={false}>Now</Tag>}
            </button>
            {on && <div style={{ padding: '0 14px 14px' }}><JobWords job={job} /></div>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * One change to the team: somebody joins, gets another job, or leaves. All three
 * ask for a reason and the second step, and are kept in the audit log.
 * `twoStep` is whether the person asking has two-step sign-in: what the server will want.
 * @param {{ kind: 'add'|'change'|'remove', admin?: Admin, jobs: Job[], twoStep?: boolean|null, onClose: () => void }} props
 */
export function JobChange({ kind, admin, jobs, twoStep = null, onClose }) {
  const qc = useQueryClient();
  const [found, setFound] = useState(/** @type {import('./FindPerson').Found|null} */ (null));
  const [role, setRole] = useState(/** @type {string|null} */ (null));
  const [reason, setReason] = useState('');
  const [step, setStep] = useState(/** @type {import('./SecondStep').Step} */ ({ ...EMPTY_STEP, mode: twoStep === false ? 'password' : 'totp' }));
  const person = admin?.person ?? found?.person ?? null;
  const factor = factorOf(step);
  const job = jobs.find((j) => j.role === role);
  const why = reason.trim();

  const send = useMutation({
    mutationFn: async () => {
      if (!person || !factor) throw new Error('Choose the person first.');
      if (kind === 'remove') return jobsApi.remove(person.id, why, factor);
      if (!role) throw new Error('Choose a job first.');
      return kind === 'add' ? jobsApi.add(person.id, role, why, factor) : jobsApi.change(person.id, role, why, factor);
    },
    onSuccess: () => {
      toast.success(kind === 'remove' ? `${person?.name} is no longer an administrator.` : `${person?.name}: ${job?.job}.`);
      onClose();
    },
    onError: (e) => setStep((s) => stepAfter(s, e)),
    onSettled: () => { qc.invalidateQueries({ queryKey: JOBS_KEY }); qc.invalidateQueries({ queryKey: TEAM_KEY }); },
  });
  const ready = Boolean(person && factor && why.length >= REASON_LEAST && (kind === 'remove' || (role && role !== admin?.role)));
  const title = kind === 'add' ? 'Add an administrator' : kind === 'change' ? `Change what ${person?.name} does` : `Remove ${person?.name} from the team?`;

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o && !send.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {kind === 'add' ? 'The person must already have an Azaman account. They can open this portal as soon as you finish.'
              : kind === 'change' ? 'The new job counts at once.'
                : 'They cannot open this portal any more and are signed out everywhere. Their own Azaman account stays.'}
          </DialogDescription>
        </DialogHeader>
        <div className="i-stack">
          {kind === 'add' && <FindPerson found={found} onFound={(f) => { setFound(f); send.reset(); }} />}
          {person && kind !== 'remove' && <JobPicker jobs={jobs} role={role ?? admin?.role ?? null} now={admin?.role} onPick={(r) => { setRole(r); send.reset(); }} />}
          {person && role === LEADER && admin?.role !== LEADER && (
            <p className="i-small">This person will be able to do all you can, removing you included.</p>
          )}
          {person && (
            <>
              <Field label="Why" hint="Kept in the audit log" required>
                {({ id }) => <Input id={id} value={reason} maxLength={300} onChange={(/** @type {any} */ e) => setReason(e.target.value)} />}
              </Field>
              <SecondStep step={step} onChange={(s) => { setStep(s); send.reset(); }} />
            </>
          )}
          {send.isError && <Failed inline title={failMessage(send.error, 'Nothing was changed.')} />}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={send.isPending} onClick={onClose}>Cancel</Button>
          <Button variant={kind === 'remove' ? 'danger' : 'primary'} loading={send.isPending} disabled={!ready} onClick={() => send.mutate()}>
            {kind === 'add' ? 'Add to the team' : kind === 'change' ? 'Change the job' : 'Remove'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function TeamJobs() {
  const { user } = useAuth();
  const [asking, setAsking] = useState(/** @type {{ kind: 'add'|'change'|'remove', admin?: Admin }|null} */ (null));
  const jobs = useQuery({
    queryKey: JOB_LIST_KEY,
    // `false`: a server from before jobs existed, on which this section is not drawn.
    queryFn: async () => readJobs(await jobsApi.jobs()) ?? false,
    staleTime: 10 * 60_000,
  });
  const admins = useQuery({
    queryKey: JOBS_KEY,
    queryFn: async () => {
      const read = readAdmins(await jobsApi.list());
      if (!read) throw new Error('The server sent a list this page could not read.');
      return read;
    },
    retry: (n, e) => refusedList(e) === null && !notOnThisServer(e) && n < 2,
  });

  if (jobs.isPending || admins.isPending || jobs.data === false || notOnThisServer(jobs.error) || notOnThisServer(admins.error)) return null;

  const list = jobs.data || [];
  const nameOf = (/** @type {Admin} */ a) => (a.everything ? 'Everything' : list.find((j) => j.role === a.role)?.job ?? 'Not known');
  const refused = refusedList(admins.error);
  const me = Number(user?.id);

  return (
    <section className="i-section" aria-labelledby="team-jobs">
      <SectionHead id="team-jobs" title="Administrators"
        lede="Who can open this portal, and what each person's job lets them do."
        actions={admins.data && list.length > 0 && <Button icon={Plus} onClick={() => setAsking({ kind: 'add' })}>Add an administrator</Button>} />
      <Card>
        {refused ? (
          <Empty icon={ShieldCheck} title={refused.hasLeader === false ? 'Nobody leads the team yet' : 'Only the team leader sees this list'}
            body={refused.hasLeader === false
              ? 'Until one account is made the leader, every administrator can do everything and jobs cannot be given. The first leader is set once, on the server.'
              : 'Somebody whose job is Everything can add people here and change what they do.'} />
        ) : !admins.data ? (
          <Failed title="The administrators could not be loaded." body={failMessage(admins.error, '')} onRetry={() => admins.refetch()} />
        ) : (
          <CardBody className="i-rows">
            {admins.data.map((a) => (
              <PersonRow key={a.person.id} person={a.person}
                meta={a.everything ? 'No job chosen, so nothing is held back' : a.role ? `since ${fmtDate(a.givenAt)}${a.givenBy ? `, given by ${a.givenBy}` : ''}` : undefined}>
                {a.stopped && <Tag tone="warn">Suspended</Tag>}
                {a.twoStep === false && <Tag tone="warn">No two-step sign-in</Tag>}
                <Tag tone={a.everything ? 'warn' : 'neutral'} dot={false}>{nameOf(a)}</Tag>
                {a.person.id === me ? <span className="i-small">You</span> : (
                  <>
                    <Button size="sm" disabled={list.length === 0} aria-label={`Change what ${a.person.name} does`} onClick={() => setAsking({ kind: 'change', admin: a })}>Change</Button>
                    <Button size="sm" aria-label={`Remove ${a.person.name} from the team`} onClick={() => setAsking({ kind: 'remove', admin: a })}>Remove</Button>
                  </>
                )}
              </PersonRow>
            ))}
          </CardBody>
        )}
      </Card>
      {admins.data && jobs.isError && <Failed inline title="The jobs could not be loaded, so none can be given now." onRetry={() => jobs.refetch()} />}
      {asking && <JobChange {...asking} jobs={list} twoStep={admins.data?.find((a) => a.person.id === me)?.twoStep} onClose={() => setAsking(null)} />}
    </section>
  );
}
