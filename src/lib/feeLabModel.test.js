import { describe, expect, it } from 'vitest';
import {
    UNITS, ROLES,
    validateParamValue, formatValue, formatUsdc, canonicalUsdc,
    liveValues, mergeValues, ruleFor, feeOnAmount, examplesFor,
    projectionFactor, volumeFor, projectPoint, projectAll, compareScenario,
    diffValues, buildPublishRequest, percentToBps, bpsToPercent, publishErrorCopy,
    makeScenario, parseScenario, applyScenario, loadScenarios, saveScenario, deleteScenario,
} from './feeLabModel';

const pct = (key, live, extra = {}) => ({ key, label: 'Percent', unit: UNITS.BPS, role: ROLES.PCT, min: 0, max: 1000, live, publishable: true, ...extra });
const usdc = (key, role, live, extra = {}) => ({ key, label: role, unit: UNITS.USDC, role, min: '0', max: '100', live, publishable: true, ...extra });

const CATALOG = [
    { id: 'escrow.fee', flow: 'MARKETPLACE', name: 'Escrow fee', status: 'LIVE', params: [pct('escrow.pct', 100)] },
    {
        id: 'withdraw.fiat', flow: 'WALLET', name: 'Fiat withdrawal', status: 'LIVE',
        params: [pct('withdraw.pct', 200), usdc('withdraw.max', ROLES.MAX, null, { publishable: false, notPublishableReason: 'No cap in the app yet.' })],
    },
    {
        id: 'p2p.send', flow: 'WALLET', name: 'Send to a friend', status: 'MODELED',
        params: [usdc('p2p.flat', ROLES.FLAT, '0', { publishable: false })],
    },
    {
        id: 'refund.business', flow: 'MARKETPLACE', name: 'Fee when the business cancels', status: 'LIVE',
        params: [{ key: 'feeRefund.BUSINESS_CANCELLED', label: 'Fee', unit: UNITS.POLICY, role: ROLES.POLICY, live: 'REFUND', publishable: true }],
    },
];

describe('values', () => {
    it('validates basis points, USDC and policies against the bounds', () => {
        expect(validateParamValue(pct('k', 0), 150)).toEqual({ ok: true, value: 150 });
        expect(validateParamValue(pct('k', 0), '150')).toEqual({ ok: true, value: 150 });
        expect(validateParamValue(pct('k', 0), 1.5).ok).toBe(false);
        expect(validateParamValue(pct('k', 0), 1001)).toEqual({ ok: false, message: "Percent can't be above 10%." });
        expect(validateParamValue(pct('k', 0), -1).ok).toBe(false);
        expect(validateParamValue(usdc('k', ROLES.FLAT, '0'), '0.250')).toEqual({ ok: true, value: '0.25' });
        expect(validateParamValue(usdc('k', ROLES.FLAT, '0'), '1e2').ok).toBe(false);
        expect(validateParamValue(usdc('k', ROLES.FLAT, '0'), '0.1234567').ok).toBe(false);
        expect(validateParamValue(usdc('k', ROLES.FLAT, '0'), '101').ok).toBe(false);
        expect(validateParamValue({ unit: UNITS.POLICY, label: 'Fee' }, 'KEEP')).toEqual({ ok: true, value: 'KEEP' });
        expect(validateParamValue({ unit: UNITS.POLICY, label: 'Fee' }, 'MAYBE').ok).toBe(false);
    });

    it('formats for people', () => {
        expect(formatValue(UNITS.BPS, 150)).toBe('1.5%');
        expect(formatValue(UNITS.BPS, 25)).toBe('0.25%');
        expect(formatValue(UNITS.BPS, 200)).toBe('2%');
        expect(formatValue(UNITS.USDC, '0.25')).toBe('$0.25');
        expect(formatValue(UNITS.POLICY, 'REFUND')).toBe('Refunded');
        expect(formatUsdc(1234.5)).toBe('$1,234.50');
        expect(formatUsdc(0.0125)).toBe('$0.0125');
        expect(formatUsdc(-3)).toBe('−$3.00');
        expect(canonicalUsdc('007.500')).toBe('7.5');
    });

    it('the draft is live with the edits on top', () => {
        const live = liveValues(CATALOG);
        expect(live['escrow.pct']).toBe(100);
        expect(mergeValues(live, { 'escrow.pct': 150 })['escrow.pct']).toBe(150);
        expect(mergeValues(live, { 'escrow.pct': 150 })['withdraw.pct']).toBe(200);
    });
});

