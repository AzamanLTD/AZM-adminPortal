import { describe, expect, it, vi } from 'vitest';
import { beginCredit, creditAmount, creditLabel, creditOutcome, pendingCredit, settleCredit } from './creditFlow';

const err = (statusCode, code, message = 'x') => Object.assign(new Error(message), statusCode == null ? {} : { statusCode }, code ? { code } : {});

describe('a credit to a person', () => {
  it('sends the amount as the exact text typed, and labels it unrounded', () => {
    expect(creditAmount(' 50.123456 ')).toBe('50.123456');
    expect(creditAmount('0.00000001')).toBe('0.00000001');
    expect(creditAmount('1e3')).toBeNull();
    expect(creditAmount('-5')).toBeNull();
    expect(creditAmount('0')).toBeNull();
    expect(creditAmount('0.000000001')).toBeNull();
    expect(creditLabel('1250.123456')).toBe('$1,250.123456');
    expect(creditLabel('50')).toBe('$50.00');
    expect(creditLabel('0.5')).toBe('$0.50');
  });

  it('keeps one key per credit until its outcome is known, across closing and opening', () => {
    const newKey = vi.fn().mockReturnValueOnce('k1').mockReturnValueOnce('k2');
    const a = beginCredit(41, '50.10', 'Refund of a fee', newKey);
    expect(a).toEqual({ key: 'k1', amount: '50.10', reason: 'Refund of a fee' });
    // The drawer is closed and opened again: the same credit, same key, comes back.
    expect(pendingCredit(41)).toEqual(a);
    expect(beginCredit(41, '999', 'something else', newKey)).toBe(a);
    expect(newKey).toHaveBeenCalledTimes(1);
    settleCredit(41);
    expect(pendingCredit(41)).toBeNull();
    expect(beginCredit(41, '20', 'Next one', newKey).key).toBe('k2');
    settleCredit(41);
  });

  it('a 409 means the first credit is being or was processed, never a failure', () => {
    const inProgress = creditOutcome({ error: err(409, 'IDEMPOTENCY_IN_PROGRESS') });
    expect(inProgress.kind).toBe('processing');
    expect(inProgress.settled).toBe(false);
    expect(inProgress.message).not.toMatch(/fail/i);
    const conflict = creditOutcome({ error: err(409, 'IDEMPOTENCY_PAYLOAD_CONFLICT') });
    expect(conflict.kind).toBe('processed');
    expect(conflict.message).toMatch(/already processed/);
    expect(conflict.message).not.toMatch(/fail/i);
  });

  it('no answer may have credited: the key is kept', () => {
    const o = creditOutcome({ error: err(undefined, null, 'The operation was aborted.') });
    expect(o.kind).toBe('unknown');
    expect(o.settled).toBe(false);
    expect(creditOutcome({ error: err(504) }).settled).toBe(false);
    expect(creditOutcome({ body: { success: false } }).kind).toBe('unknown');
  });

  it('a refusal or the route\'s own failure credited nothing: the key is dropped', () => {
    expect(creditOutcome({ error: err(403) })).toEqual(expect.objectContaining({ kind: 'refused', settled: true }));
    expect(creditOutcome({ error: err(500) })).toEqual(expect.objectContaining({ kind: 'refused', settled: true }));
    expect(creditOutcome({ body: { success: true, message: 'Credited 50.10 USDC' } })).toEqual({ kind: 'done', settled: true, message: 'Credited 50.10 USDC' });
  });
});
