// The Fee Engine's "Projected Revenue Impact": what the unsaved values on the
// page would do to booked revenue, at the same volume.
//
// It starts from booked revenue (readRevenueBreakdown) and moves only the
// sources a field on this page really drives, in the way the backend applies
// it:
//   • P2P_MARGIN is the trade fee times Azaman's share. Azaman's share is
//     1 - the vendor share for the trade's tier (under / at or over the tier
//     threshold), except on trades a Fee Profile matches, which keep the
//     profile's split (services/p2p/feePolicy).
//   • EXIT_FEE (cash-out to MoMo) is set per risk tier
//     (withdrawalFeeByRiskTier, published from the Fee Lab); the fiat
//     withdrawal fee here is only used for a tier with no rate of its own
//     (services/finance.service).
// The mix of trades per tier, per Fee Profile and per risk tier is not in the
// booked numbers, so each source moves by a range: every charge scales by one
// of the possible factors (1 for one the change does not reach), so the total
// lies between the smallest and the largest. The range collapses to one
// number when every charge would scale the same way.
//
// The other fields on the page do not change booked revenue; changing one of
// them is reported with the reason.

const TOLERANCE = 1e-7;
const RISK_TIERS = ['STANDARD', 'TRUSTED', 'HIGH_RISK'];

/** @param {unknown} v */
const finite = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * The draft's value, or the saved one when the draft is blank or unreadable.
 * @param {Record<string, unknown>} draft @param {Record<string, unknown>} saved @param {string} key
 */
function pick(draft, saved, key) {
  const d = finite(draft?.[key]);
  return d == null ? finite(saved?.[key]) : d;
}

/** @param {number | null} a @param {number | null} b */
const differs = (a, b) => a != null && b != null && Math.abs(a - b) > TOLERANCE;

/** @param {number[]} factors */
const bounds = (factors) => ({ low: Math.min(...factors), high: Math.max(...factors) });

/** Fields that do not move booked revenue, and why. */
const NO_REVENUE_EFFECT = {
  bankMargin: 'Payment rail margins price the vendor\'s ad; the vendor keeps the spread, so it is not Azaman revenue.',
  thirdPartyMargin: 'Payment rail margins price the vendor\'s ad; the vendor keeps the spread, so it is not Azaman revenue.',
  cryptoWithdrawalFeePct: 'The crypto network charge is set in code from the network price; the app does not read this setting.',
  cryptoPlatformFeePct: 'Not booked as revenue: there is no profit source for it, and above 0% it breaks wallet withdrawals today.',
  baseExitFeePct: 'Only used when the fiat withdrawal fee is empty, which it never is from this page.',
  vendorMinCollateral: 'A requirement for vendors, not a fee.',
};

/**
 * @typedef {{
 *   source: string, label: string, bookedMonthlyUsdc: number,
 *   lowFactor: number, highFactor: number, lowUsdc: number, highUsdc: number, note: string,
 * }} ProjectionLever
 * @typedef {{
 *   currentMonthlyUsdc: number, projectedLowUsdc: number, projectedHighUsdc: number,
 *   deltaLowUsdc: number, deltaHighUsdc: number, changed: boolean, exact: boolean,
 *   levers: ProjectionLever[], unaffected: Array<{ key: string, why: string }>,
 * }} FeeEngineProjection
 */

/**
 * @param {{
 *   breakdown: { totalUsdc: number, periodDays: number, sources: Array<{ source: string, totalUsdc: number }> },
 *   saved: Record<string, any> | undefined,
 *   draft: Record<string, any>,
 * }} input saved: the server settings (fractions); draft: the page's values as fractions
 * @returns {FeeEngineProjection}
 */
