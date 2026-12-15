import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ForgeHero, { forgeLine } from './ForgeHero';
import { tierFor } from '@/lib/motionTier';
import { MOTIONS, tierOfMotion } from '@/lib/look/looks';

const summary = (o) => ({ lines: [], waiting: [], unchecked: [], loading: false, allClear: false, total: 0, partial: false, ...o });

describe('the forge head says only what was read', () => {
  it('counts while the reads arrive, and is never "clear" before they have', () => {
    expect(forgeLine(summary({ loading: true })).kind).toBe('counting');
    expect(forgeLine(null).kind).toBe('counting');
  });
  it('is clear only when every queue was read and every one is empty', () => {
    expect(forgeLine(summary({ allClear: true }))).toEqual({ kind: 'clear', text: 'Every queue is clear' });
  });
  it('counts the waiting, and says "at least" when a queue was not checked', () => {
    const w = [{ key: 'a', n: 3 }, { key: 'b', n: 2 }];
    expect(forgeLine(summary({ waiting: w, total: 5 })).text).toBe('5 waiting across 2 queues');
    expect(forgeLine(summary({ waiting: [w[0]], total: 3, partial: true })).text).toBe('At least 3 waiting across 1 queue');
  });
  it('a queue that could not be read is not "nothing waiting"', () => {
    const line = forgeLine(summary({ unchecked: [{ key: 'k', state: 'failed' }] }));
    expect(line.kind).toBe('unchecked');
    expect(line.text).toMatch(/could not be checked/);
  });
});

describe('the forge head', () => {
  it('draws a picture hidden from screen readers and carries the tier and the sentence', () => {
    const html = renderToStaticMarkup(<ForgeHero summary={summary({ allClear: true })} tier="lite" />);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toContain('data-tier="lite"');
    expect(html).toContain('Every queue is clear');
  });
});

describe('movement is the visual tier', () => {
  it('Full, Lite and Calm are the three tiers, and reduced motion is always Still', () => {
    expect(Object.keys(MOTIONS)).toEqual(['full', 'lite', 'calm']);
    expect(tierOfMotion('calm')).toBe('still');
    expect(tierFor('full', false)).toBe('full');
    expect(tierFor('lite', false)).toBe('lite');
    expect(tierFor('full', true)).toBe('still');
    expect(tierFor('lite', true)).toBe('still');
  });
});
