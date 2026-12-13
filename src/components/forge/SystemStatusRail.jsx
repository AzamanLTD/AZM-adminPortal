import { AlertTriangle, RefreshCw } from '@/components/icons';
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
      <div role="note" className="i-small" style={{ margin: '0 0 16px' }}>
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
      className={`i-banner ${unavailable ? 'i-banner--stop' : 'i-banner--hold'}`}
      style={{ margin: '0 0 16px', alignItems: 'center' }}
    >
      <AlertTriangle size={18} strokeWidth={1.75} />
      <div className="i-banner__body">
        <div className="i-banner__title">
          {isError ? 'System health is unavailable' : unreadable ? 'System health could not be read' : 'System issue detected'}
        </div>
        <div className="i-small" style={{ marginTop: 2 }}>
          {isError
            ? 'The health service could not be reached. Verify before taking sensitive action.'
            : unreadable
              ? 'The health service answered in a shape this portal does not recognise. Verify before taking sensitive action.'
              : `The engine reports ${engineStatus}. Some platform components may require operator attention.`}
        </div>
      </div>
      <button type="button" onClick={() => refetch()} className="i-btn i-btn--sm">
        <RefreshCw size={14} strokeWidth={1.75} />
        Recheck
      </button>
    </div>
  );
}
