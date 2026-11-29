/**
 * What a spine says about its page right now.
 *
 * A folded page still tells you its one figure: disputes open, withdrawals
 * waiting, businesses to verify. They all come from the one answer the portal
 * already asks for its menu counts (the admin stats, shared here by key), so
 * a spine costs no request of its own. A figure the answer does not carry is
 * shown as not loaded; it is never shown as 0.
 */
import { useStats } from '@/lib/useAdminData';

const plural = (n) => (n === 1 ? '' : 's');

/** page → [field of the stats answer, what to say about it] */
export const SPINE_FEEDS = {
  '/war-room': ['activeDisputes', (n) => (n === 0 ? 'No disputes are open.' : `${n} dispute${plural(n)} open.`)],
  '/escrow-disputes': ['disputedEscrows', (n) => (n === 0 ? 'No escrows are disputed.' : `${n} escrow${plural(n)} disputed.`)],
  '/users': ['pendingKyc', (n) => (n === 0 ? 'No identity checks are waiting.' : `${n} identity check${plural(n)} waiting.`)],
  '/withdrawals': ['pendingWithdrawals', (n) => (n === 0 ? 'No withdrawals are waiting.' : `${n} withdrawal${plural(n)} waiting.`)],
  '/business-kyb': ['pendingBusinessKyb', (n) => (n === 0 ? 'No businesses are waiting to be verified.' : `${n} business${n === 1 ? '' : 'es'} waiting to be verified.`)],
};

/**
 * @param {string[]} keys   pages folded on the desk
 * @param {(key: string) => boolean} may   whether this person may read a page's figure
 * @returns {Record<string, {state: string, figure?: number, tone?: string|null, line: string}>}
 */
export function useSpineFigures(keys, may) {
  const stats = useStats();
  /** @type {Record<string, {state: string, figure?: number, tone?: string|null, line: string}>} */
  const figures = {};
  keys.filter((key) => SPINE_FEEDS[key] && may(key)).forEach((key) => {
    const [field, say] = SPINE_FEEDS[key];
    const value = stats.data ? stats.data[field] : undefined;
    if (typeof value === 'number' && Number.isFinite(value)) {
      figures[key] = { state: 'ready', figure: value, tone: value > 0 ? 'hold' : null, line: say(value) };
    } else if (stats.isError || stats.data) {
      figures[key] = { state: 'failed', line: 'Could not be loaded just now.' };
    } else {
      figures[key] = { state: 'loading', line: 'Loading…' };
    }
  });
  return figures;
}
