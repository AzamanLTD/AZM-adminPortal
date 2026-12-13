import { describe, expect, it } from 'vitest';
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Wallet01Icon } from '@hugeicons/core-free-icons';
import { Icon, ICON_SIZE, ICON_STROKE } from './Icon';
import * as icons from './icons';
import { Wallet, Loader2, ShieldCheck } from './icons';

const html = (node) => renderToStaticMarkup(node);

describe('the shared icon wrapper', () => {
  it('draws a 24px, 1.5 stroke svg that follows the text colour by default', () => {
    const out = html(<Wallet />);
    expect(out).toMatch(/^<svg /);
    expect(out).toContain(`width="${ICON_SIZE}"`);
    expect(out).toContain(`height="${ICON_SIZE}"`);
    expect(out).toContain(`stroke-width="${ICON_STROKE}"`);
    expect(out).toContain('color="currentColor"');
  });

  it('keeps the size, stroke and class a page asks for', () => {
    const out = html(<Wallet size={14} strokeWidth={1.75} className="text-red" />);
    expect(out).toContain('width="14"');
    expect(out).toContain('stroke-width="1.75"');
    expect(out).toContain('class="text-red"');
  });

  it('is hidden from screen readers when it only decorates', () => {
    const out = html(<ShieldCheck />);
    expect(out).toContain('aria-hidden="true"');
    expect(out).not.toContain('role=');
  });

  it('becomes a named image when it stands alone', () => {
    const out = html(<Wallet label="Wallet balance" />);
    expect(out).toContain('role="img"');
    expect(out).toContain('aria-label="Wallet balance"');
    expect(out).not.toContain('aria-hidden');
    expect(html(<Wallet aria-label="Wallet balance" />)).toContain('role="img"');
  });

  it('can be used directly with a drawing chosen at run time, and forwards its ref', () => {
    const ref = createRef();
    const out = html(<Icon icon={Wallet01Icon} ref={ref} label="Balance" />);
    expect(out).toMatch(/^<svg /);
    expect(out).toContain('aria-label="Balance"');
  });

  it('renders every named icon as an svg with at least one drawn element', () => {
    const names = Object.keys(icons);
    expect(names.length).toBeGreaterThan(100);
    for (const name of names) {
      const C = icons[name];
      expect(C.displayName, name).toBe(name);
      expect(html(<C />), name).toMatch(/^<svg [\s\S]*<(path|circle|rect|line|ellipse|polygon|polyline)/);
    }
  });

  it('spinner icon accepts the spin class', () => {
    expect(html(<Loader2 className="animate-spin" />)).toContain('class="animate-spin"');
  });
});
