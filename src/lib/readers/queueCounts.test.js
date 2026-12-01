import { describe, it, expect } from 'vitest';
import { badgeFor, countOf } from './queueCounts';

describe('what is waiting', () => {
  it('a count the server gave is shown, and "more" reads as N+', () => {
    expect(badgeFor({ state: 'ready', figure: 4 })).toBe(4);
    expect(badgeFor({ state: 'ready', figure: 50, more: true })).toBe('50+');
  });

  it('nothing waiting shows no badge', () => {
    expect(badgeFor({ state: 'ready', figure: 0 })).toBeUndefined();
  });

  it('a count that failed, is loading, or is refused is never a number', () => {
    for (const state of /** @type {const} */ (['failed', 'loading', 'refused'])) {
      expect(badgeFor({ state })).toBeUndefined();
    }
    expect(badgeFor(undefined)).toBeUndefined();
  });

  it('a refusal is told apart from a failure', () => {
    expect(countOf({ failed: true, error: { statusCode: 403 } }, () => null)).toEqual({ state: 'refused' });
    expect(countOf({ failed: true, error: { statusCode: 500 } }, () => ({ figure: 3 }))).toEqual({ state: 'failed' });
    expect(countOf({ failed: false }, () => ({ figure: 3 }))).toEqual({ state: 'ready', figure: 3 });
    expect(countOf({ failed: false }, () => null)).toEqual({ state: 'loading' });
  });
});
