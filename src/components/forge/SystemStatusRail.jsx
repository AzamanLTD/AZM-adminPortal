import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useSystemHealth } from '@/lib/useAdminData';

/**
 * Surfaces degraded platform health at shell level so an operator does not
 * have to discover a system problem by opening the dashboard.
 * Healthy state stays silent to preserve attention for actionable work.
 *
 * The health answer on main (adminController.getSystemHealth) carries no
 * verdict of its own: its only status is engine.status, which is 'ONLINE'
 * whenever the server answers. So this speaks when health cannot be reached
 * or read, or when that status says anything else; it never invents an issue.
 */
export default function SystemStatusRail() {
  const { data, isLoading, isError, error, refetch } = useSystemHealth();

  if (isLoading) return null;

  // A refusal is not an outage: an admin whose role lacks reports.view
  // (finance, support) is told quietly that health is not shown to them,
  // never that the health service could not be reached.
  const failure = /** @type {any} */ (error);
  if (isError && (failure?.statusCode ?? failure?.status) === 403) {
    const perms = Array.isArray(failure?.requiredPermissions) ? failure.requiredPermissions : [];
    const need = perms.length ? perms.join(' or ') : 'a permission this account does not hold';
    return (
      <div role="note" className="mx-4 mb-3 text-xs" style={{ color: 'var(--f-text-3)' }}>
        {`System health is not shown to you: the server asks for ${need}.`}
      </div>
    );
  }

  const engineStatus = typeof data?.engine?.status === 'string' ? data.engine.status : null;
  const unreadable = !isError && engineStatus === null;
  if (!isError && !unreadable && engineStatus === 'ONLINE') return null;
  const unavailable = isError || unreadable;

  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-4 mb-3 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm"
      style={{
        background: unavailable ? 'var(--f-bad-bg)' : 'var(--f-warn-bg)',
        border: `1px solid color-mix(in oklab, ${unavailable ? 'var(--f-bad)' : 'var(--f-warn)'} 22%, transparent)`,
        color: 'var(--f-text)',
      }}
    >
      <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: unavailable ? 'var(--f-bad)' : 'var(--f-warn)' }} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">
          {isError ? 'System health is unavailable' : unreadable ? 'System health could not be read' : 'System issue detected'}
        </div>
        <div className="text-xs mt-0.5" style={{ color: 'var(--f-text-3)' }}>
          {isError
            ? 'The health service could not be reached. Verify before taking sensitive action.'
            : unreadable
              ? 'The health service answered in a shape this portal does not recognise. Verify before taking sensitive action.'
              : `The engine reports ${engineStatus}. Some platform components may require operator attention.`}
        </div>
      </div>
      <button
        type="button"
        onClick={() => refetch()}
        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold"
        style={{ background: 'var(--f-surface-raised)', border: '1px solid var(--f-line)', color: 'var(--f-text)' }}
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Recheck
      </button>
    </div>
  );
}
