// src/components/overview/OverviewParts.jsx
// =============================================================================
// The pieces of the Overview. Each takes what it shows and draws it; none
// makes a request, so each is drawn the same in a test as on the page. A figure
// the server did not send is "—"; a read that failed says so, and is never
// drawn as a 0 or as an empty list.
// =============================================================================
import { Tag, Card, CardBody } from '@/components/forge';
import { Empty } from '@/components/kit';
import {
  CheckCircle2, ChevronRight, ScrollText, Siren,
} from '@/components/icons';
import { ReadFailed, Ago, Fact, sayEnum } from '@/components/ops/OpsBits';
import { count, money } from '@/lib/readers/ops';
import { liveFeedWords } from '@/lib/overview';
import { usdcOn } from '@/lib/cryptoScope';
import { useTheme } from '@/lib/theme';
import { verticalTokens } from '@/components/forge/verticalIdentity';

/** @param {{ n: number | null, more?: boolean }} p */
const shownCount = ({ n, more }) => (n === null ? '—' : `${count(n)}${more ? '+' : ''}`);

// ── Needs a human now ────────────────────────────────────────────────────────

/**
 * One strip across the top: a chip for each queue with something waiting, and
 * a quiet one for each queue that could not be checked.
 * @param {{ summary: ReturnType<typeof import('@/lib/overview').needsNow>, onOpen: (to: string) => void }} props
 */
export function NeedsStrip({ summary, onOpen }) {
  const { waiting, unchecked, loading, allClear, total, partial } = summary;
  return (
    <section className="ov-strip" aria-label="Needs a human now" data-testid="ov-needs" data-state={loading ? 'loading' : allClear ? 'clear' : 'waiting'}>
      <div className="ov-strip__lead">
        {allClear ? <CheckCircle2 size={16} aria-hidden /> : <Siren size={16} aria-hidden />}
        <span>Needs a human now</span>
      </div>
      <div className="ov-strip__chips">
        {loading && waiting.length === 0 && unchecked.length === 0 ? <span className="i-skel" style={{ width: 220, height: 20 }} aria-label="Counting the queues" />
          : allClear ? <Tag tone="ok">Nothing is waiting</Tag>
            : (
              <>
                {waiting.map((l) => (
                  <button key={l.key} type="button" className="ov-chip" onClick={() => onOpen(l.to)} data-testid={`ov-chip-${l.key}`}>
                    <span>{l.label}</span><span className="ov-chip__n">{shownCount(l)}</span>
                  </button>
                ))}
                {unchecked.map((l) => (
                  <button key={l.key} type="button" className="ov-chip ov-chip--muted" onClick={() => onOpen(l.to)} title={l.why || undefined} data-testid={`ov-chip-${l.key}`}>
                    <span>{l.label}</span><span>{l.state === 'refused' ? 'refused' : 'not checked'}</span>
                  </button>
                ))}
              </>
            )}
      </div>
      {!loading && !allClear && waiting.length > 0 && (
        <Tag tone="warn"><span className="i-num">{count(total)}{partial ? '+' : ''}</span> waiting{partial ? ', at least' : ''}</Tag>
      )}
    </section>
  );
}

// ── A panel ──────────────────────────────────────────────────────────────────

/**
 * A named panel: a head (name, one line, an action) over its content.
 * @param {{ title: string, lede?: string, action?: import('react').ReactNode, span?: string, testId?: string, children: import('react').ReactNode }} props
 */
