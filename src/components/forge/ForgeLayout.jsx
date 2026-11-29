import { useCallback, useMemo } from 'react';
import { TooltipProvider } from '@/components/forge/Tooltip';
import { AdminDesk } from '@/components/desk/AdminDesk';
import { CommandProvider } from '@/lib/command';
import { useStats } from '@/lib/useAdminData';
import { useAuth } from '@/lib/AuthContext';
import SystemStatusRail from '@/components/forge/SystemStatusRail';

/**
 * The signed-in portal: the desk, and on it the pages.
 *
 * @param {object} props
 * @param {(location: object) => import('react').ReactNode} props.renderPage  the page for an address
 */
export function ForgeLayout({ renderPage }) {
  const { data: stats = {} } = useStats();
  const { user, logout } = useAuth();

  const counts = useMemo(() => ({
    disputes: stats.activeDisputes || 0,
    escrow_disputes: stats.disputedEscrows || 0,
    kyc: stats.pendingKyc || 0,
    withdrawals: stats.pendingWithdrawals || 0,
    biz_kyb: stats.pendingBusinessKyb || 0,
  }), [stats]);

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
