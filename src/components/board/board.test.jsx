// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { before, compare, fit, smooth, usual, within } from './days';
import { Big, Deck, UsualDay, dayName } from './Board';
import { readPlatformDays } from '@/lib/readers/platformDays';

afterEach(cleanup);

describe('the sums of the board', () => {
  const list = [1, 2, 3, 4, 5, 6];
  it('takes the days chosen and as many before them', () => {
    expect(within(list, { from: 4, to: 5 })).toEqual([5, 6]);
    expect(before(list, { from: 4, to: 5 })).toEqual([3, 4]);
  });
  it('knows nothing of days that are not known', () => {
    expect(within(null, { from: 0, to: 1 })).toBeNull();
    expect(before(list, { from: 1, to: 3 })).toBeNull();
    expect(compare(null, 4, { from: 0, to: 0 })).toBeNull();
    expect(compare(4, null, { from: 0, to: 0 })).toBeNull();
  });
  it('says how days compare: a share of many, a number of few', () => {
    expect(compare(150, 100, { from: 0, to: 6 })).toEqual({ way: 'up', chip: '+50%', words: '50 more than the 7 days before' });
    expect(compare(1, 4, { from: 3, to: 3 })).toEqual({ way: 'down', chip: '−3', words: '3 less than the day before' });
    expect(compare(0, 0, { from: 3, to: 3 }).words).toBe('None, as in the day before');
  });
  it('has no usual day from too few days or from mostly empty ones', () => {
    expect(usual([1, 2, 3])).toBeNull();
    expect(usual([0, 0, 0, 0, 0, 0, 0, 0, 9])).toBeNull();
    expect(usual([4, 4, 4, 4, 4, 4, 4, 4, 9])).toEqual({ low: 4, middle: 4, high: 4 });
  });
  it('keeps the window inside the days there are', () => {
    expect(fit({ from: -3, to: 2 }, 30)).toEqual({ from: 0, to: 5 });
    expect(fit({ from: 28, to: 34 }, 30)).toEqual({ from: 23, to: 29 });
    expect(fit({ from: 5, to: 4 }, 30)).toEqual({ from: 5, to: 5 });
  });
  it('draws a day of nothing at the bottom, never under it', () => {
    const ys = [...smooth([[0, 100], [10, 0], [20, 100], [30, 100]]).matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys)).toBeLessThanOrEqual(100);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
  });
  it('names a day', () => { expect(dayName('2026-12-06')).toBe('6 Dec'); });
});

describe('the days the server sends', () => {
  const body = { days: ['2026-12-25', '2026-12-26'], people: { total: 9, joined: [1, 2] }, businesses: { joined: [0, 0] }, orders: { byDay: [3, 4], byVertical: [{ vertical: 'EAT', byDay: [3, 4] }] } };
  it('are read as they are, what is missing as unknown', () => {
    expect(readPlatformDays(body)).toMatchObject({ people: { total: 9, seenToday: null, joined: [1, 2] }, orders: { byVertical: { eat: [3, 4] } } });
  });
  it('are refused whole when a list does not match the days', () => {
    expect(readPlatformDays({ ...body, people: { joined: [1] } })).toBeNull();
    expect(readPlatformDays({ ...body, days: [] })).toBeNull();
    expect(readPlatformDays({ ...body, orders: { byDay: [3, null], byVertical: [] } })).toBeNull();
    expect(readPlatformDays(null)).toBeNull();
  });
});

describe('the pieces', () => {
  it('an unknown figure is a dash with no unit beside it', () => {
    const { container } = render(<Big value={null} small="cedis" />);
    expect(container.textContent).toBe('—');
  });
  it('draws nothing of days that are not known', () => {
    const { container } = render(<UsualDay days={null} names={[]} span={{ from: 0, to: 0 }} />);
    expect(container.querySelector('path')).toBeNull();
  });
  it('one card of the deck is out; another comes out when it is pressed, and only the one out offers its work', () => {
    const [first, second] = [vi.fn(), vi.fn()];
    render(<MemoryRouter><Deck label="What needs you" cards={[
      { key: 'a', name: 'Papers', count: 4, says: 'Four people wait', act: 'Check them', onAct: first },
      { key: 'b', name: 'Disputes', count: 2, says: 'Two are open', act: 'Open disputes', onAct: second },
    ]} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: /Check them/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Open disputes/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Disputes/ }));
    fireEvent.click(screen.getByRole('button', { name: /Open disputes/ }));
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
