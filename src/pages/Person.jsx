/**
 * One person, for whoever helps them: who they are, what may be wrong and what
 * to do about it, and everything under them.
 *
 *   /users/:id           an administrator with users.view: the full view
 *   /support/person/:id  the support desk: the reduced one
 *
 * The server writes down who opened it. What it never sends, and the page so
 * never shows: messages, pictures, identity papers, the PIN.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle, Apple, ArrowLeft, Copy, Google, KeyRound, LogOut, MessageSquare, ShieldCheck, Smartphone, Store, UserCog, Users as UsersIcon,
} from '@/components/icons';
import { Card, CardBody, Skel, Tag } from '@/components/forge';
import { Empty, Failed, refusedBy } from '@/components/kit';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import MayBeWrong from '@/components/people/MayBeWrong';
import PersonThings from '@/components/people/PersonThings';
import PersonThread from '@/components/people/PersonThread';
import WriteTo from '@/components/people/WriteTo';
import { Ago, Fact } from '@/components/ops/OpsBits';
import { Face, Pair, Row, Rows, Says, Who } from '@/components/rows/Rows';
import { failMessage, fmtDate, words } from '@/components/system/parts';
import UserDetailDrawer from '@/components/UserDetailDrawer';
import { PERSON_KEY, cedis, peopleApi, usePerson } from '@/lib/people';
import { PLACES } from '@/lib/places';
import { BAN_LABELS, refusalOf } from '@/lib/readers/compliance';
import { useTabWords } from '@/lib/paneActive';
import { deviceWords, looksLikeAProgram } from '@/lib/readers/activity';

/** @type {Record<string, string>} */
const WHERE = { APP: 'The app', ADMIN: 'Admin portal', BUSINESS: 'Business portal' };
/** @type {Record<string, string>} */
const PAPERS = { UNVERIFIED: 'Not sent', PENDING: 'Waiting on us', VERIFIED: 'Checked', REJECTED: 'Refused' };

/** @param {string} text @param {string} what */
const copy = (text, what) => {
  const no = () => toast.error('This browser would not copy it.');
  if (!navigator.clipboard) no();
  else navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), no);
};

/** One of the buttons under the name. @param {{ icon: any, onClick: () => void, disabled?: boolean, children: string }} props */
const Act = ({ icon: Icon, onClick, disabled, children }) => (
  <button type="button" className="pn-act" onClick={onClick} disabled={disabled}><span><Icon size={20} strokeWidth={1.75} aria-hidden /></span>{children}</button>
);

/** @param {{ name: string, count?: number|null, note?: string, children: import('react').ReactNode }} props */
const Part = ({ name, count, note, children }) => (
  <section className="i-section" data-part-count={count || undefined} data-part-note={note}>
    <div className="i-section__head"><h2 className="i-h2">{name}{count ? <span className="pn-count">{count}</span> : null}</h2></div>
    {children}
  </section>
);

/** How they get in, with the picture of each way. @param {{ ways: import('@/lib/people').PersonPage['who']['ways'] }} props */
function Ways({ ways }) {
  /** @type {Array<[any, string, boolean]>} */
  const all = [
    [Google, 'Google', ways.google], [Apple, 'Apple', ways.apple], [KeyRound, 'Email and password', true],
    [ShieldCheck, 'Authenticator code', ways.twoFactor], [Smartphone, 'PIN for the launcher', ways.launcherPin],
  ];
  return <span className="pn-ways">{all.filter(([, , on]) => on).map(([Way, name]) => <span key={name}><Way size={16} strokeWidth={1.75} aria-hidden />{name}</span>)}</span>;
}

