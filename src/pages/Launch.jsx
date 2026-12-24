/**
 * Launch and features (/launch): the launch edition, which features the app
 * shows as "coming soon", and how many people asked to be told about each.
 *
 *   GET /api/early-access/admin/launch-edition   platform.settings
 *   PUT /api/early-access/admin/launch-edition   { launchEdition?, lockedFeatures? }   audited
 *   GET /api/early-access/admin/summary          the waiting list, counts only
 *
 * The page shows what the server sent. A change is confirmed first, and is
 * shown only once the server's answer carries it.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { launch } from '@/lib/api';
import { Button, Card, CardBody, Tag } from '@/components/forge';
import { PageHead } from '@/components/kit';
import { AlertTriangle, RefreshCw } from '@/components/icons';
import { Notice, ReadFailed } from '@/components/ops/OpsBits';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import { SectionHead } from '@/components/system/parts';
import { readAs, useRead } from '@/lib/readers/ops.hooks';
import { count } from '@/lib/readers/ops';
import { FEATURES, readLaunch, readWaiting } from '@/lib/readers/controls';
import { sayCode } from '@/lib/codeWords';

const KEY = ['ops', 'launch-edition'];
const nameOf = (f) => FEATURES[f]?.label || sayCode(f);

/**
 * What one press would send, and what it means for people using the app.
 * @param {NonNullable<ReturnType<typeof readLaunch>>} setting
 * @param {{ kind: 'edition' } | { kind: 'feature', key: string }} change
 */
export function changeFor(setting, change) {
  if (change.kind === 'edition') {
    return setting.on
      ? { body: { launchEdition: false }, danger: true, title: 'Open every feature?', words: `Everyone will be able to use ${setting.locked.map(nameOf).join(', ') || 'every feature'} from the next time the app opens. Do this only when each one is ready and allowed.`, action: 'Open every feature' }
      : { body: { launchEdition: true }, danger: false, title: 'Go back to the launch edition?', words: `${setting.locked.map(nameOf).join(', ') || 'No feature'} will show as “coming soon” from the next time the app opens.`, action: 'Turn the launch edition on' };
  }
  const locked = setting.locked.includes(change.key);
  const next = locked ? setting.locked.filter((f) => f !== change.key) : [...setting.locked, change.key];
  const name = nameOf(change.key);
  return locked
    ? { body: { lockedFeatures: next }, danger: true, title: `Open ${name.toLowerCase()}?`, words: setting.on ? `Everyone will be able to use ${name.toLowerCase()} from the next time the app opens.` : `The launch edition is off, so ${name.toLowerCase()} is already open. This keeps it open if the edition is turned on again.`, action: `Open ${name.toLowerCase()}` }
    : { body: { lockedFeatures: next }, danger: false, title: `Close ${name.toLowerCase()}?`, words: `${name} will show as “coming soon” from the next time the app opens${setting.on ? '' : ', once the launch edition is on'}. Nothing people already have in it is removed.`, action: `Close ${name.toLowerCase()}` };
}

/** Whether the answer holds what was asked for. */
export function confirmed(saved, body) {
  if (!saved) return false;
  if ('launchEdition' in body && saved.on !== body.launchEdition) return false;
  return !('lockedFeatures' in body) || (saved.locked.length === body.lockedFeatures.length && body.lockedFeatures.every((f) => saved.locked.includes(f)));
}

