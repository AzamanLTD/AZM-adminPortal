/**
 * Store rewards: the platform's limits, the global switch, the weekly draws
 * and cancelling a voucher.
 *
 * Reads and writes /api/store-rewards/admin/* (platform.settings, reserved to
 * super admins). Everything shown is the server's: a value it did not send is
 * a dash, and nothing is shown as saved, switched, drawn or cancelled until
 * the server's own answer says so. Cedi only; rewards are never shown in USDC.
 * There is no motion on this page, so nothing to switch between Full, Lite
 * and Still.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Ban, ChevronDown, ChevronUp, Gift, History, Power, RotateCcw, Save, ShieldCheck, Target } from '@/components/icons';
import { Button, Card, CardBody, Field, Input, Tag, Textarea } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import { MoneyConfirmDialog } from '@/components/MoneyConfirmDialog';
import { useAuth } from '@/lib/AuthContext';
import api from '@/lib/api';
import { mayOffer, whyNot } from '@/lib/rights';
import {
  LIMIT_GROUPS, STORE_REWARDS_RIGHT, buildPatch, checkRevoke, checkRunDraw, drawStatusWords, excludedWords, failureOf, formFrom,
  killSwitchPlan, readDraws, readLimits, readRevoked, readRunDraw, readSavedLimits, revokePlan, runDrawPlan, savePlan,
  showLimit, skipReasonWords, winnerName,
} from '@/lib/storeRewards';
import { momentText } from '@/lib/dates';

export const LIMITS_KEY = ['admin', 'store-rewards', 'limits'];
export const DRAWS_KEY = ['admin', 'store-rewards', 'draws'];

/** @param {string | null} at */
const when = (at) => {
  if (!at) return '—';
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '—' : momentText(d);
};

/** @param {{ failure: ReturnType<typeof failureOf> }} props */
function FailureBanner({ failure }) {
  return (
    <div className={`i-banner ${failure.kind === 'refused' || failure.kind === 'unavailable' ? 'i-banner--hold' : 'i-banner--stop'}`} role="alert">
      <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
      <div className="i-banner__body">
        <div className="i-banner__title">{failure.title}</div>
        {failure.body && <div>{failure.body}</div>}
      </div>
    </div>
  );
}