/** @param {{ page: import('@/lib/people').PersonPage }} props */
function Shops({ page }) {
  return (
    <Rows name="Shops and work" dots={false} head={['Business', 'What they are there', 'Since', 'How it stands']}>
      {page.owns.map((b) => {
        const part = PLACES[b.category || ''];
        return (
          <Row key={b.id}>
            <Who name={b.name} src={b.logo} mark={part?.icon} tone={part?.tone} markName={part?.name} to={page.full && b.bizId ? `/businesses/${encodeURIComponent(b.bizId)}` : undefined} detail={b.bizId} />
            <Pair main="Owner" sub={part?.name ?? null} />
            <Pair sub={fmtDate(b.since)} />
            <Says>
              {b.suspended ? <Tag tone="bad">Suspended</Tag> : b.paused ? <Tag tone="warn">Closed by the owner</Tag> : null}
              {b.papers === 'PENDING' ? <Tag tone="warn">Papers waiting</Tag> : null}
              {b.testing ? <Tag tone="info">Testing</Tag> : null}
            </Says>
          </Row>
        );
      })}
      {page.works.map((w) => (
        <Row key={w.id} quiet={w.status === 'TERMINATED'}>
          <Who name={w.business?.name || 'Business'} src={w.business?.logo} detail={PLACES[w.business?.category || '']?.name ?? null} />
          <Pair main={w.title || 'Staff'} sub="Works there" />
          <Pair sub={`${fmtDate(w.since)}${w.until ? ` to ${fmtDate(w.until)}` : ''}`} />
          <Says>{w.status && w.status !== 'ACTIVE' ? <Tag>{w.status === 'TERMINATED' ? 'Left' : words(w.status)}</Tag> : null}</Says>
        </Row>
      ))}
    </Rows>
  );
}

/** @param {{ page: import('@/lib/people').PersonPage }} props */
function Account({ page }) {
  const { who, activity: { made, keepDays }, circle, reports } = page;
  return (
    <Card><CardBody>
      <dl className="i-kv">
        <Fact label="Signs in with"><Ways ways={who.ways} /></Fact>
        <Fact label="Email">{who.email || 'None'}</Fact>
        <Fact label="Phone number">{who.phone ? `${who.phone}${who.phoneVerified ? ' · checked' : ''}` : 'None'}</Fact>
        <Fact label="Identity papers">{PAPERS[who.kycStatus || ''] || '—'}</Fact>
        <Fact label="Friends and groups">{`${circle.friends ?? '—'} friends · ${circle.groups ?? '—'} chat groups`}</Fact>
        {made ? <Fact label={`In the last ${keepDays ?? 30} days`}>{`${made.messages ?? '—'} messages sent · ${made.orders ?? '—'} orders · ${made.storiesUp ?? '—'} stories up now`}</Fact> : null}
        <Fact label="Reports">{`${reports.received ?? '—'} about them${reports.waiting ? `, ${reports.waiting} waiting` : ''} · ${reports.made ?? '—'} made by them`}</Fact>
        {page.full && Number(who.balanceGhs) > 0 ? <Fact label="Kept at Azaman">{cedis(who.balanceGhs)}</Fact> : null}
      </dl>
      {who.inPart ? <p className="i-small pn-part">The email and phone are shown in part. To check one, search for the whole of it: this person is found only when it is right.</p> : null}
    </CardBody></Card>
  );
}

