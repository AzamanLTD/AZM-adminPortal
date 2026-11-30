// Every control-plane request goes through the portal's one authenticated
// request (src/lib/api.js): the access token lives in memory there. The old
// local copy read localStorage 'admin_token', which nothing sets, so every
// request went out unauthenticated and its 401 sent the admin to /login.
import { apiRequest as request } from './api';

export const controlPlaneApi = {
  staff: {
    list: () => request('/api/admin/control-plane/staff'),
    detail: (id) => request(`/api/admin/control-plane/staff/${id}`),
    create: (data) => request('/api/admin/control-plane/staff', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/api/admin/control-plane/staff/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    suspend: (id, reason) => request(`/api/admin/control-plane/staff/${id}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) }),
    activate: (id) => request(`/api/admin/control-plane/staff/${id}/activate`, { method: 'POST' }),
    deactivate: (id, reason) => request(`/api/admin/control-plane/staff/${id}/deactivate`, { method: 'POST', body: JSON.stringify({ reason }) }),
    permissions: (id, permissions) => request(`/api/admin/control-plane/staff/${id}/permissions`, { method: 'PUT', body: JSON.stringify({ permissions }) }),
    duties: (id, dutyKey) => request(`/api/admin/control-plane/staff/${id}/duties`, { method: 'POST', body: JSON.stringify({ dutyKey }) }),
    revokeDuty: (id, dutyId) => request(`/api/admin/control-plane/staff/${id}/duties/${dutyId}`, { method: 'DELETE' }),
    activity: (id) => request(`/api/admin/control-plane/staff/${id}/activity`),
  },
  departments: {
    list: () => request('/api/admin/control-plane/departments'),
    create: (data) => request('/api/admin/control-plane/departments', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/api/admin/control-plane/departments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  },
  permissions: () => request('/api/admin/control-plane/permissions'),
  duties: () => request('/api/admin/control-plane/duties'),
  presence: () => request('/api/admin/control-plane/presence'),
  activity: (page = 1, limit = 50) => request(`/api/admin/control-plane/activity?page=${page}&limit=${limit}`),
  reconciliation: {
    list: (page = 1, limit = 50, status = 'OPEN') => request(`/api/admin/control-plane/exceptions?page=${page}&limit=${limit}&status=${encodeURIComponent(status)}`),
    claim: (id) => request(`/api/admin/control-plane/exceptions/${id}/claim`, { method: 'POST' }),
    release: (id) => request(`/api/admin/control-plane/exceptions/${id}/release`, { method: 'POST' }),
    resolve: (id, reason) => request(`/api/admin/control-plane/exceptions/${id}/resolve`, { method: 'POST', body: JSON.stringify({ reason }) }),
  },
};

export function getControlPlaneSummary() { return request('/api/admin/control-plane/summary'); }
export function getExecutiveControlPlaneSummary() { return request('/api/admin/control-plane/executive-summary'); }
export function getControlPlaneActivity(page = 1, limit = 50) { return controlPlaneApi.activity(page, limit); }
