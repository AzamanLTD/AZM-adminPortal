/**
 * Dates and times as Ghana writes them, whatever the computer is set to: the
 * day first, the month in words, the clock in 24 hours. "—" where there is
 * none, never "Invalid Date".
 */
const read = (/** @type {string|number|Date|null|undefined} */ v) => {
  const d = v == null || v === '' ? null : new Date(v);
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** `6 Dec 2026` @param {string|number|Date|null|undefined} v */
export const dayText = (v) => read(v)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) ?? '—';

/** `6 Dec 2026, 14:30` @param {string|number|Date|null|undefined} v */
export const momentText = (v) => read(v)?.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) ?? '—';

/** `14:30` @param {string|number|Date|null|undefined} v */
export const clockText = (v) => read(v)?.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) ?? '—';
