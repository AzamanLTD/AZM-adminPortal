import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, History, KeyRound, ListChecks, RefreshCw, UserCog, X } from '@/components/icons';
import { Button, Card, CardBody, CardHead, CardTitle, Field, Input, Tag } from '@/components/forge';
import { Empty, Failed, PageHead, StatCard } from '@/components/kit';
import { useAuth } from '@/lib/AuthContext';
import { moneySettings as moneySettingsClient } from '@/lib/api';
import {
    MONEY_SETTING_META,
    buildConfirmation,
    buildMoneySettingsModel,
    canViewMoneySettings,
    describeBound,
    displayValue,
    editableState,
    effectiveTimeProblem,
    newConfirmation,
    validateSettingValue,
} from '@/lib/moneySettingsContract';
import {
    MONEY_SETTINGS_MODE,
    resolveMoneySettingsGateway,
} from '@/lib/moneySettingsGateway';
import { readMoneySettingSave } from '@/lib/readers/finance';
import { usdcOn } from '@/lib/cryptoScope';
import { useGate } from '@/lib/inFlight';
import { whyNot } from '@/lib/rights';
import { momentText } from '@/lib/dates';

/**
 * Money Settings: quote lifetimes, FX spreads and the step-up threshold, as
 * exact values with a revision history.
 *
 * GET /api/admin/money-settings and /:key/history (money.settings.view);
 * PUT /api/admin/money-settings/:key (money.settings.write) with a reason and
 * an optional time it takes effect. Every refusal carries a typed code
 * (lib/moneySettingsContract). A change is announced only when the server's
 * reply carries the stored revision; anything else is said to be unconfirmed.
 *
 * A mock gateway is used only when a development preview asks for it
 * (?preview=money-settings-mock) and never in a production build.
 */

/**
 * Convert a `datetime-local` value into an ISO-8601 instant carrying an
 * explicit offset. Returns undefined for an empty input so the backend uses "now".
 */
function localInputToIso(value) {
    const text = String(value || '').trim();
    if (!text) return undefined;
    const when = new Date(text);
    if (Number.isNaN(when.getTime())) return undefined;
    return when.toISOString();
}

/** @param {string | null | undefined} iso */
const at = (iso) => (iso ? momentText(iso) : null);

const SOURCE_LABEL = { revision: 'Set by an admin', owner_decision: 'Owner decision', documented_default: 'Default', default: 'Default', unset: 'Not set', mock: 'Mock' };
/** A revision's standing, in words. */
const REVISION_STATUS = { active: 'Active', scheduled: 'Scheduled', superseded: 'Superseded' };
/** A table cell that holds more than one line. */
const CELL = { paddingTop: 12, paddingBottom: 12, verticalAlign: 'top' };
/** A server code as words, for a value the server names in its own terms. @param {string} v */
const sentence = (v) => { const s = String(v).toLowerCase().replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };

