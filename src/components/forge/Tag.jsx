import { cn } from '@/lib/utils';

import { StateMark } from './StateMark';

/**
 * THE canonical status vocabulary. Adding a status means editing this map,
 * not writing a new colour object in a page file.
 */
export const STATUS = {
  // lifecycle
  DRAFT:      ['neutral','Draft'], PENDING:    ['warn','Pending'], IN_REVIEW:  ['info','In review'],
  ACTIVE:     ['ok','Active'], COMPLETED:  ['ok','Completed'], CANCELLED:  ['neutral','Cancelled'],
  FAILED:     ['bad','Failed'], SUSPENDED:  ['bad','Suspended'],
  // compliance
  UNVERIFIED: ['neutral','Unverified'], SUBMITTED:  ['info','Submitted'], VERIFIED:   ['ok','Verified'],
  REJECTED:   ['bad','Rejected'], EXPIRED:    ['warn','Expired'],
  // money
  UNPAID:     ['warn','Unpaid'], PART_PAID:  ['warn','Part paid'], PAID:       ['ok','Paid'],
  REFUNDED:   ['neutral','Refunded'], CHARGEBACK: ['bad','Chargeback'], HELD:       ['info','In escrow'],
  // ops
  UNASSIGNED: ['warn','Unassigned'], READY:      ['ok','Ready'], OCCUPIED:   ['info','Occupied'],
  DIRTY:      ['warn','Needs cleaning'], OUT_OF_ORDER:['bad','Out of order'], BOARDING:   ['info','Boarding'],
  DEPARTED:   ['neutral','Departed'], DELAYED:    ['bad','Delayed'],
  // risk
  LOW:['ok','Low risk'], MEDIUM:['warn','Medium risk'], HIGH:['bad','High risk'],
};

/**
 * A word on a label in the colour of its state, never a coloured dot beside it.
 * `mark` draws what kind of state it is (StateMark): something is happening
 * now, is on hold, waits for somebody, is done or has stopped.
 * @param {{ status?: string, tone?: string, children?: any, mark?: 'live'|'paused'|'waiting'|'done'|'stopped', className?: string }} props
 */
export function Tag({ status, tone, mark, children, className = '' }) {
  const [t, label] = STATUS[status] ?? [tone ?? 'neutral', children ?? status ?? 'Unknown'];
  return (
    <span className={cn('f-tag', `f-tag--${tone ?? t}`, className)}>
      {mark ? <StateMark of={mark} /> : null}
      {children ?? label}
    </span>
  );
}
export const Badge = Tag;
