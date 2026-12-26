/**
 * Who the server refused, by where they came from and whose account they used.
 * Somebody trying doors shows here as one line with everything they tried.
 *
 *   GET /api/admin/refused-doors?hours=1|24|168|720   audit.view
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import api from '@/lib/api';
import { Card, CardBody, Segmented, Tag } from '@/components/forge';
import { Empty } from '@/components/kit';
import { ShieldCheck } from '@/components/icons';
import { Ago, ReadFailed } from '@/components/ops/OpsBits';
import { deviceWords, doorWords, looksLikeAProgram, readRefused, whyRefused } from '@/lib/readers/activity';

const SPANS = [{ value: '1', label: 'Hour' }, { value: '24', label: 'Day' }, { value: '168', label: 'Week' }, { value: '720', label: 'Month' }];

/** @param {{ g: ReturnType<typeof readRefused>[number] }} props */
export function RefusedGroup({ g }) {
  const [open, setOpen] = useState(false);
  const shown = open ? g.doors : g.doors.slice(0, 3);
  return (
    <div className="i-row" style={{ alignItems: 'flex-start' }}>
      <div className="i-row__main grid gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="i-row__title">
            {g.person ? <Link className="i-link" to={`/users?q=${encodeURIComponent(g.person.username || String(g.person.id))}`}>{g.person.displayName || `@${g.person.username}`}</Link> : 'Nobody signed in'}
          </span>
          {g.person?.locked && <Tag tone="bad">Locked</Tag>}
          {looksLikeAProgram(g.device) && <Tag tone="warn">Not a phone or browser</Tag>}
          <span className="i-row__meta" style={{ flexBasis: '100%' }}>{[g.address || 'Address not known', looksLikeAProgram(g.device) ? null : deviceWords(g.device)].filter(Boolean).join(' · ')}</span>
        </div>
        <ul className="grid gap-1.5" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {shown.map((d) => (
            <li key={`${d.door}${d.status}${d.code}`} className="i-small">
              <span style={{ color: 'var(--text)' }}>{doorWords(d.door)}</span>: {whyRefused(d.status, d.code, d.door).toLowerCase()}{d.times > 1 ? `, ${d.times} times` : ''}
              <span className="i-code block text-[12px] text-[var(--text-3)]" style={{ overflowWrap: 'anywhere' }}>{d.door}</span>
            </li>
          ))}
        </ul>
        {g.doors.length > 3 && <button type="button" className="i-link justify-self-start text-[13px]" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Fewer' : `${g.doors.length - 3} more`}</button>}
      </div>
      <div className="i-row__end" style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
        <span className="i-num text-[15px] font-medium text-[var(--text)]">{g.times ?? '—'}</span>
        <span className="i-small"><Ago iso={g.at} /></span>
      </div>
    </div>
  );
}

export default function RefusedDoors() {
  const [hours, setHours] = useState('24');
  const q = useQuery({
    queryKey: ['ops', 'refused-doors', hours],
    queryFn: async () => {
      const read = readRefused(await api.auditLog.refusedDoors(hours));
      if (!read) throw new Error('The refused doors came back in a shape this page does not read.');
      return read;
    },
    retry: false,
  });
  return (
    <section className="i-section" data-testid="refused-doors">
      <div className="i-section__head">
        <div>
          <h2 className="i-h2">Refused doors</h2>
          <p className="i-section__lede">Where the server said no, the most refused first. A few are ordinary: a mistyped password, a page that is gone. Many different doors from one address is somebody trying them.</p>
        </div>
        <Segmented ariaLabel="How far back" options={SPANS} value={hours} onChange={setHours} />
      </div>
      <Card>
        {q.isLoading ? <CardBody><div className="i-skel" style={{ height: 220 }} /></CardBody>
          : q.isError ? <ReadFailed error={q.error} what="the refused doors" onRetry={() => q.refetch()} testId="refused-failed" />
            : q.data.length === 0 ? <Empty icon={ShieldCheck} title="Nobody was refused" body="Nothing in this time. It is kept for 30 days." />
              : <CardBody><div className="i-rows">{q.data.map((g) => <RefusedGroup key={g.key} g={g} />)}</div></CardBody>}
      </Card>
    </section>
  );
}