describe('the fee on one transaction', () => {
    it('is percent plus flat, then the minimum and the cap', () => {
        expect(feeOnAmount({ pctBps: 100, flatUsdc: 0, minUsdc: null, maxUsdc: null }, 50)).toBe(0.5);
        expect(feeOnAmount({ pctBps: 100, flatUsdc: 0.1, minUsdc: null, maxUsdc: null }, 50)).toBe(0.6);
        expect(feeOnAmount({ pctBps: 100, flatUsdc: 0, minUsdc: 0.25, maxUsdc: null }, 5)).toBe(0.25);
        expect(feeOnAmount({ pctBps: 100, flatUsdc: 0, minUsdc: null, maxUsdc: 2 }, 1000)).toBe(2);
        expect(feeOnAmount({ pctBps: 100, flatUsdc: 0, minUsdc: 0.25, maxUsdc: null }, 0)).toBe(0);
    });

    it('reads the rule from a point', () => {
        const rule = ruleFor(CATALOG[1], { 'withdraw.pct': 200, 'withdraw.max': '3' });
        expect(rule).toEqual({ pctBps: 200, flatUsdc: 0, minUsdc: null, maxUsdc: 3, shareBps: 10000 });
    });

    it('worked examples', () => {
        expect(examplesFor({ pctBps: 100, flatUsdc: 0, minUsdc: 0.25, maxUsdc: null }, [5, 100])).toEqual([
            { amount: 5, fee: 0.25, total: 5.25, effectiveBps: 500 },
            { amount: 100, fee: 1, total: 101, effectiveBps: 100 },
        ]);
    });
});

