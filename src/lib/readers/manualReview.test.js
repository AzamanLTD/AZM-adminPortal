// The manual-review queue as the backend sends it (adminController
// getNeedsManualReview / resolveManualReview on AZM-backend main), and how a
// resolve's answer is told: confirmed, refused with reasons, decided by
// someone else, or not known.
import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  checkReason, readManualReviewQueue, readManualReviewRow, readResolveOutcome, resolveFailure, resolvePlan,
} from './manualReview';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

const PARKED = {
  id: 77,
  userId: 5,
  amount: '120.5',
  payoutMethod: 'MOBILE_MONEY',
  network: 'MTN_MOMO',
  destination: '0244000000',
  status: 'NEEDS_MANUAL_REVIEW',
  settlementCurrency: 'USDC',
  createdAt: '2026-12-01T10:00:00.000Z',
  user: { id: 5, username: 'kofi', email: 'kofi@example.com', kycStatus: 'VERIFIED' },
  manualReview: {
    reasons: [{
      reason: 'PARK_PROVIDER_UNREACHABLE', phase: 'PRE_DISPATCH', reference: 'tx-77',
      firstSeenAt: '2026-12-01T10:01:00.000Z', lastSeenAt: '2026-12-01T10:05:00.000Z',
    }],
    resolutionOptions: ['ESCALATE'],
  },
};

const NATIVE = {
  ...PARKED, id: 78, amount: 0, amountGhs: '950', settlementCurrency: 'GHS_NATIVE', manualReview: { reasons: [], resolutionOptions: ['ESCALATE'] },
};

describe('reading the queue', () => {
  it('reads the backend envelope, evidence and money with its currency', () => {
    const q = readManualReviewQueue({ success: true, withdrawals: [PARKED, NATIVE], count: 2, pagination: { hasMore: false, limit: 100, page: 1, total: 2 } });
    expect(q).not.toBeNull();
    expect(q?.rows).toHaveLength(2);
    expect(q?.total).toBe(2);
    expect(q?.more).toBe(false);
    const [a, b] = /** @type {any} */ (q).rows;
    expect(a.amount).toEqual({ value: 120.5, currency: 'USDC' });
    expect(a.evidence).toEqual([{
      reason: 'PARK_PROVIDER_UNREACHABLE', phase: 'PRE_DISPATCH', reference: 'tx-77',
      firstSeenAt: '2026-12-01T10:01:00.000Z', lastSeenAt: '2026-12-01T10:05:00.000Z', failedSteps: [], recordedSteps: [],
    }]);
    expect(a.options).toEqual(['ESCALATE']);
    expect(b.amount).toEqual({ value: 950, currency: 'GHS' });
    expect(b.evidence).toEqual([]);
  });

  it('says when the server holds more than this page loaded', () => {
    expect(readManualReviewQueue({ withdrawals: [PARKED], pagination: { hasMore: true } })?.more).toBe(true);
    expect(readManualReviewQueue({ withdrawals: [PARKED], pagination: { total: 140 } })?.more).toBe(true);
  });

  it('refuses a shape it does not know instead of showing an empty queue', () => {
    expect(readManualReviewQueue({ success: true, data: [] })).toBeNull();
    expect(readManualReviewQueue(null)).toBeNull();
  });

  it('keeps a missing phase as not recorded, and drops unreadable evidence and options', () => {
    const r = readManualReviewRow({
      ...PARKED,
      manualReview: { reasons: [{ reason: 'PARK_X' }, { phase: 'P' }, 'junk'], resolutionOptions: ['ESCALATE', 'DELETE', 7] },
    });
    expect(r?.evidence).toHaveLength(1);
    expect(r?.evidence[0].phase).toBeNull();
    expect(r?.options).toEqual(['ESCALATE']);
  });

  it("reads the server's offered actions and blockers (backend #445)", () => {
    const r = readManualReviewRow({
      ...PARKED,
      manualReview: { reasons: [], resolutionOptions: ['REJECT', 'ESCALATE', 'REJECT'], blockers: ['Destination changed.', '', 3, 'Destination changed.'] },
    });
    expect(r?.options).toEqual(['REJECT', 'ESCALATE']);
    expect(r?.blockers).toEqual(['Destination changed.']);
  });

  it('missing or unreadable options offer Escalate alone, never more', () => {
    const { manualReview, ...bare } = PARKED;
    expect(manualReview).toBeDefined();
    expect(readManualReviewRow(bare)?.options).toEqual(['ESCALATE']);
    expect(readManualReviewRow({ ...PARKED, manualReview: { resolutionOptions: ['DELETE'] } })?.options).toEqual(['ESCALATE']);
    expect(readManualReviewRow(bare)?.blockers).toEqual([]);
  });

  it('a row without evidence still reads, with none', () => {
    const { manualReview, ...bare } = PARKED;
    expect(manualReview).toBeDefined();
    expect(readManualReviewRow(bare)?.evidence).toEqual([]);
  });
});

describe('the reason', () => {
  it('asks for 3 to 500 characters, trimmed', () => {
    expect(checkReason('  ok ')).toEqual({ ok: false, error: expect.stringContaining('at least 3') });
    expect(checkReason('  provider confirmed nothing sent  ')).toEqual({ ok: true, reason: 'provider confirmed nothing sent' });
    expect(checkReason('x'.repeat(501))).toEqual({ ok: false, error: expect.stringContaining('500') });
  });
});

