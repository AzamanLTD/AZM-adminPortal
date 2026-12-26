// Azaman's own testing businesses: one for each vertical, for trying the app.
//
//   GET   /api/admin/testing-businesses           business.manage   the five verticals and the business each has
//   POST  /api/admin/testing-businesses           business.manage   { vertical, businessName } → what was made and what was not
//   PUT   /api/admin/businesses/:bizId/testing    business.manage   { testing }
//   PATCH /api/admin/businesses/:bizId/name       business.manage   { businessName }   a testing business only
//
// A testing business shows in the app with a "Testing" tag, after the real
// ones. No money can move in it and it is in no platform total. Nothing here
// is called made or changed before the server says so.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { businesses as bizApi } from '@/lib/api';
import { FlaskConical, Plus } from '@/components/icons';
import { Button, Card, CardBody, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Skel, Tag } from '@/components/forge';
import { Failed, refusedBy } from '@/components/kit';
import { useGate } from '@/lib/inFlight';
import { placeOfVertical } from '@/lib/places';
import { failureText, isMissingRoute, readTestingCreated, readTestingVerticals, refusalOf } from '@/lib/readers/compliance';
import { DecisionDialog } from './DecisionDialog';

/** @typedef {ReturnType<typeof import('./useRights').useRights>} Rights */
/** @typedef {NonNullable<ReturnType<typeof readTestingVerticals>>[number]} Vertical */

/** The five verticals by the name the app uses. @type {Record<string, string>} */
const VERTICAL_LABEL = { EAT: 'Eat', SHOP: 'Shop', STAY: 'Stay', RIDE: 'Ride', FUEL: 'Fuel' };
export const verticalLabel = (/** @type {string} */ v) => VERTICAL_LABEL[v] ?? v;

/** Pieces of starter content, in words. @type {Record<string, string>} */
const PIECE = { branch: 'a branch', tables: 'tables', products: 'products', rooms: 'rooms', trips: 'trips for the next 14 days', storefront: 'a published storefront' };
const pieces = (/** @type {string[]} */ list) => list.map((p) => PIECE[p] ?? p).join(', ');

export const TestingTag = () => <Tag tone="info">Testing</Tag>;

/**
 * The words for hiding a business and showing it again. The act is the same
 * (suspend, reversible); a testing one is taken down, not punished.
 * @param {{ isTesting?: boolean | null, businessName?: string } | null | undefined} b
 */
export const standingWords = (b) => (b?.isTesting ? {
  suspend: 'Take down', suspended: 'Taken down', suspendTitle: `Take down ${b.businessName}`, suspendDone: 'Testing business taken down',
  suspendBody: 'It disappears from the app until it is brought back. Nothing in it is deleted.',
  back: 'Bring back', backTitle: `Bring back ${b.businessName}`, backDone: 'Testing business brought back', reason: /** @type {const} */ ('optional'),
} : {
  suspend: 'Suspend', suspended: 'Suspended', suspendTitle: `Suspend ${b?.businessName}`, suspendDone: 'Business suspended',
  suspendBody: 'The business is hidden and takes no new orders or bookings until it is reinstated. The owner is told.',
  back: 'Reinstate', backTitle: `Reinstate ${b?.businessName}`, backDone: 'Business reinstated', reason: /** @type {const} */ ('required'),
});

const NAME_RULE = 'The name must be 2 to 100 characters.';
const nameProblem = (/** @type {string} */ name) => (name.trim().length < 2 || name.trim().length > 100 ? NAME_RULE : null);

/** Every read that shows a business or a count of them. @param {import('@tanstack/react-query').QueryClient} qc */
const refreshBusinesses = (qc) => ['business', 'businesses', 'biz-count', 'testing'].forEach((k) => qc.invalidateQueries({ queryKey: ['compliance', k] }));

/**
 * What happened to one vertical in this run of the dialog.
 * @typedef {{ state: 'waiting' | 'making' | 'made' | 'failed', made?: string[], missing?: string[], message?: string }} Step
 */

/**
 * Create them one after another, telling `put` where each one stands. One
 * that fails does not stop the others, and none is "made" until the server
 * says so.
 * @param {{ wanted: { vertical: string, businessName: string }[], create: (body: any) => Promise<any>,
 *   put: (vertical: string, step: Step) => void, refused?: (error: any) => void }} run
 */
