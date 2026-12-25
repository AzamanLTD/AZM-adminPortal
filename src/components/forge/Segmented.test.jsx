// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Segmented } from './Segmented';

afterEach(cleanup);

function Three() {
  const [value, setValue] = useState('b');
  return <Segmented ariaLabel="Which" value={value} onChange={setValue} options={['a', 'b', 'c'].map((v) => ({ value: v, label: v.toUpperCase() }))} />;
}

describe('Segmented from the keyboard', () => {
  it('is one stop for Tab, and the arrows choose and go round the ends', () => {
    render(<Three />);
    const tab = (name) => screen.getByRole('tab', { name });
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    tab('B').focus();
    fireEvent.keyDown(tab('B'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('C'));
    expect(tab('C').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('C'), { key: 'ArrowRight' });
    expect(tab('A').getAttribute('aria-selected')).toBe('true');
  });
});