describe('the confirmation says exactly what happens', () => {
  const row = /** @type {NonNullable<ReturnType<typeof readManualReviewRow>>} */ (readManualReviewRow(PARKED));

  it('RESUME: back to the payout queue, and when the server refuses', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const p = resolvePlan(row, 'RESUME');
    expect(p.title).toBe('Resume withdrawal #77?');
    expect(p.danger).toBe(false);
    expect(p.steps.join(' ')).toContain('goes back to the payout queue as Pending');
    expect(p.steps.join(' ')).toContain('$120.50');
    expect(p.steps.join(' ')).toContain('native-GHS');
  });

  it('REJECT: a refund that cannot be undone, with the reason sent to the customer', () => {
    const p = resolvePlan(row, 'REJECT');
    expect(p.danger).toBe(true);
    expect(p.confirmLabel).toBe('Reject and refund');
    expect(p.steps.join(' ')).toContain("returned to kofi's balance");
    expect(p.steps.join(' ')).toContain('cannot be undone');
    expect(p.reasonGoesTo).toContain('Sent to the customer');
  });

  it('ESCALATE: no money moves now', () => {
    const p = resolvePlan(row, 'ESCALATE');
    expect(p.steps).toContain('No money moves now.');
    expect(p.steps.join(' ')).toContain('reconciliation worker');
  });

  it('an unreadable amount is said, never shown as 0', () => {
    const p = resolvePlan({ ...row, amount: null }, 'REJECT');
    expect(p.steps.join(' ')).toContain('not readable');
    expect(p.steps.join(' ')).not.toMatch(/\$0|0\.00/);
  });
});

describe('reading the answer', () => {
  it('confirms only the decision that was asked, on the payout that was asked', () => {
    const resumed = { success: true, message: 'Withdrawal #77 resumed into the payout pipeline.', data: { withdrawalId: 77, status: 'PENDING', reason: 'r' } };
    expect(readResolveOutcome(resumed, 77, 'RESUME')).toEqual({ message: resumed.message });
    expect(readResolveOutcome(resumed, '77', 'RESUME')).not.toBeNull();
    expect(readResolveOutcome(resumed, 78, 'RESUME')).toBeNull();
    expect(readResolveOutcome(resumed, 77, 'ESCALATE')).toBeNull();

    const escalated = { success: true, message: 'm', data: { withdrawalId: 77, status: 'PROCESSING', reason: 'r' } };
    expect(readResolveOutcome(escalated, 77, 'ESCALATE')).not.toBeNull();

    const rejected = { success: true, message: 'm', data: { withdrawalId: 77, userId: 5, amount: '120.5', reason: 'r', refundedAmount: '120.5' } };
    expect(readResolveOutcome(rejected, 77, 'REJECT')).not.toBeNull();
    expect(readResolveOutcome({ ...rejected, data: { withdrawalId: 77 } }, 77, 'REJECT')).toBeNull();
  });

  it('a 200 that does not confirm is not read as done', () => {
    expect(readResolveOutcome({ success: true }, 77, 'RESUME')).toBeNull();
    expect(readResolveOutcome({ success: false, data: { withdrawalId: 77, status: 'PENDING' } }, 77, 'RESUME')).toBeNull();
    expect(readResolveOutcome(undefined, 77, 'RESUME')).toBeNull();
  });
});

/** @param {number | undefined} statusCode @param {string} message @param {object} [extra] */
const err = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode }, extra);

describe('a failed resolve, told truthfully', () => {
  it('a 409 with the server\'s blockers is a refusal: nothing changed, reasons shown', () => {
    const f = resolveFailure(err(409, 'Resolution is refused: the backend cannot prove the provider never dispatched this payout.', {
      data: { withdrawalId: 77, blockers: ['Provider dispatch evidence exists for this payout.', 42] },
    }));
    expect(f.kind).toBe('refused');
    expect(f.blockers).toEqual(['Provider dispatch evidence exists for this payout.']);
  });

  it('RESUME_NOT_AVAILABLE and a refused GHS reversal are refusals', () => {
    expect(resolveFailure(err(409, 'Resuming is not available.', { code: 'RESUME_NOT_AVAILABLE', data: { blockers: [] } })).kind).toBe('refused');
    expect(resolveFailure(err(409, 'The GHS payout could not be reversed safely; nothing was refunded.', { data: { canonicalStatus: 'PENDING' } })).kind).toBe('refused');
  });

  it('a plain 409 means someone else decided first: refresh, not "failed"', () => {
    const f = resolveFailure(err(409, 'Withdrawal was resolved concurrently — refresh to see its final state.'));
    expect(f.kind).toBe('conflict');
    expect(f.message).toContain('refreshed');
  });

  it('400 and 404 are refusals in the server\'s words', () => {
    expect(resolveFailure(err(400, 'A resolution reason between 3 and 500 characters is required.'))).toMatchObject({ kind: 'refused', message: 'A resolution reason between 3 and 500 characters is required.' });
    expect(resolveFailure(err(404, 'Withdrawal not found.')).kind).toBe('refused');
  });

  it('a 403 is a missing right', () => {
    expect(resolveFailure(err(403, 'Admin permission required: withdrawals.approve')).kind).toBe('right');
  });

  it('a 500 or no answer is unknown: it may have been done', () => {
    for (const e of [err(500, 'WITHDRAWAL_ALREADY_FINALIZED'), err(undefined, 'Failed to fetch'), new Error('timeout')]) {
      const f = resolveFailure(e);
      expect(f.kind).toBe('unknown');
      expect(f.message).toContain('may or may not have been made');
      expect(f.message.toLowerCase()).not.toContain('failed to resolve');
    }
  });
});
