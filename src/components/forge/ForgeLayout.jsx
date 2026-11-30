import { useCallback, useMemo } from 'react';
import { TooltipProvider } from '@/components/forge/Tooltip';
import { AdminDesk } from '@/components/desk/AdminDesk';
import { CommandProvider } from '@/lib/command';
import { useQueueCounts, badgeFor } from '@/lib/readers/queueCounts';
import { useAuth } from '@/lib/AuthContext';
import SystemStatusRail from '@/components/forge/SystemStatusRail';

/**
 * The signed-in portal: the desk, and on it the pages.
 *
 * @param {object} props
 * @param {(location: object) => import('react').ReactNode} props.renderPage  the page for an address
 */
export function ForgeLayout({ renderPage }) {
  const queues = useQueueCounts();
  const { user, logout } = useAuth();

  // Only a count the server gave is a badge; one that failed shows none.
  const counts = useMemo(() => Object.fromEntries(
    Object.entries(queues).map(([key, c]) => [key, badgeFor(c)]),
  ), [queues]);

  // A page as it lies in a sheet, under the notice shown while a system is degraded.
  const renderSheet = useCallback((location) => (
    <>
      <SystemStatusRail />
      {renderPage(location)}
    </>
  ), [renderPage]);

  return (
    <CommandProvider>
      <TooltipProvider>
        <AdminDesk counts={counts} user={user} onLogout={logout} renderPage={renderSheet} />
      </TooltipProvider>
    </CommandProvider>
  );
}