describe('projection', () => {
    it('scales the period to a month or a year, then grows it', () => {
        expect(projectionFactor({ periodDays: 30, horizon: 'month' })).toBe(1);
        expect(projectionFactor({ periodDays: 7, horizon: 'month' })).toBeCloseTo(30 / 7, 9);
        expect(projectionFactor({ periodDays: 30, horizon: 'year' })).toBeCloseTo(365 / 30, 9);
        expect(projectionFactor({ periodDays: 30, horizon: 'month', growthPct: 50 })).toBe(1.5);
        expect(projectionFactor({ periodDays: 30, horizon: 'period' })).toBe(1);
    });

    it('a cap acts on each transaction, not on the total', () => {
        const point = CATALOG[1];
        const volume = { count: 10, volumeUsdc: 5000, buckets: [{ count: 10, volumeUsdc: 5000 }] };
        // 2% of a $500 average = $10 each, capped at $3 → $30, not 2% of $5,000.
        const out = projectPoint(point, { 'withdraw.pct': 200, 'withdraw.max': '3' }, volume, { periodDays: 30 });
        expect(out.revenueUsdc).toBe(30);
        expect(out.takeRateBps).toBe(60);
    });

    it('buckets keep small and large transactions apart', () => {
        const point = { id: 'x', flow: 'F', name: 'X', params: [pct('x.pct', 100), usdc('x.min', ROLES.MIN, '0.5')] };
        const volume = {
            count: 110, volumeUsdc: 1100,
            buckets: [{ count: 100, volumeUsdc: 100 }, { count: 10, volumeUsdc: 1000 }],
        };
        // 100 × $1 → minimum $0.50 each = $50; 10 × $100 → $1 each = $10.
        expect(projectPoint(point, { 'x.pct': 100, 'x.min': '0.5' }, volume, { periodDays: 30 }).revenueUsdc).toBe(60);
    });

    it('a point with no data uses the scenario assumption', () => {
        const v = volumeFor('p2p.send', {}, { volumes: { 'p2p.send': { count: 1000, avgUsdc: 20 } } });
        expect(v).toEqual({ count: 1000, volumeUsdc: 20000, buckets: [{ count: 1000, volumeUsdc: 20000 }], assumed: true });
        const out = projectPoint(CATALOG[2], { 'p2p.flat': '0.05' }, v, { periodDays: 30 });
        expect(out.revenueUsdc).toBe(50);
        expect(out.assumed).toBe(true);
        expect(volumeFor('p2p.send', {}, {})).toEqual({ count: 0, volumeUsdc: 0, buckets: [], assumed: false });
        // Per month: over a 7-day period it is 7/30 of that, and projects back to a month.
        const week = volumeFor('p2p.send', {}, { volumes: { 'p2p.send': { count: 3000, avgUsdc: 20 } } }, { periodDays: 7 });
        expect(week.count).toBeCloseTo(700, 9);
        expect(projectPoint(CATALOG[2], { 'p2p.flat': '0.05' }, week, { periodDays: 7, horizon: 'month' }).revenueUsdc).toBeCloseTo(150, 6);
    });

    it('totals by flow; policy-only points are not revenue lines', () => {
        const volumes = {
            'escrow.fee': { count: 100, volumeUsdc: 10000, buckets: [{ count: 100, volumeUsdc: 10000 }] },
            'withdraw.fiat': { count: 10, volumeUsdc: 1000, buckets: [{ count: 10, volumeUsdc: 1000 }] },
        };
        const all = projectAll(CATALOG, liveValues(CATALOG), volumes, {}, { periodDays: 30 });
        expect(all.points.map((p) => p.id)).toEqual(['escrow.fee', 'withdraw.fiat', 'p2p.send']);
        expect(all.totalUsdc).toBe(120); // 1% of 10,000 + 2% of 1,000
        expect(all.byFlow).toEqual([{ flow: 'MARKETPLACE', revenueUsdc: 100 }, { flow: 'WALLET', revenueUsdc: 20 }]);
    });

    it('compares today against the draft', () => {
        const volumes = { 'escrow.fee': { count: 100, volumeUsdc: 10000, buckets: [{ count: 100, volumeUsdc: 10000 }] } };
        const cmp = compareScenario(CATALOG, liveValues(CATALOG), { 'escrow.pct': 150 }, volumes, {}, { periodDays: 30 });
        expect(cmp.currentUsdc).toBe(100);
        expect(cmp.scenarioUsdc).toBe(150);
        expect(cmp.deltaUsdc).toBe(50);
        expect(cmp.rows.find((r) => r.id === 'escrow.fee')).toEqual(expect.objectContaining({ currentUsdc: 100, scenarioUsdc: 150, deltaUsdc: 50, scenarioTakeRateBps: 150 }));
        expect(cmp.flows.find((f) => f.flow === 'MARKETPLACE')).toEqual({ flow: 'MARKETPLACE', currentUsdc: 100, scenarioUsdc: 150 });
    });
});

