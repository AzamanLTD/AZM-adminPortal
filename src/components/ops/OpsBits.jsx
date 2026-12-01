// src/components/ops/OpsBits.jsx
// Small pieces the operations pages (Command center, War room, Escrow
// disputes, Notifications, Audit log) share. Colours are tokens only.
import { Failed } from '@/components/kit';
import { failureOf, age } from '@/lib/readers/ops';

/**
 * A failed read, said as one: a refusal names the right, anything else is a
 * failure with a way to try again. Never "nothing here".
 * @param {{ error: any, what: string, onRetry?: () => void, inline?: boolean, testId?: string }} props
 */
export function ReadFailed({ error, what, onRetry, inline = false, testId }) {
  const f = failureOf(error, what);
  if (inline) {
    return <Failed inline title={f.refused ? `${f.title}${f.body ? ` (${f.body})` : ''}` : f.title} onRetry={f.refused ? undefined : onRetry} testId={testId} />;
  }
  return <Failed title={f.title} body={f.body} onRetry={f.refused ? undefined : onRetry} testId={testId} />;
}

/**
 * "12m ago", with the exact time on hover; "—" when unknown.
 * @param {{ iso?: string | null, prefix?: string }} props
 */
export function Ago({ iso, prefix = '' }) {
  const a = age(iso);
  if (!a) return <span style={{ color: 'var(--text-3)' }}>—</span>;
  return <time dateTime={iso} title={new Date(iso).toLocaleString()}>{prefix}{a} ago</time>;
}

/**
 * A label and its value: one pair of a `<dl className="i-kv">`.
 * @param {{ label: import('react').ReactNode, children?: import('react').ReactNode }} props
 */
export function Fact({ label, children }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/**
 * A notice on a page in a status colour (hold, stop, go, cool): a still
 * icon and the words.
 * @param {{ tone?: string, icon?: any, children?: import('react').ReactNode, testId?: string }} props
 */
export function Notice({ tone = 'hold', icon: Icon, children, testId }) {
  return (
    <div role="status" data-testid={testId} className={`i-banner i-banner--${tone}`}>
      {Icon && <Icon size={16} strokeWidth={1.75} aria-hidden />}
      <div className="i-banner__body">{children}</div>
    </div>
  );
}

/**
 * A party to a trade or an escrow: "@ama_o", or what the server did not say.
 * @param {{ party?: { id?: any, username?: string | null } | null, fallback?: string }} props
 */
export function Who({ party, fallback = 'Not named' }) {
  if (party?.username) return <span>@{party.username}</span>;
  if (party?.id != null) return <span>User #{party.id}</span>;
  return <span style={{ color: 'var(--text-3)' }}>{fallback}</span>;
}

/**
 * One choice of a ruling (War room, Escrow disputes): its name and what it
 * does, as a radio. Chosen, it carries the look's selected mark.
 * @param {{ on: boolean, label: string, desc: string, onPick: () => void }} props
 */
export function RulingChoice({ on, label, desc, onPick }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick}
      style={{
        display: 'flex', flexDirection: 'column', justifyContent: 'flex-start',
        textAlign: 'left', padding: '10px 12px', borderRadius: 'var(--r2)', cursor: 'pointer',
        border: `1px solid ${on ? 'var(--accent-ink)' : 'var(--line-firm)'}`,
        background: on ? 'var(--accent-soft)' : 'var(--surface)', color: 'var(--text)',
        transition: 'border-color var(--t-hover) var(--ease), background-color var(--t-hover) var(--ease)',
      }}>
      <div style={{ font: '500 14px/1.35 var(--font)' }}>{label}</div>
      <div className="i-small" style={{ marginTop: 2 }}>{desc}</div>
    </button>
  );
}

// Server words a person reads, where plain sentence case would get them wrong.
const SAID = {
  BINANCE_P2P: 'Binance P2P', BINANCE_ID: 'Binance ID', BINANCE_PAY: 'Binance Pay',
  MTN_MOMO: 'MTN MoMo', MOMO: 'Mobile money', MOBILE_MONEY: 'Mobile money',
  WITHDRAWAL_FIAT: 'Cash withdrawal', FROZEN_DISPUTE: 'Frozen in a dispute',
};

/**
 * A server enum, as words: BANK → "Bank", FROZEN_DISPUTE → "Frozen in a
 * dispute", BINANCE_P2P → "Binance P2P". Anything that is not an enum (a
 * name, a sentence, a code such as TRC20 or KYC) is left as it is.
 * @param {unknown} v
 * @returns {string}
 */
export function sayEnum(v) {
  if (v === null || v === undefined || v === '') return '';
  const s = String(v);
  if (SAID[s]) return SAID[s];
  if (!/^[A-Z]+(_[A-Z]+)*$/.test(s) || s.length <= 3) return s;
  const w = s.replace(/_/g, ' ').toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}
