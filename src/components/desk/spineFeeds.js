/**
 * What a spine says about its page right now.
 *
 * A folded page still tells you its one figure: disputes open, withdrawals
 * waiting, businesses to verify. They are the same counts the menu's badges
 * show (src/lib/readers/queueCounts.js), shared by query key, so a spine
 * costs no request of its own. A count that did not load is shown as not
 * loaded, never as 0; one this admin may not see is not shown at all.
 */
import { useQueueCounts } from '@/lib/readers/queueCounts';

const plural = (n) => (n === 1 ? '' : 's');

/** page → [the menu's count key, what to say about it] */
export const SPINE_FEEDS = {
  '/war-room': ['disputes', (n) => (n === 0 ? 'No disputes are open.' : `${n} dispute${plural(n)} open.`)],
  '/escrow-disputes': ['escrow_disputes', (n) => (n === 0 ? 'No escrow disputes are waiting.' : `${n} escrow dispute${plural(n)} waiting.`)],
  '/users': ['kyc', (n) => (n === 0 ? 'No identity checks are waiting.' : `${n} identity check${plural(n)} waiting.`)],
  '/withdrawals': ['withdrawals', (n) => (n === 0 ? 'No withdrawals are waiting.' : `${n} withdrawal${plural(n)} waiting.`)],
  '/business-kyb': ['biz_kyb', (n, more) => (n === 0 ? 'No businesses are waiting to be verified.' : `${n}${more ? '+' : ''} business${n === 1 && !more ? '' : 'es'} waiting to be verified.`)],
};

/**
 * @param {string[]} keys   pages folded on the desk
 * @param {(key: string) => boolean} may   whether this person may read a page's figure
 * @returns {Record<string, {state: string, figure?: number|string, tone?: string|null, line: string}>}
 */
export function useSpineFigures(keys, may) {
  const counts = useQueueCounts();
  /** @type {Record<string, {state: string, figure?: number|string, tone?: string|null, line: string}>} */
  const figures = {};
  keys.filter((key) => SPINE_FEEDS[key] && may(key)).forEach((key) => {
    const [countKey, say] = SPINE_FEEDS[key];
    const c = counts[/** @type {keyof typeof counts} */ (countKey)];
    if (!c || c.state === 'refused') return;
    if (c.state === 'ready' && typeof c.figure === 'number') {
      figures[key] = {
        state: 'ready',
        figure: c.more ? `${c.figure}+` : c.figure,
        tone: c.figure > 0 ? 'hold' : null,
        line: say(c.figure, c.more),
      };
    } else if (c.state === 'failed') {
      figures[key] = { state: 'failed', line: 'Could not be loaded just now.' };
    } else {
      figures[key] = { state: 'loading', line: 'Loading…' };
    }
  });
  return figures;
}
