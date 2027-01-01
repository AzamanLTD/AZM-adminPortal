// src/components/system/SystemParts.jsx
// The pieces of the System page. Each draws what it is given and makes no
// request. A figure that is not known is "—" with the reason beside it.
import SmsReports from './SmsReports';
import { Link } from 'react-router-dom';
import {
  Activity, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, CloudOff, Database, ListChecks, Server, Workflow, Zap,
} from '@/components/icons';
import { Button, Card, CardBody, Tag } from '@/components/forge';
import { Ago, Fact } from '@/components/ops/OpsBits';
import { Pair, Row, Rows, Who } from '@/components/rows/Rows';
import { duration } from '@/components/ops/LiveOperations';
import { Figures, Panel } from '@/components/overview/OverviewParts';
import { count, millis } from '@/lib/readers/ops';
import { sayCode } from '@/lib/codeWords';
import { bytes, everyWords, jobWords, percent, plural } from '@/lib/systemView';
import { momentText } from '@/lib/dates';

/** @typedef {import('@/lib/systemView').SystemOverview} SystemOverview */

const NODE_ICON = { server: Server, database: Database, jobs: Workflow, services: Zap, queues: ListChecks };
const VERDICT_ICON = { ok: CheckCircle2, needs: AlertTriangle, down: CloudOff, partial: AlertTriangle, loading: Activity };

/** A value, or "—" and why there is none. @param {{ value?: import('react').ReactNode, reason?: string | null }} props */
export function Known({ value, reason }) {
  if (value !== null && value !== undefined && value !== '') return <>{value}</>;
  return <span className="sys-unknown">—{reason ? <span> {reason}</span> : null}</span>;
}

/**
 * The verdict, when it was read, and the five parts it rests on. `beat`
 * changes with each answer: that is what moves along the line, once.
 */
