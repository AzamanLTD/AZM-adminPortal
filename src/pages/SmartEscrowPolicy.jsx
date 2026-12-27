/**
 * Smart Escrow: the platform-wide escrow fee and lifecycle windows.
 *
 * GET/PUT /api/admin/settings (platform.settings, reserved to super admins and
 * legacy full admins): escrowDraftExpiryHours (1-720) and
 * escrowFundedExpiryDays (1-3650) are saved here. The escrow fee
 * (smartEscrowFeePct) is published from the Fee Lab: the server refuses a
 * change to it from here (409 FEE_MANAGED_IN_FEE_LAB), so it is shown, not sent.
 *
 * The history reads the settings trail (GET /api/admin/audit-log, audit.view):
 * changes saved here and escrow fees published from the Fee Lab.
 */
import { Link } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Clock3, History, Percent, RotateCcw, Save, Timer } from '@/components/icons';
import { Button, Card, CardBody, Field, Input, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import api from '@/lib/api';
import { escrowPolicyChanges, fractionPct, readAuditLogs, readSettings, readSettingsSave, refusalOf } from '@/lib/readers/finance';
import { momentText } from '@/lib/dates';

const SETTINGS_KEY = ['admin', 'settings', 'finance'];
const TRAIL_SIZE = 50;

/** @param {string | null} at */
const ago = (at) => (at ? momentText(at) : 'time not recorded');
/** Where a change was made, by the names the portal gives its pages. */
const ORIGIN = /** @type {Record<string, string>} */ ({ 'Fee Lab': 'Fee lab', 'Smart Escrow': 'Smart escrow' });

/** @param {{ draft: string, funded: string }} f */
function check(f) {
  const draft = String(f.draft).trim();
  const funded = String(f.funded).trim();
  if (!/^\d+$/.test(draft) || Number(draft) < 1 || Number(draft) > 720) return { ok: false, error: 'Draft expiry is a whole number of hours from 1 to 720.' };
  if (!/^\d+$/.test(funded) || Number(funded) < 1 || Number(funded) > 3650) return { ok: false, error: 'Funded expiry is a whole number of days from 1 to 3650.' };
  return { ok: true, draft: Number(draft), funded: Number(funded) };
}

export default function SmartEscrowPolicy() {
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async () => {
      const read = readSettings(await api.settings.get());
      if (!read) throw new Error('The settings answer was not in the shape this page reads.');
      return read;
    },
  });
  const trail = useQuery({
    queryKey: ['admin', 'audit-log', 'smart-escrow-policy'],
    queryFn: async () => {
      const logs = readAuditLogs(await api.auditLog.list(1, { action: 'UPDATE_SETTINGS', limit: TRAIL_SIZE }));
      if (!logs) throw new Error('The change log was not in the shape this page reads.');
      return escrowPolicyChanges(logs);
    },
    staleTime: 30_000,
  });

  const s = settings.data;
  const [form, setForm] = useState(/** @type {{ draft: string, funded: string } | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  useEffect(() => {
    if (s && !form) setForm({ draft: s.escrowDraftExpiryHours == null ? '' : String(s.escrowDraftExpiryHours), funded: s.escrowFundedExpiryDays == null ? '' : String(s.escrowFundedExpiryDays) });
  }, [s, form]);

  const checked = useMemo(() => (form ? check(form) : null), [form]);
  const dirty = Boolean(s && form && (form.draft !== String(s.escrowDraftExpiryHours ?? '') || form.funded !== String(s.escrowFundedExpiryDays ?? '')));

  const save = useMutation({
    mutationFn: async () => {
      if (!checked || !checked.ok || !s) throw new Error('Fix the values first.');
      /** @type {Record<string, number>} */
      const body = {};
      if (checked.draft !== s.escrowDraftExpiryHours) body.escrowDraftExpiryHours = /** @type {number} */ (checked.draft);
      if (checked.funded !== s.escrowFundedExpiryDays) body.escrowFundedExpiryDays = /** @type {number} */ (checked.funded);
      return api.settings.update(body);
    },
    onSuccess: async (res) => {
      const ok = readSettingsSave(res);
      if (ok) { toast.success('Smart escrow policy saved. New lifecycle events use it.'); setProblem(null); }
      else setProblem('The server answered without confirming the save. Reload to see the policy in force.');
      qc.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
      // Refill the form from what the server now holds, not from the old answer.
      await qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      setForm(null);
    },
    onError: (e) => {
      const r = refusalOf(e);
      setProblem(r.status === 403 ? `The server refused: ${r.message}` : r.status && r.status < 500 ? r.message : `Not confirmed: ${r.message} Reload to see the policy in force.`);
    },
  });

  const loading = settings.isLoading;
  const failed = settings.isError;
  const err = refusalOf(settings.error);

  return (
    <div>
      <PageHead
        title="Smart escrow"
        lede="The platform's escrow fee and how long an escrow may wait before it expires; each store decides whether to offer escrow."
        actions={form && s ? (
          <>
            <Button icon={RotateCcw} disabled={!dirty || save.isPending} onClick={() => { setForm(null); setProblem(null); }}>Reset</Button>
            <Button variant="primary" icon={Save} loading={save.isPending} disabled={!dirty || !checked?.ok} onClick={() => save.mutate()}>Save policy</Button>
          </>
        ) : null}
      />

      <section className="i-section">
        <div className="i-stat-row">
          <StatCard label="Escrow fee" value={s ? fractionPct(s.smartEscrowFeePct) : null} hint="Charged to the payer when the escrow is funded" icon={Percent} loading={loading} failed={failed || (s != null && s.smartEscrowFeePct == null)} />
          <StatCard label="Draft expiry" value={s?.escrowDraftExpiryHours != null ? `${s.escrowDraftExpiryHours} hours` : null} hint="An unfunded escrow lapses after this" icon={Timer} loading={loading} failed={failed || (s != null && s.escrowDraftExpiryHours == null)} />
          <StatCard label="Funded expiry" value={s?.escrowFundedExpiryDays != null ? `${s.escrowFundedExpiryDays} days` : null} hint="A funded escrow with no activity lapses after this" icon={Clock3} loading={loading} failed={failed || (s != null && s.escrowFundedExpiryDays == null)} />
        </div>
      </section>

      {failed ? (
        <section className="i-section">
          <Failed
            title={err.status === 403 ? 'The server refused: platform settings need the platform.settings permission, held by super admins.' : 'The smart escrow policy could not be loaded just now.'}
            body={err.message}
            onRetry={() => settings.refetch()}
          />
        </section>
      ) : (
        <>
          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Policy</h2>
                <p className="i-section__lede">Values are taken when each lifecycle event happens: a change does not alter escrows already funded or fees already charged.</p>
              </div>
            </div>
            <Card>
              <CardBody className="grid gap-4">
                {loading || !form || !s ? <div className="i-skel" style={{ height: 120 }} /> : (
                  <>
                    <div className="i-grid-3">
                      <div className="f-field">
                        <span className="i-label">Escrow fee</span>
                        <span className="i-num flex items-center" style={{ height: 40, padding: '0 12px', borderRadius: 'var(--r2)', background: 'var(--surface-sunk)', color: 'var(--text)', fontWeight: 600 }}>
                          {fractionPct(s.smartEscrowFeePct)}
                        </span>
                        <span className="f-field__hint">Published from the <Link to="/fee-lab" className="i-link">Fee lab</Link> with a second factor.</span>
                      </div>
                      <Field label="Draft expiry (hours)" hint="1 to 720. An unfunded escrow lapses after this.">
                        {({ id }) => <Input id={id} inputMode="numeric" value={form.draft} onChange={(e) => { setForm({ ...form, draft: e.target.value }); setProblem(null); }} />}
                      </Field>
                      <Field label="Funded expiry (days)" hint="1 to 3650. A funded escrow with no activity lapses after this.">
                        {({ id }) => <Input id={id} inputMode="numeric" value={form.funded} onChange={(e) => { setForm({ ...form, funded: e.target.value }); setProblem(null); }} />}
                      </Field>
                    </div>
                    {checked && !checked.ok && (
                      <div className="i-banner i-banner--hold" role="status">
                        <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                        <div className="i-banner__body">{checked.error}</div>
                      </div>
                    )}
                    {problem && <Failed inline title={problem} />}
                    {dirty && checked?.ok && (
                      <div className="i-banner i-banner--hold" role="status">
                        <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                        <div className="i-banner__body">Not saved yet: the policy in force is still the one above.</div>
                      </div>
                    )}
                  </>
                )}
              </CardBody>
            </Card>
          </section>

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">How an escrow runs</h2>
                <p className="i-section__lede">With the values as they stand on this page.</p>
              </div>
            </div>
            {form && s && (
              <div className="i-grid-3">
                {[
                  { n: 1, title: 'Checkout creates a draft', body: `It lapses after ${form.draft || '?'} hours if it is not funded.` },
                  { n: 2, title: 'The customer funds it', body: `The fee is ${fractionPct(s.smartEscrowFeePct)} of the amount held.` },
                  { n: 3, title: 'Funded and waiting', body: `It lapses after ${form.funded || '?'} days without activity.` },
                ].map((step) => (
                  <Card key={step.n}>
                    <CardBody className="grid gap-2 justify-items-start">
                      <Tag tone="neutral">{`Step ${step.n}`}</Tag>
                      <h3 className="i-h3" style={{ marginTop: 4 }}>{step.title}</h3>
                      <p className="i-muted" style={{ margin: 0 }}>{step.body}</p>
                    </CardBody>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Changes</h2>
                <p className="i-section__lede">{`Escrow changes among the latest ${TRAIL_SIZE} settings changes, from this page and the Fee lab.`}</p>
              </div>
            </div>
            <Card>
              <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
                {trail.isLoading ? <div className="i-skel" style={{ height: 48, margin: '12px 0' }} />
                  : trail.isError ? <div style={{ padding: '12px 0' }}><Failed inline title={`The change log could not be loaded: ${refusalOf(trail.error).message}`} onRetry={() => trail.refetch()} /></div>
                  : (trail.data || []).length === 0 ? <Empty icon={History} title={`No escrow change among the latest ${TRAIL_SIZE} settings changes.`} />
                  : (
                    <div className="i-rows">
                      {(trail.data || []).slice(0, 10).map((c) => (
                        <div key={c.id} className="i-row" style={{ alignItems: 'flex-start' }}>
                          <div className="i-row__main" style={{ gap: 6 }}>
                            <span className="flex flex-wrap gap-2">
                              {c.items.map((it) => (
                                <Tag key={it.label} tone="neutral" className="i-num">
                                  {it.label}: {it.from} → {it.to}
                                </Tag>
                              ))}
                            </span>
                            <span className="i-row__meta">{c.who} · {ORIGIN[c.origin] || c.origin}</span>
                          </div>
                          <span className="i-row__end i-small">{ago(c.at)}</span>
                        </div>
                      ))}
                    </div>
                  )}
              </CardBody>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
