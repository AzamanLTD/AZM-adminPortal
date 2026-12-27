/**
 * Fee Engine: the platform settings that shape P2P trades and withdrawals and
 * are not published from the Fee Lab: the vendor's share of the trade fee and
 * its tier threshold, vendor collateral, payment-rail margins, the fallback
 * withdrawal and exit fees, and the payment methods vendors can use.
 *
 * GET/PUT /api/admin/settings (platform.settings, reserved to super admins and
 * legacy full admins). The fee rates the Fee Lab owns (the P2P fee per method,
 * the wallet platform fee, the per-tier cash-out fee) are shown here read-only:
 * the server refuses a change to them from this page (409 FEE_MANAGED_IN_FEE_LAB).
 *
 * Amounts are USDC; nothing here is converted to cedis (the rate field the old
 * page used is a legacy one the oracle never writes).
 */
import { Link } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, BarChart3, Calculator, History, Plus, RotateCcw, Save, Trash2 } from '@/components/icons';
import { Button, Card, CardBody, CardHead, CardTitle, ConfirmDestructive, Field, Input, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import api from '@/lib/api';
import { useProfitBreakdown } from '@/lib/useAdminData';
import { usePaneActive } from '@/lib/paneActive';
import { useAuth } from '@/lib/AuthContext';
import { whyNot } from '@/lib/rights';
import { useGate, sendOnce } from '@/lib/inFlight';
import { projectFeeEngineRevenue } from '@/lib/feeEngineProjection';
import { readSettingsChange, SETTINGS_CHANGE_ACTION } from '@/lib/feeChangeHistory';
import {
  FEE_LAB_OWNED, formatMoney, fractionPct, holdsRight, readAuditLogs, readRevenue, readSettings, readSettingsSave, refusalOf,
} from '@/lib/readers/finance';
import { dayText } from '@/lib/dates';

/** @typedef {import('@/lib/readers/finance').FinanceSettings} FinanceSettings */

// The fields this page writes, and how each is typed: a percent of something,
// or a USD amount.
const FIELDS = /** @type {const} */ ([
  ['vendorShareUnder1k', 'pct'], ['vendorShareOver1k', 'pct'], ['tierThreshold', 'usd'], ['vendorMinCollateral', 'usd'],
  ['bankMargin', 'pct'], ['thirdPartyMargin', 'pct'],
  ['fiatWithdrawalFeePct', 'pct'], ['cryptoWithdrawalFeePct', 'pct'], ['baseExitFeePct', 'pct'],
]);
const SETTINGS_KEY = ['admin', 'settings', 'finance'];
// A card body that holds a list of rows: the rows bring their own padding.
const ROWS_BODY = { paddingTop: 8, paddingBottom: 8 };
const FEE_LAB_METHODS = new Set(FEE_LAB_OWNED.feeByPaymentMethod);
const RISK_TIERS = FEE_LAB_OWNED.withdrawalFeeByRiskTier;

/** @param {number | null} f */
const pctText = (f) => (f == null ? '' : String(Number((f * 100).toFixed(4))));
/** @param {unknown} v */
const usdc = (v) => formatMoney(v, 'USDC');

/** @param {FinanceSettings} s @returns {Record<string, string>} */
function formFrom(s) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, kind] of FIELDS) out[key] = kind === 'pct' ? pctText(s[key]) : (s[key] == null ? '' : String(s[key]));
  return out;
}

/**
 * The form as the server stores it, or the first problem.
 * @param {Record<string, string>} form
 * @returns {{ ok: true, values: Record<string, number> } | { ok: false, error: string }}
 */
function formValues(form) {
  /** @type {Record<string, number>} */
  const values = {};
  for (const [key, kind] of FIELDS) {
    const t = String(form[key] ?? '').trim();
    if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false, error: `${LABELS[key]}: enter a number.` };
    const n = Number(t);
    if (kind === 'pct') {
      if (n > 100) return { ok: false, error: `${LABELS[key]} can't be above 100%.` };
      values[key] = Number((n / 100).toFixed(6));
    } else {
      values[key] = n;
    }
  }
  return { ok: true, values };
}