export default function Launch() {
  const qc = useQueryClient();
  const rights = useRights();
  const [change, setChange] = useState(/** @type {null | Parameters<typeof changeFor>[1]} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const q = useRead(useQuery({ queryKey: KEY, queryFn: () => readAs(launch.get, readLaunch, 'the launch setting') }));
  const waiting = useRead(useQuery({ queryKey: ['ops', 'early-access'], queryFn: () => readAs(launch.waiting, readWaiting, 'the waiting list') }));
  const save = useMutation({
    mutationFn: async (/** @type {any} */ body) => {
      const saved = readLaunch(await launch.update(body));
      if (!confirmed(saved, body)) throw new Error('The server answered without confirming this change. Refresh to see what is in force.');
      return saved;
    },
    onSuccess: (saved) => { qc.setQueryData(KEY, saved); setChange(null); toast.success('Saved. The app reads it the next time it opens.'); },
    onError: (/** @type {any} */ e) => { rights.heard('platform.settings', e); setError(e.message); qc.invalidateQueries({ queryKey: KEY }); },
  });

  const s = q.value;
  const may = rights.can('platform.settings');
  const open = (/** @type {Parameters<typeof changeFor>[1]} */ c) => { setError(null); setChange(c); };
  const plan = s && change ? changeFor(s, change) : null;

  return (
    <div className="space-y-6" data-testid="launch">
      <PageHead title="Launch and features" lede="What the app offers now, and what it shows as coming soon."
        actions={<Button icon={RefreshCw} onClick={() => { q.refetch(); waiting.refetch(); }}>Refresh</Button>} />
      {q.loading ? <div className="i-skel" style={{ height: 280, borderRadius: 'var(--r5)' }} />
        : q.failed || !s ? <Card><ReadFailed error={q.error} what="the launch setting" onRetry={() => q.refetch()} testId="launch-failed" /></Card>
          : (
            <>
              {!s.configured && <Notice tone="hold" icon={AlertTriangle}>Nothing has been saved yet, so the app uses the built-in setting shown here.</Notice>}
              {!may && <p className="i-small">Changing: {rights.why('platform.settings')}</p>}
              <Card><CardBody style={{ padding: '4px 20px' }}>
                <div className="i-row sys-wrap">
                  <div className="i-row__main">
                    <div className="i-row__title">Launch edition</div>
                    <div className="i-row__meta">{s.on ? 'On. The features marked “coming soon” below are closed to everyone.' : 'Off. Every feature is open to everyone.'}</div>
                  </div>
                  <div className="i-row__end">
                    <Tag tone={s.on ? 'ok' : 'warn'}>{s.on ? 'On' : 'Off'}</Tag>
                    {may && <Button size="sm" onClick={() => open({ kind: 'edition' })}>{s.on ? 'Turn off' : 'Turn on'}</Button>}
                  </div>
                </div>
              </CardBody></Card>

              <section className="i-section">
                <SectionHead title="Features" lede="“Asked for” is how many people left their number or email to be told when it opens." />
                <Card><CardBody style={{ padding: '4px 20px' }}>
                  <div className="i-rows">
                    {s.features.map((f) => {
                      const locked = s.locked.includes(f);
                      const asked = waiting.value ? waiting.value[f] ?? null : null;
                      return (
                        <div className="i-row sys-wrap" key={f} data-testid={`feature-${f}`}>
                          <div className="i-row__main">
                            <div className="i-row__title">{nameOf(f)}</div>
                            <div className="i-row__meta">{FEATURES[f]?.what} Asked for: {asked === null ? '—' : count(asked)}</div>
                          </div>
                          <div className="i-row__end">
                            <Tag tone={s.on && locked ? 'neutral' : 'ok'}>{s.on && locked ? 'Coming soon' : 'Open'}</Tag>
                            {may && <Button size="sm" onClick={() => open({ kind: 'feature', key: f })}>{locked ? 'Open' : 'Close'}</Button>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {waiting.failed && <ReadFailed inline error={waiting.error} what="the waiting list" onRetry={() => waiting.refetch()} />}
                </CardBody></Card>
              </section>
            </>
          )}
      <DecisionDialog open={Boolean(plan)} onClose={() => setChange(null)} title={plan?.title || ''} body={plan?.words} confirmLabel={plan?.action || ''}
        tone={plan?.danger ? 'danger' : 'primary'} pending={save.isPending} error={error}
        onConfirm={() => (plan ? save.mutateAsync(plan.body).catch(() => undefined) : undefined)}>
        <p className="i-small" style={{ margin: 0 }}>The audit log records who changed it and what it was before.</p>
      </DecisionDialog>
    </div>
  );
}
