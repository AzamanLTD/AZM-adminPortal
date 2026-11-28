import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronDown, ChevronRight, Download, FlaskConical, RotateCcw, Save, Send, Upload } from 'lucide-react';
import {
    AXIS, Button, Card, CardBody, CardHead, CardTitle, ChartTooltip, EmptyState, Field, GRID, Input,
    KpiCard, Modal, PageHeader, Segmented, Tag, Textarea,
} from '@/components/forge';
import { feeLab as feeLabClient } from '@/lib/api';
import {
    ROLES, UNITS,
    bpsToPercent, buildPublishRequest, compareScenario, deleteScenario, diffValues, examplesFor,
    formatUsdc, formatValue, liveValues, loadScenarios, makeScenario, mergeValues, parseScenario,
    percentToBps, publishErrorCopy, ruleFor, saveScenario, applyScenario, validateParamValue, volumeFor,
} from '@/lib/feeLabModel';

/**
 * Fee Lab: every point where Azaman charges (or could charge), what it earned
 * in the period, what today's settings and a draft would earn, and a guarded
 * publish that changes the live app (fees.manage + a second factor; the
 * server refuses if anyone changed a value meanwhile).
 *
 * Nothing here invents data: volumes and booked revenue come from the server;
 * a fee the app does not charge yet has no volume until you assume one.
 */

const PERIODS = [{ value: '7d', label: '7 days' }, { value: '30d', label: '30 days' }, { value: '90d', label: '90 days' }];
const HORIZONS = [{ value: 'month', label: 'Per month' }, { value: 'year', label: 'Per year' }];
const STATUS_TAG = { LIVE: { tone: 'ok', label: 'Charged today' }, MODELED: { tone: 'info', label: 'Not charged today' } };
const RULE_TAG = { tone: 'neutral', label: 'Rule in effect' };
// Short names for the chart's axis (the cards use the full ones).
const FLOW_SHORT = { MARKETPLACE: 'Marketplace', WALLET: 'Wallet', P2P: 'P2P', SAVINGS: 'Savings', BUSINESS: 'Business', EXCHANGE: 'Exchange' };

/** $1.2k / $850 for an axis. @param {number} v */
const axisUsdc = (v) => (Math.abs(v) >= 1000 ? `$${Number((v / 1000).toFixed(1))}k` : `$${Math.round(v)}`);