export default function StoreRewards() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const may = mayOffer(user, STORE_REWARDS_RIGHT);
  const why = whyNot(user, STORE_REWARDS_RIGHT);

  const limitsQ = useQuery({
    queryKey: LIMITS_KEY,
    queryFn: async () => {
      const read = readLimits(await api.storeRewardsAdmin.limits());
      if (!read) throw new Error('The limits answer was not in the shape this page reads.');
      return read;
    },
  });
  const drawsQ = useQuery({
    queryKey: DRAWS_KEY,
    queryFn: async () => {
      const read = readDraws(await api.storeRewardsAdmin.draws());
      if (!read) throw new Error('The draws answer was not in the shape this page reads.');
      return read;
    },
  });

  const limits = limitsQ.data || null;
  const limitsFailure = limitsQ.isError ? failureOf(limitsQ.error, 'read the limits') : null;
  const drawsFailure = drawsQ.isError ? failureOf(drawsQ.error, 'read the draws') : null;

  // ── The limits form: the server's values, edited, saved only on its answer ──
  // The form is the server's values until the admin types: `edits` holds only what was typed.
  const [edits, setEdits] = useState(/** @type {Record<string, string>} */ ({}));
  const [switchEdits, setSwitchEdits] = useState(/** @type {Record<string, boolean>} */ ({}));
  const [confirmSave, setConfirmSave] = useState(false);
  const [saveFailure, setSaveFailure] = useState(/** @type {ReturnType<typeof failureOf> | null} */ (null));
  const form = useMemo(() => (limits ? { ...formFrom(limits), ...edits } : null), [limits, edits]);
  const switches = useMemo(() => (limits ? { requireKybVerified: limits.values.requireKybVerified, ...switchEdits } : {}), [limits, switchEdits]);

  const built = useMemo(() => (form && limits ? buildPatch(form, switches, limits) : null), [form, switches, limits]);
  const dirty = Boolean(built && (built.changes.length > 0 || Object.keys(built.errors).length > 0));
  const serverKey = saveFailure?.key || null;

  const resetForm = () => { setEdits({}); setSwitchEdits({}); setSaveFailure(null); };

  const save = useMutation({
    mutationFn: async (/** @type {Record<string, number | string | boolean>} */ patch) => {
      const res = await api.storeRewardsAdmin.updateLimits(patch);
      return { res, patch };
    },
    onSuccess: ({ res, patch }) => {
      const saved = readSavedLimits(res, patch);
      if (saved) {
        qc.setQueryData(LIMITS_KEY, saved);
        setConfirmSave(false);
        setSaveFailure(null);
        setEdits({});
        setSwitchEdits({});
        toast.success('Limits saved. Every business is held to them now.');
      } else {
        setSaveFailure({ kind: 'unconfirmed', title: 'The server answered without confirming the save.', body: 'Reload to see the limits in force before trying again.', key: null });
        qc.invalidateQueries({ queryKey: LIMITS_KEY });
      }
    },
    onError: (e) => {
      const f = failureOf(e, 'save the limits');
      setSaveFailure(f);
      if (f.kind === 'unconfirmed') qc.invalidateQueries({ queryKey: LIMITS_KEY });
    },
  });

  // ── The global switch ──
  const [confirmSwitch, setConfirmSwitch] = useState(/** @type {boolean | null} */ (null));
  const [switchFailure, setSwitchFailure] = useState(/** @type {ReturnType<typeof failureOf> | null} */ (null));
  const flip = useMutation({
    mutationFn: async (/** @type {boolean} */ off) => ({ res: await api.storeRewardsAdmin.updateLimits({ killSwitch: off }), off }),
    onSuccess: ({ res, off }) => {
      const saved = readSavedLimits(res, { killSwitch: off });
      if (saved) {
        qc.setQueryData(LIMITS_KEY, saved);
        setConfirmSwitch(null);
        setSwitchFailure(null);
        toast.success(off ? 'Store rewards are off for everyone.' : 'Store rewards are back on.');
      } else {
        setSwitchFailure({ kind: 'unconfirmed', title: 'The server answered without confirming the switch.', body: 'Reload to see its state before trying again.', key: null });
        qc.invalidateQueries({ queryKey: LIMITS_KEY });
      }
    },
    onError: (e) => {
      const f = failureOf(e, 'flip the switch');
      setSwitchFailure(f);
      if (f.kind === 'unconfirmed') qc.invalidateQueries({ queryKey: LIMITS_KEY });
    },
  });

  // ── Running a draw ──
  const [drawForm, setDrawForm] = useState({ businessProfileId: '', weekKey: '' });
  const [drawTouched, setDrawTouched] = useState(false);
  const [confirmDraw, setConfirmDraw] = useState(false);
  const [drawFailure, setDrawFailure] = useState(/** @type {ReturnType<typeof failureOf> | null} */ (null));
  const [drawResult, setDrawResult] = useState(/** @type {{ id: string, alreadyRun: boolean, weekKey: string | null } | null} */ (null));
  const drawChecked = checkRunDraw(drawForm);
  const run = useMutation({
    mutationFn: (/** @type {{ businessProfileId: string, weekKey?: string }} */ body) => api.storeRewardsAdmin.runDraw(body),
    onSuccess: (res) => {
      const read = readRunDraw(res);
      if (read) {
        setConfirmDraw(false);
        setDrawFailure(null);
        setDrawResult({ id: read.draw.id, alreadyRun: read.alreadyRun, weekKey: read.draw.weekKey });
        setOpenDraw(read.draw.id);
        toast.success(read.alreadyRun ? 'That week was already drawn. Showing the draw on record.' : 'The draw has run.');
      } else {
        setDrawFailure({ kind: 'unconfirmed', title: 'The server answered without confirming the draw.', body: 'Check the list below before trying again: a week can only be drawn once.', key: null });
      }
      qc.invalidateQueries({ queryKey: DRAWS_KEY });
    },
    onError: (e) => {
      const f = failureOf(e, 'run the draw');
      setDrawFailure(f);
      if (f.kind === 'unconfirmed') qc.invalidateQueries({ queryKey: DRAWS_KEY });
    },
  });
  const [openDraw, setOpenDraw] = useState(/** @type {string | null} */ (null));

  // ── Cancelling a voucher ──
  const [revokeForm, setRevokeForm] = useState({ grantId: '', reason: '' });
  const [revokeTouched, setRevokeTouched] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revokeFailure, setRevokeFailure] = useState(/** @type {ReturnType<typeof failureOf> | null} */ (null));
  const [revokedId, setRevokedId] = useState(/** @type {string | null} */ (null));
  const revokeChecked = checkRevoke(revokeForm);
  const revoke = useMutation({
    mutationFn: async (/** @type {{ grantId: string, reason: string }} */ v) => ({ res: await api.storeRewardsAdmin.revokeGrant(v.grantId, v.reason), grantId: v.grantId }),
    onSuccess: ({ res, grantId }) => {
      if (readRevoked(res, grantId)) {
        setConfirmRevoke(false);
        setRevokeFailure(null);
        setRevokedId(grantId);
        setRevokeForm({ grantId: '', reason: '' });
        setRevokeTouched(false);
        toast.success('The voucher is cancelled.');
      } else {
        setRevokeFailure({ kind: 'unconfirmed', title: 'The server answered without confirming the cancellation.', body: 'The voucher may still be usable. Check it before trying again.', key: null });
      }
    },
    onError: (e) => setRevokeFailure(failureOf(e, 'cancel the voucher')),
  });

  const unavailable = limitsFailure?.kind === 'unavailable' || drawsFailure?.kind === 'unavailable';
  const loading = limitsQ.isLoading;
  const killed = limits?.killSwitch ?? null;
  const refusedTile = limitsFailure?.kind === 'refused' ? `Refused: needs ${STORE_REWARDS_RIGHT}.` : false;

  return (
    <div>
      <PageHead
        title="Store rewards"
        lede="The limits every business program is held to, the switch that stops them all, the weekly draw and cancelling a voucher. Cedis only."
        actions={form && limits ? (
          <>
            <Button icon={RotateCcw} disabled={!dirty || save.isPending} onClick={resetForm}>Reset</Button>
            <Button variant="primary" icon={Save} disabled={!may || !built?.ok || save.isPending} title={why || undefined} onClick={() => { setSaveFailure(null); setConfirmSave(true); }}>
              Review and save
            </Button>
          </>
        ) : null}
      />

      <section className="i-section">
        <div className="i-stat-row">
          <StatCard
            label="Store rewards" icon={Power} testId="rewards-switch-tile"
            value={killed === null ? null : killed ? 'Off for everyone' : 'On'}
            tone={killed === null ? 'neutral' : killed ? 'stop' : 'go'}
            hint="The global switch" loading={loading} failed={limitsQ.isError && !refusedTile} refused={refusedTile}
          />
          <StatCard
            label="Limits set by" icon={ShieldCheck} testId="rewards-source-tile"
            value={limits?.source === 'admin' ? 'An admin' : limits?.source === 'defaults' ? 'Platform defaults' : null}
            hint={limits?.source === 'defaults' ? 'No admin has changed them yet' : 'Whoever saved them last'}
            loading={loading} failed={limitsQ.isError && !refusedTile} refused={refusedTile}
          />
          <StatCard
            label="Last changed" icon={History} testId="rewards-changed-tile"
            value={limits?.updatedAt ? when(limits.updatedAt) : null}
            hint={limits?.updatedById != null ? `By admin #${limits.updatedById}` : 'Not recorded'}
            loading={loading} failed={limitsQ.isError && !refusedTile} refused={refusedTile}
          />
        </div>
      </section>

      {unavailable && (
        <section className="i-section">
          <Failed
            testId="rewards-unavailable"
            title="Store rewards are not available yet."
            body="The server has not been set up for them, so there is nothing to read or change here. Nothing is being hidden: this page will work once they are installed."
            onRetry={() => { limitsQ.refetch(); drawsQ.refetch(); }}
          />
        </section>
      )}

      {!may && why && !unavailable && (
        <section className="i-section">
          <div className="i-banner i-banner--hold" role="status">
            <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
            <div className="i-banner__body">{why}</div>
          </div>
        </section>
      )}

      {/* ── The global switch ───────────────────────────────────────────── */}
      {!unavailable && (
        <section className="i-section">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Global switch</h2>
              <p className="i-section__lede">Stops every business program at once. Use it if something is wrong.</p>
            </div>
          </div>
          <Card>
            <CardBody className="grid gap-3">
              {limitsFailure && limitsFailure.kind !== 'unavailable' ? (
                <Failed
                  inline
                  testId="rewards-limits-failed"
                  title={limitsFailure.title}
                  onRetry={limitsFailure.kind === 'refused' ? undefined : () => limitsQ.refetch()}
                />
              ) : loading ? <div className="i-skel" style={{ height: 56 }} /> : (
                <div className="i-row" style={{ borderTop: 0, padding: 0 }}>
                  <div className="i-row__main">
                    <span className="i-row__title" data-testid="rewards-switch-state">
                      {killed === null ? 'The server did not say whether store rewards are on.' : killed ? 'Store rewards are switched off for everyone.' : 'Store rewards are on.'}
                    </span>
                    <span className="i-row__meta">
                      {killed ? 'No program earns or issues vouchers while this is off. Vouchers customers already hold are kept.' : 'Each business program still has its own on/off setting and the limits below.'}
                    </span>
                  </div>
                  <div className="i-row__end">
                    {killed === false && (
                      <Button variant="danger" icon={Power} disabled={!may || flip.isPending} title={why || undefined} onClick={() => { setSwitchFailure(null); setConfirmSwitch(true); }}>
                        Switch off for everyone
                      </Button>
                    )}
                    {killed === true && (
                      <Button variant="primary" icon={Power} disabled={!may || flip.isPending} title={why || undefined} onClick={() => { setSwitchFailure(null); setConfirmSwitch(false); }}>
                        Switch back on
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </CardBody>
          </Card>
        </section>
      )}

      {/* ── The limits ──────────────────────────────────────────────────── */}
      {!unavailable && !limitsFailure && (
        <section className="i-section">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Platform limits</h2>
              <p className="i-section__lede">The server holds these. A value shown as a dash is one it did not send. Nothing here changes until you review and save, and the server checks every value.</p>
            </div>
          </div>
          {loading || !form || !limits ? <Card><CardBody><div className="i-skel" style={{ height: 160 }} /></CardBody></Card> : LIMIT_GROUPS.map((g) => (
            <Card key={g.id}>
              <CardBody className="grid gap-4">
                <div>
                  <h3 className="i-h3">{g.title}</h3>
                  <p className="i-muted" style={{ margin: 0 }}>{g.lede}</p>
                </div>
                <div className="i-grid-3">
                  {g.fields.map((f) => {
                    if (f.kind === 'bool') {
                      const value = switches[f.key] ?? null;
                      return (
                        <div key={f.key} className="f-field">
                          <span className="i-label">{f.label}</span>
                          <label className="flex items-center gap-2" style={{ minHeight: 40 }}>
                            <input
                              type="checkbox"
                              data-testid={`limit-${f.key}`}
                              checked={value === true}
                              disabled={!may || value === null}
                              onChange={(e) => { setSwitchEdits({ ...switchEdits, [f.key]: e.target.checked }); setSaveFailure(null); }}
                            />
                            <span>{value === null ? '—' : value ? 'Yes' : 'No'}</span>
                          </label>
                          <span className="f-field__hint">{f.hint} Server holds: {showLimit(f, limits.values[f.key])}.</span>
                        </div>
                      );
                    }
                    const err = built?.errors[f.key] || (serverKey === f.key ? saveFailure?.title : undefined);
                    return (
                      <Field key={f.key} label={f.label} error={err || undefined} hint={`${f.hint} Server holds: ${showLimit(f, limits.values[f.key])}.`}>
                        {({ id, invalid }) => (
                          <div className="flex items-center gap-2">
                            <Input
                              id={id}
                              data-testid={`limit-${f.key}`}
                              inputMode={f.kind === 'int' ? 'numeric' : 'decimal'}
                              value={form[f.key] ?? ''}
                              placeholder="—"
                              invalid={invalid}
                              disabled={!may}
                              onChange={(e) => { setEdits({ ...edits, [f.key]: e.target.value }); setSaveFailure(null); }}
                            />
                            <span className="i-small" style={{ whiteSpace: 'nowrap' }}>{f.kind === 'cedi' ? 'GH₵' : f.kind === 'percent' ? '%' : f.unit}</span>
                          </div>
                        )}
                      </Field>
                    );
                  })}
                </div>
              </CardBody>
            </Card>
          ))}
          {dirty && built?.ok && (
            <div className="i-banner i-banner--hold" role="status">
              <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
              <div className="i-banner__body">Not saved yet: the limits in force are the ones the server holds, shown under each field.</div>
            </div>
          )}
        </section>
      )}

      {/* ── Weekly draws ────────────────────────────────────────────────── */}
      {!unavailable && (
        <section className="i-section">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Weekly draws</h2>
              <p className="i-section__lede">One draw per business per finished week. The seed, every entry and the winners are kept so a draw can be checked later.</p>
            </div>
          </div>

          <Card>
            <CardBody className="grid gap-4">
              <div>
                <h3 className="i-h3">Run a draw</h3>
                <p className="i-muted" style={{ margin: 0 }}>Normally the draw runs on its own at the week boundary. Run one here only for a week that was missed.</p>
              </div>
              <div className="i-grid-2">
                <Field label="Business id" error={drawTouched ? drawChecked.errors.businessProfileId : undefined} hint="The business's profile id, as on its page under Businesses.">
                  {({ id, invalid }) => <Input id={id} data-testid="draw-business" value={drawForm.businessProfileId} invalid={invalid} disabled={!may} onChange={(e) => { setDrawForm({ ...drawForm, businessProfileId: e.target.value }); setDrawFailure(null); }} />}
                </Field>
                <Field label="Week (optional)" error={drawTouched ? drawChecked.errors.weekKey : undefined} hint="The Monday of the week, YYYY-MM-DD. Empty means the week that has just finished.">
                  {({ id, invalid }) => <Input id={id} data-testid="draw-week" placeholder="2026-12-07" value={drawForm.weekKey} invalid={invalid} disabled={!may} onChange={(e) => { setDrawForm({ ...drawForm, weekKey: e.target.value }); setDrawFailure(null); }} />}
                </Field>
              </div>
              {drawFailure && !confirmDraw && <FailureBanner failure={drawFailure} />}
              {drawResult && (
                <div className={`i-banner ${drawResult.alreadyRun ? 'i-banner--cool' : 'i-banner--go'}`} role="status" data-testid="draw-result">
                  <ShieldCheck size={16} strokeWidth={1.75} aria-hidden />
                  <div className="i-banner__body">
                    {drawResult.alreadyRun ? `The week ${drawResult.weekKey || ''} had already been drawn. Nothing was run; the draw on record is open below.` : `The draw for the week ${drawResult.weekKey || ''} has run. It is open below.`}
                  </div>
                </div>
              )}
              <div>
                <Button
                  variant="primary" icon={Target} disabled={!may || run.isPending} title={why || undefined}
                  onClick={() => { setDrawTouched(true); if (drawChecked.ok) { setDrawFailure(null); setConfirmDraw(true); } }}
                >
                  Run the draw
                </Button>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
              {drawsQ.isLoading ? <div className="i-skel" style={{ height: 56, margin: '12px 0' }} />
                : drawsFailure ? <div style={{ padding: '12px 0' }}><Failed inline testId="rewards-draws-failed" title={drawsFailure.title} onRetry={drawsFailure.kind === 'refused' ? undefined : () => drawsQ.refetch()} /></div>
                : (drawsQ.data || []).length === 0 ? <Empty icon={Gift} title="No draw has run yet." body="A draw shows here once the server has run one." />
                : (
                  <div className="i-rows" data-testid="draws-list">
                    {(drawsQ.data || []).map((d) => (
                      <DrawRow key={d.id} draw={d} open={openDraw === d.id} onToggle={() => setOpenDraw(openDraw === d.id ? null : d.id)} />
                    ))}
                  </div>
                )}
            </CardBody>
          </Card>
        </section>
      )}

      {/* ── Cancel a voucher ────────────────────────────────────────────── */}
      {!unavailable && (
        <section className="i-section">
          <div className="i-section__head">
            <div>
              <h2 className="i-h2">Cancel a voucher</h2>
              <p className="i-section__lede">By its id, with a reason. A voucher that has already been used cannot be cancelled.</p>
            </div>
          </div>
          <Card>
            <CardBody className="grid gap-4">
              <div className="i-grid-2">
                <Field label="Voucher id" error={revokeTouched ? revokeChecked.errors.grantId : undefined}>
                  {({ id, invalid }) => <Input id={id} data-testid="revoke-id" value={revokeForm.grantId} invalid={invalid} disabled={!may} onChange={(e) => { setRevokeForm({ ...revokeForm, grantId: e.target.value }); setRevokeFailure(null); setRevokedId(null); }} />}
                </Field>
                <Field label="Reason" error={revokeTouched ? revokeChecked.errors.reason : undefined} hint={`${revokeForm.reason.trim().length} of 300 characters. Kept on the voucher and in the audit log.`}>
                  {({ id, invalid }) => <Textarea id={id} data-testid="revoke-reason" rows={3} value={revokeForm.reason} aria-invalid={invalid || undefined} disabled={!may} onChange={(e) => { setRevokeForm({ ...revokeForm, reason: e.target.value }); setRevokeFailure(null); setRevokedId(null); }} />}
                </Field>
              </div>
              {revokeFailure && !confirmRevoke && <FailureBanner failure={revokeFailure} />}
              {revokedId && (
                <div className="i-banner i-banner--go" role="status" data-testid="revoke-result">
                  <ShieldCheck size={16} strokeWidth={1.75} aria-hidden />
                  <div className="i-banner__body">{`Voucher ${revokedId} is cancelled: the server confirmed it.`}</div>
                </div>
              )}
              <div>
                <Button
                  variant="danger" icon={Ban} disabled={!may || revoke.isPending} title={why || undefined}
                  onClick={() => { setRevokeTouched(true); if (revokeChecked.ok) { setRevokeFailure(null); setConfirmRevoke(true); } }}
                >
                  Cancel this voucher
                </Button>
              </div>
            </CardBody>
          </Card>
        </section>
      )}

      {/* ── Confirmations ───────────────────────────────────────────────── */}
      <MoneyConfirmDialog
        open={confirmSave}
        plan={savePlan(built?.changes || [])}
        confirmLabel="Save limits"
        pending={save.isPending}
        error={saveFailure && confirmSave ? `${saveFailure.title}${saveFailure.body ? ` ${saveFailure.body}` : ''}` : null}
        onConfirm={() => built?.ok && save.mutate(built.patch)}
        onClose={() => setConfirmSave(false)}
      />
      <MoneyConfirmDialog
        open={confirmSwitch !== null}
        plan={killSwitchPlan(confirmSwitch === true)}
        confirmLabel={confirmSwitch ? 'Switch off for everyone' : 'Switch back on'}
        tone={confirmSwitch ? 'danger' : 'primary'}
        pending={flip.isPending}
        error={switchFailure && confirmSwitch !== null ? `${switchFailure.title}${switchFailure.body ? ` ${switchFailure.body}` : ''}` : null}
        onConfirm={() => confirmSwitch !== null && flip.mutate(confirmSwitch)}
        onClose={() => setConfirmSwitch(null)}
      />
      <MoneyConfirmDialog
        open={confirmDraw && drawChecked.ok}
        plan={drawChecked.ok && drawChecked.body ? runDrawPlan(drawForm, drawChecked.body) : null}
        confirmLabel="Run the draw"
        pending={run.isPending}
        error={drawFailure && confirmDraw ? `${drawFailure.title}${drawFailure.body ? ` ${drawFailure.body}` : ''}` : null}
        onConfirm={() => drawChecked.body && run.mutate(drawChecked.body)}
        onClose={() => setConfirmDraw(false)}
      />
      <MoneyConfirmDialog
        open={confirmRevoke && revokeChecked.ok}
        plan={revokeChecked.ok ? revokePlan(revokeChecked.grantId, revokeChecked.reason) : null}
        confirmLabel="Cancel the voucher"
        tone="danger"
        pending={revoke.isPending}
        error={revokeFailure && confirmRevoke ? `${revokeFailure.title}${revokeFailure.body ? ` ${revokeFailure.body}` : ''}` : null}
        onConfirm={() => revoke.mutate({ grantId: revokeChecked.grantId, reason: revokeChecked.reason })}
        onClose={() => setConfirmRevoke(false)}
      />
    </div>
  );
}

/** One draw in the list, and its audit detail when opened. @param {{ draw: import('@/lib/storeRewards').Draw, open: boolean, onToggle: () => void }} props */
function DrawRow({ draw: d, open, onToggle }) {
  const tone = d.status === 'DONE' ? 'ok' : d.status === 'SKIPPED' ? 'warn' : 'neutral';
  const sum = d.verification;
  return (
    <div className="i-row" style={{ alignItems: 'flex-start', flexDirection: 'column' }} data-testid="draw-row">
      <div style={{ display: 'flex', width: '100%', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="i-row__main">
          <span className="i-row__title">
            Week of {d.weekKey ?? '—'} · business {d.businessProfileId ?? '—'}
          </span>
          <span className="i-row__meta i-num">
            {d.customers === null ? '—' : d.customers} customers · {d.entryTotal === null ? '—' : d.entryTotal} entries · {d.winners === null ? '—' : d.winners.length} winners
          </span>
        </div>
        <div className="i-row__end">
          <Tag tone={tone}>{drawStatusWords(d.status)}</Tag>
          <Button size="sm" icon={open ? ChevronUp : ChevronDown} aria-expanded={open} onClick={onToggle}>{open ? 'Hide audit' : 'Audit'}</Button>
        </div>
      </div>
      {open && (
        <div className="grid gap-4" style={{ width: '100%' }} data-testid="draw-audit">
          {d.skipReason && <div className="i-banner i-banner--hold"><AlertTriangle size={16} strokeWidth={1.75} aria-hidden /><div className="i-banner__body">{skipReasonWords(d.skipReason)}</div></div>}
          <dl className="i-kv">
            <dt>Seed</dt><dd className="i-num" data-testid="draw-seed">{d.seed ?? '—'}</dd>
            <dt>Seed commitment</dt><dd className="i-num">{d.seedCommitment ?? '—'}</dd>
            <dt>Algorithm</dt><dd>{d.algorithm ?? '—'}</dd>
            <dt>Seed check</dt><dd>{sum?.commitmentOk == null ? '—' : sum.commitmentOk ? 'The seed matches its commitment.' : 'The seed does NOT match its commitment.'}</dd>
            <dt>Winners check</dt><dd>{sum?.winnersOk == null ? '—' : sum.winnersOk ? 'Re-running the draw gives the same winners.' : 'Re-running the draw gives DIFFERENT winners.'}</dd>
            <dt>Budget</dt><dd className="i-num">{d.budgetCedi === null ? '—' : `GH₵ ${d.budgetCedi}`}</dd>
            <dt>Given out</dt><dd className="i-num">{d.spentCedi === null ? '—' : `GH₵ ${d.spentCedi}`}</dd>
            <dt>Week</dt><dd>{when(d.weekStart)} to {when(d.weekEnd)}</dd>
            <dt>Run by</dt><dd>{d.triggeredById === null ? 'The scheduler (or not recorded)' : `Admin #${d.triggeredById}`}</dd>
            <dt>Recorded</dt><dd>{when(d.createdAt)}</dd>
          </dl>
          <div>
            <h4 className="i-h3">Winners</h4>
            {d.winners === null ? <p className="i-muted">—</p> : d.winners.length === 0 ? <p className="i-muted">Nobody won this week.</p> : (
              <div className="i-rows">
                {d.winners.map((w) => (
                  <div key={`${w.userId}-${w.grantId}`} className="i-row" style={{ minHeight: 40 }}>
                    <span className="i-row__title">{winnerName(w)}</span>
                    <span className="i-row__meta i-num">Voucher {w.grantId ?? '—'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div>
            <h4 className="i-h3">Entries</h4>
            {d.entries === null ? <p className="i-muted">—</p> : d.entries.length === 0 ? <p className="i-muted">No one had an entry.</p> : (
              <div className="i-table-wrap">
                <table className="i-table">
                  <thead><tr><th>Customer</th><th data-numeric>Orders</th><th data-numeric>Entries</th><th>Left out</th></tr></thead>
                  <tbody>
                    {d.entries.map((e) => (
                      <tr key={String(e.userId)}>
                        <td>{e.userId === null ? '—' : `User #${e.userId}`}</td>
                        <td data-numeric className="i-num">{e.orders === null ? '—' : e.orders}</td>
                        <td data-numeric className="i-num">{e.entries === null ? '—' : e.entries}</td>
                        <td>{excludedWords(e.excluded) ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
