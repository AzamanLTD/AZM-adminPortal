/**
 * Audit log (/audit-log): every privileged action an admin or the system
 * took, and every settings change, newest first. Answers are read in
 * src/lib/readers/ops.js.
 *
 *   GET /api/admin/audit-log/general?page=&limit=&action=&targetType=&actorId=   audit.view
 *       → { auditLog: [{ actorId, actorName, action, targetType, targetId, metadata, ipAddress, createdAt }],
 *           pagination: { page, limit, total, totalPages, hasNext } }
 *   GET /api/admin/audit-log?page=&limit=&action=&targetType=&adminId=           audit.view
 *       → { logs: [{ adminId, adminName, action, targetType, targetId, changes, createdAt }],
 *           pagination: { page, limit, total, totalPages } }
 *
 * The server filters by exact action, target type and person; it has no
 * free-text search, so the page offers none.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { FileText, Download, RefreshCw, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Filter, X } from '@/components/icons';
import { PageHead, Empty } from '@/components/kit';
import { Button, Card, CardBody, Tag, Segmented, Input } from '@/components/forge';
import { useAuditPage } from '@/lib/readers/ops.hooks';
import { count, auditCsvCells, csvCell } from '@/lib/readers/ops';
import { ReadFailed, Ago } from '@/components/ops/OpsBits';
import { words } from '@/components/system/parts';

const LOGS = [
  { value: 'general', label: 'Every admin action' },
  { value: 'settings', label: 'Settings changes' },
];
// Target types the server's own audit writers use (utils/audit.js callers and
// the settings log writers).
const TARGETS = {
  general: ['USER', 'TRADE', 'WITHDRAWAL', 'TRANSACTION', 'ESCROW', 'ESCROW_DISPUTE', 'SMARTESCROW', 'FEE_LAB', 'MONEY_SETTING',
    'RECONCILIATION_EXCEPTION', 'BUSINESS_PROFILE', 'BUSINESS_ORDER', 'BUSINESS_PAYOUT_REQUEST', 'STAFF_PROFILE', 'CONTROL_DEPARTMENT',
    'DUTY', 'VAULT', 'SAVINGSGOAL', 'SYSTEM'],
  settings: ['GLOBAL_SETTINGS', 'FEE_LAB', 'MONEY_SETTING', 'USER_RISK_TIER', 'USER_BALANCE', 'FIAT_LIQUIDITY_AUTHORITY'],
};
const EMPTY_FILTERS = { action: '', targetType: '', actor: '' };

/** What an entry changed: each field, its value or its old and new value. */
function Details({ row }) {
  const [all, setAll] = useState(false);
  if (row.details.length === 0) return <span className="i-small">—</span>;
  const list = all ? row.details : row.details.slice(0, 3);
  return (
    <div className="grid gap-0.5" style={{ minWidth: 0 }}>
      {list.map((d, i) => (
        <div key={`${d.field}-${i}`} style={{ font: '400 13px/1.45 var(--font)', color: 'var(--text-2)', overflowWrap: 'anywhere' }}>
          <span style={{ color: 'var(--text-3)' }}>{d.field}: </span>
          {d.value !== undefined ? d.value.slice(0, all ? 2000 : 120) : (
            <>
              <span style={{ color: 'var(--text-3)' }}>{d.from}</span>
              <span style={{ color: 'var(--text-3)' }}> → </span>
              <span style={{ color: 'var(--text)' }}>{d.to}</span>
            </>
          )}
        </div>
      ))}
      {row.details.length > 3 && (
        <button type="button" onClick={() => setAll(!all)} className="i-link inline-flex items-center gap-1"
          style={{ justifySelf: 'start', fontSize: 13, textDecoration: 'none', marginTop: 2 }}>
          {all
            ? <><ChevronUp size={14} strokeWidth={1.75} /> Fewer</>
            : <><ChevronDown size={14} strokeWidth={1.75} /> {row.details.length - 3} more</>}
        </button>
      )}
    </div>
  );
}