/** @param {unknown} v */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export default function FeeLab() {
    const queryClient = useQueryClient();
    const [period, setPeriod] = useState('30d');
    const [horizon, setHorizon] = useState('month');
    const [growthText, setGrowthText] = useState('0');
    /** @type {[Record<string, number|string>, Function]} */
    const [draft, setDraft] = useState(/** @type {Record<string, number|string>} */ ({}));
    /** @type {[Record<string, string>, Function]} */
    const [inputErrors, setInputErrors] = useState(/** @type {Record<string, string>} */ ({}));
    /** @type {[Record<string, {count: number, avgUsdc: number}>, Function]} */
    const [assumed, setAssumed] = useState(/** @type {Record<string, {count: number, avgUsdc: number}>} */ ({}));
    const [flowFilter, setFlowFilter] = useState('ALL');

    const overview = useQuery({
        queryKey: ['admin', 'fee-lab', period],
        queryFn: () => feeLabClient.get(period),
        staleTime: 60_000,
    });
    const history = useQuery({ queryKey: ['admin', 'fee-lab', 'history'], queryFn: () => feeLabClient.history() });

    const data = overview.data?.data;
    const catalog = useMemo(() => data?.catalog || [], [data]);
    const live = useMemo(() => liveValues(catalog), [catalog]);
    const values = useMemo(() => mergeValues(live, draft), [live, draft]);
    const growthPct = Number.isFinite(Number(growthText)) ? Number(growthText) : 0;
    const opts = { periodDays: data?.periodDays || 30, horizon, growthPct };
    const assumptions = useMemo(() => ({ growthPct, horizon, volumes: assumed }), [growthPct, horizon, assumed]);
    const cmp = useMemo(
        () => (data ? compareScenario(catalog, live, draft, data.volumes, assumptions, opts) : null),
        [data, catalog, live, draft, assumptions, horizon, growthPct],
    );
    const diff = useMemo(() => diffValues(catalog, live, draft), [catalog, live, draft]);
    const booked = useMemo(
        () => Object.values(data?.actuals || {}).reduce((s, a) => s + num(/** @type {any} */ (a).revenueUsdc), 0),
        [data],
    );

    /** @param {object} param @param {string} key @param {unknown} raw */
    const setValue = (param, key, raw) => {
        const parsed = /** @type {any} */ (param).unit === UNITS.BPS ? percentToBps(String(raw)) : raw;
        if (parsed === null || parsed === '') {
            setDraft((/** @type {Record<string, any>} */ d) => { const n = { ...d }; delete n[key]; return n; });
            setInputErrors((/** @type {Record<string, string>} */ e) => { const n = { ...e }; delete n[key]; return n; });
            return;
        }
        const verdict = validateParamValue(/** @type {any} */ (param), parsed);
        if (!verdict.ok) {
            setInputErrors((/** @type {Record<string, string>} */ e) => ({ ...e, [key]: /** @type {any} */ (verdict).message }));
            return;
        }
        setInputErrors((/** @type {Record<string, string>} */ e) => { const n = { ...e }; delete n[key]; return n; });
        setDraft((/** @type {Record<string, any>} */ d) => ({ ...d, [key]: /** @type {any} */ (verdict).value }));
    };

    if (overview.isLoading) {
        return <div className="p-6"><PageHeader title="Fee Lab" subtitle="Loading every charge point…" meta={null} actions={null} /></div>;
    }
    if (overview.isError || !data) {
        const err = /** @type {any} */ (overview.error);
        return (
            <div className="p-6">
                <PageHeader title="Fee Lab" subtitle={null} meta={null} actions={null} />
                <EmptyState
                    secondary={null}
                    title={err?.statusCode === 403 ? 'You need fee permissions' : 'The Fee Lab could not load'}
                    body={err?.statusCode === 403 ? 'Ask a super admin for fees.manage.' : (err?.message || 'Try again in a moment.')}
                    primary={<Button onClick={() => overview.refetch()}>Try again</Button>}
                />
            </div>
        );
    }

    const flows = data.flows || [];
    const shownFlows = flowFilter === 'ALL' ? flows : flows.filter((/** @type {any} */ f) => f.id === flowFilter);
    const per = horizon === 'year' ? 'per year' : 'per month';
    const chartData = (cmp?.flows || []).map((f) => ({
        flow: /** @type {Record<string, string>} */ (FLOW_SHORT)[f.flow] || (flows.find((/** @type {any} */ x) => x.id === f.flow) || { label: f.flow }).label,
        Today: Number(f.currentUsdc.toFixed(2)),
        Scenario: Number(f.scenarioUsdc.toFixed(2)),
    }));

    return (
        <div className="p-6 space-y-5">
            <PageHeader
                title="Fee Lab"
                subtitle="Every place Azaman charges, what it earned, and what a change would earn. Publishing changes the live app."
                meta={null}
                actions={<Segmented ariaLabel="Period" options={PERIODS} value={period} onChange={(/** @type {string} */ v) => setPeriod(v)} />}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <KpiCard label={`Booked in the last ${data.periodDays} days`} value={booked} format={formatUsdc} />
                <KpiCard label={`Today's settings, ${per}`} value={cmp ? cmp.currentUsdc : 0} format={formatUsdc} />
                <KpiCard label={`This scenario, ${per}`} value={cmp ? cmp.scenarioUsdc : 0} format={formatUsdc} />
                <KpiCard
                    label="Change"
                    value={cmp ? cmp.deltaUsdc : 0}
                    format={formatUsdc}
                    delta={cmp ? cmp.deltaUsdc : 0}
                    deltaLabel={cmp && cmp.currentUsdc > 0 ? `${((cmp.deltaUsdc / cmp.currentUsdc) * 100).toFixed(1)}%` : '—'}
                />
            </div>

            <Card>
                <CardHead>
                    <CardTitle>Where the money comes from</CardTitle>
                    <div className="flex items-center gap-3">
                        <Segmented ariaLabel="Horizon" options={HORIZONS} value={horizon} onChange={(/** @type {string} */ v) => setHorizon(v)} />
                        <label className="flex items-center gap-2 text-sm text-ink-2">
                            Growth
                            <span className="inline-block w-20">
                                <Input inputMode="decimal" value={growthText}
                                       onChange={(e) => setGrowthText(e.target.value)} aria-label="Volume growth in percent" />
                            </span>
                            %
                        </label>
                    </div>
                </CardHead>
                <CardBody>
                    {chartData.length === 0 ? (
                        <p className="text-sm text-ink-3">No volume in this period yet.</p>
                    ) : (
                        <div style={{ height: 280 }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                                    <CartesianGrid {...GRID} />
                                    <XAxis dataKey="flow" {...AXIS} interval={0} />
                                    <YAxis {...AXIS} tickFormatter={axisUsdc} width={56} />
                                    <Tooltip content={(/** @type {any} */ p) => <ChartTooltip {...p} format={formatUsdc} />} cursor={{ fill: 'var(--f-line)' }} />
                                    <Legend />
                                    <Bar dataKey="Today" fill="var(--f-ink-400)" radius={[3, 3, 0, 0]} />
                                    <Bar dataKey="Scenario" fill="var(--az-orange, #f97316)" radius={[3, 3, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                    <p className="mt-2 text-xs text-ink-3">
                        Projected from the last {data.periodDays} days of real volume{growthPct ? `, grown ${growthPct}%` : ''}.
                        Each fee is applied to the average transaction in each size band, so minimums and caps count per transaction.
                    </p>
                </CardBody>
            </Card>

            <SpreadTable rows={cmp?.rows || []} catalog={catalog} per={per} />

            <ScenarioBar
                catalog={catalog}
                draft={draft}
                assumptions={assumptions}
                onLoad={(/** @type {any} */ scenario) => {
                    const { draft: next, dropped } = applyScenario(catalog, scenario);
                    setDraft(next);
                    setInputErrors({});
                    setAssumed(scenario.assumptions?.volumes || {});
                    setGrowthText(String(scenario.assumptions?.growthPct ?? 0));
                    if (scenario.assumptions?.horizon && scenario.assumptions.horizon !== 'period') setHorizon(scenario.assumptions.horizon);
                    toast.success(`Loaded "${scenario.name}"${dropped.length ? ` (${dropped.length} value${dropped.length === 1 ? '' : 's'} skipped)` : ''}`);
                }}
                onReset={() => { setDraft({}); setInputErrors({}); setAssumed({}); setGrowthText('0'); }}
            />

            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Flows">
                {[{ id: 'ALL', label: 'All flows' }, ...flows].map((/** @type {any} */ f) => (
                    <Button key={f.id} size="sm" variant={flowFilter === f.id ? 'primary' : 'outline'} onClick={() => setFlowFilter(f.id)}>
                        {f.label}
                    </Button>
                ))}
            </div>

            {shownFlows.map((/** @type {any} */ flow) => (
                <Card key={flow.id}>
                    <CardHead><CardTitle>{flow.label}</CardTitle></CardHead>
                    <CardBody className="space-y-4">
                        {catalog.filter((/** @type {any} */ p) => p.flow === flow.id).map((/** @type {any} */ point) => (
                            <PointCard
                                key={point.id}
                                point={point}
                                values={values}
                                live={live}
                                draft={draft}
                                errors={inputErrors}
                                row={cmp?.rows.find((r) => r.id === point.id) || null}
                                volume={data.volumes[point.id] || null}
                                volumeError={data.volumeErrors?.[point.id] || null}
                                actuals={data.actuals}
                                periodDays={data.periodDays}
                                per={per}
                                assumed={assumed[point.id] || null}
                                onValue={setValue}
                                onAssume={(/** @type {any} */ a) => setAssumed((/** @type {Record<string, any>} */ s) => {
                                    const n = { ...s };
                                    if (a) n[point.id] = a; else delete n[point.id];
                                    return n;
                                })}
                            />
                        ))}
                    </CardBody>
                </Card>
            ))}

            <PublishPanel
                diff={diff}
                hasErrors={Object.keys(inputErrors).length > 0}
                onPublished={(/** @type {any} */ result) => {
                    const done = new Set((result?.published || []).map((/** @type {any} */ p) => p.key));
                    setDraft((/** @type {Record<string, any>} */ d) => Object.fromEntries(Object.entries(d).filter(([k]) => !done.has(k))));
                    queryClient.invalidateQueries({ queryKey: ['admin', 'fee-lab'] });
                }}
                onReload={() => queryClient.invalidateQueries({ queryKey: ['admin', 'fee-lab'] })}
            />

            <HistoryCard query={history} catalog={catalog} />
        </div>
    );
}

// ── the profit spread, point by point ───────────────────────────────────────

/** @param {{rows: any[], catalog: any[], per: string}} props */
function SpreadTable({ rows, catalog, per }) {
    const sorted = [...rows].sort((a, b) => b.scenarioUsdc - a.scenarioUsdc);
    if (!sorted.length) return null;
    return (
        <Card>
            <CardHead><CardTitle>Profit spread by charge point ({per})</CardTitle></CardHead>
            <CardBody className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="text-left text-ink-3">
                        <tr>
                            <th className="py-2 pr-3 font-medium">Charge point</th>
                            <th className="py-2 pr-3 font-medium">Status</th>
                            <th className="py-2 pr-3 font-medium text-right">Today</th>
                            <th className="py-2 pr-3 font-medium text-right">Scenario</th>
                            <th className="py-2 pr-3 font-medium text-right">Change</th>
                            <th className="py-2 font-medium text-right">Take rate</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sorted.map((r) => {
                            const point = catalog.find((p) => p.id === r.id);
                            const tag = STATUS_TAG[/** @type {'LIVE'|'MODELED'} */ (point?.status)] || STATUS_TAG.LIVE;
                            return (
                                <tr key={r.id} className="border-t border-line">
                                    <td className="py-2 pr-3">{r.name}{r.assumed ? <span className="text-ink-3"> · assumed volume</span> : null}</td>
                                    <td className="py-2 pr-3"><Tag tone={tag.tone}>{tag.label}</Tag></td>
                                    <td className="py-2 pr-3 text-right f-num">{formatUsdc(r.currentUsdc)}</td>
                                    <td className="py-2 pr-3 text-right f-num">{formatUsdc(r.scenarioUsdc)}</td>
                                    <td className={`py-2 pr-3 text-right f-num ${r.deltaUsdc > 0 ? 'text-ok' : r.deltaUsdc < 0 ? 'text-bad' : 'text-ink-3'}`}>
                                        {r.deltaUsdc === 0 ? '—' : `${r.deltaUsdc > 0 ? '+' : ''}${formatUsdc(r.deltaUsdc)}`}
                                    </td>
                                    <td className="py-2 text-right f-num">{r.scenarioTakeRateBps == null ? '—' : formatValue(UNITS.BPS, r.scenarioTakeRateBps)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </CardBody>
        </Card>
    );
}

// ── one charge point ─────────────────────────────────────────────────────────

/**
 * @param {{point: any, values: Record<string, any>, live: Record<string, any>, draft: Record<string, any>,
 *   errors: Record<string, string>, row: any, volume: any, volumeError: string|null, actuals: Record<string, any>,
 *   periodDays: number, per: string, assumed: {count: number, avgUsdc: number}|null,
 *   onValue: (param: any, key: string, raw: unknown) => void, onAssume: (a: any) => void}} props
 */
function PointCard({ point, values, live, draft, errors, row, volume, volumeError, actuals, periodDays, per, assumed, onValue, onAssume }) {
    const [open, setOpen] = useState(false);
    const policyOnly = point.params.every((/** @type {any} */ p) => p.role === ROLES.POLICY);
    const tag = policyOnly ? RULE_TAG : (STATUS_TAG[/** @type {'LIVE'|'MODELED'} */ (point.status)] || STATUS_TAG.LIVE);
    const bookedHere = (point.revenueSources || []).reduce((s, /** @type {string} */ src) => s + num(actuals?.[src]?.revenueUsdc), 0);
    const showAssume = !policyOnly && (!point.hasVolume || point.status === 'MODELED');
    const v = volumeFor(point.id, volume ? { [point.id]: volume } : {}, {}, { periodDays, cadence: point.cadence });
    const firstSegment = point.params.find((/** @type {any} */ p) => p.segment && p.segment !== '*')?.segment ?? null;
    const exampleRule = ruleFor(point, values, firstSegment);

    return (
        <div className="rounded-lg border border-line p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-ink">{point.name}</h3>
                        <Tag tone={tag.tone}>{tag.label}</Tag>
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{point.summary}</p>
                    <p className="mt-1 text-xs text-ink-3">{point.when}{point.payer && point.payer !== '—' ? ` · Paid by: ${point.payer}` : ''}</p>
                </div>
                {!policyOnly && row && (
                    <div className="text-right">
                        <div className="text-xs text-ink-3">{per}</div>
                        <div className="f-num text-ink">{formatUsdc(row.currentUsdc)} → <span className="font-semibold">{formatUsdc(row.scenarioUsdc)}</span></div>
                        {point.revenueSources?.length > 0 && (
                            <div className="text-xs text-ink-3">Booked in {periodDays} days: {formatUsdc(bookedHere)}</div>
                        )}
                    </div>
                )}
            </div>

            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {point.params.map((/** @type {any} */ param) => (
                    <ParamInput key={param.key} param={param} value={values[param.key]} liveValue={live[param.key]}
                                changed={Object.prototype.hasOwnProperty.call(draft, param.key)}
                                error={errors[param.key]} onChange={(/** @type {unknown} */ raw) => onValue(param, param.key, raw)} />
                ))}
            </div>

            {!policyOnly && (
                <div className="mt-3 text-xs text-ink-3">
                    {volumeError
                        ? <span className="text-warn">Volume unavailable for this period.</span>
                        : point.hasVolume
                            ? <>Last {periodDays} days: {Math.round(v.count).toLocaleString()} {point.cadence === 'monthly' ? 'businesses' : 'transactions'}, {formatUsdc(v.volumeUsdc)}.</>
                            : <>No data for this one yet.</>}
                </div>
            )}

            {showAssume && (
                <AssumeVolume assumed={assumed} monthly={point.cadence === 'monthly'} onChange={onAssume} />
            )}

            <button type="button" className="mt-3 flex items-center gap-1 text-xs text-ink-2" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} When it comes back, caveats and examples
            </button>
            {open && (
                <div className="mt-2 space-y-2 text-sm">
                    {point.refunds?.length > 0 && (
                        <ul className="list-disc pl-5 text-ink-2">{point.refunds.map((/** @type {string} */ t) => <li key={t}>{t}</li>)}</ul>
                    )}
                    {point.caveats?.length > 0 && (
                        <ul className="list-disc pl-5 text-warn">{point.caveats.map((/** @type {string} */ t) => <li key={t}>{t}</li>)}</ul>
                    )}
                    {!policyOnly && (
                        <table className="text-xs">
                            <thead className="text-ink-3"><tr><th className="pr-4 text-left font-medium">Amount</th><th className="pr-4 text-right font-medium">Fee</th><th className="text-right font-medium">Effective</th></tr></thead>
                            <tbody>
                                {examplesFor(exampleRule).map((ex) => (
                                    <tr key={ex.amount}>
                                        <td className="pr-4 f-num">{formatUsdc(ex.amount)}</td>
                                        <td className="pr-4 text-right f-num">{formatUsdc(ex.fee)}</td>
                                        <td className="text-right f-num">{formatValue(UNITS.BPS, ex.effectiveBps)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            )}
        </div>
    );
}

/** @param {{param: any, value: any, liveValue: any, changed: boolean, error?: string, onChange: (raw: unknown) => void}} props */
function ParamInput({ param, value, liveValue, changed, error, onChange }) {
    const [text, setText] = useState(/** @type {string|null} */ (null));
    const shown = text ?? (param.unit === UNITS.BPS ? bpsToPercent(value) : (value ?? ''));
    const hint = [
        `Live: ${liveValue == null ? 'not set' : formatValue(param.unit, liveValue)}${param.liveSource === 'fallback' && param.fallsBackTo ? ` (no own rate: uses ${param.fallsBackTo})` : ''}`,
        param.publishable ? `Publishes to ${param.writesTo}` : `Modelled only: ${param.notPublishableReason}`,
        param.caveat,
    ].filter(Boolean).join(' · ');
    if (param.unit === UNITS.POLICY) {
        return (
            <Field label={param.label} hint={hint} error={error}>
                {({ id }) => (
                    <select id={id} className="f-input" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
                        <option value="REFUND">The fee is refunded</option>
                        <option value="KEEP">The fee is kept</option>
                    </select>
                )}
            </Field>
        );
    }
    return (
        <Field label={`${param.label}${changed ? ' · changed' : ''}`} hint={hint} error={error}>
            {({ id, invalid }) => (
                <div className="flex items-center gap-2">
                    {param.unit === UNITS.USDC && <span className="text-ink-3">$</span>}
                    <Input id={id} invalid={invalid} inputMode="decimal" value={shown}
                           onChange={(e) => { setText(e.target.value); onChange(e.target.value); }}
                           onBlur={() => setText(null)} />
                    {param.unit === UNITS.BPS && <span className="text-ink-3">%</span>}
                </div>
            )}
        </Field>
    );
}

/** @param {{assumed: {count: number, avgUsdc: number}|null, monthly: boolean, onChange: (a: any) => void}} props */
function AssumeVolume({ assumed, monthly, onChange }) {
    const [count, setCount] = useState(assumed ? String(assumed.count) : '');
    const [avg, setAvg] = useState(assumed ? String(assumed.avgUsdc) : '');
    const apply = (/** @type {string} */ c, /** @type {string} */ a) => {
        const n = Number(c);
        const m = monthly ? 1 : Number(a);
        if (c.trim() && a.trim() !== '' && n > 0 && m > 0) onChange({ count: n, avgUsdc: monthly ? 1 : m });
        else if (!c.trim()) onChange(null);
    };
    return (
        <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
            <Field label={monthly ? 'Assume businesses paying' : 'Assume transactions a month'}>
                {({ id }) => <Input id={id} className="w-32" inputMode="numeric" value={count}
                                    onChange={(e) => { setCount(e.target.value); apply(e.target.value, monthly ? '1' : avg); }} />}
            </Field>
            {!monthly && (
                <Field label="Average amount (USDC)">
                    {({ id }) => <Input id={id} className="w-32" inputMode="decimal" value={avg}
                                        onChange={(e) => { setAvg(e.target.value); apply(count, e.target.value); }} />}
                </Field>
            )}
        </div>
    );
}

// ── scenarios ────────────────────────────────────────────────────────────────

/** @param {{catalog: any[], draft: Record<string, any>, assumptions: any, onLoad: (s: any) => void, onReset: () => void}} props */
function ScenarioBar({ catalog, draft, assumptions, onLoad, onReset }) {
    const [name, setName] = useState('');
    const [saved, setSaved] = useState(() => loadScenarios());
    const fileRef = useRef(/** @type {HTMLInputElement|null} */ (null));

    const current = () => makeScenario({ name: name.trim() || 'Untitled', values: draft, assumptions });

    const exportFile = () => {
        const s = current();
        const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `fee-lab-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
    };
    const importFile = async (/** @type {File|undefined} */ file) => {
        if (!file) return;
        const parsed = parseScenario(await file.text());
        if (!parsed.ok) { toast.error(/** @type {any} */ (parsed).message); return; }
        onLoad(/** @type {any} */ (parsed).scenario);
    };

    return (
        <Card>
            <CardHead><CardTitle>Scenarios</CardTitle></CardHead>
            <CardBody className="space-y-3">
                <div className="flex flex-wrap items-end gap-2">
                    <Field label="Name">
                        {({ id }) => <Input id={id} className="w-56" value={name} placeholder="e.g. Growth, Q1" onChange={(e) => setName(e.target.value)} />}
                    </Field>
                    <Button icon={Save} onClick={() => {
                        if (!name.trim()) { toast.error('Give the scenario a name.'); return; }
                        setSaved(saveScenario(current()));
                        toast.success(`Saved "${name.trim()}" in this browser`);
                    }}>Save</Button>
                    <Button variant="outline" icon={Download} onClick={exportFile}>Export</Button>
                    <Button variant="outline" icon={Upload} onClick={() => fileRef.current?.click()}>Import</Button>
                    <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
                           onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
                    <Button variant="ghost" icon={RotateCcw} onClick={onReset}>Back to live values</Button>
                </div>
                {saved.length > 0 ? (
                    <ul className="flex flex-wrap gap-2">
                        {saved.map((/** @type {any} */ s) => (
                            <li key={s.name} className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-sm">
                                <button type="button" className="text-ink" onClick={() => onLoad(s)}>{s.name}</button>
                                <span className="text-xs text-ink-3">{new Date(s.savedAt).toLocaleDateString()}</span>
                                <button type="button" aria-label={`Delete ${s.name}`} className="ml-1 text-xs text-bad"
                                        onClick={() => setSaved(deleteScenario(s.name))}>×</button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-xs text-ink-3">Scenarios are saved in this browser. Export one to share it or open it on another machine.</p>
                )}
                {catalog.length === 0 && <p className="text-xs text-ink-3">No charge points loaded.</p>}
            </CardBody>
        </Card>
    );
}

// ── publish ──────────────────────────────────────────────────────────────────

/** @param {{diff: any[], hasErrors: boolean, onPublished: (r: any) => void, onReload: () => void}} props */
function PublishPanel({ diff, hasErrors, onPublished, onReload }) {
    const [reason, setReason] = useState('');
    const [factor, setFactor] = useState('');
    const [mode, setMode] = useState('totp');
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(/** @type {{title: string, body: string}|null} */ (null));
    const publishable = diff.filter((d) => d.publishable);
    const modelledOnly = diff.filter((d) => !d.publishable);

    const submit = async () => {
        setProblem(null);
        let body;
        try {
            body = buildPublishRequest(diff, { reason });
        } catch (e) {
            setProblem({ title: 'Not ready', body: /** @type {Error} */ (e).message });
            setConfirming(false);
            return;
        }
        const payload = mode === 'totp' ? { ...body, totpToken: factor.trim() } : { ...body, password: factor };
        setBusy(true);
        try {
            const res = await feeLabClient.publish(payload);
            toast.success(publishable.length === 1
                ? 'Published 1 change. New payments use it now.'
                : `Published ${publishable.length} changes. New payments use them now.`);
            setReason('');
            onPublished(res?.data);
        } catch (e) {
            const copy = publishErrorCopy(e);
            if (/** @type {any} */ (e)?.code === 'PASSWORD_REQUIRED') setMode('password');
            if (/** @type {any} */ (e)?.code === '2FA_REQUIRED') setMode('totp');
            setProblem(copy);
            if (copy.reload) onReload();
        } finally {
            setFactor(''); // never kept
            setBusy(false);
            setConfirming(false);
        }
    };

    return (
        <Card>
            <CardHead><CardTitle>Publish to the live app</CardTitle></CardHead>
            <CardBody className="space-y-3">
                {diff.length === 0 ? (
                    <p className="text-sm text-ink-3">Change a value above to see it here.</p>
                ) : (
                    <table className="w-full text-sm">
                        <thead className="text-left text-ink-3"><tr><th className="py-1 pr-3 font-medium">Fee</th><th className="py-1 pr-3 font-medium">From</th><th className="py-1 pr-3 font-medium">To</th><th className="py-1 font-medium" /></tr></thead>
                        <tbody>
                            {diff.map((d) => (
                                <tr key={d.key} className="border-t border-line">
                                    <td className="py-1 pr-3">{d.pointName}: {d.label}</td>
                                    <td className="py-1 pr-3 f-num">{formatValue(d.unit, d.from)}</td>
                                    <td className="py-1 pr-3 f-num font-semibold">{formatValue(d.unit, d.to)}</td>
                                    <td className="py-1">{d.publishable ? <Tag tone="ok">Will publish</Tag> : <Tag tone="neutral">Modelled only</Tag>}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
                {modelledOnly.length > 0 && (
                    <p className="text-xs text-ink-3">Modelled-only changes stay in your scenario: the app does not charge them yet.</p>
                )}
                <Field label="Why are you changing these fees?" hint="Saved with the change in the audit trail.">
                    {({ id }) => <Textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
                </Field>
                <div className="flex flex-wrap items-end gap-3">
                    <Field label={mode === 'totp' ? 'Authenticator code' : 'Your password'}>
                        {({ id }) => (
                            <Input id={id} className="w-48" type={mode === 'totp' ? 'text' : 'password'} autoComplete="off"
                                   inputMode={mode === 'totp' ? 'numeric' : undefined} value={factor} onChange={(e) => setFactor(e.target.value)} />
                        )}
                    </Field>
                    <button type="button" className="pb-2 text-xs text-ink-2 underline" onClick={() => setMode((m) => (m === 'totp' ? 'password' : 'totp'))}>
                        {mode === 'totp' ? 'Use my password instead' : 'Use an authenticator code'}
                    </button>
                    <Button variant="primary" icon={Send}
                            disabled={!publishable.length || hasErrors || reason.trim().length < 5 || !factor || busy}
                            onClick={() => setConfirming(true)}>
                        Publish {publishable.length || ''}
                    </Button>
                </div>
                {hasErrors && <p className="text-xs text-bad">Fix the highlighted values first.</p>}
                {problem && (
                    <div role="alert" className="rounded-md border border-bad/40 bg-bad-bg p-3 text-sm">
                        <div className="font-semibold text-bad">{problem.title}</div>
                        <div className="text-ink-2">{problem.body}</div>
                    </div>
                )}
            </CardBody>
            <Modal open={confirming} onClose={() => !busy && setConfirming(false)} title="Publish these fees now?"
                   description="New payments use the new values from the moment this succeeds. Payments already started keep the price they were quoted."
                   footer={(
                       <div className="flex justify-end gap-2">
                           <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
                           <Button variant="primary" loading={busy} onClick={submit}>Publish {publishable.length}</Button>
                       </div>
                   )}>
                <ul className="space-y-1 text-sm">
                    {publishable.map((d) => (
                        <li key={d.key}>{d.pointName}: {d.label}: <span className="f-num">{formatValue(d.unit, d.from)}</span> → <span className="f-num font-semibold">{formatValue(d.unit, d.to)}</span></li>
                    ))}
                </ul>
                <p className="mt-3 text-xs text-ink-3">Reason: {reason.trim()}</p>
            </Modal>
        </Card>
    );
}

// ── history ──────────────────────────────────────────────────────────────────

/** @param {{query: any, catalog: any[]}} props */
function HistoryCard({ query, catalog }) {
    const rows = query.data?.data || [];
    const params = new Map(catalog.flatMap((p) => p.params.map((/** @type {any} */ x) => [x.key, { ...x, pointName: p.name }])));
    return (
        <Card>
            <CardHead><CardTitle><FlaskConical className="mr-1 inline h-4 w-4" aria-hidden />Published from the Fee Lab</CardTitle></CardHead>
            <CardBody>
                {query.isError ? <p className="text-sm text-warn">History could not load.</p>
                    : rows.length === 0 ? <p className="text-sm text-ink-3">Nothing published yet.</p>
                    : (
                        <ul className="space-y-3 text-sm">
                            {rows.map((/** @type {any} */ h) => (
                                <li key={h.id} className="border-t border-line pt-2">
                                    <div className="text-ink">{new Date(h.at).toLocaleString()} · {h.adminName || `Admin ${h.adminId}`}</div>
                                    <div className="text-ink-2">{h.reason}</div>
                                    <ul className="mt-1 text-xs text-ink-3">
                                        {(h.items || []).map((/** @type {any} */ it) => {
                                            const p = /** @type {any} */ (params.get(it.key));
                                            const unit = p?.unit || (typeof it.new === 'string' && /^(REFUND|KEEP)$/.test(it.new) ? UNITS.POLICY : UNITS.BPS);
                                            return <li key={it.key}>{p ? `${p.pointName}: ${p.label}` : it.key}: {formatValue(unit, it.old)} → {formatValue(unit, it.new)}</li>;
                                        })}
                                    </ul>
                                </li>
                            ))}
                        </ul>
                    )}
            </CardBody>
        </Card>
    );
}
