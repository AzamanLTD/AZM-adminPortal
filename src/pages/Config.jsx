/**
 * System config: the app's minimum version, automatic payouts, the cedi rate,
 * the money switches (shared bills, cedi store purchases and the cedi escrow
 * fee), the Susu fee (read here, changed in the Fee lab) and the admin's own
 * two-step sign-in. Every figure is what the server sent; a setting that did
 * not load is said to have failed and is never shown as a default.
 *
 * Each section saves on its own, so none of its buttons is the page's one
 * main action: they are all plain.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Smartphone, Zap, RefreshCw, Shield, Wallet, BellRing, Percent, Play, CheckCircle2, AlertTriangle, ImageOff, Landmark } from '@/components/icons';
import { toast } from 'sonner';
import api from '@/lib/api';
import { financialApi } from '@/lib/financialApi';
import { useAuth } from '@/lib/AuthContext';
import { usdcOn } from '@/lib/cryptoScope';
import { safeUrl } from '@/lib/safeUrl';
import {
  readVersionGate, readPayoutSettings, readBatchResult, readRateSettings, readTwoFactorStatus, readTwoFactorSetup, readBackupCodes,
  holdsRight, money,
} from '@/lib/readers/system';
import {
  Button, Input, Field, Card, CardBody, Tag, Skel, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { PageHead, StatCard, Failed, refusedBy } from '@/components/kit';
import { whyNot } from '@/lib/rights';
import { useGate, sendOnce } from '@/lib/inFlight';
import { SectionHead, fmtDateTime, failMessage, useRefusals, Refused, words } from '@/components/system/parts';
import MoneySwitches from '@/components/system/MoneySwitches';
import BackupCodes, { BACKUP_CODES_KEY, CodesOnce } from '@/components/system/BackupCodes';

const SEMVER = /^\d+\.\d+\.\d+$/;

/** A query whose answer is read; an unreadable answer is a failure. */
function readQuery(key, fetcher, reader, what) {
  return {
    queryKey: key,
    queryFn: async () => {
      const r = reader(await fetcher());
      if (!r) throw new Error(`The server sent ${what} this page could not read.`);
      return r;
    },
    retry: (count, e) => !(e && /** @type {any} */ (e).statusCode === 403) && count < 1,
  };
}

/** The failed state of a section: a refusal says it is one. @param {{ error: unknown, what: string, onRetry: () => void }} p */
function SectionFailed({ error, what, onRetry }) {
  const status = /** @type {any} */ (error)?.statusCode;
  if (status === 403) return <Refused message={failMessage(error, 'Permission required.')} />;
  return <Failed inline title={`${what} could not be loaded: ${failMessage(error, 'no reason given')}`} onRetry={onRetry} />;
}

