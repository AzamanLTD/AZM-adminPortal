/**
 * Staff and access: the workforce profiles of the control plane (who holds
 * what authority, in which department, with which duties), and their
 * lifecycle. Routes: routes/adminControlPlaneRoutes.js under
 * /api/admin/control-plane; read by src/lib/readers/system.js. The Azaman team,
 * whose names carry a badge in the apps, is the last section (AzamanTeam).
 */
import { Fragment, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, ShieldCheck, UserCheck, UserX, Users, Building2, ListChecks, KeyRound, Wifi } from '@/components/icons';
import { toast } from 'sonner';
import { controlPlaneApi } from '@/lib/controlPlaneApi';
import { useAuth } from '@/lib/AuthContext';
import {
  readStaffList, readStaffDetail, readDepartments, readDutyCatalog, readPermissionCatalog,
} from '@/lib/readers/system';
import {
  Button, Input, Field, Textarea, Tag, Card, CardBody, Skel, TableSkeleton,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { PageHead, StatCard, Empty, Failed, refusedBy } from '@/components/kit';
import { SectionHead, fmtDateTime, failMessage, words } from '@/components/system/parts';
import AzamanTeam from '@/components/system/AzamanTeam';

const ADMIN_TYPES = ['SUPER_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_ADMIN', 'COMPLIANCE_ADMIN', 'READ_ONLY_ADMIN'];
const EMPTY_FORM = { userId: '', authorityClass: 'EMPLOYEE', adminType: 'SUPPORT_ADMIN', employeeType: '', departmentId: '', supervisorId: '' };
/** @param {string|null} v */
const tone = (v) => (v === 'ACTIVE' || v === 'ONLINE' ? 'ok' : v === 'SUSPENDED' || v === 'AWAY' ? 'warn' : v === 'INACTIVE' ? 'bad' : 'neutral');

/** A short label above a group of tags, with its icon. @param {{ icon: any, children: import('react').ReactNode }} props */
function Caption({ icon: Icon, children }) {
  return (
    <p className="i-caption flex items-center gap-1.5">
      <Icon size={16} strokeWidth={1.75} aria-hidden /> {children}
    </p>
  );
}

/** A query whose answer is read; an unreadable answer is a failure. */
const read = (key, fetcher, reader, what) => ({
  queryKey: ['control-plane', ...key],
  queryFn: async () => {
    const r = reader(await fetcher());
    if (!r) throw new Error(`The server sent ${what} this page could not read.`);
    return r;
  },
});

export default function Workforce() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const me = /** @type {any} */ (user)?.id;

  const staff = useQuery(read(['staff'], controlPlaneApi.staff.list, readStaffList, 'a staff list'));
  const departments = useQuery(read(['departments'], controlPlaneApi.departments.list, readDepartments, 'departments'));
  const duties = useQuery(read(['duties'], controlPlaneApi.duties, readDutyCatalog, 'duties'));
  const permissions = useQuery(read(['permissions'], controlPlaneApi.permissions, readPermissionCatalog, 'permissions'));

  const [selected, setSelected] = useState(/** @type {number|null} */ (null));
  const detail = useQuery({ ...read(['staff', selected], () => controlPlaneApi.staff.detail(selected), readStaffDetail, 'a staff profile'), enabled: selected != null });

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [departmentName, setDepartmentName] = useState('');
  const [lifecycle, setLifecycle] = useState(/** @type {{ id: number, name: string, action: 'suspend'|'deactivate' } | null} */ (null));
  const [reason, setReason] = useState('');

  const rows = staff.data || [];
  const staffRefused = refusedBy(staff.error, 'staff.view');
  const myProfile = rows.find((s) => s.userId === Number(me));
  const iAmGlobal = Boolean(myProfile && myProfile.status === 'ACTIVE' && myProfile.isGlobalSuperAdmin);
  /** The server refuses changes to your own profile and, unless you are a global super admin, to a global one. */
  const canChange = (/** @type {{ userId: number|null, isGlobalSuperAdmin: boolean }} */ s) => s.userId !== Number(me) && (!s.isGlobalSuperAdmin || iAmGlobal);
  const counts = useMemo(() => ({
    total: rows.length,
    active: rows.filter((s) => s.status === 'ACTIVE').length,
    online: rows.filter((s) => s.status === 'ACTIVE' && s.presence === 'ONLINE').length,
  }), [rows]);

  const refreshAll = () => qc.invalidateQueries({ queryKey: ['control-plane'] });

  const create = useMutation({
    mutationFn: () => controlPlaneApi.staff.create({
      userId: Number(form.userId),
      authorityClass: form.authorityClass,
      ...(form.authorityClass === 'ADMIN' ? { adminType: form.adminType } : { employeeType: form.employeeType.trim() }),
      departmentId: form.departmentId ? Number(form.departmentId) : null,
      supervisorId: form.supervisorId ? Number(form.supervisorId) : null,
    }),
    onSuccess: () => { toast.success('Staff profile created.'); setForm(EMPTY_FORM); setAdding(false); refreshAll(); },
    onError: (e) => toast.error(e.message || 'The profile was not created.'),
  });
  const addDepartment = useMutation({
    mutationFn: () => controlPlaneApi.departments.create({ name: departmentName.trim() }),
    onSuccess: () => { toast.success('Department added.'); setDepartmentName(''); refreshAll(); },
    onError: (e) => toast.error(e.message || 'The department was not added.'),
  });
  const change = useMutation({
    mutationFn: (/** @type {{ id: number, action: 'suspend'|'deactivate'|'activate', reason?: string }} */ v) => (
      v.action === 'suspend' ? controlPlaneApi.staff.suspend(v.id, v.reason)
        : v.action === 'deactivate' ? controlPlaneApi.staff.deactivate(v.id, v.reason)
          : controlPlaneApi.staff.activate(v.id)),
    onSuccess: (_r, v) => {
      toast.success(v.action === 'activate' ? 'Profile active again.' : v.action === 'suspend' ? 'Profile suspended.' : 'Profile deactivated.');
      setLifecycle(null); setReason(''); refreshAll();
    },
    onError: (e) => toast.error(e.message || 'The change was not made.'),
  });

  const userIdOk = /^\d+$/.test(form.userId) && Number(form.userId) > 0;
  const formOk = userIdOk && (form.authorityClass === 'ADMIN' ? ADMIN_TYPES.includes(form.adminType) : form.employeeType.trim().length > 0);
  const reasonOk = reason.trim().length >= 3 && reason.trim().length <= 500;
  const d = detail.data;

  return (
    <div>
      <PageHead
        title="Staff and access"
        lede="Who works on the platform, what authority each person holds, and which department and duties they carry."
        actions={(
          <>
            <Button icon={RefreshCw} onClick={refreshAll} loading={staff.isFetching && !staff.isLoading}>Refresh</Button>
            <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add a staff profile</Button>
          </>
        )}
      />

      <div className="i-stack" style={{ gap: 32 }}>
        <div className="i-stat-row">
          <StatCard label="Staff profiles" icon={Users} value={counts.total.toLocaleString()} loading={staff.isLoading} failed={staff.isError} refused={staffRefused} />
          <StatCard label="Active" icon={UserCheck} value={counts.active.toLocaleString()} hint="Not suspended or deactivated" loading={staff.isLoading} failed={staff.isError} refused={staffRefused} />
          <StatCard label="Online now" icon={Wifi} value={counts.online.toLocaleString()} hint="Active staff showing online" loading={staff.isLoading} failed={staff.isError} refused={staffRefused} />
        </div>

        <section className="i-section">
          <SectionHead title="Staff directory" lede="Open a person to see their permissions and duties. Your own profile and, unless you are a global super admin, a global super admin's cannot be changed here." />
          <Card>
            {staff.isLoading ? <TableSkeleton rows={5} cols={6} /> : staff.isError ? (
              staffRefused
                ? <Failed title="The staff list was refused for this admin." body={staffRefused} />
                : <Failed title="The staff list could not be loaded." body={failMessage(staff.error, '')} onRetry={() => staff.refetch()} />
            ) : rows.length === 0 ? (
              <Empty icon={Users} title="No staff profiles yet" body="Give an existing user a profile to bring them into the control plane."
                action={<Button icon={Plus} onClick={() => setAdding(true)}>Add a staff profile</Button>} />
            ) : (
              <div className="i-table-wrap">
                <table className="i-table">
                  <thead><tr><th>Person</th><th>Authority</th><th>Department</th><th>Status</th><th>Presence</th><th aria-label="Actions" /></tr></thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.id}>
                        <td style={{ paddingTop: 10, paddingBottom: 10 }}>
                          <button type="button" className="text-left hover:underline" style={{ textUnderlineOffset: 3 }} onClick={() => setSelected(s.id)}>
                            <span className="block" style={{ color: 'var(--text)', fontWeight: 500 }}>{s.username || s.email || `User ${s.userId}`}{s.userId === Number(me) ? ' (you)' : ''}</span>
                            <span className="block i-small">{s.email}</span>
                          </button>
                        </td>
                        <td className="whitespace-nowrap" style={{ paddingTop: 10, paddingBottom: 10 }}>
                          <span className="block" style={{ color: 'var(--text)' }}>{s.isGlobalSuperAdmin ? 'Global super admin' : words(s.authorityClass)}</span>
                          <span className="block i-small">{words(s.adminType || s.employeeType)}</span>
                        </td>
                        <td>{s.departmentName || <span className="i-muted">None</span>}</td>
                        <td><Tag tone={tone(s.status)}>{words(s.status)}</Tag></td>
                        <td><Tag tone={tone(s.presence)}>{words(s.presence)}</Tag></td>
                        <td className="whitespace-nowrap text-right">
                          {canChange(s) && (s.status === 'ACTIVE'
                            ? <Button size="sm" icon={UserX} onClick={() => setLifecycle({ id: s.id, name: s.username || s.email || `User ${s.userId}`, action: 'suspend' })}>Suspend</Button>
                            : <Button size="sm" icon={UserCheck} loading={change.isPending && change.variables?.id === s.id} onClick={() => change.mutate({ id: s.id, action: 'activate' })}>Activate</Button>)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </section>

        <div className="i-grid-2" style={{ gap: 24 }}>
          <section className="i-section">
            <SectionHead title="Departments" />
            <Card>
              <CardBody className="i-stack">
                <div className="flex gap-2">
                  <Input aria-label="New department name" placeholder="New department" value={departmentName} maxLength={80} onChange={(e) => setDepartmentName(e.target.value)} />
                  <Button icon={Building2} loading={addDepartment.isPending} disabled={departmentName.trim().length < 2} onClick={() => addDepartment.mutate()}>Add</Button>
                </div>
                {departments.isLoading ? <Skel h={60} /> : departments.isError ? (
                  <Failed inline title={failMessage(departments.error, 'The departments could not be loaded.')} onRetry={() => departments.refetch()} />
                ) : departments.data?.length === 0 ? <Empty icon={Building2} title="No departments yet" /> : (
                  <div className="i-rows">
                    {departments.data?.map((dep) => (
                      <div key={dep.id} className="i-row" style={{ minHeight: 48 }}>
                        <div className="i-row__main"><span className="i-row__title">{dep.name}</span></div>
                        <div className="i-row__end i-small"><span><span className="i-num">{dep.staffCount ?? '—'}</span> staff · {dep.isActive ? 'in use' : 'retired'}</span></div>
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
          </section>

          <section className="i-section" style={{ marginTop: 0 }}>
            <SectionHead title="What can be given" lede="The duties and permissions the control plane knows." />
            <Card>
              <CardBody className="i-stack" style={{ gap: 20 }}>
                <div className="grid gap-2.5">
                  <Caption icon={ListChecks}>Duties</Caption>
                  {duties.isLoading ? <Skel h={28} /> : duties.isError ? <Failed inline title={failMessage(duties.error, 'The duties could not be loaded.')} onRetry={() => duties.refetch()} /> : (
                    <div className="flex flex-wrap gap-2">{duties.data?.length ? duties.data.map((x) => <Tag key={x.id} tone="neutral" dot={false}>{x.name}</Tag>) : <span className="i-small">None defined.</span>}</div>
                  )}
                </div>
                <div className="grid gap-2.5">
                  <Caption icon={KeyRound}>Permissions</Caption>
                  {permissions.isLoading ? <Skel h={28} /> : permissions.isError ? <Failed inline title={failMessage(permissions.error, 'The permissions could not be loaded.')} onRetry={() => permissions.refetch()} /> : (
                    <div className="flex flex-wrap gap-2">{permissions.data?.length ? permissions.data.map((p) => <Tag key={p.key} tone="neutral" dot={false}><span className="i-code">{p.key}</span></Tag>) : <span className="i-small">None defined.</span>}</div>
                  )}
                </div>
              </CardBody>
            </Card>
          </section>
        </div>

        <AzamanTeam />
      </div>

      {/* A person's profile */}
      <Dialog open={selected != null} onOpenChange={(o) => { if (!o) setSelected(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{d ? (d.staff.username || d.staff.email) : 'Staff profile'}</DialogTitle>
            {d && <DialogDescription>Profile #{d.staff.id} · user #{d.staff.userId} · since {fmtDateTime(d.staff.createdAt)}</DialogDescription>}
          </DialogHeader>
          {detail.isLoading ? <Skel h={120} /> : detail.isError ? (
            <Failed inline title={failMessage(detail.error, 'This profile could not be loaded.')} onRetry={() => detail.refetch()} />
          ) : d && (
            <div className="i-stack" style={{ gap: 20 }}>
              <dl className="i-kv">
                {[
                  ['Authority', d.staff.isGlobalSuperAdmin ? 'Global super admin' : `${words(d.staff.authorityClass)} · ${words(d.staff.adminType || d.staff.employeeType)}`],
                  ['Department', d.staff.departmentName || 'None'],
                  ['Status', words(d.staff.status)],
                  ['Last active', fmtDateTime(d.staff.lastActiveAt)],
                ].map(([label, value]) => (
                  <Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </Fragment>
                ))}
              </dl>
              <div className="grid gap-2.5">
                <Caption icon={ShieldCheck}>Permissions granted</Caption>
                <div className="flex flex-wrap gap-2">{d.permissions.length ? d.permissions.map((p) => <Tag key={p.key} tone="neutral" dot={false}><span className="i-code">{p.key}</span>{p.expiresAt ? ` · until ${fmtDateTime(p.expiresAt)}` : ''}</Tag>) : <span className="i-small">None.</span>}</div>
              </div>
              <div className="grid gap-2.5">
                <Caption icon={ListChecks}>Duties</Caption>
                <div className="flex flex-wrap gap-2">{d.duties.length ? d.duties.map((x) => <Tag key={x.id} tone={x.status === 'ACTIVE' ? 'ok' : 'neutral'}>{x.name} · {words(x.status).toLowerCase()}</Tag>) : <span className="i-small">None.</span>}</div>
              </div>
            </div>
          )}
          <DialogFooter>
            {d && canChange(d.staff) && d.staff.status !== 'INACTIVE' && (
              <Button variant="danger" onClick={() => { setLifecycle({ id: d.staff.id, name: d.staff.username || d.staff.email || `User ${d.staff.userId}`, action: 'deactivate' }); setSelected(null); }}>Deactivate</Button>
            )}
            <Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suspend or deactivate, with the reason the server requires */}
      <Dialog open={!!lifecycle} onOpenChange={(o) => { if (!o) { setLifecycle(null); setReason(''); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{lifecycle?.action === 'suspend' ? 'Suspend' : 'Deactivate'} {lifecycle?.name}?</DialogTitle>
            <DialogDescription>An employee's profile stops granting control-plane permissions and shows offline (an account with the admin role keeps its admin access). It can be activated again later.</DialogDescription>
          </DialogHeader>
          <Field label="Why" hint={`${reason.trim().length}/500, at least 3`} required>
            {({ id }) => <Textarea id={id} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setLifecycle(null); setReason(''); }}>Cancel</Button>
            <Button variant="danger" loading={change.isPending} disabled={!reasonOk}
              onClick={() => lifecycle && change.mutate({ id: lifecycle.id, action: lifecycle.action, reason: reason.trim() })}>
              {lifecycle?.action === 'suspend' ? 'Suspend' : 'Deactivate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New staff profile */}
      <Dialog open={adding} onOpenChange={(o) => { if (!o) setAdding(false); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add a staff profile</DialogTitle>
            <DialogDescription>For a user who already has an account. A user can hold one profile.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Field label="User number" required error={form.userId && !userIdOk ? 'A whole number above 0.' : undefined}>
              {({ id, invalid }) => <Input id={id} invalid={invalid} inputMode="numeric" value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value.trim() })} />}
            </Field>
            <Field label="Authority">
              {({ id }) => (
                <select id={id} className="f-input" value={form.authorityClass} onChange={(e) => setForm({ ...form, authorityClass: e.target.value })}>
                  <option value="EMPLOYEE">Employee</option>
                  <option value="ADMIN">Administrator</option>
                </select>
              )}
            </Field>
            {form.authorityClass === 'ADMIN' ? (
              <Field label="Kind of administrator">
                {({ id }) => (
                  <select id={id} className="f-input" value={form.adminType} onChange={(e) => setForm({ ...form, adminType: e.target.value })}>
                    {ADMIN_TYPES.map((x) => <option key={x} value={x}>{words(x)}</option>)}
                  </select>
                )}
              </Field>
            ) : (
              <Field label="Kind of employee" required hint="For example CUSTOMER_SUPPORT">
                {({ id }) => (
                  <>
                    <Input id={id} list="employee-kinds" value={form.employeeType} onChange={(e) => setForm({ ...form, employeeType: e.target.value })} />
                    <datalist id="employee-kinds">{(duties.data || []).map((x) => <option key={x.key} value={x.key} />)}</datalist>
                  </>
                )}
              </Field>
            )}
            <Field label="Department">
              {({ id }) => (
                <select id={id} className="f-input" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
                  <option value="">None</option>
                  {(departments.data || []).map((dep) => <option key={dep.id} value={String(dep.id)}>{dep.name}</option>)}
                </select>
              )}
            </Field>
            <Field label="Reports to" hint="Another staff profile">
              {({ id }) => (
                <select id={id} className="f-input" value={form.supervisorId} onChange={(e) => setForm({ ...form, supervisorId: e.target.value })}>
                  <option value="">Nobody</option>
                  {rows.map((s) => <option key={s.id} value={String(s.id)}>{s.username || s.email || `User ${s.userId}`}</option>)}
                </select>
              )}
            </Field>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
            <Button variant="primary" loading={create.isPending} disabled={!formOk} onClick={() => create.mutate()}>Create the profile</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
