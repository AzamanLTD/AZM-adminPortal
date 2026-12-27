import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
    AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Download, FlaskConical, Landmark, RotateCcw, Save, Send, Trash2,
    TrendingUp, Upload, Wand2, XCircle,
} from '@/components/icons';
import {
    AXIS, Button, Card, CardBody, CardHead, CardTitle, ChartTooltip, Dialog, DialogContent, DialogDescription,
    DialogFooter, DialogHeader, DialogTitle, Field, GRID, Input, Segmented, Tag, Textarea,
} from '@/components/forge';
import { Empty, Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import { feeLab as feeLabClient } from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import {
    ROLES, UNITS,
    bpsToPercent, buildPublishRequest, cediCatalog, changesAreLive, compareScenario, deleteScenario, diffValues, examplesFor,
    formatUsdc, formatValue, liveValues, loadScenarios, makeScenario, mergeValues, parseScenario,
    percentToBps, publishErrorCopy, ruleFor, saveScenario, applyScenario, validateParamValue, volumeFor,
} from '@/lib/feeLabModel';
import { useGate } from '@/lib/inFlight';
import { bookedUsdc, readFeeLab, readFeeLabHistory, readFeeLabPublish, refusalOf } from '@/lib/readers/finance';
import { clockText, dayText, momentText } from '@/lib/dates';

/**
 * Fee Lab: every point where Azaman charges (or could charge), what it earned
 * in the period, what today's settings and a draft would earn, and a guarded
 * publish that changes the live app.
 *
 * GET /api/admin/fee-lab?period= and /fee-lab/history (fees.manage).
 * POST /api/admin/fee-lab/publish (fees.manage + a second factor: an
 * authenticator code, or the password for an account without one). The server
 * refuses if anyone changed a value meanwhile. A publish is announced only when
 * the server's reply names what it published.
 *
 * Nothing here invents data: volumes and booked revenue come from the server;
 * a fee the app does not charge yet has no volume until you assume one.
 *
 * Every volume and projection here is in USDC. While USDC is out of the portal
 * (lib/cryptoScope) the page is the fee settings alone: the percentages and
 * rules charged on cedi payments, the guarded publish and its history.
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

// The chart's words at the size a person reads (the shared axis draws 12px).
const TICK = { ...AXIS, tick: { ...AXIS.tick, fontSize: 13 } };
// A table drawn straight in a card keeps the card's rounded corners.
const IN_CARD = { borderRadius: 'inherit' };
// A charge point's fields: columns of one width, so a lone field is not
// stretched across the card.
const FIELD_GRID = /** @type {const} */ ({ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))', alignItems: 'start' });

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
        queryFn: async () => {
            const read = readFeeLab(await feeLabClient.get(period));
            if (!read) throw new Error('The Fee Lab answer was not in the shape this page reads.');
            return read;
        },
        staleTime: 60_000,
    });
    const history = useQuery({
        queryKey: ['admin', 'fee-lab', 'history'],
        queryFn: async () => {
            const read = readFeeLabHistory(await feeLabClient.history());
            if (!read) throw new Error('The publish history was not in the shape this page reads.');
            return read;
        },
    });

    const data = overview.data;
    const usdc = usdcOn();
    const catalog = useMemo(() => (usdc ? data?.catalog || [] : cediCatalog(data?.catalog || [])), [data, usdc]);
    const live = useMemo(() => liveValues(catalog), [catalog]);
    const values = useMemo(() => mergeValues(live, draft), [live, draft]);
    const growthPct = Number.isFinite(Number(growthText)) ? Number(growthText) : 0;
    // A charge point whose volume could not be read is left out of every
    // total and said to be (never counted as $0).
    const opts = { periodDays: data?.periodDays || 30, horizon, growthPct, volumeErrors: data?.volumeErrors || null };
    const assumptions = useMemo(() => ({ growthPct, horizon, volumes: assumed }), [growthPct, horizon, assumed]);
    const cmp = useMemo(
        () => (data ? compareScenario(catalog, live, draft, data.volumes, assumptions, opts) : null),
        [data, catalog, live, draft, assumptions, horizon, growthPct],
    );
    const diff = useMemo(() => diffValues(catalog, live, draft), [catalog, live, draft]);
    const booked = data ? bookedUsdc(data.actuals) : null;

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

    const per = horizon === 'year' ? 'per year' : 'per month';
    const notCounted = cmp && cmp.unknown.length > 0
        ? `Leaves out ${cmp.unknown.length} charge point${cmp.unknown.length === 1 ? '' : 's'} whose volume could not be read`
        : undefined;
    const loading = overview.isLoading;
    // A refresh that fails keeps what the page last read (and the publish
    // panel's outcome on screen) with a notice; only a first load that fails
    // has nothing to show.
    const failed = overview.isError && !data;
    const staleSince = overview.isError && data ? overview.dataUpdatedAt : null;
    const err = refusalOf(overview.error);

    const head = (
        <PageHead
            title="Fee lab"
            lede={usdc
                ? 'Every place Azaman charges, what it earned, and what a change would earn; publishing changes the live app.'
                : 'Every place Azaman charges, and the rate or rule each one uses. Publishing changes the live app.'}
            actions={usdc ? <Segmented ariaLabel="Period" options={PERIODS} value={period} onChange={(/** @type {string} */ v) => setPeriod(v)} /> : undefined}
        />
    );
    const stats = usdc && (
        <div className="i-stat-row">
            <StatCard label={`Booked, last ${data?.periodDays ?? '…'} days`} value={booked != null ? formatUsdc(booked) : null} icon={Landmark} loading={loading} refused={refusedBy(overview.error)} failed={failed} />
            <StatCard label={`Today's settings, ${per}`} value={cmp ? formatUsdc(cmp.currentUsdc) : null} hint={notCounted} icon={TrendingUp} loading={loading} refused={refusedBy(overview.error)} failed={failed} />
            <StatCard label={`This scenario, ${per}`} value={cmp ? formatUsdc(cmp.scenarioUsdc) : null} hint={notCounted} icon={Wand2} loading={loading} refused={refusedBy(overview.error)} failed={failed} />
            <StatCard
                label="Change"
                value={cmp ? `${cmp.deltaUsdc > 0 ? '+' : ''}${formatUsdc(cmp.deltaUsdc)}` : null}
                delta={cmp && cmp.currentUsdc > 0 && cmp.deltaUsdc !== 0 ? (cmp.deltaUsdc / cmp.currentUsdc) * 100 : null}
                icon={FlaskConical}
                loading={loading}
                refused={refusedBy(overview.error)}
                failed={failed}
            />
        </div>
    );

    if (loading || failed || !data) {
        return (
            <div>
                {head}
                {usdc && <section className="i-section">{stats}</section>}
                {!usdc && loading && <section className="i-section"><div className="i-skel" style={{ height: 240 }} aria-label="Loading the fees" /></section>}
                {failed && (
                    <section className="i-section">
                        <Failed
                            title={err.status === 403 ? 'The server refused: the Fee Lab needs the fees.manage permission.' : 'The Fee Lab could not be loaded just now.'}
                            body={err.message}
                            onRetry={() => overview.refetch()}
                        />
                    </section>
                )}
            </div>
        );
    }

    const flows = (data.flows || []).filter((/** @type {any} */ f) => usdc || catalog.some((/** @type {any} */ p) => p.flow === f.id));
    const shownFlows = flowFilter === 'ALL' ? flows : flows.filter((/** @type {any} */ f) => f.id === flowFilter);
    const chartData = (cmp?.flows || []).map((f) => ({
        flow: /** @type {Record<string, string>} */ (FLOW_SHORT)[f.flow] || (flows.find((/** @type {any} */ x) => x.id === f.flow) || { label: f.flow }).label,
        Today: Number(f.currentUsdc.toFixed(2)),
        Scenario: Number(f.scenarioUsdc.toFixed(2)),
    }));

    return (
        <div>
            {head}
            <section className="i-section">
                {stats}
                {usdc && cmp && cmp.unknown.length > 0 && (
                    <Failed
                        inline
                        title={`Not in the totals: ${cmp.unknown.map((u) => u.name).join(', ')}. Their volume could not be read, so what they earn is not known. Assume a volume for one below to model it.`}
                    />
                )}
                {staleSince != null && (
                    <Failed
                        inline
                        title={`The Fee Lab could not be refreshed just now: these are the values read at ${clockText(staleSince)}. ${err.message}`}
                        onRetry={() => overview.refetch()}
                    />
                )}
            </section>

            {!usdc && (
                <section className="i-section">
                    <div role="note" className="i-banner" data-testid="fee-lab-no-cedis">
                        <Landmark size={16} strokeWidth={1.75} aria-hidden />
                        <div className="i-banner__body">What each fee earned is not shown: the server does not send it in cedis yet.</div>
                    </div>
                </section>
            )}

            {usdc && <section className="i-section">
                <div className="i-section__head">
                    <div>
                        <h2 className="i-h2">Where the money comes from</h2>
                        <p className="i-section__lede">
                            Projected from the last {data.periodDays} days of real volume{growthPct ? `, grown ${growthPct}%` : ''}. Each fee is applied to the average transaction in each size band, so minimums and caps count per transaction.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Segmented ariaLabel="Horizon" options={HORIZONS} value={horizon} onChange={(/** @type {string} */ v) => setHorizon(v)} />
                        <label className="i-label flex items-center gap-2">
                            Growth
                            <span className="inline-block w-20">
                                <Input className="text-right" inputMode="decimal" value={growthText} onChange={(e) => setGrowthText(e.target.value)} aria-label="Volume growth in percent" />
                            </span>
                            %
                        </label>
                    </div>
                </div>
                <Card>
                    <CardBody>
                        {chartData.length === 0 ? (
                            <Empty icon={TrendingUp} title="No volume in this period yet." body="Projections appear once transactions are recorded, or when you assume a volume below." />
                        ) : (
                            // On a phone the chart scrolls sideways rather than run the flows' names together.
                            <div className="overflow-x-auto">
                            <div style={{ height: 280, minWidth: 520 }}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                                        <CartesianGrid {...GRID} />
                                        <XAxis dataKey="flow" {...TICK} interval={0} />
                                        <YAxis {...TICK} tickFormatter={axisUsdc} width={56} />
                                        <Tooltip content={(/** @type {any} */ p) => <ChartTooltip {...p} format={formatUsdc} />} cursor={{ fill: 'var(--line)' }} />
                                        <Legend iconType="square" iconSize={10} formatter={(/** @type {string} */ v) => <span style={{ color: 'var(--text-2)', fontSize: 13 }}>{v}</span>} />
                                        <Bar dataKey="Today" fill="var(--text-3)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                                        <Bar dataKey="Scenario" fill="var(--accent)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                            </div>
                        )}
                    </CardBody>
                </Card>
            </section>}

            {usdc && <SpreadTable rows={cmp?.rows || []} catalog={catalog} per={per} />}

            {usdc && <section className="i-section">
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
            </section>}

            <section className="i-section">
                <div className="i-section__head">
                    <div>
                        <h2 className="i-h2">Charge points</h2>
                        <p className="i-section__lede">{usdc ? 'Change a value to model it; the ones the app reads today can be published below.' : 'Change a value here, then publish it below. New payments use it from then on.'}</p>
                    </div>
                </div>
                {/* Seven flows: a little less room around each, so they fit one line on a laptop. */}
                <div className="[&_.f-seg_button]:px-3">
                    <Segmented
                        ariaLabel="Flows"
                        options={[{ value: 'ALL', label: 'All flows' }, ...flows.map((/** @type {any} */ f) => ({ value: f.id, label: f.label }))]}
                        value={flowFilter}
                        onChange={(/** @type {string} */ v) => setFlowFilter(v)}
                    />
                </div>
                {shownFlows.map((/** @type {any} */ flow) => {
                    const points = catalog.filter((/** @type {any} */ p) => p.flow === flow.id);
                    return (
                    <Card key={flow.id}>
                        <CardHead><CardTitle>{flow.label}</CardTitle></CardHead>
                        <CardBody style={{ paddingTop: 0, paddingBottom: 0 }}>
                            {points.length === 0 && <p className="i-muted m-0 py-5">The server sent no charge point for this flow.</p>}
                            {points.map((/** @type {any} */ point) => (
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
                    );
                })}
            </section>

            <section className="i-section">
                <PublishPanel
                    diff={diff}
                    hasErrors={Object.keys(inputErrors).length > 0}
                    onPublished={(/** @type {string[]} */ keys) => {
                        const done = new Set(keys);
                        setDraft((/** @type {Record<string, any>} */ d) => Object.fromEntries(Object.entries(d).filter(([k]) => !done.has(k))));
                        queryClient.invalidateQueries({ queryKey: ['admin', 'fee-lab'] });
                    }}
                    onReload={() => queryClient.invalidateQueries({ queryKey: ['admin', 'fee-lab'] })}
                />
            </section>

            <section className="i-section">
                <HistoryCard query={history} catalog={catalog} />
            </section>
        </div>
    );
}

// ── the profit spread, point by point ───────────────────────────────────────

/** @param {{rows: any[], catalog: any[], per: string}} props */
function SpreadTable({ rows, catalog, per }) {
    // Points whose volume is not known go last, with no figures.
    const sorted = [...rows].sort((a, b) => (a.unknown ? 1 : 0) - (b.unknown ? 1 : 0) || (b.scenarioUsdc ?? 0) - (a.scenarioUsdc ?? 0));
    if (!sorted.length) return null;
    return (
        <section className="i-section">
            <div className="i-section__head">
                <div>
                    <h2 className="i-h2">{`Profit spread by charge point (${per})`}</h2>
                    <p className="i-section__lede">Today&apos;s settings against this scenario, with Azaman&apos;s take of the volume.</p>
                </div>
            </div>
            <Card>
                <div className="i-table-wrap" style={IN_CARD}>
                    <table className="i-table">
                        <thead>
                            <tr>
                                <th style={{ minWidth: 200 }}>Charge point</th>
                                <th>Status</th>
                                <th data-numeric>Today</th>
                                <th data-numeric>Scenario</th>
                                <th data-numeric>Change</th>
                                <th data-numeric>Take rate</th>
                            </tr>
                        </thead>
                        <tbody>
                            {sorted.map((r) => {
                                const point = catalog.find((p) => p.id === r.id);
                                const tag = STATUS_TAG[/** @type {'LIVE'|'MODELED'} */ (point?.status)] || STATUS_TAG.LIVE;
                                if (r.unknown) {
                                    return (
                                        <tr key={r.id}>
                                            <td style={{ color: 'var(--text)' }}>{r.name}</td>
                                            <td><Tag tone={tag.tone}>{tag.label}</Tag></td>
                                            <td data-numeric colSpan={4} style={{ color: 'var(--stop)' }}>Not known: its volume could not be read. Not in the totals.</td>
                                        </tr>
                                    );
                                }
                                return (
                                    <tr key={r.id}>
                                        <td style={{ color: 'var(--text)' }}>{r.name}{r.assumed ? <span className="i-small"> · assumed volume</span> : null}</td>
                                        <td><Tag tone={tag.tone}>{tag.label}</Tag></td>
                                        <td data-numeric>{formatUsdc(r.currentUsdc)}</td>
                                        <td data-numeric>{formatUsdc(r.scenarioUsdc)}</td>
                                        <td data-numeric style={{ color: r.deltaUsdc > 0 ? 'var(--go)' : r.deltaUsdc < 0 ? 'var(--stop)' : 'var(--text-3)' }}>
                                            {r.deltaUsdc === 0 ? '—' : `${r.deltaUsdc > 0 ? '+' : ''}${formatUsdc(r.deltaUsdc)}`}
                                        </td>
                                        <td data-numeric>{r.scenarioTakeRateBps == null ? '—' : formatValue(UNITS.BPS, r.scenarioTakeRateBps)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Card>
        </section>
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
    const usdc = usdcOn();
    const [open, setOpen] = useState(false);
    const policyOnly = point.params.every((/** @type {any} */ p) => p.role === ROLES.POLICY);
    const tag = policyOnly ? RULE_TAG : (STATUS_TAG[/** @type {'LIVE'|'MODELED'} */ (point.status)] || STATUS_TAG.LIVE);
    const bookedHere = (point.revenueSources || []).reduce((s, /** @type {string} */ src) => s + num(actuals?.[src]?.revenueUsdc), 0);
    const showAssume = usdc && !policyOnly && (!point.hasVolume || point.status === 'MODELED');
    const v = volumeFor(point.id, volume ? { [point.id]: volume } : {}, {}, { periodDays, cadence: point.cadence });
    const firstSegment = point.params.find((/** @type {any} */ p) => p.segment && p.segment !== '*')?.segment ?? null;
    const exampleRule = ruleFor(point, values, firstSegment);
    const Per = per.charAt(0).toUpperCase() + per.slice(1);

    // One point per block, a hairline between. `rounded-lg` draws nothing here:
    // it is the hook e2e/real/lib/feeLabPage.js finds a point's fields by.
    return (
        <div className="rounded-lg border-t border-line py-5 first:border-t-0">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1 grid gap-1" style={{ flexBasis: 320 }}>
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="i-h3">{point.name}</h3>
                        <Tag tone={tag.tone}>{tag.label}</Tag>
                    </div>
                    <p className="i-text m-0">{point.summary}</p>
                    <p className="i-small m-0">{point.when}{point.payer && point.payer !== '—' ? ` · Paid by: ${point.payer}` : ''}</p>
                </div>
                {usdc && !policyOnly && row && row.unknown && (
                    <p className="i-small m-0 sm:text-right" style={{ color: 'var(--stop)', maxWidth: 240 }}>
                        Not known: its volume could not be read, so it is not in the totals.
                    </p>
                )}
                {usdc && !policyOnly && row && !row.unknown && (
                    <div className="grid gap-0.5 sm:text-right">
                        <span className="i-small">{Per}</span>
                        <span className="i-num" style={{ fontSize: 15, lineHeight: 1.4, color: 'var(--text-2)' }}>
                            {formatUsdc(row.currentUsdc)} → <span className="i-strong">{formatUsdc(row.scenarioUsdc)}</span>
                        </span>
                        {point.revenueSources?.length > 0 && (
                            <span className="i-small">Booked in {periodDays} days: <span className="i-num">{formatUsdc(bookedHere)}</span></span>
                        )}
                    </div>
                )}
            </div>

            <div className="mt-4" style={FIELD_GRID}>
                {point.params.map((/** @type {any} */ param) => (
                    <ParamInput key={param.key} param={param} value={values[param.key]} liveValue={live[param.key]}
                                changed={Object.prototype.hasOwnProperty.call(draft, param.key)}
                                error={errors[param.key]} onChange={(/** @type {unknown} */ raw) => onValue(param, param.key, raw)} />
                ))}
            </div>

            {usdc && !policyOnly && (
                <p className="i-small m-0 mt-4">
                    {volumeError
                        ? <span style={{ color: 'var(--hold)' }}>The server could not read this point&apos;s volume for the period.</span>
                        : point.hasVolume
                            ? <>Last {periodDays} days: <span className="i-num">{Math.round(v.count).toLocaleString()}</span> {point.cadence === 'monthly' ? 'businesses' : 'transactions'}, <span className="i-num">{formatUsdc(v.volumeUsdc)}</span>.</>
                            : <>No data for this one yet.</>}
                </p>
            )}

            {showAssume && (
                <AssumeVolume assumed={assumed} monthly={point.cadence === 'monthly'} onChange={onAssume} />
            )}

            {(usdc || point.refunds?.length > 0 || point.caveats?.length > 0) && <Button variant="ghost" size="sm" className="mt-2 -ml-3" icon={open ? ChevronDown : ChevronRight}
                    onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {usdc ? 'When it comes back, caveats and examples' : 'When it comes back, and caveats'}
            </Button>}
            {open && (
                <div className="mt-2 grid gap-3">
                    {point.refunds?.length > 0 && (
                        <ul className="i-text m-0 list-disc pl-5">{point.refunds.map((/** @type {string} */ t) => <li key={t}>{t}</li>)}</ul>
                    )}
                    {point.caveats?.length > 0 && (
                        <div className="i-banner i-banner--hold">
                            <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                            <ul className="i-banner__body m-0 list-disc pl-5">{point.caveats.map((/** @type {string} */ t) => <li key={t}>{t}</li>)}</ul>
                        </div>
                    )}
                    {usdc && !policyOnly && (
                        <div className="i-table-wrap" style={{ maxWidth: 480, border: '1px solid var(--line)', borderRadius: 'var(--r4)' }}>
                            <table className="i-table">
                                <thead><tr><th data-numeric>Amount</th><th data-numeric>Fee</th><th data-numeric>Effective</th></tr></thead>
                                <tbody>
                                    {examplesFor(exampleRule).map((ex) => (
                                        <tr key={ex.amount}>
                                            <td data-numeric style={{ height: 40 }}>{formatUsdc(ex.amount)}</td>
                                            <td data-numeric style={{ height: 40 }}>{formatUsdc(ex.fee)}</td>
                                            <td data-numeric style={{ height: 40 }}>{formatValue(UNITS.BPS, ex.effectiveBps)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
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
        param.publishable ? `Publishes to ${param.writesTo}` : `${usdcOn() ? 'Modelled only' : 'Cannot be changed here'}: ${param.notPublishableReason}`,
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
                    {param.unit === UNITS.USDC && <span className="i-muted">$</span>}
                    <Input id={id} invalid={invalid} inputMode="decimal" value={shown}
                           onChange={(e) => { setText(e.target.value); onChange(e.target.value); }}
                           onBlur={() => setText(null)} />
                    {param.unit === UNITS.BPS && <span className="i-muted">%</span>}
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
        <div className="i-toolbar mt-3">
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
        <>
            <div className="i-section__head">
                <div>
                    <h2 className="i-h2">Scenarios</h2>
                    <p className="i-section__lede">Saved in this browser. Export one to share it or open it on another machine.</p>
                </div>
            </div>
            <Card>
                <CardBody className="i-stack">
                    <div className="i-toolbar">
                        <Field label="Name">
                            {({ id }) => <Input id={id} className="w-56" value={name} placeholder="e.g. Growth, Q1" onChange={(e) => setName(e.target.value)} />}
                        </Field>
                        <Button icon={Save} onClick={() => {
                            if (!name.trim()) { toast.error('Give the scenario a name.'); return; }
                            try {
                                setSaved(saveScenario(current()));
                                toast.success(`Saved "${name.trim()}" in this browser`);
                            } catch {
                                toast.error('This browser would not keep it. Export it instead.');
                            }
                        }}>Save the scenario</Button>
                        <Button icon={Download} onClick={exportFile}>Export to a file</Button>
                        <Button icon={Upload} onClick={() => fileRef.current?.click()}>Import a file</Button>
                        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
                               onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
                        <div className="i-toolbar__end">
                            <Button variant="ghost" icon={RotateCcw} onClick={onReset}>Back to live values</Button>
                        </div>
                    </div>
                    {saved.length > 0 && (
                        <div className="grid gap-1">
                            <p className="i-caption">Saved in this browser</p>
                            <ul className="i-rows m-0 list-none p-0">
                                {saved.map((/** @type {any} */ s) => (
                                    <li key={s.name} className="i-row" style={{ minHeight: 52, padding: '8px 0' }}>
                                        <div className="i-row__main">
                                            <span className="i-row__title">{s.name}</span>
                                            <span className="i-row__meta">Saved {dayText(s.savedAt)}</span>
                                        </div>
                                        <div className="i-row__end">
                                            <Button size="sm" aria-label={`Load ${s.name}`} onClick={() => onLoad(s)}>Load</Button>
                                            <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Delete ${s.name}`}
                                                    onClick={() => { try { setSaved(deleteScenario(s.name)); } catch { /* the list stays as shown */ } }} />
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {catalog.length === 0 && <p className="i-small m-0">The server sent no charge points.</p>}
                </CardBody>
            </Card>
        </>
    );
}

// ── publish ──────────────────────────────────────────────────────────────────

/**
 * What to tell the admin when a publish fails, by the backend's code; a few
 * refusals that come before the publish runs are said plainly here.
 * @param {any} e
 */
function publishProblem(e) {
    if (e?.code === 'TOTP_CLAIM_STORE_UNAVAILABLE') {
        return { title: 'Second factor unavailable', body: 'Your code could not be checked just now. Nothing was published; try again shortly.', reload: false };
    }
    if (e?.statusCode === 403) {
        return { title: 'Refused', body: `${e.message || 'The server refused.'} Nothing was published.`, reload: false };
    }
    return publishErrorCopy(e);
}

/**
 * A FEE_CHANGED_MEANWHILE refusal whose live values are exactly the ones being
 * published: an earlier publish of the same change landed (an answer lost on
 * the way back, or a colleague's identical change). Nothing new was published,
 * and "someone changed these fees" would send the admin looking for a conflict
 * that is not there.
 * @param {any} e @param {{changes: Array<{key: string, to: unknown}>}} body
 */
function alreadyLive(e, body) {
    const stale = e?.code === 'FEE_CHANGED_MEANWHILE' && Array.isArray(e?.detail?.stale) ? e.detail.stale : null;
    if (!stale || !stale.length) return null;
    const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => a != null && b != null && String(a) === String(b);
    const allLive = body.changes.every((c) => {
        const s = stale.find((/** @type {any} */ x) => x.key === c.key);
        return s ? same(s.live, c.to) : true;
    });
    if (!allLive) return null;
    return {
        title: 'Already live',
        body: 'These values are already the live ones: an earlier publish of this change went through (see the history below). Nothing more was published.',
        reload: true,
    };
}

/**
 * Whether the changes of a publish are now live, read afresh from the server:
 * true or false, or null when the server could not be read.
 * @param {Array<{key: string, to: unknown}>} changes
 * @returns {Promise<boolean|null>}
 */
async function changesLiveNow(changes) {
    try {
        const read = readFeeLab(await feeLabClient.get('30d'));
        return read ? changesAreLive(read.catalog, changes) : null;
    } catch {
        return null;
    }
}

/** @param {{diff: any[], hasErrors: boolean, onPublished: (keys: string[]) => void, onReload: () => void}} props */
function PublishPanel({ diff, hasErrors, onPublished, onReload }) {
    const [reason, setReason] = useState('');
    const [factor, setFactor] = useState('');
    const [mode, setMode] = useState('totp');
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState(/** @type {{title: string, body: string, ok?: boolean}|null} */ (null));
    const publishable = diff.filter((d) => d.publishable);
    const modelledOnly = diff.filter((d) => !d.publishable);
    // One publish at a time: a second press while the first is out does nothing.
    const gate = useGate();
    const submit = () => gate.run(publish);

    const publish = async () => {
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
            const confirmed = readFeeLabPublish(await feeLabClient.publish(payload));
            if (!confirmed) {
                // A success status without the publish's id is not a confirmation.
                setProblem({ title: 'Publish not confirmed', body: 'The server did not say what it published. Reload the Fee Lab and check the live values and history before trying again.' });
                onReload();
            } else {
                const n = confirmed.published.length;
                toast.success(n === 1 ? 'Published 1 change. New payments use it now.' : `Published ${n} changes. New payments use them now.`);
                setReason('');
                onPublished(confirmed.published.map((p) => p.key));
            }
        } catch (e) {
            const err = /** @type {any} */ (e);
            /** @type {{title: string, body: string, reload?: boolean, ok?: boolean}} */
            let copy = alreadyLive(err, body) || publishProblem(err);
            // No answer, or a refusal of a code already used: an earlier send of
            // this same publish may have gone through (a browser resends a
            // request whose connection dropped, code and all). Read the live
            // values before saying anything.
            const replayed = err?.code === 'TOTP_REPLAYED';
            if (replayed || copy.title === 'Publish not confirmed') {
                const landed = await changesLiveNow(body.changes);
                if (landed === true) {
                    const n = body.changes.length;
                    toast.success(n === 1 ? 'Published 1 change. New payments use it now.' : `Published ${n} changes. New payments use them now.`);
                    copy = {
                        title: 'Published',
                        body: `The live values are now the ones you published, as the server shows them on a fresh read. The answer to your publish was lost on the way back${replayed ? ', and the repeat your browser sent was refused because its code had already been used' : ''}: it was not published twice.`,
                        reload: false,
                        ok: true,
                    };
                    setReason('');
                    onPublished(body.changes.map((c) => c.key));
                } else if (replayed) {
                    copy = landed === false
                        ? { title: 'Code already used', body: 'That code was already used, and the live values do not have this change: nothing was published. Wait for the next code, then publish.', reload: true }
                        : { title: 'Code already used', body: 'That code was already used, so this request published nothing; an earlier send of it may have. Reload the Fee Lab and check the live values and history before publishing again.', reload: true };
                }
            }
            if (err?.code === 'PASSWORD_REQUIRED') setMode('password');
            if (err?.code === '2FA_REQUIRED') setMode('totp');
            setProblem(copy);
            if (copy.reload) onReload();
        } finally {
            setFactor(''); // never kept
            setBusy(false);
            setConfirming(false);
        }
    };

    return (
        <>
            <div className="i-section__head">
                <div>
                    <h2 className="i-h2">Publish to the live app</h2>
                    <p className="i-section__lede">Needs a reason and your authenticator code (or your password if your account has none). Every publish is audited.</p>
                </div>
            </div>
            <Card>
                {diff.length > 0 && (
                    <div className="i-table-wrap" style={{ ...IN_CARD, borderBottom: '1px solid var(--line)' }}>
                        <table className="i-table">
                            <thead><tr><th style={{ minWidth: 220 }}>Fee</th><th data-numeric>From</th><th data-numeric>To</th><th /></tr></thead>
                            <tbody>
                                {diff.map((d) => (
                                    <tr key={d.key}>
                                        <td style={{ color: 'var(--text)' }}>{d.pointName}: {d.label}</td>
                                        <td data-numeric style={{ color: 'var(--text-2)' }}>{formatValue(d.unit, d.from)}</td>
                                        <td data-numeric className="font-semibold">{formatValue(d.unit, d.to)}</td>
                                        <td>{d.publishable ? <Tag tone="ok">Will publish</Tag> : <Tag tone="neutral">Modelled only</Tag>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                <CardBody className="i-stack">
                    {diff.length === 0 && <p className="i-muted m-0">Change a value above to see it here.</p>}
                    {modelledOnly.length > 0 && (
                        <p className="i-small m-0">Modelled-only changes stay in your scenario: the app does not charge them yet.</p>
                    )}
                    <Field label="Why are you changing these fees?" hint="Saved with the change in the audit trail.">
                        {({ id }) => <Textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
                    </Field>
                    <div className="i-toolbar">
                        <Field label={mode === 'totp' ? 'Authenticator code' : 'Your password'}>
                            {({ id }) => (
                                <Input id={id} className="w-48" type={mode === 'totp' ? 'text' : 'password'} autoComplete="off"
                                       inputMode={mode === 'totp' ? 'numeric' : undefined} value={factor} onChange={(e) => setFactor(e.target.value)} />
                            )}
                        </Field>
                        <Button variant="ghost" onClick={() => setMode((m) => (m === 'totp' ? 'password' : 'totp'))}>
                            {mode === 'totp' ? 'Use my password instead' : 'Use an authenticator code'}
                        </Button>
                        <div className="i-toolbar__end">
                            <Button variant="primary" icon={Send}
                                    disabled={!publishable.length || hasErrors || reason.trim().length < 5 || !factor || busy}
                                    onClick={() => setConfirming(true)}>
                                Publish {publishable.length || ''}
                            </Button>
                        </div>
                    </div>
                    {hasErrors && <p className="i-small m-0" style={{ color: 'var(--stop)' }}>Fix the highlighted values first.</p>}
                    {problem && (
                        // `.font-semibold` on the title: e2e/real/lib/feeLabPage.js reads the outcome by it.
                        <div role={problem.ok ? 'status' : 'alert'} className={`i-banner ${problem.ok ? 'i-banner--go' : 'i-banner--stop'}`}>
                            {problem.ok ? <CheckCircle2 size={18} strokeWidth={1.75} aria-hidden /> : <XCircle size={18} strokeWidth={1.75} aria-hidden />}
                            <div className="i-banner__body">
                                <div className="i-banner__title font-semibold">{problem.title}</div>
                                <div>{problem.body}</div>
                            </div>
                        </div>
                    )}
                </CardBody>
            </Card>
            <Dialog open={confirming} onOpenChange={(/** @type {boolean} */ o) => { if (!o && !busy) setConfirming(false); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Publish these fees now?</DialogTitle>
                        <DialogDescription>New payments use the new values from the moment this succeeds. Payments already started keep the price they were quoted.</DialogDescription>
                    </DialogHeader>
                    <ul className="i-rows m-0 list-none p-0" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
                        {publishable.map((d) => (
                            <li key={d.key} className="i-row" style={{ minHeight: 44, padding: '10px 0' }}>
                                <span className="i-row__main i-text" style={{ color: 'var(--text)' }}>{d.pointName}: {d.label}</span>
                                <span className="i-num i-text" style={{ flex: 'none', whiteSpace: 'nowrap' }}>
                                    {formatValue(d.unit, d.from)} → <span className="i-strong">{formatValue(d.unit, d.to)}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                    <p className="i-small m-0 mt-3">Reason: {reason.trim()}</p>
                    <DialogFooter>
                        <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
                        <Button variant="primary" loading={busy} onClick={submit}>Publish {publishable.length}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

// ── history ──────────────────────────────────────────────────────────────────

/** @param {{query: any, catalog: any[]}} props */
function HistoryCard({ query, catalog }) {
    const usdc = usdcOn();
    /** @type {ReturnType<typeof readFeeLabHistory>} */
    const rows = query.data || null;
    const params = new Map(catalog.flatMap((p) => p.params.map((/** @type {any} */ x) => [x.key, { ...x, pointName: p.name }])));
    return (
        <>
            <div className="i-section__head">
                <div>
                    <h2 className="i-h2">Published from the Fee Lab</h2>
                    <p className="i-section__lede">The latest publishes, newest first, with who made them and why.</p>
                </div>
            </div>
            <Card>
                <CardBody className="i-card__body">
                    {query.isLoading ? <div className="i-skel" style={{ height: 48 }} />
                        : query.isError ? <Failed inline title={`The publish history could not be loaded: ${refusalOf(query.error).message}`} onRetry={() => query.refetch()} />
                        : !rows || rows.length === 0 ? <Empty icon={FlaskConical} title="Nothing has been published from the Fee Lab yet." />
                        : (
                            <ul className="i-rows m-0 list-none p-0">
                                {rows.map((h) => (
                                    <li key={h.id} className="i-row" style={{ alignItems: 'flex-start' }}>
                                        <div className="i-row__main">
                                            <span className="i-row__title">{h.at ? momentText(h.at) : 'Time not recorded'} · {h.who}</span>
                                            {h.reason && <span className="i-text">{h.reason}</span>}
                                            <ul className="i-small m-0 list-none p-0">
                                                {h.items.map((it) => {
                                                    const p = /** @type {any} */ (params.get(it.key));
                                                    // A publish is never hidden; a fee outside this page is said to be one.
                                                    if (!p && !usdc) return <li key={it.key}>A fee that is not in use at launch</li>;
                                                    const unit = p?.unit || (typeof it.new === 'string' && /^(REFUND|KEEP)$/.test(it.new) ? UNITS.POLICY : UNITS.BPS);
                                                    return (
                                                        <li key={it.key}>
                                                            {p ? `${p.pointName}: ${p.label}` : <span className="i-code" style={{ color: 'var(--text-2)', fontSize: 13 }}>{it.key}</span>}: <span className="i-num">{formatValue(unit, it.old)} → {formatValue(unit, it.new)}</span>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                </CardBody>
            </Card>
        </>
    );
}