// ── App version gate ────────────────────────────────────────────────────────
function VersionGate() {
  const qc = useQueryClient();
  const q = useQuery(readQuery(['config', 'version-gate'], api.versionGate.get, readVersionGate, 'a version gate'));
  const [form, setForm] = useState({ minAppVersion: '', forceUpdateUrl: '', updateMessage: '' });
  const { refused, note } = useRefusals();
  useEffect(() => {
    if (q.data) setForm({ minAppVersion: q.data.minAppVersion || '', forceUpdateUrl: q.data.forceUpdateUrl || '', updateMessage: q.data.updateMessage || '' });
  }, [q.data]);

  // PUT /api/admin/version-gate takes { minAppVersion, forceUpdateUrl, updateMessage };
  // only what changed is sent (the server ignores empty values).
  const changes = q.data ? Object.fromEntries(Object.entries(form)
    .map(([k, v]) => [k, v.trim()])
    .filter(([k, v]) => v && v !== (q.data[k] || ''))) : {};
  const badVersion = form.minAppVersion.trim() !== '' && !SEMVER.test(form.minAppVersion.trim());
  const save = useMutation({
    mutationFn: () => api.versionGate.update(changes),
    onSuccess: (res) => {
      const r = readVersionGate(res);
      if (r) qc.setQueryData(['config', 'version-gate'], r); else qc.invalidateQueries({ queryKey: ['config', 'version-gate'] });
      toast.success('The version gate is saved. Older apps are asked to update from now on.');
    },
    onError: (e) => { note('save', e); toast.error(e.message || 'The version gate was not saved.'); },
  });

  return (
    <section className="i-section">
      <SectionHead title="App version gate" lede="Apps older than the minimum version are asked to update before they continue." />
      <Card>
        <CardBody className="i-stack">
          {q.isLoading ? <Skel h={110} /> : q.isError ? <SectionFailed error={q.error} what="The version gate" onRetry={() => q.refetch()} /> : q.data?.missing ? (
            <Failed inline title="The platform settings row does not exist yet, so there is no version gate to change." />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Minimum version" hint="As 1.2.3" error={badVersion ? 'Write it as three numbers, like 1.2.3.' : undefined}>
                  {({ id, invalid }) => <Input id={id} invalid={invalid} value={form.minAppVersion} onChange={(e) => setForm((f) => ({ ...f, minAppVersion: e.target.value }))} />}
                </Field>
                <Field label="Where to update">
                  {({ id }) => <Input id={id} value={form.forceUpdateUrl} placeholder="https://play.google.com/…" onChange={(e) => setForm((f) => ({ ...f, forceUpdateUrl: e.target.value }))} />}
                </Field>
              </div>
              <Field label="What the app says">
                {({ id }) => <Input id={id} value={form.updateMessage} onChange={(e) => setForm((f) => ({ ...f, updateMessage: e.target.value }))} />}
              </Field>
              {refused.save ? <Refused message={refused.save} /> : (
                <div>
                  <Button icon={Smartphone} loading={save.isPending} disabled={badVersion || Object.keys(changes).length === 0} onClick={() => save.mutate()}>
                    Save the version gate
                  </Button>
                </div>
              )}
            </>
          )}
        </CardBody>
      </Card>
    </section>
  );
}

