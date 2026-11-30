// src/lib/inFlight.js
// =============================================================================
// One request at a time, for an action that moves money or cannot be undone.
//
// A switched-off button is not enough on its own: React redraws the button
// only after the request's state has travelled back through the query
// library, and a fast second press lands before that. So the handler itself
// asks the gate first, and the gate says no while the first request is out.
// =============================================================================
import { useRef } from 'react';

/**
 * @returns {{ readonly busy: boolean, run: <T>(fn: () => T | Promise<T>) => Promise<T> | undefined }}
 *   run(fn): calls fn and returns its promise, or does nothing (undefined)
 *   while an earlier fn has not settled.
 */
export function createGate() {
  let busy = false;
  return {
    get busy() { return busy; },
    run(fn) {
      if (busy) return undefined;
      busy = true;
      let out;
      try {
        out = fn();
      } catch (err) {
        busy = false;
        throw err;
      }
      return Promise.resolve(out).finally(() => { busy = false; });
    },
  };
}

/** A gate that lives as long as the component. */
export function useGate() {
  const ref = useRef(/** @type {ReturnType<typeof createGate> | null} */ (null));
  if (!ref.current) ref.current = createGate();
  return ref.current;
}

/**
 * Send a react-query mutation through a gate: a second call while the first
 * is out does nothing. The mutation's own onSuccess / onError still run; the
 * rejection is kept here so it is not reported twice.
 * @template V
 * @param {ReturnType<typeof createGate>} gate
 * @param {{ mutateAsync: (v: V) => Promise<unknown> }} mutation
 * @param {V} [variables]
 */
export function sendOnce(gate, mutation, variables) {
  return gate.run(() => mutation.mutateAsync(/** @type {V} */ (variables)).catch(() => undefined));
}
