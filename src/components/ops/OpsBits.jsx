// src/components/ops/OpsBits.jsx
// Small pieces the operations pages (Command Center, War Room, Escrow
// Disputes, Notifications, Audit Log) share. Colours are tokens only.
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
 * A label and its value, in a quiet grid row.
 * @param {{ label: import('react').ReactNode, children?: import('react').ReactNode }} props
 */
export function Fact({ label, children }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
      <span style={{ font: '500 12.5px/1.4 var(--font)', color: 'var(--text-3)' }}>{label}</span>
      <span style={{ font: '560 13px/1.4 var(--font)', color: 'var(--text)', textAlign: 'right', minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  );
}

/**
 * A one-line notice in a status colour (hold, stop, go, cool).
 * @param {{ tone?: string, icon?: any, children?: import('react').ReactNode, testId?: string }} props
 */
export function Notice({ tone = 'hold', icon: Icon, children, testId }) {
  return (
    <div role="status" data-testid={testId} style={{
      display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 'var(--r3)',
      background: `var(--${tone}-bg)`, color: `var(--${tone})`, boxShadow: `inset 0 0 0 1px var(--${tone}-edge)`,
      font: '500 12.5px/1.5 var(--font)',
    }}>
      {Icon && <Icon size={15} style={{ flex: 'none', marginTop: 2 }} />}
      <div style={{ minWidth: 0, color: 'var(--text)' }}>{children}</div>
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
