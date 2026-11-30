// The executive summary goes through the portal's one authenticated request
// (src/lib/api.js via controlPlaneApi.js). The old local request read
// localStorage 'admin_token', which nothing sets, so it went out
// unauthenticated and its 401 sent the admin to /login.
import { getExecutiveControlPlaneSummary } from './controlPlaneApi';

export function getExecutiveSummary() {
  return getExecutiveControlPlaneSummary();
}
