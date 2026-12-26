// src/lib/readers/board.hooks.js — what the morning board on the first page asks for.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { admin, paidDirect } from '@/lib/api';
import { readAs, useRead } from './ops.hooks';
import { periodDays, readPaidTotals } from './paidDirect';
import { readPlatformDays } from './platformDays';

/** The days asked for: the thirty shown, and thirty before them to compare with. */
export const BOARD_DAYS = 60;
const EVERY = 60_000;

/** People, businesses and orders by day. */
export function usePlatformDays() {
  return useRead(useQuery({
    queryKey: ['admin', 'platform-days', BOARD_DAYS],
    queryFn: () => readAs(() => admin.platformDays(BOARD_DAYS), readPlatformDays, 'the days of the platform'),
    refetchInterval: EVERY,
  }));
}

/** What businesses confirmed as received, by day, over the same days. */
export function usePaidDays() {
  return useRead(useQuery({
    queryKey: ['admin', 'paid-direct', 'days', BOARD_DAYS],
    queryFn: () => readAs(() => paidDirect.totals(periodDays(BOARD_DAYS)), readPaidTotals, 'the confirmed payments'),
    refetchInterval: EVERY,
  }));
}

/** The same for the days chosen, for its split between the verticals. The last answer stays while the next one comes. */
export function usePaidSpan(from, to) {
  return useRead(useQuery({
    queryKey: ['admin', 'paid-direct', 'span', from, to],
    queryFn: () => readAs(() => paidDirect.totals({ from, to }), readPaidTotals, 'the confirmed payments'),
    enabled: Boolean(from && to),
    placeholderData: keepPreviousData,
    refetchInterval: EVERY,
  }));
}
