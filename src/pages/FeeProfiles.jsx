/**
 * Fee Profiles: P2P fee rules that replace the global trade fee and split for
 * the trades they match.
 *
 * /api/admin/fee-profiles (fees.manage): GET lists the active ones (and the
 * inactive with includeInactive=true), POST creates, PUT /:id changes, DELETE
 * /:id deactivates (the system default cannot be). GET /resolve answers which
 * profile a trade would get.
 *
 * How the server picks (services/feeProfileService): among the active
 * profiles inside their dates, the highest priority whose scope matches the
 * trade wins (ALL and HOLIDAY match every trade); with none, the global
 * settings apply.
 *
 * Creating, saving, activating and deactivating each go out once: a second
 * press while the first is on its way does nothing (lib/inFlight). Each has
 * its own guard, so one on its way never swallows a different one.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Calendar, Edit2, Layers, Plus, Power, Search, Target, Zap } from '@/components/icons';
import {
  Button, Card, CardBody, CardHead, CardTitle, ConfirmDestructive, Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle, Field, Input, Segmented, Tag,
} from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import api from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { usePaneActive } from '@/lib/paneActive';
import { sendOnce, useGate } from '@/lib/inFlight';
import {
  FEE_PROFILE_SCOPES, feeProfileBody, fractionPct, holdsRight, readFeeProfileDeactivated, readFeeProfileSaved,
  readFeeProfiles, readResolvedProfile, refusalOf,
} from '@/lib/readers/finance';

/** @typedef {import('@/lib/readers/finance').FeeProfile} FeeProfile */

const KEY = ['admin', 'fee-profiles', 'read'];

/** What each scope matches, and what its target is (services/feeProfileService). */
const SCOPE = /** @type {Record<string, { label: string, matches: string, target: string | null, placeholder?: string }>} */ ({
  ALL: { label: 'Everyone', matches: 'Every trade.', target: null },
  HOLIDAY: { label: 'Holiday', matches: 'Every trade between its dates.', target: null },
  CUSTOM: { label: 'Named users', matches: 'Trades where the buyer or the vendor is one of these user IDs.', target: 'User IDs, separated by commas', placeholder: '42, 67, 104' },
  VENDOR_TIER: { label: 'Vendor tier', matches: 'Trades with a vendor at this tier: GOLD (level 5 or 100 trades), SILVER (3 or 50), BRONZE (1 or 10), or a level number.', target: 'Tier', placeholder: 'GOLD' },
  USER_TIER: { label: 'Experienced buyers', matches: 'Trades where the buyer has completed at least this many trades.', target: 'Completed trades', placeholder: '25' },
  INFLUENCER_REFERRAL: { label: 'Referral code', matches: 'Trades where the buyer signed up with this referral code.', target: 'Referral code', placeholder: 'AMA2026' },
});
const EMPTY = { name: '', targetScope: 'ALL', targetValue: '', platformFeePct: '', adminSplitPct: '', exitFeePct: '', priority: '0', validFrom: '', validUntil: '' };
const SHOW = [{ value: 'active', label: 'Active' }, { value: 'all', label: 'With inactive' }];

/** @param {number | null} f */
const pctInput = (f) => (f == null ? '' : String(Number((f * 100).toFixed(2))));
/** @param {string | null} iso */
const day = (iso) => (iso ? iso.slice(0, 10) : '');

