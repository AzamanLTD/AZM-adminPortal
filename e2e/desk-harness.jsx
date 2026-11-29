// e2e/desk-harness.jsx
// =============================================================================
// The signed-in admin portal, for looking at: the desk, its rail, the stack of
// sheets and every page, without a server. Test infrastructure only: nothing
// here is imported by the app.
//
// The one answer it gives is the admin stats, in the shape the server sends
// (controllers/adminController.js getStats: { success, stats: {...} }). Every
// other request is a 404, as it would be from a server without that route,
// and each page shows its own failure state.
//
//   /e2e/desk-harness.html
//   /e2e/desk-harness.html?look=atlantic      start from a ready-made look
//   /e2e/desk-harness.html?theme=dark
//   /e2e/desk-harness.html?fresh=1            forget the look and the open sheets first
//   /e2e/desk-harness.html?fail=stats         the stats answer 500
//
// The address of the page in use is after the '#', so Back and Forward work.
// =============================================================================

import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';

import '../src/styles/forge.css';
import { AuthContext } from '../src/lib/AuthContext';
import { ThemeProvider } from '../src/lib/theme';
import { presetLook } from '../src/lib/look/looks';
import { TooltipProvider } from '../src/components/forge/Tooltip';
import { ForgeLayout } from '../src/components/forge/ForgeLayout';
import { renderAdminPage } from '../src/App.jsx';

const q = new URLSearchParams(window.location.search);
const failing = new Set((q.get('fail') || '').split(',').filter(Boolean));

const stats = {
  totalUsers: 1840, newUsersToday: 12, activeVendors: 96,
  totalTrades: 5340, liveTrades: 7, completedToday: 31, completedAllTime: 5120, activeDisputes: 2,
  totalFiatVolume: 2841200.5, totalCryptoVolume: 189400.25, fiatVolume24h: 41200, cryptoVolume24h: 2750,
  totalAdminProfit: 31240.75, totalVendorProfit: 88410.1, estimatedDailyRevenue: '618.00',
  pendingKyc: 5, pendingWithdrawals: 3,
  activeEscrows: 14, disputedEscrows: 1, pendingBusinessKyb: 4,
  activeInvoices: 9, paidInvoicesToday: 2, totalActiveLocations: 40,
};

window.__harnessRequests = [];
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || 'GET').toUpperCase();
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  await new Promise((r) => setTimeout(r, 90));
  let status = 404;
  let body = { success: false, message: 'Not found' };
  if (method === 'GET' && /^\/api\/admin\/stats(\?|$)/.test(path)) {
    status = failing.has('stats') ? 500 : 200;
    body = failing.has('stats') ? { success: false, message: 'Internal error' } : { success: true, stats };
  }
  window.__harnessRequests.push(`${status} ${method} ${path}`);
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
};

if (q.has('fresh')) {
  window.localStorage.removeItem('az-look:admin');
  window.localStorage.removeItem('az-comfort');
  Object.keys(window.sessionStorage).filter((k) => k.startsWith('az-desk:')).forEach((k) => window.sessionStorage.removeItem(k));
}
if (q.get('look') && presetLook(q.get('look'))) {
  window.localStorage.setItem('az-look:admin', JSON.stringify(presetLook(q.get('look'))));
}
if (q.get('theme')) {
  const comfort = JSON.parse(window.localStorage.getItem('az-comfort') || '{}');
  window.localStorage.setItem('az-comfort', JSON.stringify({ ...comfort, mode: q.get('theme') }));
}

const auth = {
  user: { id: 1, role: 'ADMIN', username: 'ops', fullName: 'Ama Owusu', email: 'ama@azaman.example', permissions: [] },
  isAuthenticated: true, isLoadingAuth: false, authError: null,
  login: async () => {}, logout: () => window.alert('Signed out (harness).'),
};

createRoot(document.getElementById('root')).render(
  <MotionConfig reducedMotion="user">
    <TooltipProvider>
      <AuthContext.Provider value={auth}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })}>
          <ThemeProvider>
            <HashRouter>
              <ForgeLayout renderPage={renderAdminPage} />
            </HashRouter>
          </ThemeProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </TooltipProvider>
  </MotionConfig>,
);
