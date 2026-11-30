import { describe, expect, it } from 'vitest';
import { effectiveTimeProblem, newConfirmation } from './moneySettingsContract';

describe('when a money-setting change takes effect', () => {
  it('a change starts with no time: now, as the server decides it on arrival', () => {
    expect(newConfirmation('quoteTtl.payment_topup', '90').effectiveFrom).toBe('');
  });
  it('a past time is refused: it would backdate the change', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(effectiveTimeProblem('2026-11-30T11:59:00.000Z', now)).toMatch(/backdated/);
    expect(effectiveTimeProblem('2026-12-01T09:00:00.000Z', now)).toBeNull();
    expect(effectiveTimeProblem(undefined, now)).toBeNull();
    expect(effectiveTimeProblem('', now)).toBeNull();
  });
});