describe('publishing', () => {
    it('the diff lists only real changes, and which can be published', () => {
        const live = liveValues(CATALOG);
        const diff = diffValues(CATALOG, live, { 'escrow.pct': 150, 'withdraw.pct': 200, 'p2p.flat': '0.05', 'feeRefund.BUSINESS_CANCELLED': 'KEEP' });
        expect(diff.map((d) => [d.key, d.from, d.to, d.publishable])).toEqual([
            ['escrow.pct', 100, 150, true],
            ['p2p.flat', '0', '0.05', false],
            ['feeRefund.BUSINESS_CANCELLED', 'REFUND', 'KEEP', true],
        ]);
        expect(diff[1].reason).toBe('The app does not charge this yet. It is modelled only.');
        // '0.50' and '0.5' are the same amount: no change.
        const same = diffValues([{ id: 'a', params: [usdc('a.flat', ROLES.FLAT, '0.5')] }], { 'a.flat': '0.5' }, { 'a.flat': '0.50' });
        expect(same).toEqual([]);
    });

    it('the request carries from → to and the reason, publishable rows only', () => {
        const diff = diffValues(CATALOG, liveValues(CATALOG), { 'escrow.pct': 150, 'p2p.flat': '0.05' });
        expect(buildPublishRequest(diff, { reason: 'Pricing review, Q1' })).toEqual({
            changes: [{ key: 'escrow.pct', from: 100, to: 150 }],
            reason: 'Pricing review, Q1',
        });
        expect(() => buildPublishRequest(diff, { reason: ' ' })).toThrow(/Say why/);
        const modelledOnly = diffValues(CATALOG, liveValues(CATALOG), { 'p2p.flat': '0.05' });
        expect(() => buildPublishRequest(modelledOnly, { reason: 'Try a send fee' })).toThrow(/Nothing here can be published/);
    });
});

describe('scenarios', () => {
    const memory = () => {
        const m = new Map();
        return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
    };

    it('round-trip through JSON and refuse other files', () => {
        const s = makeScenario({ name: 'Growth', values: { 'escrow.pct': 150 }, assumptions: { growthPct: 20, horizon: 'year', volumes: {} }, now: new Date('2026-11-28T10:00:00Z') });
        expect(parseScenario(JSON.stringify(s))).toEqual({ ok: true, scenario: s });
        expect(parseScenario('not json').ok).toBe(false);
        expect(parseScenario({ version: 2, name: 'x' }).ok).toBe(false);
        expect(parseScenario({ ...s, extra: true }).ok).toBe(false);
    });

    it('applying a scenario keeps valid known values and reports the rest', () => {
        const s = makeScenario({ name: 'Old', values: { 'escrow.pct': 150, 'gone.key': 5, 'withdraw.pct': 99999 } });
        const { draft, dropped } = applyScenario(CATALOG, s);
        expect(draft).toEqual({ 'escrow.pct': 150 });
        expect(dropped.map((d) => d.key)).toEqual(['gone.key', 'withdraw.pct']);
    });

    it('save replaces by name; delete removes', () => {
        const storage = memory();
        const a = makeScenario({ name: 'A', values: { 'escrow.pct': 120 } });
        const a2 = makeScenario({ name: 'A', values: { 'escrow.pct': 130 } });
        const b = makeScenario({ name: 'B', values: {} });
        saveScenario(a, storage);
        saveScenario(b, storage);
        saveScenario(a2, storage);
        expect(loadScenarios(storage).map((s) => [s.name, s.values['escrow.pct']])).toEqual([['A', 130], ['B', undefined]]);
        expect(deleteScenario('A', storage).map((s) => s.name)).toEqual(['B']);
        expect(loadScenarios({ getItem: () => '{broken' })).toEqual([]);
    });
});

describe('inputs and refusals', () => {
    it('percent text ↔ basis points, exactly', () => {
        expect(percentToBps('1.5')).toBe(150);
        expect(percentToBps('0.25')).toBe(25);
        expect(percentToBps('2')).toBe(200);
        expect(percentToBps('')).toBe(null);
        expect(percentToBps('1.234')).toBeNaN();
        expect(percentToBps('-1')).toBeNaN();
        expect(percentToBps('0.1')).toBe(10);
        expect(bpsToPercent(150)).toBe('1.5');
        expect(bpsToPercent(25)).toBe('0.25');
        expect(bpsToPercent(null)).toBe('');
    });

    it('a publish failure is described by its code; an unknown one is unconfirmed', () => {
        expect(publishErrorCopy({ code: 'FEE_CHANGED_MEANWHILE' })).toEqual(expect.objectContaining({ reload: true }));
        expect(publishErrorCopy({ code: '2FA_REQUIRED' })).toEqual(expect.objectContaining({ askFactor: true }));
        expect(publishErrorCopy({ code: 'PASSWORD_REQUIRED' }).title).toBe('Password needed');
        expect(publishErrorCopy({ code: 'FEE_LAB_OUT_OF_BOUNDS', message: 'Too high.' }).body).toBe('Too high.');
        expect(publishErrorCopy({ statusCode: 401, message: 'Invalid 2FA token.' })).toEqual(expect.objectContaining({ askFactor: true, body: 'Invalid 2FA token.' }));
        const unknown = publishErrorCopy({ statusCode: 500, code: 'FEE_LAB_PUBLISH_UNCONFIRMED' });
        expect(unknown.title).toBe('Publish not confirmed');
        expect(unknown.reload).toBe(true);
        expect(publishErrorCopy(new Error('network'))).toEqual(expect.objectContaining({ title: 'Publish not confirmed' }));
    });
});

