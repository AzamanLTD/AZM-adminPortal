import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatCard, refusedBy } from './StatCard';

const html = (props) => renderToStaticMarkup(<StatCard label="Active staff" {...props} />);

describe('a stat tile', () => {
  it('never draws a missing value as a blank figure', () => {
    for (const value of [undefined, null, '']) {
      const out = html({ value });
      expect(out).toContain('data-state="not-sent"');
      expect(out).toContain('Not in the server&#x27;s answer.');
      expect(out).not.toContain('i-stat__value');
    }
  });
  it('draws a 0 the server sent', () => {
    expect(html({ value: '0' })).toContain('<div class="i-stat__value">0</div>');
    expect(html({ value: 0 })).toContain('<div class="i-stat__value">0</div>');
  });
  it('says a refusal, naming the right, instead of a failure', () => {
    const out = html({ value: null, failed: true, refused: 'Refused: needs staff.view.' });
    expect(out).toContain('data-state="refused"');
    expect(out).toContain('Refused: needs staff.view.');
    expect(out).not.toContain('Could not be loaded');
  });
});

describe('what a refusal says', () => {
  const e403 = (message, requiredPermissions) => Object.assign(new Error(message), { statusCode: 403 }, requiredPermissions ? { requiredPermissions } : {});
  it('names the right from the refusal, its message, or the route the page knows', () => {
    expect(refusedBy(e403('x', ['fees.manage']))).toBe('Refused: needs fees.manage.');
    expect(refusedBy(e403('Admin permission required: users.ban or users.unban'))).toBe('Refused: needs users.ban or users.unban.');
    expect(refusedBy(e403('Control-plane permission required: staff.view'))).toBe('Refused: needs staff.view.');
    expect(refusedBy(e403('Forbidden'), 'reports.view')).toBe('Refused: needs reports.view.');
    expect(refusedBy(e403('Forbidden'))).toBe('Refused for this admin.');
  });
  it('is not a refusal unless 403', () => {
    expect(refusedBy(Object.assign(new Error('x'), { statusCode: 500 }), 'fees.manage')).toBe(false);
    expect(refusedBy(null)).toBe(false);
  });
});
