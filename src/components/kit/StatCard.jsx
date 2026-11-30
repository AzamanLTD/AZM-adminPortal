/**
 * A stat tile: one figure, what it is, and (when it is known) how it moved.
 *
 * `failed` says the figure could not be loaded, and the tile says so. A
 * failed figure is never drawn as 0: a 0 is a fact about the business, and a
 * failed request is not.
 *
 * `refused` says the server refused this admin the figure (403): the tile names
 * the refusal instead of calling it a failure, and still draws no number.
 *
 * A tile that is neither loading, failed nor refused but has no value (a field
 * the server's answer did not carry) says that it was not sent: it is never a
 * blank figure.
 */
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

const TONES = new Set(['go', 'hold', 'stop']);

/** @param {unknown} v */
const missing = (v) => v === null || v === undefined || v === '' || v === false;

/**
 * @param {object} props
 * @param {import('react').ReactNode} props.label
 * @param {import('react').ReactNode} [props.value]
 * @param {number|null} [props.delta]       percent change; its sign picks up or down
 * @param {import('react').ReactNode} [props.deltaLabel]   what the change is measured against
 * @param {'neutral'|'go'|'hold'|'stop'} [props.tone]       colours the figure (status only)
 * @param {any} [props.icon]
 * @param {import('react').ReactNode} [props.hint]
 * @param {boolean} [props.loading]
 * @param {boolean} [props.failed]
 * @param {boolean | string} [props.refused]   the server refused it; a string says which right it wanted
 * @param {string} [props.testId]
 */
export function StatCard({
  label, value, delta, deltaLabel, tone = 'neutral', icon: Icon, hint, loading, failed, refused, testId,
}) {
  const way = delta == null ? null : delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const Arrow = way === 'up' ? ArrowUpRight : way === 'down' ? ArrowDownRight : Minus;
  const notSent = !refused && !loading && !failed && missing(value);
  const state = refused ? 'refused' : loading ? 'loading' : failed ? 'failed' : notSent ? 'not-sent' : 'ready';
  return (
    <div className="i-stat" data-glow data-testid={testId} data-state={state}>
      <div className="i-stat__top">
        <span className="i-stat__label">{label}</span>
        {Icon && <span className="i-stat__icon"><Icon size={16} strokeWidth={2} /></span>}
      </div>
      {refused ? (
        <div className="i-stat__failed" role="status">{typeof refused === 'string' ? refused : 'Not available to this admin.'}</div>
      ) : loading ? (
        <div className="i-skel" style={{ height: 28, width: 86, marginTop: 2 }} />
      ) : failed ? (
        <div className="i-stat__failed" role="status">Could not be loaded just now.</div>
      ) : notSent ? (
        <div className="i-stat__failed" role="status">Not in the server&apos;s answer.</div>
      ) : (
        <>
          <div className="i-stat__value" data-tone={TONES.has(tone) ? tone : undefined}>{value}</div>
          {hint && <div className="i-stat__hint">{hint}</div>}
          {way && (
            <span className="i-stat__delta" data-way={way}>
              <Arrow size={12} strokeWidth={2.4} />
              {Math.abs(/** @type {number} */ (delta)).toLocaleString(undefined, { maximumFractionDigits: 1 })}%
              {deltaLabel && <span style={{ fontWeight: 500, opacity: 0.8 }}>{deltaLabel}</span>}
            </span>
          )}
        </>
      )}
    </div>
  );
}

/**
 * What a tile says when the server refused this admin its figure, or false
 * when the error is not a refusal. The right is named: from the refusal's
 * `requiredPermissions` (requireEffectivePermission), from its message
 * ("Admin permission required: x", "Control-plane permission required: x"),
 * or from the right the caller knows the route needs.
 * @param {unknown} error
 * @param {string} [right]   the right the route needs, when the refusal does not say
 * @returns {string | false}
 */
export function refusedBy(error, right) {
  const e = /** @type {any} */ (error);
  if ((e?.statusCode ?? e?.status) !== 403) return false;
  let perms = Array.isArray(e?.requiredPermissions) ? e.requiredPermissions.filter((p) => typeof p === 'string') : [];
  if (!perms.length && typeof e?.message === 'string') {
    const m = /permission required: (.+?)\.?$/i.exec(e.message);
    if (m) perms = m[1].split(' or ').map((s) => s.trim()).filter(Boolean);
  }
  if (!perms.length && right) perms = [right];
  return perms.length ? `Refused: needs ${perms.join(' or ')}.` : 'Refused for this admin.';
}