export function Panel({ title, lede, action, span = '', testId, children }) {
  return (
    <section className={`ov-panel ${span}`} data-testid={testId}>
      <div className="ov-panel__head">
        <div>
          <h2 className="i-h2">{title}</h2>
          {lede && <p className="ov-panel__lede">{lede}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

// ── Figures ──────────────────────────────────────────────────────────────────

/**
 * A row of figures. A `null` value is "—", never 0; `state` carries a read
 * that is loading, failed or refused instead of the figure.
 * @param {{ items: Array<{ key: string, label: string, value: string | null, note?: string, state?: 'loading' | 'failed' | 'refused' | 'ready' }> }} props
 */
export function Figures({ items }) {
  return (
    <div className="ov-figs">
      {items.map((f) => {
        const state = f.state || 'ready';
        const unknown = state !== 'ready' || f.value === null || f.value === '—';
        return (
          <div className="ov-fig" key={f.key} data-testid={`ov-fig-${f.key}`} data-state={state}>
            <span className="ov-fig__label">{f.label}</span>
            {state === 'loading' ? <span className="i-skel" style={{ width: 90, height: 26 }} aria-label={`Loading ${f.label}`} />
              : <span className="ov-fig__value" {...(unknown ? { 'data-unknown': '' } : {})}>{unknown ? '—' : f.value}</span>}
            <span className="ov-fig__note">
              {state === 'failed' ? 'Could not be loaded just now.' : state === 'refused' ? 'Not available to this admin.' : f.note || ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ── Platform health ──────────────────────────────────────────────────────────

const STATE_TONE = { answering: 'ok', loading: 'neutral', refused: 'neutral', unreachable: 'bad' };
const STATE_WORDS = {
  answering: 'The server is answering',
  loading: 'Asking the server',
  refused: 'Not available to this admin',
  unreachable: 'The server did not answer',
};

/**
 * @param {{
 *   read: { loading?: boolean, failed?: boolean, error?: any, value?: any, refetch?: () => void },
 *   state: 'loading' | 'answering' | 'refused' | 'unreachable',
 *   liveFeed: boolean | null,
 * }} props
 */
export function PlatformCard({ read, state, liveFeed }) {
  const h = read.value;
  return (
    <Card>
      <CardBody>
        <div className="ov-state" data-testid="ov-health-state" data-state={state}>
          <span className="ov-state__words">{STATE_WORDS[state]}</span>
          <Tag tone={STATE_TONE[state]} mark={state === 'answering' ? 'live' : state === 'unreachable' ? 'stopped' : undefined}>{state === 'answering' ? 'Live' : state === 'unreachable' ? 'Down' : state === 'refused' ? 'Refused' : '—'}</Tag>
        </div>
        {state === 'loading' ? <div className="i-skel" style={{ height: 150 }} />
          : state === 'unreachable' || state === 'refused' ? <ReadFailed error={read.error} what="the platform status" onRetry={read.refetch} testId="ov-health-failed" />
            : h ? (
              <dl className="i-kv">
                <Fact label="Server answered"><Ago iso={h.answeredAt} />{h.uptime ? ` · up ${h.uptime}` : ''}</Fact>
                <Fact label="Live updates">{liveFeedWords(liveFeed)}</Fact>
                {usdcOn() && <Fact label="Last trade completed"><Ago iso={h.lastTradeCompleted} /></Fact>}
                <Fact label="Last deposit"><Ago iso={h.lastDeposit} /></Fact>
                {usdcOn() && <Fact label="Retail rate">
                  <span className="i-num">{h.rate.retailGhsPerUsdc !== null ? `1 USDC = ${money(h.rate.retailGhsPerUsdc, 'GHS')}` : 'Not set'}</span>
                  {h.rate.source ? ` · ${sayEnum(h.rate.source)}` : ''}
                </Fact>}
                {usdcOn() && <Fact label="Rate last synced"><Ago iso={h.rate.lastSync} /></Fact>}
              </dl>
            ) : null}
      </CardBody>
    </Card>
  );
}

// ── Queues (verification, disputes) ─────────────────────────────────────────

/**
 * Queue rows: the name, and how many wait, or that it could not be checked.
 * @param {{ lines: ReturnType<typeof import('@/lib/overview').queueLine>[], onOpen: (to: string) => void }} props
 */
export function QueueList({ lines, onOpen }) {
  return (
    <Card>
      <CardBody style={{ padding: '4px 20px' }}>
        <div className="i-rows">
          {lines.map((l) => {
            const Icon = l.icon;
            return (
              <button key={l.key} type="button" className="i-row i-row--link text-left" onClick={() => onOpen(l.to)}
                data-testid={`ov-queue-${l.key}`} data-state={l.state} title={l.why || undefined}>
                {Icon && <span className="ov-well"><Icon size={16} strokeWidth={1.75} aria-hidden /></span>}
                <span className="i-row__main"><span className="i-row__title">{l.label}</span></span>
                <span className="i-row__end">
                  {l.state === 'loading' ? <span className="i-skel" style={{ width: 56, height: 16 }} />
                    : l.state === 'waiting' ? <Tag tone="warn"><span className="i-num">{shownCount(l)}</span> waiting</Tag>
                      : l.state === 'clear' ? <Tag tone="ok">None</Tag>
                        : <span className="i-small">{l.state === 'refused' ? 'Refused' : 'Not checked'}</span>}
                  <ChevronRight size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)' }} aria-hidden />
                </span>
              </button>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}

// ── The five verticals ───────────────────────────────────────────────────────

/**
 * One vertical. `figures` are what the server reports for it; a figure the
 * server has no route for is "—", and the foot says so.
 * @param {{
 *   vertical: { key: string, label: string, what: string, icon: any },
 *   data: { source: string | null, figures: Array<{ label: string, value: number | null }>, read: any, paid?: { payments: number, amountGhs: string } | null },
 *   onOpen: (to: string) => void,
 * }} props
 */
export function VerticalTile({ vertical, data, onOpen }) {
  const Icon = vertical.icon;
  const read = data.read;
  const { theme } = useTheme();
  const verticalStyle = verticalTokens(vertical.key, theme === 'dark')?.vars;
  const state = !data.source ? 'not-reported' : read?.failed ? 'failed' : read?.loading ? 'loading' : 'ready';
  return (
    <article className="ov-vt" data-testid={`ov-vt-${vertical.key}`} data-state={state} data-vertical={vertical.key} style={verticalStyle}>
      <div className="ov-vt__head">
        <span className="ov-well"><Icon size={18} strokeWidth={1.75} aria-hidden /></span>
        <div style={{ minWidth: 0 }}>
          <div className="ov-vt__name">{vertical.label}</div>
          <div className="ov-vt__what">{vertical.what}</div>
        </div>
      </div>
      <dl className="ov-vt__rows">
        <div>
          <dt>Paid today</dt>
          <dd style={{ whiteSpace: 'nowrap' }} {...(data.paid ? {} : { 'data-unknown': '' })}>{data.paid ? money(data.paid.amountGhs, 'GHS') : '—'}</dd>
        </div>
        {data.figures.map((f) => {
          const unknown = state !== 'ready' || f.value === null;
          return (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd {...(unknown ? { 'data-unknown': '' } : {})}>{unknown ? '—' : count(f.value)}</dd>
            </div>
          );
        })}
      </dl>
      <div className="ov-vt__foot">
        {state === 'not-reported' ? 'Orders are not reported for this vertical yet.'
          : state === 'failed' ? 'Could not be loaded just now.'
            : state === 'loading' ? 'Loading.'
              : usdcOn() ? 'Dine-in tabs kept in USDC only.' : 'Dine-in tabs at every restaurant.'}
      </div>
      <div>
        <button type="button" className="i-link" onClick={() => onOpen('/businesses')}>Businesses</button>
      </div>
    </article>
  );
}

// ── Recent audit events ──────────────────────────────────────────────────────

/**
 * @param {{ read: { loading?: boolean, failed?: boolean, error?: any, value?: any, refetch?: () => void }, limit?: number }} props
 */
export function AuditList({ read, limit = 8 }) {
  return (
    <Card>
      <CardBody>
        {read.loading ? <div className="i-skel" style={{ height: 150 }} />
          : read.failed || !read.value ? <ReadFailed error={read.error} what="the audit log" onRetry={read.refetch} testId="ov-audit-failed" />
            : read.value.rows.length === 0 ? <Empty icon={ScrollText} title="No audit events yet" body="Changes made by admins appear here as they happen." />
              : (
                <div data-testid="ov-audit-rows">
                  {read.value.rows.slice(0, limit).map((r) => (
                    <div className="ov-audit" key={r.id}>
                      <div className="ov-audit__what">{sayEnum(r.action)}{r.targetType ? ` · ${sayEnum(r.targetType)}${r.targetId ? ` ${r.targetId}` : ''}` : ''}</div>
                      <div className="ov-audit__when"><Ago iso={r.at} /></div>
                      <div className="ov-audit__who">{r.who}</div>
                    </div>
                  ))}
                </div>
              )}
      </CardBody>
    </Card>
  );
}

