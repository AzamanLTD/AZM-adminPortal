import { useCallback, useMemo } from 'react';
import { TooltipProvider } from '@/components/forge/Tooltip';
import { AdminDesk } from '@/components/desk/AdminDesk';
import { CommandProvider } from '@/lib/command';
import { useQueueCounts, badgeFor } from '@/lib/readers/queueCounts';
import { useAuth } from '@/lib/AuthContext';
import { doorOf, useDesk } from '@/lib/support.hooks';
import SystemStatusRail from '@/components/forge/SystemStatusRail';
import { Failed } from '@/components/kit';

/**
 * Said above every page while the admin's rights could not be read: the
 * portal keeps money and irreversible actions off until they are (lib/rights),
 * and keeps trying on its own.
 * @param {{ state?: string, error?: string | null, onRetry?: () => void }} props
 */
export function RightsNotice({ state, error, onRetry }) {
  if (state !== 'unknown') return null;
  return (
    <div style={{ margin: '0 0 12px' }} data-testid="rights-unknown">
      <Failed
        inline
        title={`Your admin rights could not be read${error ? ` (${error})` : ''}. Actions that move money or cannot be undone are off until they are; the portal keeps trying.`}
        onRetry={onRetry}
      />
    </div>
  );
}

/**
 * The signed-in portal: the desk, and on it the pages.
 *
 * @param {object} props
 * @param {(location: object) => import('react').ReactNode} props.renderPage  the page for an address
 */
export function ForgeLayout({ renderPage }) {
  const queues = useQueueCounts();
  const { user, logout, rightsState, rightsError, retryRights } = useAuth();

  // Only a count the server gave is a badge; one that failed shows none.
  const door = doorOf(useDesk());
  const counts = useMemo(() => ({
    ...Object.fromEntries(Object.entries(queues).map(([key, c]) => [key, badgeFor(c)])),
    support: door.waiting,
  }), [queues, door.waiting]);

  // A page as it lies in a sheet, under the notice shown while a system is degraded.
  const renderSheet = useCallback((location) => (
    <>
      <SystemStatusRail />
      <RightsNotice state={rightsState} error={rightsError} onRetry={retryRights} />
      {renderPage(location)}
    </>
  ), [renderPage, rightsState, rightsError, retryRights]);

  return (
    <CommandProvider>
      <TooltipProvider>
        <AdminDesk counts={counts} support={door} user={user} onLogout={logout} renderPage={renderSheet} />
      </TooltipProvider>
    </CommandProvider>
  );
}
