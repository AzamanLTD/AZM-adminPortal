import { describe, expect, it } from 'vitest';
import { ROLES, UNITS, compareScenario, liveValues } from './feeLabModel';

const pct = (key, live) => ({ key, label: 'Percent', unit: UNITS.BPS, role: ROLES.PCT, min: 0, max: 1000, live, publishable: true });
const CATALOG = [
  { id: 'escrow.fee', flow: 'MARKETPLACE', name: 'Escrow fee', status: 'LIVE', cadence: 'per-transaction', params: [pct('escrow.pct', 100)] },
  { id: 'withdraw.fiat', flow: 'WALLET', name: 'Cash-out fee', status: 'LIVE', cadence: 'per-transaction', params: [pct('withdraw.pct', 200)] },
];
const VOLUMES = { 'escrow.fee': { count: 100, volumeUsdc: 10000, buckets: [{ count: 100, volumeUsdc: 10000 }] } };

describe('a charge point whose volume could not be read', () => {
  it('is not known, and is left out of the totals and the spread (never $0)', () => {
    const cmp = compareScenario(CATALOG, liveValues(CATALOG), { 'withdraw.pct': 300 }, VOLUMES, {}, {
      periodDays: 30, volumeErrors: { 'withdraw.fiat': 'Volume query timed out' },
    });
    const row = cmp.rows.find((r) => r.id === 'withdraw.fiat');
    expect(row).toEqual(expect.objectContaining({ unknown: true, currentUsdc: null, scenarioUsdc: null, deltaUsdc: null }));
    expect(cmp.currentUsdc).toBe(100);
    expect(cmp.scenarioUsdc).toBe(100);
    expect(cmp.flows.map((f) => f.flow)).toEqual(['MARKETPLACE']);
    expect(cmp.unknown).toEqual([{ id: 'withdraw.fiat', name: 'Cash-out fee', why: 'Volume query timed out' }]);
  });

  it('is modelled again once a volume is assumed for it', () => {
    const cmp = compareScenario(CATALOG, liveValues(CATALOG), {}, VOLUMES,
      { volumes: { 'withdraw.fiat': { count: 10, avgUsdc: 100 } } },
      { periodDays: 30, volumeErrors: { 'withdraw.fiat': 'Volume query timed out' } });
    expect(cmp.unknown).toEqual([]);
    expect(cmp.rows.find((r) => r.id === 'withdraw.fiat')?.currentUsdc).toBe(20);
  });
});
