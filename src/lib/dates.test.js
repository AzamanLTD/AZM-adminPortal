import { describe, expect, it } from 'vitest';
import { clockText, dayText, momentText } from './dates';

describe('dates as Ghana writes them', () => {
  it('put the day first and the month in words, on every computer', () => {
    const at = new Date(2026, 11, 6, 14, 30);
    expect(dayText(at)).toBe('6 Dec 2026');
    expect(momentText(at)).toBe('6 Dec 2026, 14:30');
    expect(clockText(at)).toBe('14:30');
    for (const none of [null, undefined, '', 'not a date']) expect([dayText(none), momentText(none), clockText(none)]).toEqual(['—', '—', '—']);
  });
  it('no page leaves the way a date is written to the computer it is read on', () => {
    const files = import.meta.glob(['/src/**/*.{js,jsx}', '!/src/**/*.test.*'], { query: '?raw', import: 'default', eager: true });
    const loose = Object.entries(files)
      .filter(([, text]) => /toLocale(Date|Time)String\((\)|\[\]|undefined)|new Date\([^()]*\)\.toLocaleString\(\)/.test(text))
      .map(([file]) => file);
    expect(loose).toEqual([]);
  });
});