describe('segments, shares and monthly items', () => {
    const P2P = {
        id: 'p2p.fee', flow: 'P2P', name: 'P2P', status: 'LIVE',
        params: [
            pct('p2p.ZELLE', 200, { segment: 'ZELLE' }),
            pct('p2p.PAYPAL', 400, { segment: 'PAYPAL' }),
            pct('p2p.default', 300, { segment: '*' }),
            { key: 'p2p.share', label: 'Share', unit: UNITS.BPS, role: ROLES.SHARE, min: 0, max: 10000, live: 6000, publishable: false },
        ],
    };

    it('each segment uses its own rate, or the default one', () => {
        const values = liveValues([P2P]);
        expect(ruleFor(P2P, values, 'ZELLE').pctBps).toBe(200);
        expect(ruleFor(P2P, values, 'PAYPAL').pctBps).toBe(400);
        expect(ruleFor(P2P, values, 'BANK_TRANSFER').pctBps).toBe(300);
        expect(ruleFor(P2P, values, null).pctBps).toBe(300);
        expect(ruleFor(P2P, values, 'ZELLE').shareBps).toBe(6000);
    });

    it("revenue is per segment, then Azaman's share", () => {
        const volume = volumeFor('p2p.fee', {
            'p2p.fee': {
                count: 3, volumeUsdc: 300, buckets: [{ count: 3, volumeUsdc: 300 }],
                segments: {
                    ZELLE: { count: 1, volumeUsdc: 100, buckets: [{ count: 1, volumeUsdc: 100 }] },
                    PAYPAL: { count: 1, volumeUsdc: 100, buckets: [{ count: 1, volumeUsdc: 100 }] },
                    BANK_TRANSFER: { count: 1, volumeUsdc: 100, buckets: [{ count: 1, volumeUsdc: 100 }] },
                },
            },
        }, {});
        // Fees 2 + 4 + 3 = 9; Azaman keeps 60% = 5.4.
        const out = projectPoint(P2P, liveValues([P2P]), volume, { periodDays: 30 });
        expect(out.revenueUsdc).toBeCloseTo(5.4, 9);
        expect(out.takeRateBps).toBe(180);
    });

    it('a monthly plan is counted per month, whatever the period', () => {
        expect(projectionFactor({ periodDays: 7, horizon: 'month', cadence: 'monthly' })).toBe(1);
        expect(projectionFactor({ periodDays: 7, horizon: 'year', cadence: 'monthly' })).toBe(12);
        expect(projectionFactor({ periodDays: 30, horizon: 'year', growthPct: 10, cadence: 'monthly' })).toBeCloseTo(13.2, 9);
        const plan = { id: 'plan', flow: 'BUSINESS', name: 'Plan', cadence: 'monthly', params: [usdc('plan.flat', ROLES.FLAT, '10')] };
        const volume = { count: 40, volumeUsdc: 40, buckets: [{ count: 40, volumeUsdc: 40 }] };
        expect(projectPoint(plan, { 'plan.flat': '10' }, volume, { periodDays: 7, horizon: 'month' }).revenueUsdc).toBe(400);
    });
});