export function projectFeeEngineRevenue({ breakdown, saved, draft }) {
  const s = saved || {};
  const toMonthly = 30 / Math.max(1, breakdown.periodDays || 30);
  const booked = (/** @type {string} */ src) => (breakdown.sources.find((x) => x.source === src)?.totalUsdc || 0) * toMonthly;
  const currentMonthlyUsdc = (breakdown.totalUsdc || 0) * toMonthly;

  /** @type {ProjectionLever[]} */
  const levers = [];

  // ── P2P: Azaman's share of the trade fee ──────────────────────────────────
  const savedUnder = 1 - (finite(s.vendorShareUnder1k) ?? 0);
  const savedOver = 1 - (finite(s.vendorShareOver1k) ?? 0);
  const draftUnder = 1 - (pick(draft, s, 'vendorShareUnder1k') ?? 0);
  const draftOver = 1 - (pick(draft, s, 'vendorShareOver1k') ?? 0);
  const thresholdMoved = differs(pick(draft, s, 'tierThreshold'), finite(s.tierThreshold));
  const shareMoved = differs(draftUnder, savedUnder) || differs(draftOver, savedOver);
  if (shareMoved || thresholdMoved) {
    /** @type {number[]} */
    const factors = [1];
    let unscalable = false;
    /** @param {number} to @param {number} from */
    const ratio = (to, from) => {
      if (from > TOLERANCE) factors.push(to / from);
      else if (to > TOLERANCE) unscalable = true;
    };
    ratio(draftUnder, savedUnder);
    ratio(draftOver, savedOver);
    if (thresholdMoved) {
      // A trade can change tier when the threshold moves.
      ratio(draftOver, savedUnder);
      ratio(draftUnder, savedOver);
    }
    const { low, high } = bounds(factors);
    const base = booked('P2P_MARGIN');
    const threshold = pick(draft, s, 'tierThreshold');
    const notes = [
      `Azaman's share: ${pctText(savedUnder)} → ${pctText(draftUnder)} under $${threshold ?? '?'}, ${pctText(savedOver)} → ${pctText(draftOver)} at or over.`,
      'Trades on a Fee Profile keep the profile\'s split, and the mix of trades per tier is not known, so this is a range.',
    ];
    if (unscalable) notes.push('A tier where Azaman\'s share was 0% has no booked revenue to scale; its new revenue is not included.');
    levers.push({
      source: 'P2P_MARGIN', label: 'P2P trade fee (Azaman\'s share)', bookedMonthlyUsdc: base,
      lowFactor: low, highFactor: high, lowUsdc: base * low, highUsdc: base * high, note: notes.join(' '),
    });
  }

  // ── Cash-out to MoMo: the fallback fiat withdrawal fee ────────────────────
  const savedFiat = finite(s.fiatWithdrawalFeePct) ?? finite(s.baseExitFeePct);
  const draftFiat = pick(draft, s, 'fiatWithdrawalFeePct');
  if (differs(draftFiat, savedFiat)) {
    const tierMap = s.withdrawalFeeByRiskTier && typeof s.withdrawalFeeByRiskTier === 'object' ? s.withdrawalFeeByRiskTier : {};
    const uncovered = RISK_TIERS.filter((t) => finite(tierMap[t]) == null);
    const base = booked('EXIT_FEE');
    /** @type {number[]} */
    const factors = [1];
    let note;
    if (uncovered.length === 0) {
      note = 'Every risk tier has its own cash-out rate (set in the Fee Lab), so this fallback is not used and revenue does not change.';
    } else if (!savedFiat || savedFiat <= TOLERANCE) {
      note = 'The saved fallback is 0%, so there is no booked revenue to scale.';
    } else {
      factors.push(/** @type {number} */ (draftFiat) / savedFiat);
      note = `Used only for accounts in a tier with no rate of its own (${uncovered.join(', ')}); the share of cash-outs from those tiers is not known, so this is a range.`;
    }
    const { low, high } = bounds(factors);
    levers.push({
      source: 'EXIT_FEE', label: 'Cash-out to MoMo fee', bookedMonthlyUsdc: base,
      lowFactor: low, highFactor: high, lowUsdc: base * low, highUsdc: base * high, note,
    });
  }

  const unaffected = Object.entries(NO_REVENUE_EFFECT)
    .filter(([key]) => differs(pick(draft, s, key), finite(s[key])))
    .map(([key, why]) => ({ key, why }));

  const deltaLowUsdc = levers.reduce((sum, l) => sum + (l.lowUsdc - l.bookedMonthlyUsdc), 0);
  const deltaHighUsdc = levers.reduce((sum, l) => sum + (l.highUsdc - l.bookedMonthlyUsdc), 0);
  return {
    currentMonthlyUsdc,
    projectedLowUsdc: currentMonthlyUsdc + deltaLowUsdc,
    projectedHighUsdc: currentMonthlyUsdc + deltaHighUsdc,
    deltaLowUsdc,
    deltaHighUsdc,
    changed: levers.length > 0 || unaffected.length > 0,
    exact: Math.abs(deltaHighUsdc - deltaLowUsdc) < 1e-9,
    levers,
    unaffected,
  };
}

/** @param {number} fraction */
function pctText(fraction) {
  return `${(fraction * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}