/** @param {{ page: import('@/lib/people').PersonPage, desk: boolean }} props */
function Whole({ page, desk }) {
  const rights = useRights();
  const qc = useQueryClient();
  const [writing, setWriting] = useState(/** @type {null | { topic: string, text: string }} */ (null));
  const [leaving, setLeaving] = useState(false);
  const [managing, setManaging] = useState(false);
  const { who } = page;
  const mayWrite = desk || rights.can('support.desk');
  const maySignOut = who.role !== 'ADMIN' && (desk || rights.can('users.ban'));
  const signOut = useMutation({
    mutationFn: () => peopleApi(page.full).signOut(who.id),
    onSuccess: (/** @type {any} */ res) => {
      qc.invalidateQueries({ queryKey: PERSON_KEY });
      setLeaving(false);
      toast.success(res?.signedOut ? `Signed out of ${res.signedOut} ${res.signedOut === 1 ? 'place' : 'places'}.` : 'They were signed in nowhere.');
    },
  });
  /** @param {import('@/lib/people').Act} act */
  const may = (act) => (act.kind === 'write' ? mayWrite : act.kind === 'sign-out' ? maySignOut : page.full || act.to.startsWith('/support/'));
  /** @param {import('@/lib/people').Act} act */
  const run = (act) => (act.kind === 'write' ? setWriting({ topic: act.topic, text: act.text }) : setLeaving(true));
  const bought = Object.values(page.counts).reduce((n, c) => n + c, 0);
  const stops = page.wrong.filter((w) => w.weight === 'STOPS').length;
  const admin = who.role === 'ADMIN';

  return (
    <>
      <header className="pn-head" data-part-front data-parts="off">
        <Face name={who.displayName || who.username} src={who.picture} mark={admin ? ShieldCheck : page.owns.length ? Store : undefined}
          tone={admin ? 'system' : 'trade'} markName={admin ? 'Azaman administrator' : 'Has a business'} />
        <div className="pn-head__words">
          <h1>{who.name}</h1>
          <p>
            {who.displayName && who.username ? <span>@{who.username}</span> : null}
            {who.azamanId ? <button type="button" className="pn-id" onClick={() => copy(/** @type {string} */ (who.azamanId), 'Azaman ID')} title="Copy the Azaman ID">{who.azamanId}<Copy size={14} strokeWidth={1.9} aria-hidden /></button> : null}
          </p>
          <p className="pn-head__seen">
            <span>{who.lastSeenAt ? <>Here <Ago iso={who.lastSeenAt} /></> : 'Not seen yet'} · joined {fmtDate(who.joinedAt)}</span>
            {who.banned ? <Tag tone="bad">{BAN_LABELS[/** @type {keyof typeof BAN_LABELS} */ (who.banStatus)] || 'Banned'}</Tag> : null}
            {who.gone ? <Tag>Deleted</Tag> : null}
          </p>
        </div>
        <div className="pn-acts" role="group" aria-label={`What you can do for ${who.name}`}>
          {mayWrite ? <Act icon={MessageSquare} onClick={() => setWriting({ topic: 'ACCOUNT', text: '' })} disabled={who.gone}>Write</Act> : null}
          {maySignOut ? <Act icon={LogOut} onClick={() => setLeaving(true)} disabled={who.gone}>Sign out</Act> : null}
          {page.full ? <Act icon={UserCog} onClick={() => setManaging(true)}>Manage</Act> : null}
          {who.email && !who.inPart ? <Act icon={Copy} onClick={() => copy(/** @type {string} */ (who.email), 'Email')}>Copy email</Act> : null}
        </div>
      </header>

      <section className="i-section" data-part-front data-parts="off" aria-labelledby="pn-wrong">
        <div className="i-section__head"><h2 id="pn-wrong" className="i-h2">{page.wrong.length ? 'What may be wrong' : 'How it stands'}{stops ? <span className="pn-count" data-tone="stop">{stops}</span> : null}</h2></div>
        <MayBeWrong wrong={page.wrong} onAct={run} may={may} />
      </section>

      <Part name="Bought and booked" count={bought}><PersonThings things={page.things} counts={page.counts} /></Part>
      {page.owns.length || page.works.length ? <Part name="Shops and work" count={page.owns.length + page.works.length}><Shops page={page} /></Part> : null}
      {page.support.length ? (
        <Part name="Wrote to us" count={page.support.length}>
          <Rows name="Conversations with support" dots={false} head={['Conversation', 'Last word', 'With', 'How it stands']}>
            {page.support.map((c) => (
              <Row key={c.id}>
                <Who noFace name={c.topic} to={`/support/${encodeURIComponent(c.id)}?view=all`} detail={c.reference} />
                <Pair main={<Ago iso={c.at} />} />
                <Pair sub={c.holder || 'Nobody yet'} />
                <Says>{c.status ? <Tag tone={/** @type {any} */ (c.status.tone)}>{c.status.label}</Tag> : null}</Says>
              </Row>
            ))}
          </Rows>
        </Part>
      ) : null}
      {page.savings.length ? (
        <Part name="Savings groups" count={page.savings.length}>
          <Rows name="Savings groups" dots={false} head={['Group', 'Started', 'How it stands']}>
            {page.savings.map((s) => (
              <Row key={s.id}>
                <Who name={s.name} detail={words(s.group)} />
                <Pair sub={fmtDate(s.since)} />
                <Says>{s.frozen ? <Tag tone="bad">Frozen</Tag> : null}{s.status && s.status !== 'ACTIVE' ? <Tag tone="warn">{words(s.status)}</Tag> : null}</Says>
              </Row>
            ))}
          </Rows>
        </Part>
      ) : null}
      <Part name="The account" note={who.email || 'No email'}><Account page={page} /></Part>
      <Part name="Signed in on" count={page.signedInOn.length}>
        {page.signedInOn.length ? (
          <Rows name="Where they are signed in" dots={false} head={['Phone or browser', 'Used last', '']}>
            {page.signedInOn.map((s, i) => (
              <Row key={`${s.lastSeenAt}${i}`}>
                <Who noFace name={deviceWords(s.device)} detail={[WHERE[s.door || 'APP'] || s.door, s.address].filter(Boolean).join(' · ')} />
                <Pair main={<Ago iso={s.lastSeenAt} />} />
                <Says>{looksLikeAProgram(s.device) ? <Tag tone="warn">Not a phone or browser</Tag> : null}</Says>
              </Row>
            ))}
          </Rows>
        ) : <p className="i-muted">Nowhere.</p>}
      </Part>
      <Part name={page.full ? 'What they did' : 'Coming and going'}><PersonThread who={who} first={page.activity} full={page.full} /></Part>

      {writing ? <WriteTo person={who} start={writing} onClose={() => setWriting(null)} /> : null}
      <DecisionDialog open={leaving} onClose={() => { setLeaving(false); signOut.reset(); }} title={`Sign ${who.name} out everywhere`}
        body="Every phone and browser is signed out at once, and no phone opens with its PIN. They sign in again with their password, Google or Apple. Nothing of theirs is lost."
        confirmLabel="Sign out everywhere" tone="danger" pending={signOut.isPending}
        error={signOut.isError ? failMessage(signOut.error, 'Nothing was changed.') : null}
        onConfirm={() => signOut.mutateAsync().catch(() => undefined)} />
      {managing ? (
        <UserDetailDrawer userId={who.id} summary={{ id: who.id, username: who.username, displayName: who.displayName, email: who.email, azamanId: who.azamanId, banStatus: who.banStatus, role: who.role, picture: who.picture, kycStatus: who.kycStatus, createdAt: who.joinedAt }}
          onClose={() => { setManaging(false); qc.invalidateQueries({ queryKey: PERSON_KEY }); }} />
      ) : null}
    </>
  );
}

