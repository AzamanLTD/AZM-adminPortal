/**
 * A stat tile: one figure, what it is, and (when it is known) how it moved.
 *
 * `failed` says the figure could not be loaded, and the tile says so. A
 * failed figure is never drawn as 0: a 0 is a fact about the business, and a
 * failed request is not.
 *
 * `refused` says the server refused this admin the figure (403): the tile names
 * the refusal instead of calling it a failure, and still draws no number.
 */
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

const TONES = new Set(['go', 'hold', 'stop']);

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
  return (
    <div className="i-stat" data-glow data-testid={testId} data-state={refused ? 'refused' : failed ? 'failed' : loading ? 'loading' : 'ready'}>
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
      ) : (
        <>
          <div className="i-stat__value" data-tone={TONES.has(tone) ? tone : undefined}>{value}</div>
          {hint && <div className="i-stat__hint">{hint}</div>}
          {way && (
            <span className="i-stat__delta" data-way={way}>
              <Arrow size={12} strokeWidth={2.4} />
              {Math.abs(delta).toLocaleString(undefined, { maximumFractionDigits: 1 })}%
              {deltaLabel && <span style={{ fontWeight: 500, opacity: 0.8 }}>{deltaLabel}</span>}
            </span>
          )}
        </>
      )}
    </div>
  );
}

/**
 * What a tile says when the server refused this admin its figure (a 403 from
 * requireEffectivePermission names the permission it wanted), or false when
 * the error is not a refusal.
 * @param {unknown} error
 * @returns {string | false}
 */
export function refusedBy(error) {
  const e = /** @type {any} */ (error);
  if ((e?.statusCode ?? e?.status) !== 403) return false;
  const perms = Array.isArray(e?.requiredPermissions) ? e.requiredPermissions.filter((p) => typeof p === 'string') : [];
  return perms.length ? `Refused: needs ${perms.join(' or ')}.` : 'Refused for this admin.';
}
