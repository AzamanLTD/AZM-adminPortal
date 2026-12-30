import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import { Suspense, lazy, memo } from 'react';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import ErrorBoundary from '@/components/ErrorBoundary';
import Login from '@/pages/Login';
import { Toaster } from 'sonner';
import { ThemeProvider, useTheme } from '@/lib/theme';
import { useAdminRealtime } from '@/hooks/useAdminRealtime';
import { classicOverviewOn } from '@/lib/overview';
import { CryptoOnly } from '@/components/CryptoOnly';

const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Overview = lazy(() => import('@/pages/Overview'));
const System = lazy(() => import('@/pages/System'));
const MoneyChecks = lazy(() => import('@/pages/MoneyChecks'));
const PaidDirect = lazy(() => import('@/pages/PaidDirect'));
const Reports = lazy(() => import('@/pages/Reports'));
const AccountDeletions = lazy(() => import('@/pages/AccountDeletions'));
const Support = lazy(() => import('@/pages/Support'));
const SupportPeople = lazy(() => import('@/pages/SupportPeople'));
const Launch = lazy(() => import('@/pages/Launch'));
const ControlPlane = lazy(() => import('@/pages/ControlPlane'));
const ExecutiveControlPlane = lazy(() => import('@/pages/ExecutiveControlPlane'));
const Workforce = lazy(() => import('@/pages/Workforce'));
const Profits = lazy(() => import('@/pages/Profits'));
const Pools = lazy(() => import('@/pages/Pools'));
const FeeEngine = lazy(() => import('@/pages/FeeEngine'));
const FeeProfiles = lazy(() => import('@/pages/FeeProfiles'));
const MoneySettings = lazy(() => import('@/pages/MoneySettings'));
const FeeLab = lazy(() => import('@/pages/FeeLab'));
const SmartEscrowPolicy = lazy(() => import('@/pages/SmartEscrowPolicy'));
const RideTimings = lazy(() => import('@/pages/RideTimings'));
const ExpiryWindows = lazy(() => import('@/pages/ExpiryWindows'));
const WarRoom = lazy(() => import('@/pages/WarRoom'));
const Person = lazy(() => import('@/pages/Person'));
const Users = lazy(() => import('@/pages/Users'));
const Withdrawals = lazy(() => import('@/pages/Withdrawals'));
const AuditLog = lazy(() => import('@/pages/AuditLog'));
const Config = lazy(() => import('@/pages/Config'));
const AiOps = lazy(() => import('@/pages/AiOps'));
const QrForge = lazy(() => import('@/pages/QrForge'));
const SusuGroups = lazy(() => import('@/pages/SusuGroups'));
const SusuIncidents = lazy(() => import('@/pages/SusuIncidents'));
const ResidencyQueue = lazy(() => import('@/pages/ResidencyQueue'));
const Notifications = lazy(() => import('@/pages/Notifications'));
const BusinessKYB = lazy(() => import('@/pages/BusinessKYB'));
const EscrowDisputes = lazy(() => import('@/pages/EscrowDisputes'));
const Businesses = lazy(() => import('@/pages/Businesses'));
const Storefronts = lazy(() => import('@/pages/Storefronts'));
const BusinessDetail = lazy(() => import('@/pages/BusinessDetail'));
const StoreRewards = lazy(() => import('@/pages/StoreRewards'));
const Appearance = lazy(() => import('@/pages/Appearance'));

function RouteLoader() {
  return <div className="p-6 space-y-4"><div className="h-7 w-48 rounded-md bg-surface-sunken" /><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">{[0,1,2,3].map(i => <div key={i} className="h-24 rounded-2xl bg-surface-sunken" />)}</div><div className="h-64 rounded-2xl bg-surface-sunken" /></div>;
}

/** A page: a crash in it stays in it, and it holds up only its own sheet while its code arrives. */
function Page({ children }) {
  return <ErrorBoundary><Suspense fallback={<RouteLoader />}>{children}</Suspense></ErrorBoundary>;
}

/** The landing page: the Overview, or the old Command center while the rollback switch is on (lib/overview.js). */
function Landing() {
  return classicOverviewOn() ? <Dashboard /> : <Overview />;
}

/**
 * Every page of the portal, for one address. The desk draws this once for
 * each open sheet, each with that sheet's own address (components/desk), so
 * a page that is open but not on screen keeps what was on it.
 */
