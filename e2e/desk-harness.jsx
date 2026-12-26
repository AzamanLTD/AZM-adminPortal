// e2e/desk-harness.jsx
// =============================================================================
// The signed-in admin portal, for looking at: the desk, its rail, the stack of
// sheets and every page, without a server. Test infrastructure only: nothing
// here is imported by the app.
//
// Each area's stand-in (e2e/standin/<area>.js) answers its routes in the
// shapes, guards and refusals of the backend on main. Anything no stand-in
// answers is a 404, as it would be from a server without that route, and is
// listed in window.__harnessRequests so it gets noticed.
//
//   /e2e/desk-harness.html
//   /e2e/desk-harness.html?look=atlantic      start from a ready-made look
//   /e2e/desk-harness.html?theme=dark
//   /e2e/desk-harness.html?fresh=1            forget the look and the open sheets first
//   /e2e/desk-harness.html?empty              every queue and list empty (true zeros)
//   /e2e/desk-harness.html?fail=stats,kyc     those feeds answer 500 (each stand-in names its feeds)
//   /e2e/desk-harness.html?perms=users.view   an admin whose role grants only these rights
//                                             (absent: a legacy full ADMIN)
//   /e2e/desk-harness.html?support#/support   someone with the support right who is not an admin
//   /e2e/desk-harness.html?calm#/system       everything works; ?older and ?down are a server
//                                             without the System routes, and none at all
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
import { SupportPages, renderAdminPage } from '../src/App.jsx';
import SupportShell from '../src/components/support/SupportShell';
import ProofBox from '../src/components/system/ProofBox';

import { serve } from './standin/serve.js';
import { opsStandIn } from './standin/ops.js';
import { complianceStandIn } from './standin/compliance.js';
import { financeStandIn } from './standin/finance.js';
import { systemStandIn } from './standin/system.js';
import { controlStandIn } from './standin/control.js';
import { supportStandIn } from './standin/support.js';
import { peopleStandIn } from './standin/people.js';
import { careful } from './standin/proof.js';

const q = new URLSearchParams(window.location.search);
const failing = new Set((q.get('fail') || '').split(',').filter(Boolean));
const permissions = (q.get('perms') || '').split(',').filter(Boolean);
const who = { isAdmin: true, permissions: q.has('support') ? ['support.desk'] : permissions };

// Some routes are read by more than one area's pages. The area whose page
// acts on the route answers it; the others' copies are left out, so one
// request always gets one answer.
const OWNER = {
  'GET /api/admin/business-kyb': 'compliance',
  'GET /api/admin/kyc/pending': 'compliance',
  'GET /api/vendor/applications': 'compliance',
  'GET /api/admin/proof-of-residency/queue': 'compliance',
  'GET /api/admin/profit-breakdown': 'finance',
  'GET /api/admin/withdrawals/pending': 'finance',
  'GET /api/admin/system-health': 'ops',
  'GET /api/admin/audit-log': 'ops',
  'GET /api/admin/war-room/alerts': 'ops',
  'GET /api/admin/payouts/settings': 'finance',
  'GET /api/admin/settings': 'system',
  'PUT /api/admin/settings': 'system',
};
const keyOf = (route) => `${route.verb} ${route.pattern.source.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/')}`;

const compliance = complianceStandIn(q, who);
const areas = {
  control: controlStandIn(q, who),
  ops: opsStandIn(q, who),
  compliance,
  finance: financeStandIn(q, who),
  system: systemStandIn(q, who),
  support: supportStandIn(q, who),
  people: peopleStandIn(q, who, compliance.users),
};
const routes = Object.entries(areas).flatMap(([area, { routes: own }]) => own.filter((route) => {
  const owner = OWNER[keyOf(route)];
  return !owner || owner === area;
}));
serve(routes, { failing, delay: 90 });
window.fetch = careful(window.fetch, (q.get('ways') || 'password').split(','));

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
  // The rights as the server sends them: a legacy full ADMIN holds '*'.
  user: {
    id: 1, role: 'ADMIN', username: 'ops', fullName: 'Ama Owusu', email: 'ama@azaman.example',
    rights: 'known', permissions: permissions.length ? permissions : ['*'],
    ...(q.has('support') && { role: 'USER', access: 'support', permissions: ['support.desk'] }),
  },
  isAuthenticated: true, isLoadingAuth: false, authError: null, rightsState: 'known', rightsError: null, retryRights: () => {},
  login: async () => {}, logout: () => window.alert('Signed out (harness).'),
};

createRoot(document.getElementById('root')).render(
  <MotionConfig reducedMotion="user">
    <TooltipProvider>
      <AuthContext.Provider value={auth}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })}>
          <ThemeProvider>
            <HashRouter>
              {q.has('support')
                ? <SupportShell user={auth.user} onLogout={auth.logout}><SupportPages /></SupportShell>
                : <><ForgeLayout renderPage={renderAdminPage} /><ProofBox /></>}
            </HashRouter>
          </ThemeProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </TooltipProvider>
  </MotionConfig>,
);