// ── Automatic payouts ───────────────────────────────────────────────────────
function Payouts() {
  const qc = useQueryClient();
  const { user } = useAuth();
  // GET goes straight through api.js and the reader: the financialApi schema
  // for this answer is strict and refuses the pool's currency fields.
  const q = useQuery(readQuery(['config', 'payout-settings'], api.payouts.getSettings, readPayoutSettings, 'payout settings'));
  const [form, setForm] = useState({ enabled: false, threshold: '', max: '', hours: '' });
  const [confirming, setConfirming] = useState(false);
  const [lastRun, setLastRun] = useState(/** @type {ReturnType<typeof readBatchResult>} */ (null));
  const { refused, note } = useRefusals();
  // Payout settings and a batch move money: they stay off until the admin's
  // rights are known to include withdrawals.approve (lib/rights).
  const mayApprove = holdsRight(user, 'withdrawals.approve');
  const writeRefusal = refused.write || (mayApprove === true ? null : whyNot(user, 'withdrawals.approve'));
  const batchGate = useGate();

  const s = q.data?.settings;
  useEffect(() => {
    if (s) setForm({
      enabled: s.autoPayoutEnabled,
      threshold: s.autoPayoutThresholdUsdc == null ? '' : String(s.autoPayoutThresholdUsdc),
      max: s.autoPayoutMaxAmountUsdc == null ? '' : String(s.autoPayoutMaxAmountUsdc),
      hours: s.autoPayoutIntervalMs == null ? '' : String(s.autoPayoutIntervalMs / 3_600_000),
    });
  }, [s]);

  const threshold = Number(form.threshold);
  const max = Number(form.max);
  const intervalMs = Math.round(Number(form.hours) * 3_600_000);
  const valid = form.threshold !== '' && form.max !== '' && form.hours !== ''
    && Number.isFinite(threshold) && threshold >= 0 && Number.isFinite(max) && max >= 0 && Number.isFinite(intervalMs) && intervalMs >= 10_000;
  const changed = !!s && (form.enabled !== s.autoPayoutEnabled || threshold !== s.autoPayoutThresholdUsdc || max !== s.autoPayoutMaxAmountUsdc || intervalMs !== s.autoPayoutIntervalMs);

  const save = useMutation({
    mutationFn: () => financialApi.payouts.updateSettings({
      autoPayoutEnabled: form.enabled, autoPayoutThresholdUsdc: threshold, autoPayoutMaxAmountUsdc: max, autoPayoutIntervalMs: intervalMs,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['config', 'payout-settings'] }); toast.success('Payout settings saved.'); },
    onError: (e) => { note('write', e); toast.error(e.message || 'The payout settings were not saved.'); },
  });
  // POST /api/admin/payouts/batch-process: dispatches real payouts.
  const batch = useMutation({
    mutationFn: async () => {
      const r = readBatchResult(await financialApi.payouts.batchProcess());
      if (!r) throw new Error('The server answered in a shape this page could not read; check the withdrawal queue.');
      return r;
    },
    onSuccess: (r) => {
      setLastRun(r);
      setConfirming(false);
      qc.invalidateQueries({ queryKey: ['config', 'payout-settings'] });
      if (r.ran) toast.success(r.message || 'The batch ran.');
      else toast.error(r.parked ? `The batch was parked and paid nothing (${r.parkedReason || 'no reason given'}).` : (r.message || 'The batch did not run.'));
    },
    onError: (e) => { note('write', e); setConfirming(false); toast.error(e.message || 'The batch did not run.'); },
  });

  const pool = q.data?.pool;
  // The two limits are kept in USDC: while it is off they are not shown, and a
  // save sends them back exactly as the server gave them.
  const usdc = usdcOn();
  const limitsStored = !!s && s.autoPayoutThresholdUsdc != null && s.autoPayoutMaxAmountUsdc != null;
  return (
    <section className="i-section">
      <SectionHead title="Automatic payouts" lede="The worker pays pending fiat withdrawals on its own when the pool holds enough, up to a ceiling per withdrawal." />
      <div className="i-stat-row">
        <StatCard label="Payout pool" icon={Wallet}
          value={pool ? (pool.balance == null ? 'Not known' : money(pool.balance, pool.currency)) : null}
          hint={pool?.balance == null && pool ? 'The liquidity authority could not say' : usdc || pool?.currency === 'GHS' ? `In ${pool?.currency || 'its own currency'}` : undefined}
          loading={q.isLoading} failed={q.isError} refused={refusedBy(q.error, 'withdrawals.review')} />
        <StatCard label="Pool alert below" icon={BellRing}
          value={pool ? money(pool.alertThreshold, pool.alertThresholdCurrency) : null}
          loading={q.isLoading} failed={q.isError} refused={refusedBy(q.error, 'withdrawals.review')} />
        <StatCard label="Automatic payouts" icon={Zap}
          value={s ? (s.autoPayoutEnabled ? 'On' : 'Off') : null} tone={s?.autoPayoutEnabled ? 'go' : 'neutral'}
          hint={s?.autoPayoutIntervalMs ? `Checks every ${(s.autoPayoutIntervalMs / 60_000).toLocaleString(undefined, { maximumFractionDigits: 1 })} min` : undefined}
          loading={q.isLoading} failed={q.isError} refused={refusedBy(q.error, 'withdrawals.review')} />
      </div>
      <Card>
        <CardBody className="i-stack">
          {q.isLoading ? <Skel h={110} /> : q.isError ? <SectionFailed error={q.error} what="The payout settings" onRetry={() => q.refetch()} /> : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {usdc && (
                  <Field label="Pay only when the pool holds at least (USDC)">
                    {({ id }) => <Input id={id} type="number" min="0" step="0.01" value={form.threshold} onChange={(e) => setForm((f) => ({ ...f, threshold: e.target.value }))} />}
                  </Field>
                )}
                {usdc && (
                  <Field label="Largest withdrawal paid automatically (USDC)">
                    {({ id }) => <Input id={id} type="number" min="0" step="0.01" value={form.max} onChange={(e) => setForm((f) => ({ ...f, max: e.target.value }))} />}
                  </Field>
                )}
                <Field label="Check every (hours)" hint="At least 10 seconds" error={form.hours !== '' && !(intervalMs >= 10_000) ? 'Too short: the server needs at least 10 seconds.' : undefined}>
                  {({ id, invalid }) => <Input id={id} invalid={invalid} type="number" min="0.003" step="0.1" value={form.hours} onChange={(e) => setForm((f) => ({ ...f, hours: e.target.value }))} />}
                </Field>
                <Field label="Automatic payouts">
                  {({ id }) => (
                    <select id={id} className="f-input" value={form.enabled ? 'on' : 'off'} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.value === 'on' }))}>
                      <option value="on">On</option>
                      <option value="off">Off</option>
                    </select>
                  )}
                </Field>
              </div>
              {!usdc && (
                <p className="i-small m-0" data-testid="payout-limits-note">
                  {limitsStored
                    ? 'The worker also keeps a floor for the pool and a ceiling per withdrawal. The server does not hold them in cedis yet, so they are not shown here; saving leaves them as they are.'
                    : 'The server has no floor or ceiling stored for automatic payouts, so these settings cannot be saved from here yet.'}
                </p>
              )}
              {writeRefusal ? <Refused message={writeRefusal} /> : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button loading={save.isPending} disabled={!valid || !changed} onClick={() => save.mutate()}>Save payout settings</Button>
                  <Button icon={Play} onClick={() => setConfirming(true)} disabled={batch.isPending || !s?.autoPayoutEnabled}>Run a batch now</Button>
                  {s && !s.autoPayoutEnabled && <span className="i-small">The server runs a batch only while automatic payouts are on.</span>}
                </div>
              )}
              {lastRun && (
                <div className={`i-banner ${lastRun.ran ? 'i-banner--go' : 'i-banner--hold'}`} role="status">
                  {lastRun.ran ? <CheckCircle2 size={16} strokeWidth={1.75} /> : <AlertTriangle size={16} strokeWidth={1.75} />}
                  <div className="i-banner__body">
                    {lastRun.ran
                      ? batchSummary(lastRun)
                      : lastRun.parked ? `Parked: nothing was paid (${lastRun.parkedReason || 'no reason given'}).` : (lastRun.message || 'The batch did not run.')}
                  </div>
                </div>
              )}
            </>
          )}
        </CardBody>
      </Card>

      <Dialog open={confirming} onOpenChange={(o) => { if (!o && !batch.isPending) setConfirming(false); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Run a payout batch now?</DialogTitle>
            <DialogDescription>
              The worker pays every pending fiat withdrawal it may pay under the saved settings, now. Money leaves the pool and cannot be called back from here.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={batch.isPending} onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" loading={batch.isPending} disabled={!!writeRefusal} onClick={() => sendOnce(batchGate, batch)}>Run the batch</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

// ── The cedi rate ───────────────────────────────────────────────────────────
function Rates() {
  const qc = useQueryClient();
  const { user } = useAuth();
  // The fallback rate is a money setting (platform.settings): off until the
  // admin's rights are known to include it (lib/rights).
  const rateRefusal = holdsRight(user, 'platform.settings') === true ? null : whyNot(user, 'platform.settings');
  const q = useQuery(readQuery(['config', 'rate-settings'], api.settings.get, readRateSettings, 'rate settings'));
  const [fallback, setFallback] = useState('');
  const { refused, note } = useRefusals();
  useEffect(() => { if (q.data?.liveUsdToGhs != null) setFallback(String(q.data.liveUsdToGhs)); }, [q.data]);
  const value = Number(fallback);
  const valid = fallback !== '' && Number.isFinite(value) && value > 0 && value <= 1_000_000;

  // PUT /api/admin/settings { liveUsdToGhs } only: the server refuses
  // liveRateSource and liveRetailRate (provider-owned) and labels the source
  // AZM_ADMIN_OVERRIDE itself.
  const save = useMutation({
    mutationFn: () => financialApi.settings.update({ liveUsdToGhs: value }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['config', 'rate-settings'] }); toast.success('The fallback rate is saved.'); },
    onError: (e) => { note('save', e); toast.error(e.message || 'The fallback rate was not saved.'); },
  });
  const r = q.data;

  return (
    <section className="i-section">
      <SectionHead title="The cedi rate" lede="New quotes use the provider's rate only. The admin rate below is the old compatibility figure: kept as a fallback where no provider rate exists, never used for a quote." />
      <div className="i-stat-row">
        <StatCard label="Provider rate (GH₵ per USDC)" icon={Landmark}
          value={r ? (r.liveRetailRate == null ? 'None' : r.liveRetailRate.toFixed(4)) : null}
          hint={r ? `${words(r.liveRateSource)} · last provider reading ${fmtDateTime(r.lastExternalSync)}` : undefined}
          loading={q.isLoading} failed={q.isError} refused={refusedBy(q.error, 'platform.settings')} />
        <StatCard label="Admin fallback (GH₵ per USD)" icon={RefreshCw}
          value={r ? (r.liveUsdToGhs == null ? 'None' : r.liveUsdToGhs.toFixed(4)) : null}
          hint={r ? `Last set by an admin ${fmtDateTime(r.lastAdminSetAt)}` : undefined}
          loading={q.isLoading} failed={q.isError} refused={refusedBy(q.error, 'platform.settings')} />
      </div>
      <Card>
        <CardBody className="i-stack">
          {q.isLoading ? <Skel h={70} /> : q.isError ? <SectionFailed error={q.error} what="The rate settings" onRetry={() => q.refetch()} /> : (
            <>
              <Field label="Admin fallback rate (GH₵ per USD)" hint="Saving it marks the rate source as an admin override." error={fallback && !valid ? 'A positive number, at most 1,000,000.' : undefined} className="sm:max-w-[50%]">
                {({ id, invalid }) => <Input id={id} invalid={invalid} type="number" step="0.0001" min="0.000001" value={fallback} onChange={(e) => setFallback(e.target.value)} />}
              </Field>
              {refused.save || rateRefusal ? <Refused message={refused.save || /** @type {string} */ (rateRefusal)} /> : (
                <div>
                  <Button loading={save.isPending} disabled={!valid || value === r?.liveUsdToGhs} onClick={() => save.mutate()}>Save the fallback rate</Button>
                </div>
              )}
            </>
          )}
        </CardBody>
      </Card>
    </section>
  );
}

