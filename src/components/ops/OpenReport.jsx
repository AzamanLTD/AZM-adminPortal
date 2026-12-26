/**
 * One report, opened: what was reported with its pictures, what was reported
 * and done before, and what to do about it. Hiding, warning, banning and
 * putting back are one act on the server, with the audit row (backend
 * services/contentHideService.js). Nothing is deleted.
 *
 * The pictures can be hard to look at, so they load only when asked for.
 */
import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { contentReports } from '@/lib/api';
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Segmented, Textarea,
} from '@/components/forge';
import { Failed } from '@/components/kit';
import { EyeOff, Image as Picture } from '@/components/icons';
import { DocFrame, NewTabLink } from '@/components/compliance/DocPreview';
import { useGate } from '@/lib/inFlight';
import { readAs } from '@/lib/readers/ops.hooks';
import { BAN_LENGTHS, HIDES_WHAT, REPORT_ACTS, readHidden, readOpenReport, readPutBack } from '@/lib/readers/controls';
import { Ago, Fact, Notice, ReadFailed, RulingChoice, Who, sayEnum } from './OpsBits';

/** @typedef {NonNullable<ReturnType<typeof readOpenReport>>} Report */
const PUT_BACK = 'PUT_BACK';
const REASON_MOST = 500;

/** @param {number} n @param {string} one @param {string} many */
const times = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** The reported pictures and films, behind one press. @param {{ files: Report['files'] }} props */
export function ReportFiles({ files }) {
  const [shown, setShown] = useState(false);
  if (files.length === 0) return null;
  if (!shown) {
    return (
      <div className="i-well flex flex-wrap items-center justify-between gap-3" style={{ padding: 'var(--s-4)' }}>
        <span className="i-small">{times(files.length, 'picture or video was', 'pictures or videos were')} reported. It may be hard to look at.</span>
        <Button size="sm" icon={Picture} onClick={() => setShown(true)}>Show</Button>
      </div>
    );
  }
  return (
    <div className="i-stack">
      {files.map(({ href, film }, i) => (
        <div key={href} className="i-stack" style={{ gap: 'var(--s-2)' }}>
          {film
            ? <video src={href} controls preload="metadata" className="i-well max-h-[60vh] w-full" />
            : <DocFrame href={href} label={`Reported picture ${i + 1}`} />}
          <NewTabLink href={href} label={`reported file ${i + 1}`} />
        </div>
      ))}
    </div>
  );
}