export function SystemHead({ line, nodes, tier, beat, updated, onNode }) {
  const Icon = VERDICT_ICON[line.kind];
  return (
    <section className="sys-head" data-kind={line.kind} data-tier={tier} data-testid="system-head" aria-label="How the system is doing">
      <div className="sys-head__top">
        <span className="sys-head__mark" aria-hidden><Icon size={22} strokeWidth={1.75} /></span>
        <div className="sys-head__words" role="status">
          <p className="sys-head__line" data-testid="system-verdict">{line.text}</p>
          {line.detail && <p className="sys-head__detail">{line.detail}</p>}
        </div>
        <span className="sys-head__when" data-testid="system-updated">{updated}</span>
      </div>
      <div className="sys-strip">
        <span className="sys-strip__line" aria-hidden>{beat ? <i key={beat} /> : null}</span>
        {nodes.map((n) => {
          const NodeIcon = NODE_ICON[n.key];
          return (
            <button key={n.key} type="button" className="sys-node" data-state={n.state} data-testid={`system-node-${n.key}`} onClick={() => onNode(n.key)}>
              <span className="sys-node__icon" aria-hidden><NodeIcon size={18} strokeWidth={1.75} /></span>
              <span className="sys-node__name">{n.label}</span>
              <span className="sys-node__words">{n.words}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

const QUEUE_SAYS = { absent: 'Not on this server yet', unread: 'Not counted' };

/** A queue with somebody waiting: what, since when, how many, and the page where it is handled. @param {{ queue: ReturnType<typeof import('@/lib/systemView').queueLines>[number] }} props */
export function QueueRow({ queue: q }) {
  return (
    <Link to={q.to || '/'} className="i-row i-row--link" data-testid={`system-queue-${q.key}`}>
      <span className="i-row__main">
        <span className="i-row__title">{q.label}</span>
        {(q.oldestAt || q.note) && (
          <span className="i-row__meta">
            {q.oldestAt && <Ago iso={q.oldestAt} prefix="Oldest from " />}{q.oldestAt && q.note ? ' · ' : ''}{q.note}
          </span>
        )}
      </span>
      <span className="i-row__end">
        <Tag tone="warn"><span className="i-num">{count(q.count)}{q.more ? '+' : ''}</span> waiting</Tag>
        <ChevronRight size={16} strokeWidth={1.75} className="sys-go" aria-hidden />
      </span>
    </Link>
  );
}

/**
 * What a person must act on: the system's own problems first, then each queue
 * with someone waiting, then the ones that could not be counted.
 */
export function NeedsYou({ problems, queues, loading, onSection }) {
  const rows = [...(queues || [])].sort((a, b) => Number(b.state === 'waiting') - Number(a.state === 'waiting'));
  const waiting = rows.filter((q) => q.state === 'waiting');
  const quiet = rows.filter((q) => q.state === 'unread' || q.state === 'absent');
  const refused = rows.filter((q) => q.state === 'refused');
  const clear = rows.filter((q) => q.state === 'clear');
  return (
    <Panel title="Needs you" span="ov-span-12" testId="system-needs" lede="What is wrong or waiting, and the page where each is handled.">
      <Card id="sys-queues">
        <CardBody style={{ padding: '4px 20px' }}>
          {loading && !problems.length && !rows.length ? <div className="i-skel" style={{ height: 120, margin: '16px 0' }} role="img" aria-label="Counting what is waiting" /> : (
            <div className="i-rows">
              {problems.map((p) => (
                <button key={p.key} type="button" className="i-row i-row--link text-left" data-testid={`system-problem-${p.key}`} onClick={() => onSection(p.section)}>
                  <span className="i-row__main">
                    <span className="i-row__title">{p.label}</span>
                    <span className="i-row__meta">{p.detail}</span>
                  </span>
                  <span className="i-row__end">
                    <Tag tone={p.tone}>{p.tone === 'bad' ? 'Problem' : 'Check'}</Tag>
                    <ChevronRight size={16} strokeWidth={1.75} className="sys-go" aria-hidden />
                  </span>
                </button>
              ))}
              {waiting.map((q) => <QueueRow key={q.key} queue={q} />)}
              {quiet.map((q) => (
                <div key={q.key} className="i-row" data-testid={`system-queue-${q.key}`} data-state={q.state}>
                  <span className="i-row__main">
                    <span className="i-row__title">{q.label}</span>
                    <span className="i-row__meta">— {q.reason}</span>
                  </span>
                  <span className="i-row__end i-small">{QUEUE_SAYS[q.state]}</span>
                </div>
              ))}
              {!queues && !loading && (
                <div className="i-row" data-testid="system-queues-failed">
                  <span className="i-row__main"><span className="i-row__title">The queues could not be counted</span><span className="i-row__meta">This page keeps trying.</span></span>
                </div>
              )}
              {refused.length > 0 && (
                <div className="i-row" data-testid="system-refused">
                  <span className="i-row__main">
                    <span className="i-row__title">Not in your admin role</span>
                    <span className="i-row__meta">— {refused.map((q) => q.label).join(' · ')}</span>
                  </span>
                </div>
              )}
              {clear.length > 0 && (
                <div className="i-row" data-testid="system-clear">
                  <span className="i-row__main">
                    <span className="i-row__title">{waiting.length || problems.length ? 'Nothing waiting in the rest' : 'Nothing is waiting'}</span>
                    <span className="i-row__meta">{clear.map((q) => q.label).join(' · ')}</span>
                  </span>
                  <span className="i-row__end"><Tag tone="ok">Clear</Tag></span>
                </div>
              )}
            </div>
          )}
        </CardBody>
      </Card>
    </Panel>
  );
}

/** The button that opens a part, and says whether it is open. */
export function MoreButton({ open, onToggle, what }) {
  return (
    <Button size="sm" variant="ghost" iconRight={open ? ChevronUp : ChevronDown} aria-expanded={open} onClick={onToggle} style={{ minHeight: 'var(--h-xl)' }}>
      {open ? 'Show less' : 'Show details'}<span className="sr-only"> of {what}</span>
    </Button>
  );
}

/** Who is on, and what has happened today. */
export function LiveActivity({ overview, open, onToggle }) {
  const { connected, activity } = overview;
  const items = activity.value?.items || [];
  const figures = [
    {
      key: 'sys-people', label: 'People active now', value: connected.value ? count(connected.value.people) : null,
      note: connected.value ? (connected.value.admins !== null ? `Connected to the app. ${plural(connected.value.admins, 'admin')} on.` : 'Connected to the app.') : connected.reason,
    },
    ...items.map((i) => ({
      key: `sys-${i.key}`, label: `${i.label} today`, value: i.today === null ? null : count(i.today),
      note: i.reason || (i.yesterdayByNow === null ? '' : `${count(i.yesterdayByNow)} by this time yesterday`),
    })),
    ...(activity.value ? [] : [{ key: 'sys-activity', label: 'Today', value: null, note: activity.reason }]),
  ];
  return (
    <Panel title="Live activity" span="ov-span-12" testId="system-activity" lede="Who is on now, and what has happened since midnight in Ghana."
      action={items.length > 0 && <MoreButton open={open} onToggle={onToggle} what="live activity" />}>
      <div className="i-stack sys-figs">
        <Figures items={figures} />
        {open && (
          <Card>
            <CardBody>
              <dl className="i-kv">
                <Fact label="People active now">Signed-in people whose app is connected to this server at this moment.</Fact>
                {items.map((i) => <Fact key={i.key} label={i.label}>{i.about || <Known reason="The server does not say what is counted." />}</Fact>)}
                {activity.value?.countedAt && <Fact label="Counted"><Ago iso={activity.value.countedAt} /></Fact>}
              </dl>
            </CardBody>
          </Card>
        )}
      </div>
    </Panel>
  );
}

const minutes = (s) => (s === null ? '' : s % 60 === 0 ? (s === 60 ? ' in the last minute' : ` in the last ${count(s / 60)} minutes`) : ` in the last ${count(s)} seconds`);

export function ServerPart({ overview, open, onToggle, now }) {
  const { server, requests, older } = overview;
  const r = requests.value;
  const notSent = older ? 'Not reported by this version of the server.' : 'The server did not send it.';
  const up = server.startedAt ? duration(Math.max(0, (now - new Date(server.startedAt).getTime()) / 1000)) : server.uptimeWords;
  const { usedBytes, limitBytes, heapUsedBytes } = server.memory;
  const memory = usedBytes === null ? null : limitBytes ? `${bytes(usedBytes)} of ${bytes(limitBytes)} (${percent(usedBytes / limitBytes)})` : bytes(usedBytes);
  return (
    <Panel title="Server" span={open ? 'ov-span-12' : 'ov-span-6'} testId="system-server" lede="How fast it answers, and what it is running."
      action={<MoreButton open={open} onToggle={onToggle} what="the server" />}>
      <Card id="sys-server"><CardBody>
        <dl className="i-kv">
          <Fact label="Response time"><Known value={r && r.p95Millis !== null ? `${millis(r.p95Millis)} or less for 95 in 100` : null} reason={requests.reason || (r?.requests === 0 ? 'No requests to measure yet.' : notSent)} /></Fact>
          <Fact label="Errors"><Known value={r && r.errorRate !== null ? `${percent(r.errorRate)} (${count(r.serverErrors)} of ${plural(r.requests, 'request')}${minutes(r.windowSeconds)})` : null} reason={requests.reason || (r?.requests === 0 ? 'No requests to measure yet.' : notSent)} /></Fact>
          <Fact label="Memory"><Known value={memory} reason={heapUsedBytes !== null ? `Only the part its code uses is known: ${bytes(heapUsedBytes)}.` : notSent} /></Fact>
          <Fact label="Up for"><Known value={up} reason={notSent} /></Fact>
          <Fact label="Running version"><Known value={server.commit ? <span className="i-code">{server.commit.slice(0, 7)}</span> : null} reason={older ? notSent : 'The host does not say which commit it runs.'} /></Fact>
          {open && (
            <>
              <Fact label="Started"><Known value={server.startedAt ? momentText(server.startedAt) : null} reason={notSent} /></Fact>
              <Fact label="Branch"><Known value={server.branch} reason={older ? notSent : 'The host does not say.'} /></Fact>
              <Fact label="Release"><Known value={server.version} reason={notSent} /></Fact>
              <Fact label="Runs as"><Known value={server.environment} reason={notSent} /></Fact>
              <Fact label="Node"><Known value={server.node} reason={notSent} /></Fact>
              <Fact label="Memory its code uses"><Known value={bytes(heapUsedBytes)} reason={notSent} /></Fact>
              <Fact label="Processor"><Known value={r && r.cpuPercent !== null ? `${count(Math.round(r.cpuPercent))}% of one core` : null} reason={requests.reason || notSent} /></Fact>
            </>
          )}
        </dl>
      </CardBody></Card>
    </Panel>
  );
}

const CACHE_WORDS = { connected: 'Connected', disconnected: 'Not connected', not_configured: 'Not set up' };

export function DatabasePart({ overview, open, onToggle }) {
  const { database: d, cache, older } = overview;
  const size = d.details.value;
  const full = size && size.connections !== null && size.maxConnections;
  return (
    <Panel title="Database" span={open ? 'ov-span-12' : 'ov-span-6'} testId="system-database" lede="Where every order, chat and balance is kept."
      action={<MoreButton open={open} onToggle={onToggle} what="the database" />}>
      <Card id="sys-database"><CardBody>
        <dl className="i-kv">
          <Fact label="Reachable"><Tag tone={d.reachable ? 'ok' : 'bad'}>{d.reachable ? 'Yes' : 'No'}</Tag></Fact>
          <Fact label="Answers in"><Known value={d.pingMillis === null ? null : millis(d.pingMillis)} reason={d.reachable ? 'Not reported by this version of the server.' : 'It did not answer.'} /></Fact>
          <Fact label="Size"><Known value={size ? bytes(size.sizeBytes) : null} reason={d.details.reason} /></Fact>
          <Fact label="Connections"><Known value={size && size.connections !== null ? `${count(size.connections)}${full ? ` of ${count(size.maxConnections)}` : ''}` : null} reason={d.details.reason} /></Fact>
          <Fact label="Redis"><Known value={cache ? CACHE_WORDS[cache] || sayCode(cache) : null} reason={older ? 'Not reported by this version of the server.' : 'The server did not say.'} /></Fact>
          {open && (
            <>
              <Fact label="What Redis is for">Phone codes, limits on repeated tries, and live updates when more than one server runs.</Fact>
              <Fact label="Size is counted">At most once every few minutes, so it can lag a little.</Fact>
            </>
          )}
        </dl>
      </CardBody></Card>
    </Panel>
  );
}

const JOB_TAG = { failed: ['bad', 'Failed', 'stopped'], late: ['warn', 'Late'], running: ['info', 'Running', 'live'], waiting: ['neutral', 'Not run yet', 'waiting'], ok: ['ok', 'On time'], off: ['neutral', 'Off', 'paused'] };
const JOB_ORDER = ['failed', 'late', 'running', 'ok', 'waiting', 'off'];

function JobTag({ state }) {
  const [tone, words, mark] = JOB_TAG[state] || ['neutral', 'Not known'];
  return <Tag tone={tone} mark={mark}>{words}</Tag>;
}

export function JobsPart({ overview, open, onToggle }) {
  const { jobs, queue } = overview;
  const all = [...(jobs.value?.jobs || [])].sort((a, b) => JOB_ORDER.indexOf(a.state) - JOB_ORDER.indexOf(b.state) || jobWords(a.name).localeCompare(jobWords(b.name)));
  const n = (/** @type {string} */ state) => all.filter((j) => j.state === state).length;
  const wrong = all.filter((j) => j.state === 'failed' || j.state === 'late');
  const newest = all.map((j) => j.lastSuccessAt).filter(Boolean).sort().pop();
  return (
    <Panel title="Background jobs" span={open ? 'ov-span-12' : 'ov-span-6 ov-top'} testId="system-jobs" lede="Scheduled work such as releasing unpaid bookings and sending reminders."
      action={all.length > 0 && <MoreButton open={open} onToggle={onToggle} what="the background jobs" />}>
      <Card id="sys-jobs">
        <CardBody>
          <dl className="i-kv">
            <Fact label="Jobs">
              <Known reason={jobs.reason} value={jobs.value ? (
                <span className="sys-tags">
                  {jobs.value.scheduling === false && <Tag tone="bad">Not running</Tag>}
                  {n('failed') > 0 && <Tag tone="bad">{count(n('failed'))} failed</Tag>}
                  {n('late') > 0 && <Tag tone="warn">{count(n('late'))} late</Tag>}
                  {n('ok') > 0 && <Tag tone="ok">{count(n('ok'))} on time</Tag>}
                  {n('running') > 0 && <Tag tone="info">{count(n('running'))} running</Tag>}
                  {n('off') > 0 && <Tag tone="neutral">{count(n('off'))} off</Tag>}
                  {n('waiting') > 0 && <Tag tone="neutral">{count(n('waiting'))} not run yet</Tag>}
                </span>
              ) : null} />
            </Fact>
            <Fact label="Last success"><Known value={newest ? <Ago iso={newest} /> : null} reason={jobs.reason || 'No successful run recorded since the server started.'} /></Fact>
            <Fact label="Messages to business systems">
              <Known reason={queue.reason} value={queue.value ? `${count(queue.value.waiting)} waiting${queue.value.failedLastDay === null ? '' : `, ${count(queue.value.failedLastDay)} failed in 24 hours`}` : null} />
            </Fact>
          </dl>
          {!open && wrong.length > 0 && (
            <div className="i-rows sys-under">
              {wrong.slice(0, 5).map((j) => (
                <div className="i-row" key={j.name}>
                  <span className="i-row__main"><span className="i-row__title">{jobWords(j.name)}</span>{j.lastError && <span className="i-row__meta">{j.lastError}</span>}</span>
                  <span className="i-row__end"><JobTag state={j.state} /></span>
                </div>
              ))}
            </div>
          )}
        </CardBody>
        {open && (
          <div data-testid="system-jobs-table">
            <Rows name="Jobs" dots={false} head={['Job', 'State', 'Last success', 'Took', 'Failures']}>
              {all.map((j) => (
                <Row key={j.name}>
                  <Who noFace name={jobWords(j.name)} detail={j.lastError ? <span className="sys-error">{j.lastError}</span> : null} />
                  <Pair main={<JobTag state={j.state} />} />
                  <Pair main={<Ago iso={j.lastSuccessAt} />} sub={everyWords(j.everyMillis) || '—'} />
                  <Pair figure main={j.lastDurationMillis === null ? '—' : millis(j.lastDurationMillis)} />
                  <Pair figure main={j.failures === null ? '—' : count(j.failures)} sub="failed" />
                </Row>
              ))}
            </Rows>
          </div>
        )}
      </Card>
      {open && <SmsReports />}
      {open && <p className="i-small" style={{ margin: 0 }}>Counted since the server last started. A restart clears it.</p>}
    </Panel>
  );
}

const PROVIDER_TAG = { failing: ['bad', 'Last try failed'], not_set_up: ['warn', 'Not set up'], unused: ['neutral', 'Not used yet'], unknown: ['neutral', 'Not known'], working: ['ok', 'Working'] };
const PROVIDER_ORDER = Object.keys(PROVIDER_TAG);

export function ServicesPart({ overview, open, onToggle }) {
  const { providers } = overview;
  const all = [...(providers.value?.items || [])].sort((a, b) => PROVIDER_ORDER.indexOf(a.state) - PROVIDER_ORDER.indexOf(b.state));
  const working = all.filter((p) => p.state === 'working');
  return (
    <Panel title="Outside services" span={open ? 'ov-span-12' : 'ov-span-6 ov-top'} testId="system-services" lede="The companies Azaman relies on to take money, send messages and keep files."
      action={all.length > 0 && <MoreButton open={open} onToggle={onToggle} what="the outside services" />}>
      <Card id="sys-services"><CardBody style={{ padding: '4px 20px' }}>
        {all.length === 0 ? <p className="i-text" style={{ padding: '12px 0', margin: 0 }}><Known reason={providers.reason} /></p> : (
          <div className="i-rows">
            {(open ? all : all.filter((p) => p.state !== 'working')).map((p) => {
              const [tone, words] = PROVIDER_TAG[p.state];
              return (
                <div className="i-row" key={p.key} data-testid={`system-provider-${p.key}`} data-state={p.state}>
                  <span className="i-row__main">
                    <span className="i-row__title">{p.label}{p.service ? <span className="i-small"> {p.service}</span> : null}{p.mode === 'sandbox' ? <span className="i-small"> · test mode</span> : null}</span>
                    {open ? (
                      <span className="i-row__meta">
                        Last worked: {p.lastSuccessAt ? <Ago iso={p.lastSuccessAt} /> : '—'} · Last failed: {p.lastFailureAt ? <Ago iso={p.lastFailureAt} /> : '—'}
                        {p.lastError ? <><br />{p.lastError}</> : null}{p.reason ? <><br />{p.reason}</> : null}
                      </span>
                    ) : p.lastError || p.reason ? <span className="i-row__meta">{p.lastError || p.reason}</span> : null}
                  </span>
                  <span className="i-row__end"><Tag tone={tone}>{words}</Tag></span>
                </div>
              );
            })}
            {!open && working.length > 0 && (
              <div className="i-row" data-testid="system-providers-working">
                <span className="i-row__main"><span className="i-row__title">{working.map((p) => p.label).join(', ')}</span></span>
                <span className="i-row__end"><Tag tone="ok">Working</Tag></span>
              </div>
            )}
          </div>
        )}
      </CardBody></Card>
      {open && <p className="i-small" style={{ margin: 0 }}>Counted from real use since the server last started. Nothing is sent to a provider to test it, and no key is ever shown.</p>}
    </Panel>
  );
}