export default function MoneySettings() {
    const { user } = useAuth();
    const previewMock = useMemo(() => {
        if (typeof window === 'undefined') return false;
        const params = new URLSearchParams(window.location.search);
        return params.get('preview') === 'money-settings-mock';
    }, []);

    const gateway = useMemo(() => {
        try {
            return resolveMoneySettingsGateway({
                mode: previewMock ? MONEY_SETTINGS_MODE.MOCK : MONEY_SETTINGS_MODE.LIVE,
                client: moneySettingsClient,
                isProduction: Boolean(import.meta.env?.PROD),
            });
        } catch {
            return resolveMoneySettingsGateway({ mode: MONEY_SETTINGS_MODE.LIVE, client: null });
        }
    }, [previewMock]);

    const [snapshot, setSnapshot] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState(null);
    const [confirmation, setConfirmation] = useState(null);
    const [saveError, setSaveError] = useState(null);
    // A save refused because the setting changed meanwhile: said above the
    // table, which now shows the current value.
    const [staleNotice, setStaleNotice] = useState(/** @type {string | null} */ (null));
    const [saved, setSaved] = useState(/** @type {null | { label: string, text: string }} */ (null));
    const [saving, setSaving] = useState(false);
    // The second factor the server asks for each write: the authenticator
    // code, or the password of an account without one (middleware/require2FA).
    const [factorMode, setFactorMode] = useState(/** @type {'totp' | 'password'} */ ('totp'));
    const [factor, setFactor] = useState('');
    const [historyFor, setHistoryFor] = useState(null);
    const [historyRows, setHistoryRows] = useState(null);
    const [historyError, setHistoryError] = useState(null);
    // A write the server refused for want of the right: no more write controls.
    const [writeRefused, setWriteRefused] = useState(/** @type {string | null} */ (null));
    // One save at a time: a second press while the first is out does nothing.
    const saveGate = useGate();

    // The backend requires money.settings.view for the read. Fail closed here
    // too: without a user, or without the permission, no GET is issued at all —
    // a 403 is then never mistaken for an empty settings list.
    const permitted = canViewMoneySettings(user);

    const load = useCallback(async () => {
        if (!permitted) {
            setSnapshot(null);
            setError(null);
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const data = await gateway.get();
            setSnapshot(data);
        } catch (err) {
            setSnapshot(null);
            // A 403 stays an authorization failure, not an empty snapshot.
            setError(
                err?.statusCode === 403
                    ? 'The server refused: viewing money settings needs the money.settings.view permission.'
                    : err?.message || 'Money settings are unavailable.',
            );
        } finally {
            setLoading(false);
        }
    }, [gateway, permitted]);

    useEffect(() => { load(); }, [load]);

    const model = buildMoneySettingsModel({ admin: user, snapshot, mode: gateway.mode, error });
    const canWrite = model.canWrite && !writeRefused;
    const settings = model.settings.map((s) => (writeRefused ? { ...s, editable: false, reason: s.reason || 'The server refused a change from this account.' } : s));

    const beginEdit = (setting) => {
        setEditing(setting);
        setSaveError(null);
        setSaved(null);
        setStaleNotice(null);
        setFactor('');
        // "Takes effect" starts empty: empty means now, as the server decides
        // it when the change arrives. A time filled in when the form opened
        // would backdate the change, and could slip it in before a
        // colleague's save made in between.
        setConfirmation(newConfirmation(setting.key, setting.rawValue ?? ''));
    };

    const onValueChange = (raw) => {
        setConfirmation((prev) => (prev ? buildConfirmation(prev.key, raw, prev.effectiveFrom, prev.note) : prev));
    };

    const onEffectiveChange = (effectiveFrom) => {
        setConfirmation((prev) => (prev ? { ...prev, effectiveFrom } : prev));
    };

    const onNoteChange = (note) => {
        setConfirmation((prev) => (prev ? { ...prev, note } : prev));
    };

    const confirm = () => saveGate.run(save);
    const save = async () => {
        if (!confirmation || !canWrite) return;
        const validated = validateSettingValue(confirmation.key, confirmation.rawValue);
        if (!validated.ok) return;
        if (!confirmation.note || !confirmation.note.trim()) {
            setSaveError('A reason is required before saving a money setting.');
            return;
        }
        const when = localInputToIso(confirmation.effectiveFrom);
        const timeProblem = effectiveTimeProblem(when);
        if (timeProblem) {
            setSaveError(timeProblem);
            return;
        }
        const live = gateway.mode === MONEY_SETTINGS_MODE.LIVE;
        if (live && !factor.trim()) {
            setSaveError(factorMode === 'totp' ? 'Enter your authenticator code to confirm this change.' : 'Enter your password to confirm this change.');
            return;
        }
        setSaving(true);
        setSaveError(null);
        const startedAt = Date.now();
        try {
            const res = await gateway.update(confirmation.key, {
                value: validated.value,
                effectiveFrom: when,
                note: confirmation.note.trim(),
                factor: live ? (factorMode === 'totp' ? { totpToken: factor } : { password: factor }) : undefined,
                // The version of the setting this admin was looking at.
                expectedRevisionId: editing?.headRevisionId,
            });
            const stored = readMoneySettingSave(res);
            if (gateway.mode === MONEY_SETTINGS_MODE.LIVE && !stored) {
                // A success status without the stored revision is not a confirmation.
                setSaveError('The change could not be confirmed. Check History before retrying.');
                await load();
                return;
            }
            const label = editing?.label || confirmation.key;
            setSaved({
                label,
                text: stored
                    ? `${displayValue(stored.key, stored.value)} ${stored.scheduled ? `will take effect ${at(stored.effectiveFrom) || 'later'}` : 'is in force now'}.`
                    : `${confirmation.displayValue} (mock gateway).`,
            });
            setEditing(null);
            setConfirmation(null);
            await load();
        } catch (err) {
            if (err?.code === '2FA_REQUIRED') setFactorMode('totp');
            if (err?.code === 'PASSWORD_REQUIRED') setFactorMode('password');
            // A permission refusal comes before anything is stored: say so plainly.
            if (err?.statusCode === 403) {
                setWriteRefused('Changing money settings needs the money.settings.write permission.');
                setSaveError('The server refused: changing money settings needs the money.settings.write permission. Nothing was saved.');
                return;
            }
            // A confirmed refusal closes the loop; an UNCONFIRMED outcome keeps
            // the dialog and the last authoritative snapshot visible, because
            // claiming "not saved" would be as false as claiming "saved".
            const unconfirmed = err?.code === 'MONEY_SETTINGS_UNCONFIRMED';
            const changedMeanwhile = err?.code === 'MONEY_SETTING_CHANGED_MEANWHILE';
            if (unconfirmed || err?.code === 'TOTP_REPLAYED' || changedMeanwhile) {
                // The answer may have been lost after the server stored the
                // change (a browser resends a request whose connection dropped,
                // code and all, and the server refuses the repeat as a used
                // code). The server keeps no guard against a second write of
                // the same change, so look in its history before offering a
                // retry that would record it twice.
                const landed = await findStoredRevision(confirmation.key, validated.value, confirmation.note.trim(), startedAt);
                if (landed) {
                    setSaved({
                        label: editing?.label || confirmation.key,
                        text: `${displayValue(landed.key, landed.value)} ${landed.status === 'scheduled' ? `will take effect ${at(landed.effectiveFrom) || 'later'}` : 'is in force now'}. The answer to the save was lost on the way back; the history shows it was stored, so it was not sent again.`,
                    });
                    setEditing(null);
                    setConfirmation(null);
                    await load();
                    return;
                }
            }
            if (changedMeanwhile) {
                // Someone else's change is the newest now: show it, and let
                // this admin decide again from the current value.
                setEditing(null);
                setConfirmation(null);
                setStaleNotice(`${editing?.label || confirmation.key}: ${err.message}`);
                await load();
                return;
            }
            setSaveError(
                err?.message
                    || (unconfirmed
                        ? 'The change could not be confirmed. Check History before retrying.'
                        : 'The change was not saved.'),
            );
        } finally {
            // A code or password is good for one try: whatever the outcome,
            // it is cleared, as the Fee Lab does.
            setFactor('');
            setSaving(false);
        }
    };

    /**
     * The revision this admin's save stored, if the server's history has it:
     * the same value and reason, recorded since the save began (a few minutes'
     * grace for clocks that disagree). Null when it is not there or the
     * history cannot be read.
     */
    const findStoredRevision = async (key, value, note, startedAt) => {
        try {
            const rows = await gateway.history(key);
            if (!Array.isArray(rows)) return null;
            return rows.find((row) => row
                && String(row.value) === String(value)
                && (row.reason || '') === note
                && (!row.createdAt || Date.parse(row.createdAt) >= startedAt - 5 * 60_000)) || null;
        } catch {
            return null;
        }
    };

    const openHistory = async (key) => {
        setHistoryFor(key);
        setHistoryRows(null);
        setHistoryError(null);
        try {
            const rows = await gateway.history(key);
            setHistoryRows(Array.isArray(rows) ? rows : []);
        } catch (err) {
            setHistoryError(err?.message || 'History is unavailable.');
        }
    };

    const showing = !model.denied && !model.unavailable;
    const adminSet = settings.filter((s) => s.source === 'revision').length;

    return (
        <div>
            <PageHead
                title="Money settings"
                lede={`${usdcOn() ? 'Quote lifetimes, FX spreads' : 'Quote lifetimes'} and the step-up threshold: exact values, each change with a reason and a time it takes effect.`}
                actions={!model.denied ? (
                    <>
                        {model.mode === MONEY_SETTINGS_MODE.MOCK && <Tag tone="warn">Mock data, not the live service</Tag>}
                        <Button icon={RefreshCw} onClick={load} loading={loading && !!snapshot}>Refresh</Button>
                    </>
                ) : null}
            />

            {!model.denied && (
                <section className="i-section">
                    <div className="i-stat-row">
                        <StatCard label="Settings" value={showing ? settings.length.toLocaleString() : null} icon={ListChecks} loading={loading && !snapshot} failed={!loading && model.unavailable} />
                        <StatCard label="Set by an admin" value={showing ? adminSet.toLocaleString() : null} hint="The rest use their documented default" icon={UserCog} loading={loading && !snapshot} failed={!loading && model.unavailable} />
                        <StatCard label="Your access" value={canWrite ? 'Can change' : 'Read only'} hint={canWrite ? 'money.settings.write' : writeRefused || whyNot(user, 'money.settings.write') || 'money.settings.write not granted'} icon={KeyRound} />
                    </div>
                </section>
            )}

            {model.denied && (
                <section className="i-section">
                    <Card>
                        <Empty icon={KeyRound} title="Money settings are not available to this account."
                               body="Viewing them needs the money.settings.view permission. Nothing was requested and nothing is shown." />
                    </Card>
                </section>
            )}

            {!model.denied && !loading && model.unavailable && (
                <section className="i-section">
                    <Failed
                        title="Money settings could not be loaded just now."
                        body={`${model.errorText || 'No money-settings service is connected here.'} Nothing is shown rather than invented values.`}
                        onRetry={load}
                    />
                </section>
            )}

            {saved && (
                <section className="i-section">
                    <div className="i-banner i-banner--go" role="status" style={{ alignItems: 'center' }}>
                        <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden style={{ marginTop: 0 }} />
                        <span className="i-banner__body" style={{ color: 'var(--text)' }}>{`Saved, as the server confirmed: ${saved.label}: ${saved.text}`}</span>
                        <Button variant="ghost" size="sm" icon={X} aria-label="Dismiss" onClick={() => setSaved(null)} />
                    </div>
                </section>
            )}

            {staleNotice && (
                <section className="i-section">
                    <Failed inline title={staleNotice} />
                </section>
            )}

            {editing && confirmation && (
                <section className="i-section">
                    <Card>
                        <CardHead><CardTitle>{`Change ${editing.label}`}</CardTitle></CardHead>
                        <CardBody className="grid gap-4">
                            <div className="i-grid-2">
                                <Field label="New value" hint={editing.boundHint} error={confirmation.error || undefined}>
                                    {({ id }) => <Input id={id} value={confirmation.rawValue} onChange={(e) => onValueChange(e.target.value)} />}
                                </Field>
                                <Field label="Takes effect" hint="Empty: at once, when the server receives it. A later time schedules it.">
                                    {({ id }) => <Input id={id} type="datetime-local" value={confirmation.effectiveFrom} onChange={(e) => onEffectiveChange(e.target.value)} />}
                                </Field>
                            </div>
                            <Field label="Reason (required, kept in the audit trail)">
                                {({ id }) => <Input id={id} value={confirmation.note} onChange={(e) => onNoteChange(e.target.value)} placeholder="Why this change is being made" />}
                            </Field>
                            {gateway.mode === MONEY_SETTINGS_MODE.LIVE && (
                                <div className="flex items-start gap-3 flex-wrap">
                                    <Field label={factorMode === 'totp' ? 'Authenticator code' : 'Your password'} hint="Every money-setting change is confirmed by you, and audited.">
                                        {({ id }) => <Input id={id} className="w-48" type={factorMode === 'totp' ? 'text' : 'password'} autoComplete="off"
                                            inputMode={factorMode === 'totp' ? 'numeric' : undefined} value={factor} onChange={(e) => setFactor(e.target.value)} />}
                                    </Field>
                                    <Button variant="ghost" size="sm" style={{ marginTop: 26 }}
                                        onClick={() => { setFactor(''); setFactorMode((m) => (m === 'totp' ? 'password' : 'totp')); }}>
                                        {factorMode === 'totp' ? 'Use my password instead' : 'Use an authenticator code'}
                                    </Button>
                                </div>
                            )}
                            <dl className="i-kv" style={{ background: 'var(--surface-sunk)', borderRadius: 'var(--r4)', padding: '14px 16px' }}>
                                <dt>New value</dt><dd className="i-num">{confirmation.displayValue || '—'}</dd>
                                <dt>Takes effect</dt><dd>{confirmation.effectiveFrom ? at(localInputToIso(confirmation.effectiveFrom)) : 'Immediately'}</dd>
                                <dt>Reason</dt><dd>{confirmation.note || '—'}</dd>
                            </dl>
                            {saveError && <Failed inline title={saveError} />}
                            <div className="flex gap-2">
                                <Button variant="primary" onClick={confirm} loading={saving} disabled={!canWrite || !confirmation.valid || (gateway.mode === MONEY_SETTINGS_MODE.LIVE && !factor.trim())}>Save change</Button>
                                <Button variant="ghost" disabled={saving} onClick={() => { setEditing(null); setConfirmation(null); setSaveError(null); setFactor(''); }}>Cancel</Button>
                            </div>
                        </CardBody>
                    </Card>
                </section>
            )}

            {showing && model.groups.map((group) => (
                <section className="i-section" key={group}>
                    <div className="i-section__head">
                        <div><h2 className="i-h2">{group}</h2></div>
                    </div>
                    <Card>
                        <div className="i-table-wrap">
                            <table className="i-table" style={{ tableLayout: 'fixed', minWidth: 880 }}>
                                {/* The same columns in every group, so the tables line up. */}
                                <colgroup>
                                    <col />
                                    <col style={{ width: 160 }} />
                                    <col style={{ width: 190 }} />
                                    <col style={{ width: 140 }} />
                                    <col style={{ width: 210 }} />
                                </colgroup>
                                <thead>
                                    <tr>
                                        <th>Setting</th>
                                        <th data-numeric>In force</th>
                                        <th>Since</th>
                                        <th>Source</th>
                                        <th aria-label="Actions" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {settings.filter((s) => s.group === group).map((setting) => (
                                        <tr key={setting.key}>
                                            <td style={CELL}>
                                                <div style={{ color: 'var(--text)', fontWeight: 500 }}>{setting.label}</div>
                                                <div className="i-small">{setting.description}</div>
                                                <div className="i-small">{setting.boundHint}</div>
                                            </td>
                                            <td data-numeric style={CELL}>
                                                {setting.ownerDecision && !setting.editable ? `${sentence(setting.ownerDecision)} (owner decision)` : setting.display}
                                            </td>
                                            <td style={CELL}>{at(setting.effectiveFrom) || '—'}</td>
                                            <td style={CELL}>{SOURCE_LABEL[setting.source] || (setting.source ? sentence(setting.source) : '—')}</td>
                                            <td style={{ ...CELL, paddingTop: 8, textAlign: 'right' }}>
                                                <div className="inline-flex items-center gap-1">
                                                    {setting.editable && (
                                                        <Button size="sm" onClick={() => beginEdit({ ...setting, rawValue: '' })}>Change</Button>
                                                    )}
                                                    <Button size="sm" variant="ghost" icon={History} onClick={() => openHistory(setting.key)}>History</Button>
                                                </div>
                                                {!setting.editable && setting.reason && (
                                                    <div className="i-small mt-1 max-w-[16rem] ml-auto whitespace-normal">{setting.reason}</div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </section>
            ))}

            {showing && historyFor && (
                <section className="i-section">
                    <div className="i-section__head">
                        <div>
                            <h2 className="i-h2">{`History of ${MONEY_SETTING_META[historyFor]?.label || historyFor}`}</h2>
                            <p className="i-section__lede">Every revision, newest first; a scheduled one is marked as such.</p>
                        </div>
                        <Button size="sm" variant="ghost" icon={X} onClick={() => setHistoryFor(null)}>Close</Button>
                    </div>
                    <Card>
                        <CardBody style={!historyError && historyRows?.length ? { paddingTop: 8, paddingBottom: 8 } : undefined}>
                            {historyError ? <Failed inline title={`History could not be loaded: ${historyError}`} onRetry={() => openHistory(historyFor)} />
                                : historyRows === null ? <div className="i-skel" style={{ height: 48 }} />
                                : historyRows.length === 0 ? <Empty icon={History} title="No admin has changed this setting." body="It still has its documented default." />
                                : (
                                    <ul className="i-rows" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                                        {historyRows.map((row, i) => (
                                            <li key={`${row.key}-${i}`} className="i-row">
                                                <div className="i-row__main">
                                                    <span className="i-row__title i-num">{displayValue(row.key, row.value)}</span>
                                                    <span className="i-row__meta">
                                                        {`From ${at(row.effectiveFrom) || 'a time not stated'}`}
                                                        {row.updatedBy?.adminName ? ` · by ${row.updatedBy.adminName}` : ''}
                                                    </span>
                                                    {row.reason && <span className="i-row__meta">{`Reason: ${row.reason}`}</span>}
                                                </div>
                                                <div className="i-row__end">
                                                    <Tag tone={row.status === 'active' ? 'ok' : row.status === 'scheduled' ? 'info' : 'neutral'}>
                                                        {REVISION_STATUS[row.status || 'superseded'] || sentence(row.status)}
                                                    </Tag>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                        </CardBody>
                    </Card>
                </section>
            )}

            {showing && (
                <section className="i-section">
                    <div className="i-section__head">
                        <div>
                            <h2 className="i-h2">Rollout flags</h2>
                            <p className="i-section__lede">For reading only: they are changed by the backend release process, never from this portal.</p>
                        </div>
                    </div>
                    <Card>
                        <CardBody style={{ paddingTop: 8, paddingBottom: 8 }}>
                            <ul className="i-rows" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                                {model.flags.map((flag) => (
                                    <li key={flag.key} className="i-row">
                                        <div className="i-row__main">
                                            <span className="i-row__title">{flag.label}</span>
                                            <span className="i-row__meta">{flag.explanation}</span>
                                        </div>
                                        <div className="i-row__end">
                                            <Tag tone={flag.value === true ? 'warn' : 'neutral'}>
                                                {flag.value === true ? 'On' : flag.value === false ? 'Off' : 'Not known'}
                                            </Tag>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </CardBody>
                    </Card>
                </section>
            )}
        </div>
    );
}

export { MONEY_SETTING_META, describeBound, editableState };