/** What is known before deciding. @param {{ report: Report }} props */
export function Before({ report }) {
  const { sameThing, aboutPerson, actedOn, hides } = report.history;
  return (
    <div className="i-stack" style={{ gap: 'var(--s-2)' }}>
      <h3 className="i-caption">Before now</h3>
      <dl className="i-kv">
        <Fact label="This was reported">{times(sameThing, 'time', 'times')}</Fact>
        {report.about && <Fact label="This person was reported">{times(aboutPerson, 'time', 'times')}, {actedOn === 0 ? 'never acted on' : `${actedOn.toLocaleString()} acted on`}</Fact>}
      </dl>
      {hides.length > 0 && (
        <ul className="i-small" style={{ display: 'grid', gap: 6, margin: 0, padding: 0, listStyle: 'none' }}>
          {hides.map((h) => (
            <li key={h.id}>
              {sayEnum(h.type) || 'Something'} hidden <Ago iso={h.at} /> by <Who party={h.by} />{h.reason ? `: “${h.reason}”` : ''}
              {h.backAt && <>, put back <Ago iso={h.backAt} /></>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The choices for this report: hide it, or what is left when it is hidden. @param {Report} report */
export function choicesFor(report) {
  const acts = report.about ? REPORT_ACTS : REPORT_ACTS.filter((a) => a.action === 'HIDE');
  if (!report.hidden) return acts;
  return [
    { action: PUT_BACK, label: 'Put it back', what: 'It shows again as before, and the person is told. A ban stays until it is lifted on their page.' },
    ...acts.filter((a) => a.action === 'HIDE_AND_BAN').map((a) => ({ ...a, label: 'Ban the person too' })),
  ];
}

/**
 * @param {object} props
 * @param {string} props.reportId
 * @param {ReturnType<typeof import('@/components/compliance/useRights').useRights>} props.rights
 * @param {() => void} props.onClose
 */
export default function OpenReport({ reportId, rights, onClose }) {
  const qc = useQueryClient();
  const gate = useGate();
  const reasonId = useId();
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  const [ban, setBan] = useState('BAN_24H');
  const [reason, setReason] = useState('');
  const open = useQuery({
    queryKey: ['ops', 'content-reports', 'one', reportId],
    queryFn: () => readAs(() => contentReports.open(reportId), readOpenReport, 'this report'),
    // Every read is written to the audit log, so none is made by itself.
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, staleTime: Infinity, gcTime: 0,
  });
  const r = open.data;
  const words = reason.trim();

  const act = useMutation({
    mutationFn: async () => {
      if (choice === PUT_BACK) {
        if (!r?.hidden || !readPutBack(await contentReports.putBack(r.hidden.id, words))) throw new Error('The server answered without confirming this. Refresh to see how it stands.');
        return 'Put back.';
      }
      const done = readHidden(await contentReports.act(reportId, { action: choice, reason: words, ...(choice === 'HIDE_AND_BAN' ? { ban } : {}) }));
      if (!done) throw new Error('The server answered without confirming this. Refresh to see how it stands.');
      return done.banned ? 'Hidden, and the person is banned.' : 'Hidden.';
    },
    onSuccess: (said) => { toast.success(said); onClose(); },
    onError: (/** @type {any} */ e) => { rights.heard(r?.type === 'BUSINESS' ? 'business.manage' : 'users.ban', e); },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['ops', 'content-reports', 'list'] });
      qc.invalidateQueries({ queryKey: ['ops', 'system-attention'] });
    },
  });

  const need = r?.type === 'BUSINESS' && !rights.can('business.manage') ? 'business.manage' : 'users.ban';
  const may = rights.can(need);
  const hides = r && !r.hidden && r.type ? HIDES_WHAT[r.type] : null;
  const danger = choice === 'HIDE_AND_BAN';
  const pick = (/** @type {string} */ action) => { setChoice(action); act.reset(); };

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o && !act.isPending) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{r ? sayEnum(r.reason) || 'No reason given' : 'Report'}</DialogTitle>
          <DialogDescription>
            {r ? <>{sayEnum(r.type) || 'Something'} by <Who party={r.about} fallback="nobody on record" />, reported by <Who party={r.reporter} fallback="someone who has left" /> <Ago iso={r.createdAt} /></> : 'What was reported, and what to do about it.'}
          </DialogDescription>
        </DialogHeader>
        {open.isPending ? <div className="i-skel" style={{ height: 180, borderRadius: 'var(--r4)' }} />
          : !r ? <ReadFailed error={open.error} what="this report" onRetry={() => open.refetch()} />
            : (
              <div className="i-stack">
                {r.hidden && (
                  <Notice tone="hold" icon={EyeOff}>
                    Hidden <Ago iso={r.hidden.at} /> by <Who party={r.hidden.by} />{r.hidden.reason ? `: “${r.hidden.reason}”` : '.'}
                  </Notice>
                )}
                {r.details && <p className="i-text" style={{ margin: 0, overflowWrap: 'anywhere' }}>“{r.details}”</p>}
                <dl className="i-kv">{r.copy.filter((c) => !c.file).map((c) => <Fact key={c.label} label={c.label}>{c.text}</Fact>)}</dl>
                <ReportFiles files={r.files} />
                <Before report={r} />
                {!may ? <p className="i-small">Acting on it: {rights.why(need)}</p> : (
                  <div className="i-stack" role="radiogroup" aria-label="What to do" style={{ gap: 'var(--s-2)' }}>
                    <h3 className="i-caption">What to do</h3>
                    {hides && <p className="i-small" style={{ margin: 0 }}>{hides}</p>}
                    {choicesFor(r).map((c) => <RulingChoice key={c.action} on={choice === c.action} label={c.label} desc={c.what} onPick={() => pick(c.action)} />)}
                  </div>
                )}
                {may && danger && <Segmented options={BAN_LENGTHS} value={ban} onChange={setBan} ariaLabel="How long" />}
                {may && choice && (
                  <div className="f-field">
                    <label htmlFor={reasonId}>{choice === PUT_BACK ? 'Why it goes back' : 'Why, in words the person will read'}</label>
                    <Textarea id={reasonId} rows={3} value={reason} maxLength={REASON_MOST} onChange={(/** @type {any} */ e) => setReason(e.target.value)} />
                    <span className="f-field__hint">{choice === PUT_BACK ? 'Kept in the audit log.' : 'Never write who reported it.'}</span>
                  </div>
                )}
                {act.isError && <Failed inline title={act.error.message || 'Nothing was changed.'} />}
              </div>
            )}
        <DialogFooter>
          <Button variant="ghost" disabled={act.isPending} onClick={onClose}>Close</Button>
          {may && choice && (
            <Button variant={choice === PUT_BACK ? 'primary' : 'danger'} loading={act.isPending} disabled={!words}
              onClick={() => gate.run(() => act.mutateAsync().catch(() => undefined))}>
              {choice === PUT_BACK ? 'Put it back' : danger ? (r?.hidden ? 'Ban the person' : 'Hide and ban') : choice === 'HIDE_AND_WARN' ? 'Hide and warn' : 'Hide it'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