// ── The Susu fee (read here; published from the Fee lab) ───────────────────
function SusuFee() {
  const q = useQuery(readQuery(['config', 'rate-settings'], api.settings.get, readRateSettings, 'rate settings'));
  const pct = q.data?.susuProfitPct;
  return (
    <section className="i-section">
      <SectionHead title="Susu platform fee" lede={<>Taken from each Susu cycle's pool before the payout. It is changed in the <Link to="/fee-lab" className="i-link">Fee lab</Link>, with a second factor and an audit entry.</>} />
      {/* One tile, as wide as the tiles of the sections above it. */}
      <div className="i-stat-row" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))' }}>
        <StatCard label="Fee on each cycle" icon={Percent}
          value={pct == null ? (q.data ? 'Not set' : null) : `${(pct * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`}
          loading={q.isLoading} failed={q.isError} refused={refusedBy(q.error, 'platform.settings')} />
      </div>
    </section>
  );
}

// ── Two-step sign-in ────────────────────────────────────────────────────────
function TwoFactor() {
  const qc = useQueryClient();
  const q = useQuery(readQuery(['config', '2fa-status'], api.twoFactor.status, readTwoFactorStatus, 'a two-step status'));
  const [setup, setSetup] = useState(/** @type {{ secret: string, qrCode: string } | null} */ (null));
  const [code, setCode] = useState('');
  const [offCode, setOffCode] = useState('');
  // The backup codes just made, on screen until the admin has kept them.
  const [codes, setCodes] = useState(/** @type {string[] | null} */ (null));
  const done = () => {
    qc.invalidateQueries({ queryKey: ['config', '2fa-status'] });
    qc.invalidateQueries({ queryKey: BACKUP_CODES_KEY });
  };

  const start = useMutation({
    mutationFn: async () => {
      const r = readTwoFactorSetup(await api.twoFactor.setup());
      if (!r) throw new Error('The server sent a setup this page could not read.');
      return r;
    },
    onSuccess: (r) => setSetup(r),
    onError: (e) => toast.error(e.message || 'Two-step sign-in could not be set up.'),
  });
  const verify = useMutation({
    mutationFn: (/** @type {string} */ token) => api.twoFactor.verify(token),
    onSuccess: (r) => { setSetup(null); setCode(''); setCodes(readBackupCodes(r)); done(); toast.success('Two-step sign-in is on.'); },
    onError: (e) => toast.error(e.message || 'That code was not accepted.'),
  });
  const disable = useMutation({
    mutationFn: (/** @type {string} */ token) => api.twoFactor.disable(token),
    onSuccess: () => { setOffCode(''); setCodes(null); done(); toast.success('Two-step sign-in is off.'); },
    onError: (e) => toast.error(e.message || 'That code was not accepted.'),
  });

  return (
    <section className="i-section">
      <SectionHead title="Your two-step sign-in" lede="A six-digit code from an authenticator app, which the server can ask for before a sensitive change such as a Fee lab publish."
        actions={q.data && <Tag tone={q.data.enabled ? 'ok' : 'warn'}>{q.data.enabled ? 'On' : 'Off'}</Tag>} />
      <Card>
        <CardBody className="i-stack">
          {codes ? <CodesOnce codes={codes} onKept={() => setCodes(null)} /> : q.isLoading ? <Skel h={60} /> : q.isError ? <SectionFailed error={q.error} what="Your two-step status" onRetry={() => q.refetch()} /> : q.data?.enabled ? (<>
            <BackupCodes onMade={setCodes} />
            <div className="flex flex-wrap items-end gap-2">
              <Field label="A current code, to turn it off" className="min-w-[220px] flex-1 sm:max-w-[320px]">
                {({ id }) => <Input id={id} inputMode="numeric" maxLength={6} value={offCode} placeholder="123456" onChange={(e) => setOffCode(e.target.value.replace(/\D/g, ''))} />}
              </Field>
              <Button variant="danger" loading={disable.isPending} disabled={offCode.length !== 6} onClick={() => disable.mutate(offCode)}>Turn it off</Button>
            </div>
          </>) : setup ? (
            <>
              <p className="i-text" style={{ margin: 0 }}>Scan this with your authenticator app, then type the six-digit code it shows.</p>
              {safeUrl(setup.qrCode, { image: true })
                ? <img src={/** @type {string} */ (safeUrl(setup.qrCode, { image: true }))} alt="Two-step sign-in code to scan" className="mx-auto h-48 w-48" style={{ borderRadius: 'var(--r2)', border: '1px solid var(--line)' }} />
                : (
                  <div role="status" className="i-banner i-banner--stop">
                    <ImageOff size={16} strokeWidth={1.75} />
                    <div className="i-banner__body">The code picture the server sent is not an image this page will show. Type the key below instead.</div>
                  </div>
                )}
              <p className="i-small" style={{ margin: 0, textAlign: 'center' }}>Or type this key: <span className="i-code select-all" style={{ color: 'var(--text-2)' }}>{setup.secret}</span></p>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Code from the app" className="min-w-[220px] flex-1 sm:max-w-[320px]">
                  {({ id }) => <Input id={id} inputMode="numeric" maxLength={6} value={code} placeholder="123456" onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}
                </Field>
                <Button loading={verify.isPending} disabled={code.length !== 6} onClick={() => verify.mutate(code)}>Turn it on</Button>
                <Button variant="ghost" onClick={() => setSetup(null)}>Cancel</Button>
              </div>
            </>
          ) : (
            <div>
              <Button icon={Shield} loading={start.isPending} onClick={() => start.mutate()}>Set up two-step sign-in</Button>
            </div>
          )}
        </CardBody>
      </Card>
    </section>
  );
}

/** What a batch run did, in words. A count the server did not send is a dash, never 0. */
export function batchSummary(run) {
  return `${run.processed ?? '—'} paid, ${run.flagged ?? '—'} flagged for review, ${run.unknownOutcome ?? '—'} waiting on the provider.`;
}

export default function Config() {
  return (
    <div>
      <PageHead
        title="System config"
        lede={`The app's minimum version, automatic payouts, ${usdcOn() ? 'the cedi rate, ' : ''}the money switches, the Susu fee, and your own two-step sign-in.`}
      />
      <VersionGate />
      <Payouts />
      {usdcOn() && <Rates />}
      <MoneySwitches />
      <SusuFee />
      <TwoFactor />
    </div>
  );
}
