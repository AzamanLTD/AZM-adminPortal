/** One conversation: who wrote, what it is about, what was said, and the answer. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft } from '@/components/icons';
import { Button, Card, CardBody, Skel, Tag } from '@/components/forge';
import { Failed } from '@/components/kit';
import { Fact } from '@/components/ops/OpsBits';
import { SectionHead, failMessage, fmtDate, fmtDateTime, words } from '@/components/system/parts';
import { useTabWords } from '@/lib/paneActive';
import { cedis } from '@/lib/people';
import { safeUrl } from '@/lib/safeUrl';
import { KIND, LINK, SUPPORT_KEY, TOPIC, supportApi } from '@/lib/support';
import { useThread } from '@/lib/support.hooks';
import Composer from './Composer';
import HandOver from './HandOver';
import { useAuth } from '@/lib/AuthContext';
import PersonCard from '@/components/people/PersonCard';
import { ReadProblem, StatusTag } from './parts';

/** @param {{ message: import('@/lib/support').Message, name: string }} props */
function Said({ message, name }) {
  const { from, text, imageUrl, at, author, seenByPerson } = message;
  const who = from === 'PERSON' ? name : author || 'Support';
  const picture = safeUrl(imageUrl, { image: true });
  return (
    <li className="sup-said" data-from={from}>
      <span className="i-row__meta">
        {who}{from === 'NOTE' ? ', note for staff' : ''} · <time dateTime={at || undefined}>{fmtDateTime(at)}</time>
        {seenByPerson === null ? '' : seenByPerson ? ' · Seen' : ' · Not seen yet'}
      </span>
      {text && <p className="sup-said__text">{text}</p>}
      {picture && <a href={picture} target="_blank" rel="noreferrer noopener"><img className="sup-said__picture" src={picture} alt={`Picture from ${who}. Opens in full.`} loading="lazy" /></a>}
      {imageUrl && !picture && <span className="i-small">A picture with an address that cannot be opened safely.</span>}
    </li>
  );
}

/** What the person linked, from its own record. @param {{ link: NonNullable<ReturnType<typeof import('@/lib/support').readThread>>['link'] }} props */
function Linked({ link }) {
  if (!link) return null;
  return (
    <>
      <Fact label={LINK[link.type]}>{[link.title, link.reference].filter(Boolean).join(' · ') || '—'}</Fact>
      {link.business && <Fact label="Business">{link.business}</Fact>}
      <Fact label="Its status">{words(link.status)}</Fact>
      <Fact label="Its date">{fmtDateTime(link.at)}</Fact>
      {link.amount && <Fact label="Amount">{link.currency === 'GHS' ? cedis(link.amount) : [link.currency, link.amount].filter(Boolean).join(' ')}</Fact>}
    </>
  );
}

/** @param {{ id: string, me: number, backTo: string }} props */
export default function Conversation({ id, me, backTo }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const thread = useThread(id);
  useTabWords(thread.data?.pages[0]?.conversation.person.name);
  const [handing, setHanding] = useState(false);
  const act = useMutation({
    mutationFn: (/** @type {() => Promise<unknown>} */ run) => run(),
    onError: (e) => toast.error(failMessage(e, 'Nothing was changed.')),
    onSettled: () => qc.invalidateQueries({ queryKey: SUPPORT_KEY }),
  });
  const back = <Link to={backTo} className="i-link sup-back"><ArrowLeft size={16} aria-hidden /> All conversations</Link>;

  if (thread.isPending) return <div className="i-stack">{back}<Card><CardBody className="i-stack"><Skel h={56} /><Skel h={120} /></CardBody></Card></div>;
  if (!thread.data) {
    const gone = /** @type {any} */ (thread.error)?.code === 'CONVERSATION_NOT_FOUND';
    return <div className="i-stack">{back}<Card>{gone ? <Failed title="This conversation is not here" body="It may have been removed with its account." /> : <ReadProblem query={thread} what="This conversation" />}</Card></div>;
  }

  const { conversation: c, link } = thread.data.pages[0];
  const messages = [...thread.data.pages].reverse().flatMap((p) => p.messages);
  const heldBy = c.holder && c.holder.id !== me ? c.holder.name : null;
  const mine = c.holder?.id === me;
  const button = (/** @type {string} */ label, /** @type {() => Promise<unknown>} */ run) => (
    <Button disabled={act.isPending} onClick={() => act.mutate(run)}>{label}</Button>
  );

  return (
    <section className="i-stack" aria-labelledby="sup-title">
      {back}
      <SectionHead id="sup-title" title={c.reference} lede={`${KIND[c.kind] || '—'} · ${TOPIC[c.topic] || '—'}`}
        actions={<>
          <StatusTag status={c.status} />
          {!mine && button(heldBy ? 'Take it over' : 'Take it', () => supportApi.handOver(c.id, me))}
          <Button onClick={() => setHanding(true)}>Hand over</Button>
          {!heldBy && c.status === 'OPEN' && messages.some((m) => m.from === 'SUPPORT') && button('Wait for the person', () => supportApi.setStatus(c.id, 'WAITING'))}
          {!heldBy && (c.status === 'SOLVED'
            ? button('Open again', () => supportApi.setStatus(c.id, 'OPEN'))
            : button('Mark solved', () => supportApi.setStatus(c.id, 'SOLVED')))}
        </>} />
      {thread.isError && !thread.isFetchNextPageError && <ReadProblem query={thread} what="This conversation" />}
      <Card>
        <CardBody className="i-stack">
          <PersonCard person={c.person} reference={c.reference} meta={`On Azaman since ${fmtDate(c.person.joinedAt)}`} staff={/** @type {any} */ (user)?.access === 'support'} />
          <dl className="i-kv">
            <Fact label="With">{mine ? 'You' : c.holder?.name || 'Nobody yet'}</Fact>
            <Fact label="First written">{fmtDateTime(c.createdAt)}</Fact>
            <Linked link={link} />
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardBody className="i-stack">
          {thread.isFetchNextPageError && <Failed inline title="Earlier messages could not be loaded." onRetry={() => thread.fetchNextPage()} />}
          {thread.hasNextPage && !thread.isFetchNextPageError && <Button size="sm" loading={thread.isFetchingNextPage} onClick={() => thread.fetchNextPage()}>Show earlier messages</Button>}
          <ol className="sup-thread" aria-label="Messages">
            {messages.map((m) => <Said key={m.id} message={m} name={c.person.name} />)}
          </ol>
        </CardBody>
      </Card>
      <Card>
        <CardBody className="i-stack">
          {heldBy && <p className="i-small"><Tag tone="info">With {heldBy}</Tag> Take it over to answer. You can leave a note.</p>}
          <Composer key={c.id} id={c.id} name={c.person.name} heldBy={heldBy} solved={c.status === 'SOLVED'} />
        </CardBody>
      </Card>
      {handing && <HandOver conversation={c} onClose={() => setHanding(false)} />}
    </section>
  );
}