/** @param {{ desk?: boolean }} props   `desk`: opened from the support desk, so the reduced view */
export default function Person({ desk = false }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const q = usePerson(id, { full: !desk });
  const error = /** @type {any} */ (q.error);
  const refused = error ? refusalOf(error) : null;
  useTabWords(q.data?.who.name);
  const gone = error?.statusCode === 404;
  const oldServer = gone && !error.code;
  return (
    <div className="i-stack i-stack--lg pn" data-testid="person">
      <Link to={desk ? '/support' : '/users'} className="i-link sup-back" data-part-front onClick={(e) => { if (window.history.length > 2) { e.preventDefault(); navigate(-1); } }}><ArrowLeft size={16} aria-hidden /> Back</Link>
      {q.isPending ? <><Skel h={120} /><Skel h={90} /><Skel h={260} /></>
        : q.data ? <Whole key={id} page={q.data} desk={desk} />
          : gone ? (
            <Card><Empty icon={oldServer ? AlertTriangle : UsersIcon} title={oldServer ? 'This server cannot show a person yet' : 'There is no such person'}
              body={oldServer ? 'It appears here once the server is updated.' : 'The account may have been removed for good.'} /></Card>
          ) : (
            <Card><Failed title={refused ? `You cannot see this person. ${refusedBy(error)}` : 'This person could not be loaded.'}
              body={refused ? undefined : failMessage(error, '')} onRetry={refused ? undefined : () => q.refetch()} /></Card>
          )}
    </div>
  );
}