export async function createEach({ wanted, create, put, refused }) {
  wanted.forEach((w) => put(w.vertical, { state: 'waiting' }));
  for (const w of wanted) {
    put(w.vertical, { state: 'making' });
    try {
      const made = readTestingCreated(await create(w));
      if (!made) throw new Error('The server answered without confirming it. Refresh the list before trying again.');
      put(w.vertical, { state: 'made', made: made.made, missing: made.missing });
    } catch (/** @type {any} */ e) {
      refused?.(e);
      put(w.vertical, { state: 'failed', message: e.message });
    }
  }
}

/** @param {{ step: Step | undefined }} props */
export function StepLine({ step }) {
  if (!step) return null;
  if (step.state === 'waiting') return <span className="i-small">Waiting</span>;
  if (step.state === 'making') return <span className="i-small" role="status">Creating…</span>;
  if (step.state === 'failed') return <span className="f-field__err" role="alert">Not created. {step.message}</span>;
  return (
    <span className="i-small" role="status">
      Created{step.made?.length ? ` with ${pieces(step.made)}` : ''}.
      {step.missing?.length ? <strong className="block text-[var(--text)]">Could not add {pieces(step.missing)}. Add them in the business portal.</strong> : null}
    </span>
  );
}

/**
 * Pick the verticals, change the names if wanted, and create them one after
 * another. The dialog stays open and says what each one got.
 * @param {{ open: boolean, onClose: () => void, verticals: Vertical[], rights: Rights }} props
 */