export default function FeeProfiles() {
  const { user } = useAuth();
  const inUse = usePaneActive();
  const qc = useQueryClient();
  const [show, setShow] = useState('active');
  const list = useQuery({
    queryKey: [...KEY, show],
    queryFn: async () => {
      const read = readFeeProfiles(await api.feeProfiles.list(show === 'all'));
      if (!read) throw new Error('The fee profiles answer was not in the shape this page reads.');
      return read;
    },
  });
  const [refused, setRefused] = useState(/** @type {string | null} */ (null));
  const canWrite = holdsRight(user, 'fees.manage') && !refused;

  const [editing, setEditing] = useState(/** @type {FeeProfile | null} */ (null));
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [formProblem, setFormProblem] = useState(/** @type {string | null} */ (null));
  const [deactivate, setDeactivate] = useState(/** @type {FeeProfile | null} */ (null));
  const saveGate = useGate();
  const activateGate = useGate();
  const deactivateGate = useGate();

  const checked = useMemo(() => feeProfileBody(form), [form]);
  /** @param {keyof typeof EMPTY} k @param {string} v */
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setFormProblem(null); };

  /** @param {any} e */
  const onRefusal = (e) => {
    const r = refusalOf(e);
    if (r.status === 403) setRefused(r.message);
    return r.status && r.status < 500 ? `The server refused: ${r.message}` : `Not confirmed: ${r.message} Reload the list before trying again.`;
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!checked.ok) throw new Error(/** @type {{ error: string }} */ (checked).error);
      const body = /** @type {{ body: Record<string, unknown> }} */ (checked).body;
      return editing ? api.feeProfiles.update(editing.id, body) : api.feeProfiles.create(body);
    },
    onSuccess: (res) => {
      const saved = readFeeProfileSaved(res);
      if (saved) {
        toast.success(editing ? `Saved "${saved.name}".` : `Created "${saved.name}".`);
        setFormOpen(false);
        setEditing(null);
      } else {
        setFormProblem('The server answered without confirming. Reload the list to see whether it was saved.');
      }
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => setFormProblem(onRefusal(e)),
  });

  const deactivateMut = useMutation({
    mutationFn: /** @param {string} id */ (id) => api.feeProfiles.delete(id),
    onSuccess: (res) => {
      const ok = readFeeProfileDeactivated(res);
      if (ok) toast.success(ok); else toast.warning('The server answered without confirming. Reload the list.');
      setDeactivate(null);
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => { toast.error(onRefusal(e)); setDeactivate(null); },
  });

  const reactivateMut = useMutation({
    mutationFn: /** @param {string} id */ (id) => api.feeProfiles.update(id, { isActive: true }),
    onSuccess: (res) => {
      const saved = readFeeProfileSaved(res);
      if (saved) toast.success(`"${saved.name}" is active again.`); else toast.warning('The server answered without confirming. Reload the list.');
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error(onRefusal(e)),
  });

  const openNew = () => { setForm(EMPTY); setEditing(null); setFormProblem(null); setFormOpen(true); };
  /** @param {FeeProfile} p */
  const openEdit = (p) => {
    setForm({
      name: p.name, targetScope: p.targetScope, targetValue: p.targetValue || '',
      platformFeePct: pctInput(p.platformFeePct), adminSplitPct: pctInput(p.adminSplitPct), exitFeePct: pctInput(p.exitFeePct),
      priority: String(p.priority), validFrom: day(p.validFrom), validUntil: day(p.validUntil),
    });
    setEditing(p);
    setFormProblem(null);
    setFormOpen(true);
  };

  const profiles = list.data || [];
  const active = profiles.filter((p) => p.isActive);
  const loading = list.isLoading;
  const failed = list.isError;
  const err = refusalOf(list.error);
  const scope = SCOPE[form.targetScope] || SCOPE.ALL;
  const admin = Number(form.adminSplitPct);

  return (
    <div>
      <PageHead
        title="Fee profiles"
        lede="Fee rules for some trades: a trade a profile matches pays its fee and split instead of the global ones."
        actions={canWrite ? <Button variant="primary" icon={Plus} onClick={openNew}>Add a profile</Button> : null}
      />

      <section className="i-section">
        <div className="i-stat-row">
          <StatCard label="Active profiles" value={list.data ? active.length.toLocaleString() : null} icon={Layers} loading={loading} failed={failed} />
          <StatCard label="Highest priority" value={list.data ? (active[0] ? active[0].name : 'None') : null} hint={active[0] ? `Priority ${active[0].priority}` : undefined} icon={Zap} loading={loading} failed={failed} />
        </div>
        {refused && <Failed inline title={`The server refused a change: ${refused}`} />}
      </section>

      <section className="i-section">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Profiles</h2>
            <p className="i-section__lede">Highest priority first. Among the active profiles inside their dates, the first whose scope matches a trade is used; with none, the global settings apply.</p>
          </div>
          <Segmented ariaLabel="Show" options={SHOW} value={show} onChange={(/** @type {string} */ v) => setShow(v)} />
        </div>
        {loading ? (
          <Card><CardBody className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="i-skel" style={{ height: 76 }} />)}</CardBody></Card>
        ) : failed ? (
          <Card>
            <Failed
              title={err.status === 403 ? 'The server refused: fee profiles need the fees.manage permission.' : 'The fee profiles could not be loaded just now.'}
              body={err.message}
              onRetry={() => list.refetch()}
            />
          </Card>
        ) : profiles.length === 0 ? (
          <Card>
            <Empty icon={Layers} title="No fee profile is set up." body="Every trade pays the global trade fee and split from the Fee Lab and the Fee Engine."
                   action={canWrite ? <Button icon={Plus} onClick={openNew}>Add a profile</Button> : undefined} />
          </Card>
        ) : (
          <Card>
            <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
              <ul className="i-rows m-0 list-none p-0">
                {profiles.map((p) => {
                  const s = SCOPE[p.targetScope];
                  return (
                    <li key={p.id} className="i-row" style={{ alignItems: 'flex-start', padding: '16px 0' }}>
                      <div className="i-row__main" style={{ gap: 6 }}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="i-h3">{p.name}</span>
                          <Tag tone="neutral" dot={false}>{s ? s.label : p.targetScope}</Tag>
                          <Tag tone="neutral" dot={false}>{`Priority ${p.priority}`}</Tag>
                          {!p.isActive && <Tag tone="bad">Inactive</Tag>}
                        </div>
                        <div className="i-text flex flex-wrap gap-x-5 gap-y-1">
                          <span>Trade fee <span className="i-num i-strong">{fractionPct(p.platformFeePct)}</span></span>
                          <span>Azaman keeps <span className="i-num i-strong">{fractionPct(p.adminSplitPct)}</span></span>
                          <span>Vendor gets <span className="i-num i-strong">{fractionPct(p.vendorSplitPct)}</span></span>
                          <span>Exit fee <span className="i-num i-strong">{fractionPct(p.exitFeePct)}</span></span>
                        </div>
                        {p.targetValue && (
                          <span className="i-small flex items-center gap-1.5">
                            <Target size={14} strokeWidth={1.75} aria-hidden /> {s?.target || 'Target'}: <span className="i-code" style={{ color: 'var(--text-2)', fontSize: 13 }}>{p.targetValue}</span>
                          </span>
                        )}
                        {(p.validFrom || p.validUntil) && (
                          <span className="i-small flex items-center gap-1.5">
                            <Calendar size={14} strokeWidth={1.75} aria-hidden /> <span className="i-num">{p.validFrom ? new Date(p.validFrom).toLocaleDateString() : 'Now'} → {p.validUntil ? new Date(p.validUntil).toLocaleDateString() : 'no end'}</span>
                          </span>
                        )}
                      </div>
                      {canWrite && (
                        <div className="i-row__end">
                          <Button size="sm" variant="ghost" icon={Edit2} aria-label={`Edit ${p.name}`} onClick={() => openEdit(p)} />
                          {p.isActive ? (
                            p.id !== 'default-fee-profile' && <Button size="sm" variant="ghost" icon={Power} aria-label={`Deactivate ${p.name}`} onClick={() => setDeactivate(p)} />
                          ) : (
                            <Button size="sm" loading={reactivateMut.isPending} onClick={() => sendOnce(activateGate, reactivateMut, p.id)}>Activate</Button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </CardBody>
          </Card>
        )}
      </section>

      <ResolveTester />

      <Dialog open={formOpen} onOpenChange={(/** @type {boolean} */ o) => { if (!o && !saveMut.isPending) { setFormOpen(false); setEditing(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? `Edit "${editing.name}"` : 'New fee profile'}</DialogTitle>
            <DialogDescription>{scope.matches}</DialogDescription>
          </DialogHeader>
          <div className="i-stack" style={{ gap: 14 }}>
            <Field label="Name">{({ id }) => <Input id={id} value={form.name} placeholder="Christmas trade discount" onChange={(e) => set('name', e.target.value)} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Who it is for">
                {({ id }) => (
                  <select id={id} className="f-input" value={form.targetScope} onChange={(e) => set('targetScope', e.target.value)}>
                    {FEE_PROFILE_SCOPES.map((s) => <option key={s} value={s}>{SCOPE[s]?.label || s}</option>)}
                  </select>
                )}
              </Field>
              <Field label="Priority" hint="Higher is checked first.">{({ id }) => <Input id={id} inputMode="numeric" value={form.priority} onChange={(e) => set('priority', e.target.value)} />}</Field>
            </div>
            {scope.target && (
              <Field label={scope.target}>{({ id }) => <Input id={id} value={form.targetValue} placeholder={scope.placeholder} onChange={(e) => set('targetValue', e.target.value)} />}</Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts" hint="Empty: now.">{({ id }) => <Input id={id} type="date" value={form.validFrom} onChange={(e) => set('validFrom', e.target.value)} />}</Field>
              <Field label="Ends" hint="Empty: no end.">{({ id }) => <Input id={id} type="date" value={form.validUntil} onChange={(e) => set('validUntil', e.target.value)} />}</Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Trade fee (%)">{({ id }) => <Input id={id} inputMode="decimal" placeholder="1.5" value={form.platformFeePct} onChange={(e) => set('platformFeePct', e.target.value)} />}</Field>
              <Field label="Azaman keeps (%)" hint={Number.isFinite(admin) && form.adminSplitPct !== '' ? `Vendor gets ${Number((100 - admin).toFixed(2))}%` : 'Of the trade fee.'}>
                {({ id }) => <Input id={id} inputMode="decimal" placeholder="60" value={form.adminSplitPct} onChange={(e) => set('adminSplitPct', e.target.value)} />}
              </Field>
              <Field label="Exit fee (%)">{({ id }) => <Input id={id} inputMode="decimal" placeholder="2" value={form.exitFeePct} onChange={(e) => set('exitFeePct', e.target.value)} />}</Field>
            </div>
            {!checked.ok && Object.entries(form).some(([k, v]) => k !== 'targetScope' && k !== 'priority' && v) && (
              <p className="i-small m-0">{/** @type {{ error: string }} */ (checked).error}</p>
            )}
            {formProblem && <Failed inline title={formProblem} />}
          </div>
          <DialogFooter>
            <Button variant="ghost" disabled={saveMut.isPending} onClick={() => { setFormOpen(false); setEditing(null); }}>Cancel</Button>
            <Button variant="primary" loading={saveMut.isPending} disabled={!checked.ok} onClick={() => sendOnce(saveGate, saveMut)}>{editing ? 'Save' : 'Create'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDestructive
        open={!!deactivate && inUse}
        title="Deactivate this profile?"
        body={deactivate ? `"${deactivate.name}" stops applying to new trades. It is kept, and can be activated again.` : ''}
        confirmLabel="Deactivate"
        loading={deactivateMut.isPending}
        onConfirm={() => deactivate && sendOnce(deactivateGate, deactivateMut, deactivate.id)}
        onClose={() => setDeactivate(null)}
      />
    </div>
  );
}

/** Which profile would a trade get? GET /api/admin/fee-profiles/resolve. */
function ResolveTester() {
  const [vendorId, setVendorId] = useState('');
  const [buyerId, setBuyerId] = useState('');
  const [result, setResult] = useState(/** @type {ReturnType<typeof readResolvedProfile> | 'unread' | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);

  const ask = async () => {
    setBusy(true);
    setProblem(null);
    setResult(null);
    try {
      /** @type {Record<string, string>} */
      const ctx = {};
      if (vendorId.trim()) ctx.vendorId = vendorId.trim();
      if (buyerId.trim()) ctx.buyerId = buyerId.trim();
      setResult(readResolvedProfile(await api.feeProfiles.resolve(ctx)) || 'unread');
    } catch (e) {
      setProblem(refusalOf(e).message);
    } finally {
      setBusy(false);
    }
  };
  const r = result && result !== 'unread' ? result : null;

  return (
    <section className="i-section">
      <div className="i-section__head">
        <div>
          <h2 className="i-h2">Which profile would a trade get?</h2>
          <p className="i-section__lede">Ask the server with the vendor&apos;s and the buyer&apos;s user IDs.</p>
        </div>
      </div>
      <Card>
        <CardHead>
          <CardTitle><span className="inline-flex items-center gap-2"><Search size={16} strokeWidth={1.75} style={{ color: 'var(--text-2)' }} aria-hidden />Try a trade</span></CardTitle>
        </CardHead>
        <CardBody className="i-stack">
          <div className="i-toolbar">
            <Field label="Vendor user ID">{({ id }) => <Input id={id} className="w-32" inputMode="numeric" value={vendorId} onChange={(e) => setVendorId(e.target.value)} />}</Field>
            <Field label="Buyer user ID">{({ id }) => <Input id={id} className="w-32" inputMode="numeric" value={buyerId} onChange={(e) => setBuyerId(e.target.value)} />}</Field>
            <Button loading={busy} disabled={!/^\d*$/.test(vendorId.trim()) || !/^\d*$/.test(buyerId.trim())} onClick={ask}>Ask</Button>
          </div>
          {problem && <Failed inline title={`The server could not answer: ${problem}`} />}
          {result === 'unread' && <Failed inline title="The answer was not in the shape this page reads." />}
          {r && (r.matched ? (
            <p className="i-text m-0" style={{ color: 'var(--text)' }}>
              <span className="i-strong">{r.name}</span>: trade fee <span className="i-num">{fractionPct(r.platformFeePct)}</span>, Azaman keeps <span className="i-num">{fractionPct(r.adminSplitPct)}</span>, exit fee <span className="i-num">{fractionPct(r.exitFeePct)}</span>.
            </p>
          ) : (
            <p className="i-text m-0">No profile matches: this trade pays the global trade fee and split.</p>
          ))}
        </CardBody>
      </Card>
    </section>
  );
}
