/**
 * What somebody did, day by day: signing in and out, what they changed, and
 * what refused them. Never what they wrote or looked for: it is not kept.
 */
import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { Button, Segmented } from '@/components/forge';
import { ArrowDownToLine, Ban, Edit2, LogOut } from '@/components/icons';
import { Did, ThreadDay, byDay } from '@/components/rows/Thread';
import { deviceWords, doorWords, readActivity, verbOf, whyRefused } from '@/lib/readers/activity';

/** @type {Record<string, [any, string]>} */
const LOOK = { SIGN_IN: [ArrowDownToLine, 'growth'], SIGN_OUT: [LogOut, 'system'], DID: [Edit2, 'people'], REFUSED: [Ban, 'wait'] };
const clock = (/** @type {string|null} */ iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');

/** @typedef {import('@/lib/people').PersonPage['activity']} First */

/** @param {First['events'][number]} e */
function did(e) {
  const verb = e.kind === 'DID' ? verbOf(e.door) : null;
  const what = e.kind === 'SIGN_IN' ? 'Signed in' : e.kind === 'SIGN_OUT' ? 'Signed out' : e.kind === 'REFUSED' ? `Refused: ${doorWords(e.door)}` : doorWords(e.door);
  return `${what}${verb ? `: ${verb}` : ''}${e.times > 1 ? `, ${e.times} times` : ''}`;
}

/** @param {{ who: { id: number, name: string, picture: string|null }, first: First, full: boolean }} props */
export default function PersonThread({ who, first, full }) {
  const [only, setOnly] = useState('ALL');
  const older = useInfiniteQuery({
    queryKey: ['people', 'activity', who.id, first.next],
    queryFn: async ({ pageParam }) => {
      const page = readActivity(await api.users.activity(who.id, { before: pageParam }));
      if (!page) throw new Error('unread');
      return page;
    },
    initialPageParam: /** @type {string|undefined} */ (first.next ?? undefined),
    getNextPageParam: (page) => page.next ?? undefined,
    enabled: false,
    retry: false,
  });
  const events = [...first.events, ...(older.data?.pages.flatMap((p) => p.events) ?? [])];
  const shown = only === 'REFUSED' ? events.filter((e) => e.kind === 'REFUSED') : events;
  const more = full && (older.data ? older.hasNextPage : Boolean(first.next));
  return (
    <div className="i-stack">
      {full ? <Segmented ariaLabel="What to show" value={only} onChange={setOnly} options={[{ value: 'ALL', label: 'Everything' }, { value: 'REFUSED', label: 'Refused only' }]} /> : null}
      {shown.length === 0 ? <p className="i-muted">{only === 'REFUSED' ? 'Nothing refused them.' : `Nothing in the last ${first.keepDays ?? 30} days.`}</p>
        : byDay(shown, (e) => e.at).map(({ day, rows }) => (
          <ThreadDay key={day} day={day} count={rows.length}>
            {rows.map((e) => {
              const [mark, tone] = LOOK[e.kind] || LOOK.DID;
              return (
                <Did key={e.id} who={who.name} src={who.picture} mark={mark} tone={tone} did={did(e)} at={clock(e.at)}
                  to={[e.kind === 'REFUSED' ? whyRefused(e.status, e.code, e.door) : null, deviceWords(e.device), e.address].filter(Boolean).join(' · ')} />
              );
            })}
          </ThreadDay>
        ))}
      {more ? <Button size="sm" loading={older.isFetching} onClick={() => (older.data ? older.fetchNextPage() : older.refetch())}>Show older</Button> : null}
      {older.isError ? <p className="i-small" role="status">The older entries could not be loaded. Try again.</p> : null}
      <p className="i-small">Kept for {first.keepDays ?? '—'} days. What they wrote, sent, looked for or read is never kept here.</p>
    </div>
  );
}