/** @type {Record<string, string>} */
const LABELS = {
  vendorShareUnder1k: 'Vendor share under the threshold', vendorShareOver1k: 'Vendor share at or over the threshold',
  tierThreshold: 'Tier threshold', vendorMinCollateral: 'Vendor minimum collateral',
  bankMargin: 'Bank transfer margin', thirdPartyMargin: 'Third-party margin',
  fiatWithdrawalFeePct: 'Fallback cash-out fee', cryptoWithdrawalFeePct: 'Crypto gas fee setting', baseExitFeePct: 'Base exit fee',
};

/** What a box holds as a number; null when it is blank or not a number (never 0). */
export function typedNumber(text) {
  return String(text ?? '').trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text);
}

/** The share of the fee Azaman keeps when the vendor's share is `vendorShare` percent; a dash while the box is blank. */
export function azamanKeeps(vendorShare) {
  const share = typedNumber(vendorShare);
  return share === null ? '—' : `${Number((100 - share).toFixed(2))}%`;
}

export default function FeeEngine() {
  const qc = useQueryClient();
  const { user } = useAuth();
  // These values set what trades and cash-outs cost: off until the admin's
  // rights are known to include platform.settings (lib/rights).
  const writeOff = holdsRight(user, 'platform.settings') ? null : whyNot(user, 'platform.settings');
  const saveGate = useGate();
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async () => {
      const read = readSettings(await api.settings.get());
      if (!read) throw new Error('The settings answer was not in the shape this page reads.');
      return read;
    },
  });
  const saved = settings.data;
  const [form, setForm] = useState(/** @type {Record<string, string> | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));

  useEffect(() => { if (saved && !form) setForm(formFrom(saved)); }, [saved, form]);

  const checked = form ? formValues(form) : null;
  const changed = useMemo(() => {
    if (!saved || !checked || !checked.ok) return [];
    const values = /** @type {{ values: Record<string, number> }} */ (checked).values;
    return FIELDS.map(([k]) => k).filter((k) => saved[k] == null || Math.abs(values[k] - Number(saved[k])) > 1e-9);
  }, [saved, checked]);
  const dirty = Boolean(form && saved && JSON.stringify(form) !== JSON.stringify(formFrom(saved)));

  const save = useMutation({
    mutationFn: async () => {
      if (!checked || !checked.ok) throw new Error('Fix the values first.');
      const values = /** @type {{ values: Record<string, number> }} */ (checked).values;
      // Only what changed, and never a rate the Fee Lab owns.
      const body = Object.fromEntries(changed.map((k) => [k, values[k]]));
      return api.settings.update(body);
    },
    onSuccess: async (res) => {
      const ok = readSettingsSave(res);
      if (ok) {
        toast.success(`${ok.message} (${ok.fields.length} value${ok.fields.length === 1 ? '' : 's'})`);
        setProblem(null);
      } else {
        setProblem('The server answered without confirming the save. Reload to see what is live.');
      }
      qc.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
      // Refill the form from what the server now holds, not from the old answer.
      await qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      setForm(null);
    },
    onError: (e) => {
      const r = refusalOf(e);
      setProblem(r.status === 403 ? `The server refused: ${r.message}` : r.status && r.status < 500 ? r.message : `Not confirmed: ${r.message} Reload to see what is live.`);
    },
  });

  const err = refusalOf(settings.error);
  const head = (
    <PageHead
      title="Fee engine"
      lede="The trade and withdrawal settings the Fee Lab does not publish: vendor shares, rail margins, fallback fees and payment methods."
      actions={form && saved ? (
        <>
          <Button icon={RotateCcw} disabled={!dirty || save.isPending} onClick={() => { setForm(formFrom(saved)); setProblem(null); }}>Reset</Button>
          <Button variant="primary" icon={Save} loading={save.isPending} disabled={!!writeOff || !dirty || !checked?.ok || changed.length === 0} onClick={() => sendOnce(saveGate, save)}>
            Save changes
          </Button>
        </>
      ) : null}
    />
  );

  if (settings.isLoading || settings.isError || !saved || !form) {
    return (
      <div>
        {head}
        {settings.isError ? (
          <Failed
            title={err.status === 403 ? 'The server refused: platform settings need the platform.settings permission, held by super admins.' : 'The platform settings could not be loaded just now.'}
            body={err.message}
            onRetry={() => settings.refetch()}
          />
        ) : (
          <div className="i-grid-2">{[0, 1, 2, 3].map((i) => <div key={i} className="i-skel" style={{ height: 240, borderRadius: 'var(--r5)' }} />)}</div>
        )}
      </div>
    );
  }

  /** @param {string} key @param {string} v */
  const set = (key, v) => { setForm((f) => ({ .../** @type {Record<string, string>} */ (f), [key]: v })); setProblem(null); };
  const draft = checked && checked.ok ? /** @type {{ values: Record<string, number> }} */ (checked).values : {};


  return (
    <div>
      {head}

      {(writeOff || problem || (checked && !checked.ok)) && (
        <section className="i-section">
          {writeOff && <Failed inline title={`Changes cannot be saved from this account: ${writeOff}`} />}
          {problem && <Failed inline title={problem} />}
          {checked && !checked.ok && <Failed inline title={/** @type {{ error: string }} */ (checked).error} />}
        </section>
      )}

      <section className="i-section">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">P2P trades</h2>
            <p className="i-section__lede">The trade fee rates are published from the Fee Lab; this page sets how the fee is split and when the higher tier applies. A fee profile that matches a trade keeps its own split.</p>
          </div>
        </div>
        <div className="i-grid-2">
          <Card>
            <CardHead><CardTitle>Trade fee and its split</CardTitle></CardHead>
            <CardBody className="i-rows" style={ROWS_BODY}>
              <ReadOnlyRow label="Trade fee, other methods" value={fractionPct(saved.p2pFeePct)} note="Per-method rates and this default are published from the Fee Lab." />
              <SettingRow label={LABELS.vendorShareUnder1k} unit="%" value={form.vendorShareUnder1k} onChange={(v) => set('vendorShareUnder1k', v)}
                note={`Trades under ${typedNumber(form.tierThreshold) === null ? '—' : usdc(typedNumber(form.tierThreshold))}: Azaman keeps ${azamanKeeps(form.vendorShareUnder1k)} of the fee.`} />
              <SettingRow label={LABELS.vendorShareOver1k} unit="%" value={form.vendorShareOver1k} onChange={(v) => set('vendorShareOver1k', v)}
                note={`Trades at or over the threshold: Azaman keeps ${azamanKeeps(form.vendorShareOver1k)} of the fee.`} />
              <SettingRow label={LABELS.tierThreshold} unit="USD" value={form.tierThreshold} onChange={(v) => set('tierThreshold', v)} note="The trade size where the second split starts." />
              <SettingRow label={LABELS.vendorMinCollateral} unit="USD" value={form.vendorMinCollateral} onChange={(v) => set('vendorMinCollateral', v)} note="What a vendor must hold in their trading pool to post an ad. Not a fee." />
            </CardBody>
          </Card>
          <Card>
            <CardHead><CardTitle>Payment rail margins</CardTitle></CardHead>
            <CardBody className="i-rows" style={ROWS_BODY}>
              <p className="i-small m-0 pt-3 pb-3">The spread added to the rate on a vendor&apos;s ad by payment method. The vendor keeps it: it is not Azaman revenue.</p>
              <SettingRow label={LABELS.bankMargin} unit="%" value={form.bankMargin} onChange={(v) => set('bankMargin', v)} note="Bank transfers." />
              <SettingRow label={LABELS.thirdPartyMargin} unit="%" value={form.thirdPartyMargin} onChange={(v) => set('thirdPartyMargin', v)} note="Cash App, PayPal and the like." />
            </CardBody>
          </Card>
        </div>
        <TradeSimulator settings={saved} draft={draft} />
      </section>

      <section className="i-section">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">Withdrawals and exits</h2>
            <p className="i-section__lede">The cash-out fee is set per risk tier in the Fee Lab; the fallback here applies only to a tier without its own rate.</p>
          </div>
        </div>
        <div className="i-grid-2">
          <Card>
            <CardHead><CardTitle>Cash-out to MoMo, by risk tier</CardTitle></CardHead>
            <CardBody className="i-rows" style={ROWS_BODY}>
              {RISK_TIERS.map((t) => {
                const own = saved.withdrawalFeeByRiskTier?.[t];
                return (
                  <ReadOnlyRow key={t} label={t.replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
                    value={own != null ? fractionPct(own) : `${form.fiatWithdrawalFeePct || '?'}% (fallback)`}
                    note={own != null ? 'Its own rate, from the Fee Lab.' : 'No rate of its own: the fallback below applies.'} />
                );
              })}
              <ReadOnlyRow label="Wallet withdrawal platform fee" value={fractionPct(saved.cryptoPlatformFeePct)} note="On every wallet withdrawal; published from the Fee Lab." />
            </CardBody>
          </Card>
          <Card>
            <CardHead><CardTitle>Fallbacks set here</CardTitle></CardHead>
            <CardBody className="i-rows" style={ROWS_BODY}>
              <SettingRow label={LABELS.fiatWithdrawalFeePct} unit="%" value={form.fiatWithdrawalFeePct} onChange={(v) => set('fiatWithdrawalFeePct', v)} note="For a risk tier with no cash-out rate of its own." />
              <SettingRow label={LABELS.baseExitFeePct} unit="%" value={form.baseExitFeePct} onChange={(v) => set('baseExitFeePct', v)} note="Used only when the fallback cash-out fee is empty." />
              <SettingRow label={LABELS.cryptoWithdrawalFeePct} unit="%" value={form.cryptoWithdrawalFeePct} onChange={(v) => set('cryptoWithdrawalFeePct', v)} note="Stored, but the app does not read it: the network charge comes from the network price (see the Fee Lab)." />
            </CardBody>
          </Card>
        </div>
      </section>

      <PaymentMethods saved={saved} writeOff={writeOff} onSaved={() => qc.invalidateQueries({ queryKey: SETTINGS_KEY })} />

      <ProjectedRevenue saved={saved} draft={draft} />

      <ChangeHistory />
    </div>
  );
}