export function CreateTestingDialog({ open, onClose, verticals, rights }) {
  const qc = useQueryClient();
  const gate = useGate();
  const [off, setOff] = useState(/** @type {Record<string, boolean>} */ ({}));
  const [names, setNames] = useState(/** @type {Record<string, string>} */ ({}));
  const [steps, setSteps] = useState(/** @type {Record<string, Step>} */ ({}));
  const [running, setRunning] = useState(false);

  // One that was taken down can be brought back, so another is not made unasked.
  const isOff = (/** @type {Vertical} */ v) => off[v.vertical] ?? Boolean(v.takenDown);
  const nameOf = (/** @type {Vertical} */ v) => names[v.vertical] ?? v.suggestedName;
  // One made in this run leaves the server's "missing" list; its line stays.
  const shown = verticals.filter((v) => !v.business || steps[v.vertical]);
  const isFree = (/** @type {Vertical} */ v) => v.available && !v.business && steps[v.vertical]?.state !== 'made';
  const chosen = shown.filter((v) => isFree(v) && !isOff(v));
  const bad = chosen.some((v) => nameProblem(nameOf(v)));
  const done = Object.values(steps).some((s) => s.state === 'made');

  const close = () => { if (running) return; setSteps({}); setNames({}); setOff({}); onClose(); };
  const put = (/** @type {string} */ vertical, /** @type {Step} */ step) => setSteps((s) => ({ ...s, [vertical]: step }));

  const create = () => gate.run(async () => {
    setRunning(true);
    await createEach({
      wanted: chosen.map((v) => ({ vertical: v.vertical, businessName: nameOf(v).trim() })),
      create: bizApi.createTesting, put, refused: (e) => rights.heard('business.manage', e),
    });
    refreshBusinesses(qc);
    setRunning(false);
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create testing businesses</DialogTitle>
          <DialogDescription>
            Each one gets a branch, a storefront and something to order or book, all named as a test. Customers see a Testing tag, and no money can move in it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {shown.map((v) => {
            const free = isFree(v);
            const label = verticalLabel(v.vertical);
            return (
              <div key={v.vertical} className="grid gap-1.5" data-testid={`create-${v.vertical}`}>
                <label className="flex min-h-[44px] items-center gap-2.5 text-[14px] font-medium">
                  <input type="checkbox" checked={free ? !isOff(v) : steps[v.vertical]?.state === 'made'} disabled={running || !free}
                    onChange={(e) => setOff((o) => ({ ...o, [v.vertical]: !e.target.checked }))} />
                  {label}
                </label>
                {!v.available ? <span className="i-small">The server cannot store this kind of business yet.</span> : (
                  <Field error={free && !isOff(v) ? nameProblem(nameOf(v)) ?? undefined : undefined}>
                    {({ id, invalid }) => (
                      <Input id={id} aria-label={`Name of the ${label} business`} invalid={invalid} value={nameOf(v)} disabled={running || !free || isOff(v)}
                        onChange={(e) => setNames((n) => ({ ...n, [v.vertical]: e.target.value }))} />
                    )}
                  </Field>
                )}
                <StepLine step={steps[v.vertical]} />
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={running}>{done ? 'Close' : 'Cancel'}</Button>
          {(chosen.length > 0 || running) && (
            <Button variant="primary" icon={Plus} loading={running} disabled={bad} onClick={create}>
              {chosen.length === 1 ? `Create ${nameOf(chosen[0]).trim() || 'it'}` : `Create ${chosen.length} businesses`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One vertical: filled in its own colour once it has a business, an empty
 * outline until then.
 * @param {{ v: Vertical, onBringBack: (b: any) => void, onCreate?: () => void }} props
 */
export function VerticalTile({ v, onBringBack, onCreate }) {
  const label = verticalLabel(v.vertical);
  const place = placeOfVertical(v.vertical);
  const Picture = place?.icon || FlaskConical;
  const b = v.business;
  const link = (/** @type {{ bizId: string }} */ x, /** @type {string} */ words) => <Link className="tb-tile__name" to={`/businesses/${encodeURIComponent(x.bizId)}`}>{words}</Link>;
  return (
    <div className="tb-tile" data-tone={b ? place?.tone : undefined} data-testid={`testing-${v.vertical}`}>
      <div className="tb-tile__top">
        <span className="tb-tile__picture" data-tone={b ? undefined : place?.tone}><Picture size={18} strokeWidth={1.75} aria-hidden /></span>
        <span>{label}</span>
      </div>
      {b ? <>{link(b, b.businessName)}<span className="tb-tile__says">{b.bizId}</span></>
        : v.takenDown ? <>{link(v.takenDown, v.takenDown.businessName)}<span className="tb-tile__says">Taken down</span><button type="button" className="tb-tile__act" onClick={() => onBringBack({ ...v.takenDown, isTesting: true })}>Bring back</button></>
          : <><span className="tb-tile__says">{v.available ? 'Not created yet' : 'The server cannot store this kind yet'}</span>
            {v.available && onCreate ? <button type="button" className="tb-tile__act" aria-label={`Create the ${label} testing business`} onClick={onCreate}><Plus size={15} strokeWidth={2.2} aria-hidden />Create</button> : null}</>}
    </div>
  );
}

/** The section on the Businesses page. @param {{ rights: Rights, onBringBack: (b: any) => void }} props */
export function TestingBusinesses({ rights, onBringBack }) {
  const [creating, setCreating] = useState(false);
  const may = rights.can('business.manage');
  const q = useQuery({ queryKey: ['compliance', 'testing'], queryFn: () => bizApi.testing(), enabled: may, retry: false });
  const verticals = readTestingVerticals(q.data);
  const missing = verticals?.filter((v) => v.available && !v.business) ?? [];

  return (
    <section className="i-section" style={{ marginTop: 26 }} data-testid="testing-businesses" data-part-note={verticals ? (missing.length ? `${missing.length} to create` : 'All made') : undefined}>
      <div className="i-section__head">
        <div>
          <h2 className="i-h2">Testing businesses</h2>
          <p className="i-section__lede">For trying the app. Customers see a Testing tag, no money can move in them, and they are in no total.</p>
        </div>
        {may && missing.length > 1 && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>Create all {missing.length}</Button>}
      </div>
      {may && verticals ? (
        <div className="tb-tiles">{verticals.map((v) => <VerticalTile key={v.vertical} v={v} onBringBack={onBringBack} onCreate={() => setCreating(true)} />)}</div>
      ) : <Card>
        {!may ? <CardBody><p className="i-small">{rights.why('business.manage')}</p></CardBody>
          : q.isLoading ? <CardBody><Skel h={180} /></CardBody>
            : q.isError && !q.data ? (
              <CardBody>
                {isMissingRoute(q.error)
                  ? <p className="i-small">The server does not have testing businesses yet. They appear here after its next update.</p>
                  : <Failed inline title={refusalOf(q.error) ? refusedBy(q.error, 'business.manage') : failureText(q.error)} onRetry={refusalOf(q.error) ? undefined : () => q.refetch()} />}
              </CardBody>
            ) : !verticals ? <CardBody><Failed inline title="The testing businesses came back in a shape this page does not read." onRetry={() => q.refetch()} /></CardBody>
              : null}
      </Card>}
      {verticals && <CreateTestingDialog open={creating} onClose={() => setCreating(false)} verticals={verticals} rights={rights} />}
    </section>
  );
}

/**
 * The testing switch and the name, on a business's own page.
 * `testing` is null when the server did not say (an older one).
 * @param {{ bizId: string, name: string, testing: boolean | null, verified: boolean, rights: Rights }} props
 */
export function TestingCard({ bizId, name, testing, verified, rights }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(/** @type {null | 'on' | 'off' | 'name'} */ (null));
  const [draft, setDraft] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const settle = (/** @type {string} */ words) => { setAsking(null); toast.success(words); refreshBusinesses(qc); };
  const failed = (/** @type {any} */ e) => { rights.heard('business.manage', e); setError(e.message); };
  const unsaid = 'The server answered without confirming this. Refresh to see how it stands.';

  const mark = useMutation({
    mutationFn: async (/** @type {boolean} */ on) => {
      const res = await bizApi.setTesting(bizId, on);
      if (res?.business?.isTesting !== on) throw new Error(unsaid);
    },
    onSuccess: (_d, on) => settle(on ? 'Marked as a testing business.' : 'No longer a testing business.'),
    onError: failed,
  });
  const rename = useMutation({
    mutationFn: async (/** @type {string} */ to) => {
      const res = await bizApi.renameTesting(bizId, to);
      if (res?.business?.businessName !== to) throw new Error(unsaid);
    },
    onSuccess: () => settle('Name changed.'),
    onError: failed,
  });

  if (testing === null) return null;
  const may = rights.can('business.manage');
  const ask = (/** @type {'on' | 'off' | 'name'} */ what) => { setError(null); setDraft(name); setAsking(what); };
  const text = testing
    ? 'Customers see a Testing tag. No money can move in it, it is in no total, and you can work in it in the business portal as its owner.'
    : verified ? 'A verified business is a real one, so it cannot be marked.' : 'Mark it only when it is Azaman’s own, for trying the app.';

  return (
    <section className="i-section" data-testid="testing">
      <Card><CardBody>
        <div className="i-row">
          <span className="ov-well"><FlaskConical size={16} strokeWidth={1.75} aria-hidden /></span>
          <div className="i-row__main">
            <div className="i-row__title">Testing business</div>
            <div className="i-row__meta">{text}{may ? '' : ` ${rights.why('business.manage')}`}</div>
          </div>
          <div className="i-row__end">
            <Tag tone={testing ? 'info' : 'neutral'}>{testing ? 'Testing' : 'Not testing'}</Tag>
            {may && testing && <Button size="sm" onClick={() => ask('name')}>Change name</Button>}
            {may && (testing
              ? <Button size="sm" onClick={() => ask('off')}>Remove mark</Button>
              : <Button size="sm" disabled={verified} onClick={() => ask('on')}>Mark as testing</Button>)}
          </div>
        </div>
      </CardBody></Card>

      <DecisionDialog open={asking === 'name'} onClose={() => setAsking(null)} title="Change the name"
        body="The app shows the new name straight away." confirmLabel="Save name" pending={rename.isPending} error={error}
        disabled={Boolean(nameProblem(draft)) || draft.trim() === name}
        onConfirm={() => rename.mutateAsync(draft.trim()).catch(() => undefined)}>
        <Field label="Business name" error={draft && nameProblem(draft) ? NAME_RULE : undefined}>
          {({ id, invalid }) => <Input id={id} invalid={invalid} value={draft} onChange={(e) => setDraft(e.target.value)} />}
        </Field>
      </DecisionDialog>

      <DecisionDialog open={asking === 'on' || asking === 'off'} onClose={() => setAsking(null)}
        title={asking === 'off' ? `Remove the testing mark from ${name}?` : `Mark ${name} as testing?`}
        body={asking === 'off'
          ? 'It becomes an ordinary business that is not verified. Orders and bookings already made in it start to count in the totals.'
          : 'Customers see a Testing tag, no money can move in it, and it leaves the totals and the featured banner.'}
        confirmLabel={asking === 'off' ? 'Remove mark' : 'Mark as testing'} pending={mark.isPending} error={error}
        onConfirm={() => mark.mutateAsync(asking === 'on').catch(() => undefined)}>
        <p className="i-small" style={{ margin: 0 }}>The audit log records who changed it.</p>
      </DecisionDialog>
    </section>
  );
}
