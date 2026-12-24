// src/lib/support.hooks.js — the support desk's reads, asked again while in use.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { DESK_KEY, PEOPLE_KEY, SUPPORT_KEY, readDesk, readList, readOr, readPeople, readThread, supportApi } from './support';

const DESK_EVERY = 30_000;
const LIST_EVERY = 20_000;
const THREAD_EVERY = 10_000;

/** @param {any} error */
const statusOf = (error) => error?.statusCode ?? error?.status;

/** Whether I am on, and how many wait for an answer. */
export const useDesk = () => useQuery({
  queryKey: DESK_KEY, queryFn: () => readOr(supportApi.me(), readDesk, 'the support desk'), refetchInterval: DESK_EVERY,
});

/**
 * Whether the menu lists the support pages, and what waits there.
 *
 * Listed once the server has answered for them. An older server says 404, and
 * they are not listed at all. An admin without the right sees them switched
 * off with the reason, like any other page.
 * @param {{ data?: { mine: number, waiting: number }, error?: any }} desk
 */
export function doorOf({ data, error }) {
  const status = statusOf(error);
  if (status === 403) return { listed: true, refusal: 'Needs support.desk or the support right, which you do not hold.', waiting: undefined };
  if (!data) return { listed: Boolean(status) && status !== 404, refusal: null, waiting: undefined };
  return { listed: status !== 404, refusal: null, waiting: data.mine + data.waiting || undefined };
}

export const useSupportPeople = () => useQuery({
  queryKey: PEOPLE_KEY, queryFn: () => readOr(supportApi.people(), readPeople, 'the support people'), refetchInterval: DESK_EVERY,
});

/** @param {{ view: string, q: string }} by */
export const useConversations = ({ view, q }) => useInfiniteQuery({
  queryKey: [...SUPPORT_KEY, 'list', view, q],
  initialPageParam: '',
  queryFn: ({ pageParam }) => readOr(supportApi.list({ view, q, cursor: pageParam }), readList, 'a list of conversations'),
  getNextPageParam: (last) => last.next || undefined,
  refetchInterval: LIST_EVERY,
});

/** @param {string} id */
export const threadKey = (id) => [...SUPPORT_KEY, 'thread', id];

/** A conversation, newest page first; older pages are asked for. @param {string} id */
export const useThread = (id) => useInfiniteQuery({
  queryKey: threadKey(id),
  initialPageParam: '',
  queryFn: ({ pageParam }) => readOr(supportApi.read(id, pageParam), readThread, 'a conversation'),
  getNextPageParam: (last) => last.older || undefined,
  refetchInterval: THREAD_EVERY,
});
