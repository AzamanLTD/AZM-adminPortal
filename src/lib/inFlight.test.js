import { describe, expect, it, vi } from 'vitest';
import { createGate, sendOnce } from './inFlight';

describe('one request at a time', () => {
  it('a second press while the first is out does nothing', async () => {
    const gate = createGate();
    let finish;
    const fn = vi.fn(() => new Promise((r) => { finish = r; }));
    const first = gate.run(fn);
    expect(gate.busy).toBe(true);
    expect(gate.run(fn)).toBeUndefined();
    expect(gate.run(fn)).toBeUndefined();
    expect(fn).toHaveBeenCalledTimes(1);
    finish('done');
    await expect(first).resolves.toBe('done');
    expect(gate.busy).toBe(false);
    gate.run(() => 'again');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a failed request frees the gate', async () => {
    const gate = createGate();
    await expect(gate.run(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(gate.busy).toBe(false);
    expect(() => gate.run(() => { throw new Error('sync'); })).toThrow('sync');
    expect(gate.busy).toBe(false);
  });

  it('a mutation sent twice in a row goes out once, and its rejection is kept quiet', async () => {
    const gate = createGate();
    let fail;
    const mutation = { mutateAsync: vi.fn(() => new Promise((_, reject) => { fail = reject; })) };
    const a = sendOnce(gate, mutation, 7);
    const b = sendOnce(gate, mutation, 7);
    expect(b).toBeUndefined();
    expect(mutation.mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutation.mutateAsync).toHaveBeenCalledWith(7);
    fail(new Error('refused'));
    await expect(a).resolves.toBeUndefined();
    expect(gate.busy).toBe(false);
  });
});
