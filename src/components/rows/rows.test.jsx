// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Do, Dots, Pair, Row, Rows, Says, Sift, Which, Who, lettersOf } from './Rows';
import { byDay, dayWords } from './Thread';

afterEach(cleanup);
const show = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('a row', () => {
  const list = (over = {}) => (
    <Rows name="People" head={['Name', 'Balance']}>
      <Row onOpen={over.onOpen} testId="one">
        <Who name="Ama Owusu" detail="ama@example.com" />
        <Pair figure main={over.balance ?? null} />
        <Says>{over.act ? <Do onClick={over.act} label="Check the ID of Ama Owusu">Check</Do> : null}</Says>
        <Dots of="Ama Owusu" items={[false, { label: 'Ban', danger: true, onClick: over.ban }]} />
      </Row>
    </Rows>
  );
  it('opens when it is pressed, and a button in it does only its own work', () => {
    const [onOpen, act] = [vi.fn(), vi.fn()];
    show(list({ onOpen, act }));
    fireEvent.click(screen.getByRole('button', { name: 'Check the ID of Ama Owusu' }));
    expect(act).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('ama@example.com'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it('keeps the rest behind the dots, and closes after one is chosen', async () => {
    const ban = vi.fn();
    show(list({ ban }));
    expect(screen.queryByText('Ban')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More for Ama Owusu' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items).toHaveLength(1);
    fireEvent.click(items[0]);
    expect(ban).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull());
  });
  it('leaves out a cell with nothing to say', () => {
    show(list());
    expect(within(screen.getByTestId('one')).getAllByRole('cell').filter((c) => c.hasAttribute('data-none'))).toHaveLength(2);
  });
  it('has letters for a name, and none it would have to invent', () => {
    expect(lettersOf('Ama Owusu')).toBe('AO');
    expect(lettersOf('kofi.boateng')).toBe('KB');
    expect(typeof lettersOf('')).toBe('string');
  });
});

describe('which of them', () => {
  function Both() {
    const [which, setWhich] = useState('');
    const [role, setRole] = useState('');
    return (
      <>
        <Which name="Which people" value={which} onChange={setWhich} options={[{ value: '', label: 'All', count: 8 }, { value: 'x', label: 'Needs you', count: null }]} />
        <Sift groups={[{ key: 'role', name: 'Role', value: role, onChange: setRole, options: [{ value: '', label: 'Any' }, { value: 'dev', label: 'Developer' }] }]} />
      </>
    );
  }
  it('a count stands beside its name only when it is known', () => {
    show(<Both />);
    expect(screen.getByRole('tab', { name: 'All' }).textContent).toBe('All8');
    expect(screen.getByRole('tab', { name: 'Needs you' }).textContent).toBe('Needs you');
    fireEvent.click(screen.getByRole('tab', { name: 'Needs you' }));
    expect(screen.getByRole('tab', { name: 'Needs you' }).getAttribute('aria-selected')).toBe('true');
  });
  it('a filter in use stands beside the button and is taken away by a press', async () => {
    show(<Both />);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Developer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Role: Developer: take it away' }));
    expect(screen.queryByRole('button', { name: /take it away/ })).toBeNull();
  });
});

describe('things that happened, by day', () => {
  const now = new Date('2026-12-26T15:00:00').getTime();
  const at = (s) => new Date(s).toISOString();
  it('gathers them under the day in words, in the order given', () => {
    const rows = [{ t: at('2026-12-26T09:00:00') }, { t: at('2026-12-26T08:00:00') }, { t: at('2026-12-25T23:00:00') }];
    expect(byDay(rows, (r) => r.t, now).map((d) => d.rows.length)).toEqual([2, 1]);
    expect(dayWords(rows[0].t, now)).toMatch(/^Today/);
    expect(dayWords(rows[2].t, now)).toMatch(/^Yesterday/);
  });
});
