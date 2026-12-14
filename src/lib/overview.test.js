import { describe, expect, it } from 'vitest';
import {
  classicOverviewOn, CLASSIC_OVERVIEW_KEY, queueLine, needsNow, platformState, verticalFigures, VERTICALS, liveFeedWords,
} from './overview';

const ok = (value) => ({ value });
const spec = (key, read, figure = (v) => ({ n: v })) => ({ key, label: `Queue ${key}`, to: `/${key}`, read, figure });
const refused403 = { statusCode: 403, message: 'Admin permission required: users.view' };

describe('the rollback switch', () => {
  const store = (v) => ({ getItem: (k) => (k === CLASSIC_OVERVIEW_KEY ? v : null) });
  it('shows the new Overview by default', () => {
    expect(classicOverviewOn({ env: {}, storage: store(null) })).toBe(false);
    expect(classicOverviewOn({ env: { VITE_ADMIN_OVERVIEW: 'new' }, storage: store('anything') })).toBe(false);
  });
  it('goes back to the old page from the build setting or from one browser', () => {
    expect(classicOverviewOn({ env: { VITE_ADMIN_OVERVIEW: 'classic' }, storage: store(null) })).toBe(true);
    expect(classicOverviewOn({ env: { VITE_ADMIN_OVERVIEW: 'Classic' }, storage: null })).toBe(true);
    expect(classicOverviewOn({ env: {}, storage: store('classic') })).toBe(true);
  });
  it('does not break when storage cannot be read', () => {
    const broken = { getItem: () => { throw new Error('denied'); } };
    expect(classicOverviewOn({ env: {}, storage: broken })).toBe(false);
  });
});

describe('one queue', () => {
  it('counts what waits and says none when none', () => {
    expect(queueLine(spec('a', ok(4)))).toMatchObject({ state: 'waiting', n: 4 });
    expect(queueLine(spec('a', ok(0)))).toMatchObject({ state: 'clear', n: 0 });
  });
  it('is loading while there is no answer, never none', () => {
    expect(queueLine(spec('a', { loading: true })).state).toBe('loading');
    expect(queueLine(spec('a', {})).state).toBe('loading');
  });
  it('says a refusal is a refusal and a failure is not checked', () => {
    expect(queueLine(spec('a', { failed: true, error: refused403 })).state).toBe('refused');
    expect(queueLine(spec('a', { failed: true, error: new Error('boom') })).state).toBe('failed');
  });
  it('does not turn an answer without its figure into a zero', () => {
    const line = queueLine(spec('a', ok({}), () => null));
    expect(line.state).toBe('failed');
    expect(line.n).toBeNull();
    expect(queueLine(spec('a', ok(1), () => ({ n: Number.NaN }))).state).toBe('failed');
  });
  it('keeps the "and more" mark of a capped count', () => {
    expect(queueLine(spec('a', ok(50), (v) => ({ n: v, more: true }))).more).toBe(true);
  });
});

describe('needs a human now', () => {
  it('is all clear only when every queue was read and every one is empty', () => {
    expect(needsNow([spec('a', ok(0)), spec('b', ok(0))]).allClear).toBe(true);
    expect(needsNow([spec('a', ok(0)), spec('b', { failed: true, error: new Error('x') })]).allClear).toBe(false);
    expect(needsNow([spec('a', ok(0)), spec('b', { loading: true })]).allClear).toBe(false);
  });
  it('lists the biggest queue first and totals only what was counted', () => {
    const s = needsNow([spec('a', ok(2)), spec('b', ok(9)), spec('c', ok(0)), spec('d', { failed: true, error: new Error('x') })]);
    expect(s.waiting.map((l) => l.key)).toEqual(['b', 'a']);
    expect(s.total).toBe(11);
    expect(s.unchecked.map((l) => l.key)).toEqual(['d']);
    expect(s.partial).toBe(true);
  });
  it('calls a total complete when nothing is unchecked or capped', () => {
    expect(needsNow([spec('a', ok(2)), spec('b', ok(1))]).partial).toBe(false);
    expect(needsNow([spec('a', ok(2), (v) => ({ n: v, more: true }))]).partial).toBe(true);
  });
});

describe('platform state', () => {
  it('answers only when the server answered', () => {
    expect(platformState({ value: { x: 1 } })).toBe('answering');
    expect(platformState({ loading: true })).toBe('loading');
    expect(platformState({})).toBe('loading');
  });
  it('is unreachable on a failure and refused on a 403', () => {
    expect(platformState({ failed: true, error: new Error('down') })).toBe('unreachable');
    expect(platformState({ failed: true, error: refused403 })).toBe('refused');
  });
});

describe('the verticals', () => {
  it('are the five, and Real Estate is not one', () => {
    expect(VERTICALS.map((v) => v.label)).toEqual(['Eat', 'Shop', 'Stay', 'Ride', 'Fuel']);
  });
  it('report only Eat, from the dine-in overview; the rest are unknown', () => {
    const f = verticalFigures({ value: { openTabs: 3, finalizedTabs: 0, closedToday: null } });
    expect(f.eat.source).toBe('dine-in');
    expect(f.eat.figures.map((x) => x.value)).toEqual([3, 0, null]);
    for (const k of ['shop', 'stay', 'ride', 'fuel']) {
      expect(f[k].source).toBeNull();
      expect(f[k].figures.every((x) => x.value === null)).toBe(true);
    }
  });
  it('has no figure for Eat before the dine-in answer, not zeros', () => {
    expect(verticalFigures({ loading: true }).eat.figures.every((x) => x.value === null)).toBe(true);
  });
});

describe('the live feed', () => {
  it('says unknown as a dash', () => {
    expect(liveFeedWords(true)).toBe('Connected');
    expect(liveFeedWords(false)).toBe('Not connected');
    expect(liveFeedWords(null)).toBe('—');
  });
});
