// Support: what people write to Azaman in the apps, and the answers.
// Lists and one conversation, side by side when there is room.
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { MessageSquare, Search } from '@/components/icons';
import { Button, Card, Input, Segmented, Skel } from '@/components/forge';
import { Empty, PageHead } from '@/components/kit';
import Conversation from '@/components/support/Conversation';
import ConversationList from '@/components/support/ConversationList';
import DeskSwitch from '@/components/support/DeskSwitch';
import FoundPeople from '@/components/people/Found';
import { useRights } from '@/components/compliance/useRights';
import { usePeopleFound } from '@/lib/people';
import { ReadProblem } from '@/components/support/parts';
import { useAuth } from '@/lib/AuthContext';
import { VIEWS } from '@/lib/support';
import { useConversations, useDesk } from '@/lib/support.hooks';

/** @param {{ me: number, desk: { mine: number, waiting: number, agent: import('@/lib/support').Agent|null } }} props */
function Desk({ me, desk }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const asked = params.get('view');
  const view = VIEWS.some((v) => v.value === asked) ? /** @type {string} */ (asked) : 'mine';
  const q = params.get('q') || '';
  const [typed, setTyped] = useState(q);
  const list = useConversations({ view, q });
  const { user } = useAuth();
  const rights = useRights();
  const full = /** @type {any} */ (user)?.access !== 'support' && rights.can('users.view');
  const people = usePeopleFound(q, { full });

  /** @param {{ view?: string, q?: string, id?: string }} to */
  const hrefOf = ({ view: v = view, q: words = q, id: one }) => {
    const query = new URLSearchParams({ ...(v !== 'mine' && { view: v }), ...(words && { q: words }) }).toString();
    return `/support${one ? `/${encodeURIComponent(one)}` : ''}${query ? `?${query}` : ''}`;
  };
  const said = { mine: desk.mine && `, ${desk.mine} to answer`, waiting: desk.waiting && `, ${desk.waiting}` };
  const options = VIEWS.map((v) => ({ ...v, label: `${v.label}${said[v.value] || ''}` }));

  return (
    <>
      {desk.agent && <DeskSwitch agent={desk.agent} />}
      <div className="sup" data-open={id ? true : undefined}>
        <div className="i-stack sup__list">
          <div className="max-w-full overflow-x-auto no-scrollbar">
            <Segmented options={options} value={view} onChange={(v) => navigate(hrefOf({ view: v }))} ariaLabel="Which conversations" />
          </div>
          <form className="sup-search" role="search" onSubmit={(e) => { e.preventDefault(); navigate(hrefOf({ q: typed.trim() })); }}>
            <Input type="search" aria-label="Search by name, Azaman ID, email, phone or a number from their screen" placeholder="Name, Azaman ID, email or bill number" value={typed} maxLength={100}
              onChange={(e) => { setTyped(e.target.value); if (!e.target.value && q) navigate(hrefOf({ q: '' })); }} />
            <Button type="submit" icon={Search}>Search</Button>
          </form>
          {q && people.data ? (people.data.length
            ? <FoundPeople people={people.data} full={full} />
            : <p className="i-small">{full ? 'Nobody by that name or number.' : 'Nobody by that name or number. An email or a phone number has to be whole.'}</p>) : null}
          <ConversationList list={list} view={view} q={q} openId={id} hrefOf={(one) => hrefOf({ id: one })} />
        </div>
        <div className="sup__open">
          {id ? <Conversation key={id} id={id} me={me} backTo={hrefOf({})} />
            : <Card><Empty icon={MessageSquare} title="Choose a conversation" body="It opens here." /></Card>}
        </div>
      </div>
    </>
  );
}

export default function Support() {
  const { user } = useAuth();
  const desk = useDesk();
  const me = /** @type {any} */ (user)?.id;
  return (
    <div className="i-stack i-stack--lg sup-page" data-testid="support">
      <PageHead title="Support" lede="Problems and feedback people write to Azaman in the apps, and the answers they get there." />
      {desk.isPending ? <Skel h={120} />
        : desk.data ? <>{desk.isError && <ReadProblem query={desk} what="Your switch and the counts" />}<Desk me={me} desk={desk.data} /></>
          : <Card><ReadProblem query={desk} what="The support desk" /></Card>}
    </div>
  );
}