/** @param {{ label: string, value: string, onChange: (v: string) => void, unit: string, note?: string }} props */
function SettingRow({ label, value, onChange, unit, note }) {
  return (
    <div className="i-row">
      <div className="i-row__main">
        <span className="i-row__title">{label}</span>
        {note && <span className="i-row__meta">{note}</span>}
      </div>
      <div className="i-row__end" style={{ width: 148, justifyContent: 'flex-end' }}>
        <Input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="text-right" />
        <span className="i-muted" style={{ minWidth: 30 }}>{unit}</span>
      </div>
    </div>
  );
}

/** @param {{ label: string, value: string, note?: string }} props */
function ReadOnlyRow({ label, value, note }) {
  return (
    <div className="i-row">
      <div className="i-row__main">
        <span className="i-row__title">{label}</span>
        {note && <span className="i-row__meta">{note} <Link to="/fee-lab" className="i-link">Fee Lab</Link></span>}
      </div>
      <span className="i-row__end i-num i-strong">{value}</span>
    </div>
  );
}

/**
 * One trade, with the saved trade fee for its method and the split as typed.
 * @param {{ settings: FinanceSettings, draft: Record<string, number> }} props
 */
function TradeSimulator({ settings, draft }) {
  const methods = settings.supportedPaymentMethods || [];
  const [amountText, setAmountText] = useState('500');
  const [method, setMethod] = useState(methods[0]?.key || '');
  const amount = Number(amountText);
  const threshold = draft.tierThreshold ?? settings.tierThreshold;
  const feeRate = settings.feeByPaymentMethod?.[method] ?? settings.p2pFeePct;
  const vendorShare = threshold != null && amount >= threshold
    ? (draft.vendorShareOver1k ?? settings.vendorShareOver1k)
    : (draft.vendorShareUnder1k ?? settings.vendorShareUnder1k);
  const ready = Number.isFinite(amount) && amount > 0 && feeRate != null && vendorShare != null;
  const fee = ready ? amount * /** @type {number} */ (feeRate) : null;
  const azaman = fee != null ? fee * (1 - /** @type {number} */ (vendorShare)) : null;
  const vendor = fee != null ? fee * /** @type {number} */ (vendorShare) : null;

  return (
    <Card>
      <CardHead>
        <CardTitle><span className="inline-flex items-center gap-2"><Calculator size={16} strokeWidth={1.75} style={{ color: 'var(--text-2)' }} aria-hidden />One trade, with these values</span></CardTitle>
      </CardHead>
      <CardBody className="i-stack">
        <div className="i-toolbar">
          <Field label="Trade amount (USD)">{({ id }) => <Input id={id} className="w-32 text-right" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />}</Field>
          <Field label="Payment method">
            {({ id }) => (
              <select id={id} className="f-input" value={method} onChange={(e) => setMethod(e.target.value)}>
                {methods.length === 0 && <option value="">Other methods</option>}
                {methods.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
              </select>
            )}
          </Field>
        </div>
        {ready ? (
          <div className="i-stat-row">
            <StatCard label={`Trade fee (${fractionPct(feeRate)})`} value={usdc(fee)} />
            <StatCard label={`Azaman keeps (${fractionPct(1 - /** @type {number} */ (vendorShare))})`} value={usdc(azaman)} />
            <StatCard label={`Vendor gets (${fractionPct(vendorShare)})`} value={usdc(vendor)} />
          </div>
        ) : <p className="i-muted m-0">Enter an amount above zero.</p>}
        <p className="i-small m-0">A fee profile that matches the trade replaces this fee and split. The rail margin is in the vendor&apos;s price and is not counted here.</p>
      </CardBody>
    </Card>
  );
}

/**
 * The payment methods vendors can use, and the rate of a method the Fee Lab
 * does not publish. Saved with one PUT, on purpose (never per keystroke).
 * @param {{ saved: FinanceSettings, writeOff?: string | null, onSaved: () => void }} props
 */
function PaymentMethods({ saved, writeOff = null, onSaved }) {
  const inUse = usePaneActive();
  const [methods, setMethods] = useState(() => saved.supportedPaymentMethods || []);
  const [rates, setRates] = useState(() => /** @type {Record<string, string>} */ (Object.fromEntries(
    Object.entries(saved.feeByPaymentMethod || {}).map(([k, v]) => [k, pctText(v)]),
  )));
  const [adding, setAdding] = useState(/** @type {null | { key: string, label: string, riskLevel: string, rate: string, fields: string }} */ (null));
  const [removeKey, setRemoveKey] = useState(/** @type {string | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const unreadable = saved.supportedPaymentMethods == null || saved.feeByPaymentMethod == null;

  const reset = () => {
    setMethods(saved.supportedPaymentMethods || []);
    setRates(Object.fromEntries(Object.entries(saved.feeByPaymentMethod || {}).map(([k, v]) => [k, pctText(v)])));
    setProblem(null);
  };
  const dirty = JSON.stringify(methods) !== JSON.stringify(saved.supportedPaymentMethods || [])
    || Object.entries(rates).some(([k, v]) => pctText(saved.feeByPaymentMethod?.[k] ?? null) !== v);

  const gate = useGate();
  // One save at a time: a second press while the first is out does nothing.
  const submit = () => (writeOff ? undefined : gate.run(saveMethods));
  const saveMethods = async () => {
    /** @type {Record<string, number>} */
    const fees = { ...(saved.feeByPaymentMethod || {}) };
    for (const [k, v] of Object.entries(rates)) {
      if (FEE_LAB_METHODS.has(k)) continue; // the Fee Lab's, sent as the server has them
      if (!methods.some((m) => m.key === k)) { delete fees[k]; continue; }
      if (!/^\d+(\.\d+)?$/.test(v.trim()) || Number(v) > 100) { setProblem(`The rate for ${k} is not a percent from 0 to 100.`); return; }
      fees[k] = Number((Number(v) / 100).toFixed(6));
    }
    setBusy(true);
    setProblem(null);
    try {
      const ok = readSettingsSave(await api.settings.update({ supportedPaymentMethods: methods, feeByPaymentMethod: fees }));
      if (ok) toast.success('Payment methods saved.');
      else setProblem('The server answered without confirming the save. Reload to see what is live.');
      onSaved();
    } catch (e) {
      const r = refusalOf(e);
      setProblem(r.status && r.status < 500 ? `The server refused: ${r.message}` : `Not confirmed: ${r.message}`);
    } finally {
      setBusy(false);
    }
  };

  const addMethod = () => {
    if (!adding) return;
    const key = adding.key.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (!key || !adding.label.trim()) { setProblem('A new method needs a key and a label.'); return; }
    if (methods.some((m) => m.key === key)) { setProblem(`${key} is already listed.`); return; }
    if (!/^\d+(\.\d+)?$/.test(adding.rate.trim()) || Number(adding.rate) > 100) { setProblem('Give the new method a fee rate from 0 to 100%.'); return; }
    const fields = adding.fields.split(',').map((s) => s.trim()).filter(Boolean)
      .map((label) => ({ name: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'), label, type: 'text', placeholder: '' }));
    setMethods((m) => [...m, { key, label: adding.label.trim(), riskLevel: adding.riskLevel, requiredFields: fields }]);
    if (!FEE_LAB_METHODS.has(key)) setRates((r) => ({ ...r, [key]: adding.rate.trim() }));
    setAdding(null);
    setProblem(null);
  };

  return (
    <section className="i-section">
      <div className="i-section__head">
        <div>
          <h2 className="i-h2">Payment methods</h2>
          <p className="i-section__lede">The methods vendors can offer and what each asks for. The main methods&apos; rates come from the <Link to="/fee-lab" className="i-link">Fee Lab</Link>; a method it does not list is priced here.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={Plus} disabled={unreadable} onClick={() => setAdding({ key: '', label: '', riskLevel: 'MEDIUM', rate: '', fields: '' })}>Add a method</Button>
          <Button size="sm" variant="ghost" disabled={!dirty || busy} onClick={reset}>Undo</Button>
          <Button size="sm" icon={Save} loading={busy} disabled={!!writeOff || !dirty || unreadable} onClick={submit}>Save methods</Button>
        </div>
      </div>
      <Card>
        <CardBody className="i-stack">
          {unreadable ? (
            <Failed inline title="The payment methods or their rates came back in a shape this page cannot read, so they cannot be edited here." />
          ) : methods.length === 0 ? (
            <Empty title="No payment methods are set up." body="Add one so vendors can offer it." />
          ) : (
            <div className="i-rows" style={{ marginTop: -12, marginBottom: -12 }}>
              {methods.map((m) => {
                const fromLab = FEE_LAB_METHODS.has(m.key);
                return (
                  <div key={m.key} className="i-row">
                    <div className="i-row__main">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="i-row__title">{m.label}</span>
                        <Tag status={m.riskLevel} />
                      </div>
                      <span className="i-row__meta">Asks for: {m.requiredFields.map((f) => f.label).filter(Boolean).join(', ') || 'nothing'}</span>
                    </div>
                    <div className="i-row__end">
                      <div className="flex items-center gap-2 w-28">
                        <Input inputMode="decimal" className="text-right" aria-label={`${m.label} fee rate`}
                               value={fromLab ? pctText(saved.feeByPaymentMethod?.[m.key] ?? saved.p2pFeePct) : (rates[m.key] ?? '')}
                               disabled={fromLab} title={fromLab ? 'Published from the Fee Lab' : undefined}
                               onChange={(e) => setRates((r) => ({ ...r, [m.key]: e.target.value }))} />
                        <span className="i-muted">%</span>
                      </div>
                      <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Remove ${m.label}`} onClick={() => setRemoveKey(m.key)} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {adding && (
            <div className="i-stack p-4" style={{ border: '1px solid var(--line)', borderRadius: 'var(--r4)' }}>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Key">{({ id }) => <Input id={id} placeholder="CHIPPER" value={adding.key} onChange={(e) => setAdding({ ...adding, key: e.target.value })} />}</Field>
                <Field label="Label">{({ id }) => <Input id={id} placeholder="Chipper Cash" value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })} />}</Field>
                <Field label="Risk">
                  {({ id }) => (
                    <select id={id} className="f-input" value={adding.riskLevel} onChange={(e) => setAdding({ ...adding, riskLevel: e.target.value })}>
                      <option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option>
                    </select>
                  )}
                </Field>
                <Field label="Fee rate (%)">{({ id }) => <Input id={id} inputMode="decimal" placeholder="2" value={adding.rate} onChange={(e) => setAdding({ ...adding, rate: e.target.value })} />}</Field>
              </div>
              <Field label="What the vendor must give (labels, separated by commas)">
                {({ id }) => <Input id={id} placeholder="Chipper tag, Phone number" value={adding.fields} onChange={(e) => setAdding({ ...adding, fields: e.target.value })} />}
              </Field>
              <div className="flex gap-2">
                <Button size="sm" onClick={addMethod}>Add to the list</Button>
                <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>Cancel</Button>
              </div>
            </div>
          )}
          {problem && <Failed inline title={problem} />}
          {dirty && <p className="i-small m-0" style={{ color: 'var(--hold)' }}>Not saved yet: vendors still see the list as it was.</p>}
        </CardBody>
      </Card>
      <ConfirmDestructive
        open={!!removeKey && inUse}
        title="Take this method off the list?"
        body={removeKey ? `${removeKey} will no longer be offered once you save. Vendors who use it will need another method.` : ''}
        confirmLabel="Take it off"
        loading={false}
        onConfirm={() => { setMethods((m) => m.filter((x) => x.key !== removeKey)); setRemoveKey(null); }}
        onClose={() => setRemoveKey(null)}
      />
    </section>
  );
}

/**
 * Booked revenue (last 30 days) and what the values typed on this page would
 * do to it at the same volume (lib/feeEngineProjection).
 * @param {{ saved: FinanceSettings, draft: Record<string, number> }} props
 */
function ProjectedRevenue({ saved, draft }) {
  const q = useProfitBreakdown('30d');
  const revenue = q.data ? readRevenue(q.data, '30d') : null;
  const failed = q.isError || (!q.isLoading && !revenue);
  // A refusal is not a failure: it names the right revenue needs.
  const refused = refusedBy(q.error, 'fees.manage');
  const p = revenue ? projectFeeEngineRevenue({ breakdown: revenue, saved, draft }) : null;
  /** @param {number} low @param {number} high */
  const range = (low, high) => (Math.abs(high - low) < 0.005 ? usdc(low) : `${usdc(low)} – ${usdc(high)}`);

  return (
    <section className="i-section">
      <div className="i-section__head">
        <div>
          <h2 className="i-h2">What these values would do to revenue</h2>
          <p className="i-section__lede">Booked revenue from the last 30 days, and the same volume under the values typed above. <Link to="/profits" className="i-link">Revenue details</Link></p>
        </div>
      </div>
      <div className="i-stat-row">
        <StatCard label="Booked, last 30 days" value={revenue ? usdc(revenue.totalUsdc) : null} hint={revenue ? `${usdc(revenue.avgDailyUsdc)} a day` : undefined} icon={BarChart3} loading={q.isLoading} failed={failed} refused={refused} />
        <StatCard
          label="With these values, a month"
          value={p ? range(p.projectedLowUsdc, p.projectedHighUsdc) : null}
          hint={p ? (p.levers.length ? `${range(p.deltaLowUsdc, p.deltaHighUsdc)} against ${usdc(p.currentMonthlyUsdc)} today` : p.changed ? 'These changes do not move booked revenue' : 'Change a value to see its effect') : undefined}
          loading={q.isLoading} failed={failed} refused={refused}
        />
        <StatCard label="Charges, last 30 days" value={revenue ? revenue.transactions.toLocaleString() : null} loading={q.isLoading} failed={failed} refused={refused} />
      </div>
      {failed && (refused
        ? <Failed inline title={`Revenue was refused for this admin. ${refused}`} />
        : <Failed inline title={q.isError ? `Revenue could not be loaded: ${refusalOf(q.error).message}` : 'The revenue answer was not in the shape this page reads.'} onRetry={() => q.refetch()} />
      )}
      {p && (p.levers.length > 0 || p.unaffected.length > 0) && (
        <Card>
          <CardBody className="i-stack" style={{ gap: 12 }}>
            {p.levers.length > 0 && (
              <div className="i-rows" style={{ marginTop: -12 }}>
                {p.levers.map((l) => (
                  <div key={l.source} className="i-row" style={{ alignItems: 'flex-start' }}>
                    <div className="i-row__main">
                      <span className="i-row__title">{l.label}</span>
                      <span className="i-row__meta">{l.note}</span>
                    </div>
                    <span className="i-row__end i-num i-text" style={{ whiteSpace: 'nowrap' }}>{usdc(l.bookedMonthlyUsdc)} → {range(l.lowUsdc, l.highUsdc)} a month</span>
                  </div>
                ))}
              </div>
            )}
            {p.unaffected.map((u) => (
              <p key={u.key} className="i-small m-0"><span style={{ color: 'var(--text-2)' }}>{LABELS[u.key] || u.key}:</span> {u.why}</p>
            ))}
          </CardBody>
        </Card>
      )}
    </section>
  );
}

/** @param {unknown} key @param {unknown} v */
function fmtValue(key, v) {
  if (v === undefined || v === null || v === '') return '?';
  const n = typeof v === 'number' || typeof v === 'string' ? parseFloat(String(v)) : NaN;
  if (isNaN(n)) return String(v);
  const k = String(key).toLowerCase();
  if (k.includes('pct') || k.includes('margin') || k.includes('share')) return `${Number((n * 100).toFixed(4))}%`;
  return String(n);
}

/** @param {string | null} d */
function timeAgo(d) {
  if (!d) return '—';
  const mins = Math.floor((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return dayText(d);
}

function ChangeHistory() {
  // Every settings change (this page, a Fee Lab publish, money settings) is
  // logged as UPDATE_SETTINGS; lib/feeChangeHistory reads each origin's shape.
  const q = useQuery({
    queryKey: ['admin', 'audit-log', 'fee-changes'],
    queryFn: async () => {
      const logs = readAuditLogs(await api.auditLog.list(1, { action: SETTINGS_CHANGE_ACTION }));
      if (!logs) throw new Error('The change log was not in the shape this page reads.');
      return logs.map(readSettingsChange);
    },
    staleTime: 30_000,
  });
  const entries = q.data || [];

  return (
    <section className="i-section">
      <div className="i-section__head">
        <div>
          <h2 className="i-h2">Recent settings changes</h2>
          <p className="i-section__lede">From this page, the Fee Lab and Money Settings, newest first. Reading it needs audit.view.</p>
        </div>
      </div>
      <Card>
        <CardBody style={ROWS_BODY}>
          {q.isLoading ? <div className="i-skel my-3" style={{ height: 60 }} />
            : q.isError ? <div className="py-3"><Failed inline title={`The change log could not be loaded: ${refusalOf(q.error).message}`} onRetry={() => q.refetch()} /></div>
            : entries.length === 0 ? <Empty icon={History} title="No settings change has been logged yet." />
            : (
              <div className="i-rows">
                {entries.slice(0, 10).map((entry) => (
                  <div key={entry.id} className="i-row" style={{ alignItems: 'flex-start' }}>
                    <div className="i-row__main" style={{ gap: 6 }}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="i-row__title">{entry.who}</span>
                        <span className="i-small">{timeAgo(entry.at)}</span>
                        <Tag tone="neutral">{entry.origin}</Tag>
                      </div>
                      {entry.reason && <span className="i-text">“{entry.reason}”</span>}
                      <div className="flex flex-wrap gap-1.5">
                        {entry.items.slice(0, 5).map((item) => (
                          <span key={item.key} title={`${fmtValue(item.key, item.old)} → ${fmtValue(item.key, item.new)}`}
                                className="f-tag f-tag--neutral f-tag--plain">
                            <span className="i-code" style={{ fontSize: 13 }}>{item.key}</span>
                            {item.direction === 'up' && <ArrowUp size={14} strokeWidth={1.75} style={{ color: 'var(--go)' }} aria-label="Up" />}
                            {item.direction === 'down' && <ArrowDown size={14} strokeWidth={1.75} style={{ color: 'var(--stop)' }} aria-label="Down" />}
                          </span>
                        ))}
                        {entry.items.length > 5 && <span className="i-small self-center">+{entry.items.length - 5} more</span>}
                      </div>
                    </div>
                    <span className="i-row__end i-small">{entry.items.length} field{entry.items.length !== 1 ? 's' : ''}</span>
                  </div>
                ))}
              </div>
            )}
        </CardBody>
      </Card>
    </section>
  );
}