export default function AuditLog() {
  const [kind, setKind] = useState(/** @type {'general'|'settings'} */ ('general'));
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const q = useAuditPage(kind, page, filters);
  const v = q.value;
  const filtered = Object.values(filters).some(Boolean);

  const apply = (e) => { e.preventDefault(); setFilters({ ...draft, action: draft.action.trim().toUpperCase() }); setPage(1); };
  const clear = () => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setPage(1); };
  const switchLog = (x) => { setKind(/** @type {'general'|'settings'} */ (x)); setPage(1); setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); };

  const exportPage = () => {
    if (!v || v.rows.length === 0) return;
    const head = ['Time', 'Who', 'Who (id)', 'Action', 'Target type', 'Target id', 'Details', 'IP address'];
    const csv = [head, ...v.rows.map(auditCsvCells)].map((r) => r.map(csvCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${kind}-page-${v.page}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Saved the ${v.rows.length} entries on this page as CSV.`);
  };

  const cell = { paddingTop: 12, paddingBottom: 12 };

  return (
    <div>
      <PageHead
        title="Audit log"
        lede="Every privileged action an admin or the system took, and every settings change, newest first."
        actions={(
          <>
            <Button icon={Download} disabled={!v || v.rows.length === 0} onClick={exportPage}>Export this page</Button>
            <Button icon={RefreshCw} onClick={() => q.refetch()}>Refresh</Button>
          </>
        )}
      >
        <Segmented options={LOGS} value={kind} onChange={switchLog} ariaLabel="Which log" />
      </PageHead>

      <form onSubmit={apply} className="i-toolbar">
        <label className="i-field" style={{ flex: '1 1 200px' }}>
          <span className="i-label">Action (exact)</span>
          <Input value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}
            placeholder={kind === 'general' ? 'FORCE_RELEASE_TRADE' : 'UPDATE_SETTINGS'} />
        </label>
        <label className="i-field" style={{ flex: '1 1 200px' }}>
          <span className="i-label">Target type</span>
          <select className="f-input" value={draft.targetType} onChange={(e) => setDraft({ ...draft, targetType: e.target.value })}>
            <option value="">Any</option>
            {TARGETS[kind].map((t) => <option key={t} value={t}>{words(t)}</option>)}
          </select>
        </label>
        <label className="i-field" style={{ flex: '1 1 160px' }}>
          <span className="i-label">Admin number</span>
          <Input type="number" min={1} value={draft.actor} onChange={(e) => setDraft({ ...draft, actor: e.target.value })} placeholder="User id" />
        </label>
        <div className="flex gap-2">
          <Button type="submit" icon={Filter}>Apply</Button>
          {filtered && <Button type="button" variant="ghost" icon={X} onClick={clear}>Clear</Button>}
        </div>
      </form>

      <section className="i-section" style={{ marginTop: 32 }} data-testid="audit-list">
        <div className="i-section__head">
          <div>
            <h2 className="i-h2">{LOGS.find((l) => l.value === kind)?.label}</h2>
            <p className="i-section__lede">
              {v && v.total !== null ? `${count(v.total)} ${filtered ? 'matching ' : ''}entr${v.total === 1 ? 'y' : 'ies'}.` : 'Newest first.'}
            </p>
          </div>
        </div>
        <Card>
          {q.loading ? <CardBody><div className="i-skel" style={{ height: 220 }} /></CardBody>
            : q.failed || !v ? <ReadFailed error={q.error} what={kind === 'general' ? 'the audit log' : 'the settings log'} onRetry={() => q.refetch()} testId="audit-failed" />
              : v.rows.length === 0 ? (
                <Empty icon={FileText}
                  title={filtered ? 'No entry matches these filters' : 'Nothing has been recorded yet'}
                  body={filtered ? 'The filters match exactly: check the action name, or clear them.' : 'Privileged actions are recorded here as admins take them.'}
                  action={filtered ? <Button size="sm" variant="ghost" onClick={clear}>Clear the filters</Button> : undefined} />
              ) : (
                <div className="i-table-wrap" style={{ opacity: q.fetching ? 0.7 : 1, transition: 'opacity 150ms' }}>
                  <table className="i-table">
                    <thead>
                      <tr><th style={{ width: 120 }}>When</th><th style={{ width: 160 }}>Who</th><th>Action</th><th>Target</th><th>Details</th></tr>
                    </thead>
                    <tbody>
                      {v.rows.map((r) => (
                        <tr key={r.id} style={{ verticalAlign: 'top' }}>
                          <td className="i-small" style={{ ...cell, whiteSpace: 'nowrap', verticalAlign: 'top' }}><Ago iso={r.at} /></td>
                          <td style={{ ...cell, verticalAlign: 'top' }}>
                            <div style={{ color: 'var(--text)', fontWeight: 500 }}>{r.who}</div>
                            {r.ip && <div className="i-small"><span className="i-code" style={{ color: 'var(--text-2)' }}>{r.ip}</span></div>}
                          </td>
                          <td style={{ ...cell, paddingTop: 10, verticalAlign: 'top' }}><Tag tone="neutral" dot={false}>{words(r.action)}</Tag></td>
                          <td style={{ ...cell, verticalAlign: 'top' }}>
                            <div style={{ color: 'var(--text)' }}>{r.targetType ? words(r.targetType) : '—'}</div>
                            {r.targetId && <div className="i-small" style={{ overflowWrap: 'anywhere' }}><span className="i-code" style={{ color: 'var(--text-2)' }}>{r.targetId}</span></div>}
                          </td>
                          <td style={{ ...cell, minWidth: 240, verticalAlign: 'top' }}><Details row={r} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
        </Card>

        {v && v.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="i-small">Page {v.page} of {v.totalPages}</span>
            <div className="flex gap-2">
              <Button size="sm" icon={ChevronLeft} disabled={page <= 1 || q.fetching} onClick={() => setPage((x) => x - 1)}>Newer</Button>
              <Button size="sm" iconRight={ChevronRight} disabled={page >= v.totalPages || q.fetching} onClick={() => setPage((x) => x + 1)}>Older</Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
