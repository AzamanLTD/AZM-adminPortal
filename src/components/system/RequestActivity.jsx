import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { focusManager } from '@tanstack/react-query';
import { z } from 'zod';
import { Button, Card, CardBody, Tag } from '@/components/forge';
import { ReadFailed } from '@/components/ops/OpsBits';
import { Panel } from '@/components/overview/OverviewParts';
import { Pair, Row, Rows, Who } from '@/components/rows/Rows';
import { admin } from '@/lib/api';
import { AuthContext } from '@/lib/AuthContext';
import { usePaneActive } from '@/lib/paneActive';
import { millis } from '@/lib/readers/ops';
import { useRecentRequests } from '@/lib/readers/systemView.hooks';
import { holds } from '@/lib/rights';
import { MoreButton } from './SystemParts';

const signals = {
  ok: ['ok', 'Answered'], slow: ['warn', 'Slow'], server_error: ['bad', 'Server error'],
  invalid_json: ['warn', 'Invalid JSON'], rejected: ['warn', 'Rejected'], denied: ['bad', 'Access denied'],
  rate_limited: ['warn', 'Rate limited'], interrupted: ['bad', 'Interrupted'],
};
const address = z.object({
  success: z.literal(true),
  data: z.object({ address: z.union([z.ipv4(), z.ipv6()]).nullable() }),
});
const focused = () => focusManager.isFocused();

/** A single disclosure lives only in its row, never in a query or storage. */
function Address({ id, hide, refused }) {
  const [text, setText] = useState('Checking…');
  useEffect(() => {
    let current = true;
    const timeout = setTimeout(() => hide(null), 15_000);
    admin.requestAddress(id).then((body) => {
      if (!current) return;
      const result = address.safeParse(body);
      setText(result.success ? result.data.data.address ?? '— Not recorded' : '— Could not read the address');
    }, (error) => {
      if (!current) return;
      if (error?.statusCode === 403 || error?.statusCode === 401) return refused(true);
      setText(error?.statusCode === 404 ? '— Request expired' : '— Could not read the address');
    });
    return () => { current = false; clearTimeout(timeout); };
  }, [id, hide, refused]);
  return <span role="status" style={{ overflowWrap: 'anywhere' }}>{text}</span>;
}

function RequestRows({ events, refused }) {
  const [selected, select] = useState(null);
  useEffect(() => {
    if (selected && !events.some((event) => event.id === selected)) select(null);
  }, [events, selected]);
  return (
    <Rows name="Recent requests" dots={false} head={['Area', 'Time (UTC)', 'Result', 'Duration', 'IP address']}>
      {events.map(({ id, at, method, area, status, durationMs, signal }) => {
        const [tone, label] = signals[signal];
        const shown = selected === id;
        return (
          <Row key={id}>
            <Who noFace name={area} detail={method} />
            <Pair figure main={<time dateTime={at}>{at.slice(11, 19)} UTC</time>} />
            <Pair main={<Tag tone={tone}>{label}</Tag>} sub={status == null ? '— No response' : `HTTP ${status}`} />
            <Pair figure main={millis(durationMs)} />
            <Pair main={
              <Button variant="ghost" size="sm" aria-expanded={shown} style={{ minHeight: 48 }}
                onClick={() => select(shown ? null : id)}>{shown ? 'Hide IP' : 'Show IP'}</Button>
            } sub={shown ? <Address id={id} hide={select} refused={refused} /> : null} />
          </Row>
        );
      })}
    </Rows>
  );
}

function RequestTotals({ summary }) {
  if (!summary) return <p className="i-small">Full counts unavailable. Showing the sample only.</p>;
  const { since, until, counts } = summary;
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return (
    <>
      <p className="i-small">
        {total} requests on this server · {since.slice(11, 19)}–{until.slice(11, 19)} UTC
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {['server_error', 'interrupted', 'rate_limited', 'invalid_json', 'denied', 'slow', 'rejected', 'ok']
          .filter(key => counts[key] > 0)
          .map(key => <Tag key={key} tone={signals[key][0]}>{signals[key][1]} · {counts[key]}</Tag>)}
      </div>
    </>
  );
}

function RequestList({ refused }) {
  const query = useRecentRequests();
  const [issuesOnly, setIssuesOnly] = useState(false);
  if (query.isError || query.isPaused) {
    return <ReadFailed error={query.error} what="recent requests" onRetry={() => query.refetch()} />;
  }
  if (!query.data) return <CardBody><p role="status">Checking recent requests…</p></CardBody>;
  const { events, windowSeconds, summary } = query.data;
  const shown = issuesOnly ? events.filter(e => e.signal !== 'ok') : events;
  return (
    <>
      <CardBody>
        <p className="i-small">{query.isFetching ? 'Refreshing sample…' :
          `Sample received at ${new Date(query.dataUpdatedAt).toISOString().slice(11, 19)} UTC`}</p>
        <RequestTotals summary={summary} />
        <p className="i-small">A sample of up to 80 requests from the last {windowSeconds / 60} minutes, newest first. Each IP reveal is audited and lasts up to 15 seconds.</p>
        {(events.length > 0 || issuesOnly) && <Button variant="ghost" size="sm" style={{ minHeight: 48 }}
          aria-pressed={issuesOnly} onClick={() => setIssuesOnly(value => !value)}>
          {issuesOnly ? 'Show all sampled requests' : 'Show issues only'}
        </Button>}
        {!shown.length && <p>{issuesOnly ? 'No issues in the sample.' : 'No sampled requests in this period.'}</p>}
      </CardBody>
      {shown.length > 0 && <RequestRows key={issuesOnly ? 'issues' : 'all'} events={shown} refused={refused} />}
    </>
  );
}

function RequestPanel() {
  const active = usePaneActive();
  const visible = useSyncExternalStore(focusManager.subscribe, focused, () => false);
  const [open, setOpen] = useState(false);
  const [denied, setDenied] = useState(false);
  if (denied) return <ReadFailed error={{ statusCode: 403 }} what="recent requests" />;
  return (
    <Panel title="Recent requests" span="ov-span-12" lede="How this server handled individual requests."
      action={<MoreButton open={open} onToggle={() => setOpen(!open)} what="recent requests" />}>
      {open && active && visible && <Card><RequestList refused={setDenied} /></Card>}
    </Panel>
  );
}

export function RequestActivity() {
  const auth = useContext(AuthContext);
  const user = /** @type {any} */ (auth?.user);
  if (!auth?.isAuthenticated || auth.rightsError || user?.adminRole !== 'SUPER_ADMIN' ||
    user.rights !== 'known' || holds(user, 'system.view') !== true) return null;
  return <RequestPanel key={user.id} />;
}
