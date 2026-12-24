/** The conversations of one view, newest first; the waiting ones oldest first. */
import { Link } from 'react-router-dom';
import { MessageSquare } from '@/components/icons';
import { Avatar, Button, Card, CardBody, Skel } from '@/components/forge';
import { Empty, Failed } from '@/components/kit';
import { Ago } from '@/components/ops/OpsBits';
import { KIND, TOPIC } from '@/lib/support';
import { ReadProblem, StatusTag } from './parts';

const NOTHING = {
  mine: ['No conversations with you', 'New ones come to you while you are on.'],
  waiting: ['Nobody is waiting', 'Every conversation that needs an answer is with someone.'],
  all: ['No conversations yet', 'What people write to Azaman in the apps appears here.'],
  solved: ['Nothing solved yet', undefined],
};

const preview = (/** @type {import('@/lib/support').Conversation} */ { last }) => {
  if (!last) return '';
  const said = last.text || (last.hasImage ? 'Sent a picture' : '');
  return last.fromSupport ? `Support: ${said}` : said;
};

/** @param {{ list: any, view: string, q: string, openId?: string, hrefOf: (id: string) => string }} props */
export default function ConversationList({ list, view, q, openId, hrefOf }) {
  if (list.isPending) return <Card><CardBody className="i-stack">{[0, 1, 2].map((i) => <Skel key={i} h={56} />)}</CardBody></Card>;
  if (!list.data) return <Card><ReadProblem query={list} what="The conversations" /></Card>;

  /** @type {import('@/lib/support').Conversation[]} */
  const items = list.data.pages.flatMap((/** @type {any} */ p) => p.items);
  const [title, body] = q ? ['Nothing found', 'Search by number, name or Azaman ID.'] : NOTHING[view];
  return (
    <div className="i-stack">
      {list.isError && !list.isFetchNextPageError && <ReadProblem query={list} what="This list" />}
      <Card>
        {items.length === 0 ? <Empty icon={MessageSquare} title={title} body={body} /> : (
          <CardBody>
            <nav className="i-rows" aria-label="Conversations">
              {items.map((c) => (
                <Link key={c.id} to={hrefOf(c.id)} className="i-row i-row--link sup-item" aria-current={c.id === openId ? 'page' : undefined}>
                  <Avatar name={c.person.name} src={c.person.picture} size={36} />
                  <div className="i-row__main">
                    <span className="sup-item__top">
                      <span className="i-row__title">{c.person.name}</span>
                      <span className="i-row__meta"><Ago iso={view === 'waiting' ? c.waitingSince : c.lastMessageAt} /></span>
                    </span>
                    <span className="i-row__meta sup-item__said">{preview(c)}</span>
                    <span className="i-row__meta">{[c.reference, KIND[c.kind], TOPIC[c.topic], c.holder ? `with ${c.holder.name}` : c.status !== 'SOLVED' && 'with nobody'].filter(Boolean).join(' · ')}</span>
                    <span><StatusTag status={c.status} /></span>
                  </div>
                </Link>
              ))}
            </nav>
          </CardBody>
        )}
      </Card>
      {list.isFetchNextPageError && <Failed inline title="More conversations could not be loaded." onRetry={() => list.fetchNextPage()} />}
      {list.hasNextPage && !list.isFetchNextPageError && <Button loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Show more</Button>}
    </div>
  );
}
