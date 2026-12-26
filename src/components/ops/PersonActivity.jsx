/**
 * What was done with one account: where it is signed in, what the person made,
 * and, newest first, what they did and what refused them. Never what they
 * wrote, sent or searched for: the server does not keep it.
 *
 *   GET /api/admin/users/:id/activity?before=&only=REFUSED   users.view
 */
import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { Button, Segmented, Skel, Tag } from '@/components/forge';
import { Ago, ReadFailed } from '@/components/ops/OpsBits';
import { deviceWords, doorWords, looksLikeAProgram, readActivity, verbOf, whyRefused } from '@/lib/readers/activity';

const WHERE = /** @type {Record<string, string>} */ ({ APP: 'App', ADMIN: 'Admin portal', BUSINESS: 'Business portal' });
const MADE = /** @type {const} */ ([
  ['messages', 'Messages sent'], ['storiesUp', 'Stories up now'], ['friendRequests', 'Friend requests sent'], ['groups', 'Groups made'],
  ['orders', 'Orders placed'], ['businesses', 'Businesses owned'], ['timesReported', 'Times reported by others'],
]);

/** @param {{ e: ReturnType<typeof readActivity>['events'][number] }} props */
export function Event({ e }) {
  const verb = e.kind === 'DID' ? verbOf(e.door) : null;
  return (
    <div className="i-row">
      <div className="i-row__main">
        <span className="i-row__title">
          {e.kind === 'SIGN_IN' ? 'Signed in' : e.kind === 'SIGN_OUT' ? 'Signed out' : doorWords(e.door)}{verb ? `: ${verb}` : ''}{e.times > 1 ? `, ${e.times} times` : ''}
        </span>
        <span className="i-row__meta">
          {[e.kind === 'SIGN_IN' ? doorWords(e.door) : null, e.kind === 'REFUSED' ? whyRefused(e.status, e.code, e.door) : null, deviceWords(e.device), e.address].filter(Boolean).join(' · ')}
        </span>
        {(e.kind === 'DID' || e.kind === 'REFUSED') && <span className="i-code text-[12px] text-[var(--text-3)]" style={{ overflowWrap: 'anywhere' }}>{e.door}</span>}
      </div>
      <div className="i-row__end">
        {e.kind === 'REFUSED' && <Tag tone="bad">Refused</Tag>}
        <span className="i-small"><Ago iso={e.at} /></span>
      </div>
    </div>
  );
}

/** @param {{ userId: number }} props */
export default function PersonActivity({ userId }) {
  const [only, setOnly] = useState(/** @type {'ALL' | 'REFUSED'} */ ('ALL'));
  const q = useInfiniteQuery({
    queryKey: ['compliance', 'activity', userId, only],
    queryFn: async ({ pageParam }) => {
      const page = readActivity(await api.users.activity(userId, { before: pageParam, only: only === 'REFUSED' ? only : undefined }));
      if (!page) throw new Error('Their activity came back in a shape this page does not read.');
      return page;
    },
    initialPageParam: /** @type {string | undefined} */ (undefined),
    getNextPageParam: (page) => page.next ?? undefined,
    retry: false,
  });
  if (q.isLoading) return <div className="grid gap-2">{[0, 1, 2].map((i) => <Skel key={i} h={70} />)}</div>;
  if (q.isError && !q.data) return <ReadFailed inline error={q.error} what="their activity" onRetry={() => q.refetch()} testId="activity-failed" />;
  const [first] = q.data.pages;
  const events = q.data.pages.flatMap((p) => p.events);
  const box = 'rounded-[var(--r4)] border border-[var(--line)] bg-[var(--surface)]';
  return (
    <div className="grid gap-5" data-testid="person-activity">
      <section className="grid gap-2">
        <h3 className="i-caption">Signed in now</h3>
        <div className={`${box} px-4 py-1`}>
          {first.signedInOn?.length ? (
            <div className="i-rows">
              {first.signedInOn.map((s, i) => (
                <div className="i-row" key={`${s.lastSeenAt}-${i}`}>
                  <div className="i-row__main">
                    <span className="i-row__title">{deviceWords(s.device)}</span>
                    <span className="i-row__meta">{[WHERE[s.door] || s.door, s.address].filter(Boolean).join(' · ')}</span>
                  </div>
                  <div className="i-row__end">{looksLikeAProgram(s.device) && <Tag tone="warn">Look at this</Tag>}<span className="i-small"><Ago iso={s.lastSeenAt} /></span></div>
                </div>
              ))}
            </div>
          ) : <p className="i-small py-3">{first.signedInOn ? 'Nowhere.' : 'Not known.'}</p>}
        </div>
      </section>
      {first.made && (
        <section className="grid gap-2">
          <h3 className="i-caption">{`Made in the last ${first.keepDays ?? '—'} days`}</h3>
          <div className={`${box} p-4`}>
            <dl className="i-kv">{MADE.map(([key, label]) => [<dt key={`${key}-t`}>{label}</dt>, <dd key={key} className="i-num">{first.made[key] ?? '—'}</dd>])}</dl>
          </div>
        </section>
      )}
      <section className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="i-caption">What they did</h3>
          <Segmented ariaLabel="What to show" options={[{ value: 'ALL', label: 'Everything' }, { value: 'REFUSED', label: 'Refused only' }]} value={only} onChange={(x) => setOnly(x === 'REFUSED' ? 'REFUSED' : 'ALL')} />
        </div>
        <div className={`${box} px-4 py-1`}>
          {events.length ? <div className="i-rows">{events.map((e) => <Event key={e.id} e={e} />)}</div>
            : <p className="i-small py-3">{only === 'REFUSED' ? 'Nothing refused them.' : 'Nothing yet. This began on 26 December 2026.'}</p>}
        </div>
        {q.hasNextPage && <Button size="sm" className="justify-self-start" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading' : 'Show older'}</Button>}
        {q.isFetchNextPageError && <p className="i-small" role="status">The older entries could not be loaded. Try again.</p>}
        <p className="i-small">{`Kept for ${first.keepDays ?? '—'} days. What they wrote, sent, looked for or read is never kept here.`}</p>
      </section>
    </div>
  );
}