const AdminPages = memo(function AdminPages({ location }) {
  return (
    <Routes location={location}>
        <Route path="/" element={<Page><Landing /></Page>} />
        <Route path="/system" element={<Page><System /></Page>} />
        <Route path="/money-checks" element={<Page><MoneyChecks /></Page>} />
        <Route path="/paid-direct" element={<Page><PaidDirect /></Page>} />
        <Route path="/reports" element={<Page><Reports /></Page>} />
        <Route path="/support/people" element={<Page><SupportPeople /></Page>} />
        <Route path="/support/person/:id" element={<Page><Person desk /></Page>} />
        <Route path="/support/:id?" element={<Page><Support /></Page>} />
        <Route path="/account-deletions" element={<Page><AccountDeletions /></Page>} />
        <Route path="/launch" element={<Page><Launch /></Page>} />
        <Route path="/control-plane" element={<Page><ControlPlane /></Page>} />
        <Route path="/control-plane/executive" element={<Page><ExecutiveControlPlane /></Page>} />
        <Route path="/control-plane/workforce" element={<Page><Workforce /></Page>} />
        <Route path="/profits" element={<Page><Profits /></Page>} />
        <Route path="/pools" element={<Page><Pools /></Page>} />
        <Route path="/fee-engine" element={<Page><CryptoOnly title="Fee engine"><FeeEngine /></CryptoOnly></Page>} />
        <Route path="/money-settings" element={<Page><MoneySettings /></Page>} />
        <Route path="/fee-lab" element={<Page><FeeLab /></Page>} />
        <Route path="/fee-profiles" element={<Page><CryptoOnly title="Fee profiles"><FeeProfiles /></CryptoOnly></Page>} />
        <Route path="/smart-escrow" element={<Page><SmartEscrowPolicy /></Page>} />
        <Route path="/ride-timings" element={<Page><RideTimings /></Page>} />
        <Route path="/expiry-windows" element={<Page><ExpiryWindows /></Page>} />
        <Route path="/war-room" element={<Page><WarRoom /></Page>} />
        <Route path="/escrow-disputes" element={<Page><EscrowDisputes /></Page>} />
        <Route path="/susu" element={<Page><SusuGroups /></Page>} />
        <Route path="/susu-incidents" element={<Page><SusuIncidents /></Page>} />
        <Route path="/residency-queue" element={<Page><ResidencyQueue /></Page>} />
        <Route path="/business-kyb" element={<Page><BusinessKYB /></Page>} />
        <Route path="/storefronts" element={<Page><Storefronts /></Page>} />
        <Route path="/businesses" element={<Page><Businesses /></Page>} />
        <Route path="/businesses/:bizId" element={<Page><BusinessDetail /></Page>} />
        <Route path="/notifications" element={<Page><Notifications /></Page>} />
        <Route path="/users" element={<Page><Users /></Page>} />
        <Route path="/users/:id" element={<Page><Person /></Page>} />
        <Route path="/withdrawals" element={<Page><Withdrawals /></Page>} />
        <Route path="/audit-log" element={<Page><AuditLog /></Page>} />
        <Route path="/config" element={<Page><Config /></Page>} />
        <Route path="/ai-ops" element={<Page><AiOps /></Page>} />
        <Route path="/qr-forge" element={<Page><QrForge /></Page>} />
        <Route path="/store-rewards" element={<Page><StoreRewards /></Page>} />
        <Route path="/appearance" element={<Page><Appearance /></Page>} />
        <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
});

/** The pages of someone with the support right who is not an admin. */
export function SupportPages() {
  return (
    <Routes>
        <Route path="/support/people" element={<Page><SupportPeople /></Page>} />
        <Route path="/support/person/:id" element={<Page><Person desk /></Page>} />
        <Route path="/support/:id?" element={<Page><Support /></Page>} />
        <Route path="/appearance" element={<Page><Appearance /></Page>} />
        <Route path="*" element={<Navigate to="/support" replace />} />
    </Routes>
  );
}

export const renderAdminPage = (location) => <AdminPages location={location} />;

// The login and password reset routes do not need either signed-in workspace.
const SupportShell = lazy(() => import('@/components/support/SupportShell'));
const Desk = lazy(() => import('@/components/desk/SignedInDesk'));

const AuthenticatedApp = () => {
  const { isLoadingAuth, isAuthenticated, user, logout } = useAuth();
  const { pathname } = useLocation();
  useAdminRealtime();

  // A reset link opens for everyone, whoever is signed in here.
  if (pathname === '/reset-password') return <Page><ResetPassword /></Page>;
  if (isLoadingAuth) return <div className="fixed inset-0 flex items-center justify-center bg-bg"><div className="text-center"><div className="h-8 w-8 rounded-md bg-surface-sunken mx-auto" /><p className="text-sm text-ink-3 mt-4">Verifying credentials</p></div></div>;
  if (!isAuthenticated) return <Routes><Route path="/login" element={<Login />} /><Route path="*" element={<Navigate to="/login" replace />} /></Routes>;

  if (/** @type {any} */ (user)?.access === 'support') return <Page><SupportShell user={user} onLogout={logout}><SupportPages /></SupportShell></Page>;

  return <Page><Desk renderPage={renderAdminPage} /></Page>;
};

function Toasts() {
  const { theme } = useTheme();
  return <Toaster position="top-center" theme={theme === 'dark' ? 'dark' : 'light'} toastOptions={{ className: 'sentry-toast', style: { background: 'var(--f-surface-raised)', border: '1px solid var(--f-line)', color: 'var(--f-text)', boxShadow: 'var(--shadow-float)' } }} />;
}

function App() { return <AuthProvider><QueryClientProvider client={queryClientInstance}><ThemeProvider><Router><AuthenticatedApp /></Router><Toasts /></ThemeProvider></QueryClientProvider></AuthProvider> }
export default App
