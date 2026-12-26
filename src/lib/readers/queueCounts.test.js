import { describe, it, expect } from 'vitest';
import { badgeFor, countOf, waitingIn } from './queueCounts';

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

describe('a badge from the answer about every queue', () => {
  const line = (key, count, allowed = true) => /** @type {any} */ ({ key, count, allowed });
  it('adds queues together only when each was counted', () => {
    expect(waitingIn({ data: [line('a', 2), line('b', 1)] }, 'a', 'b')).toEqual({ state: 'ready', figure: 3 });
    expect(waitingIn({ data: [line('a', 2), line('b', null)] }, 'a', 'b')).toEqual({ state: 'failed' });
    expect(waitingIn({ data: [line('a', 2)] }, 'a', 'b')).toEqual({ state: 'failed' });
  });
  it('a queue this admin may not see is refused, and an answer that is not in is loading', () => {
    expect(waitingIn({ data: [line('a', null, false)] }, 'a')).toEqual({ state: 'refused' });
    expect(waitingIn({}, 'a')).toEqual({ state: 'loading' });
    expect(waitingIn({ isError: true, error: { statusCode: 500 } }, 'a')).toEqual({ state: 'failed' });
  });
});
