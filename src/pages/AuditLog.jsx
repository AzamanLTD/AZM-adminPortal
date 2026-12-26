/**
 * Audit log (/audit-log): every privileged action an admin or the system
 * took, and every settings change, newest first. Answers are read in
 * src/lib/readers/ops.js.
 *
 *   GET /api/admin/audit-log/search?q=&from=&to=&by=&about=&page=                audit.view
 *       → { rows, more }: both logs as one, found by plain words, days and person
 *   GET /api/admin/audit-log/general?page=&limit=&action=&targetType=&actorId=   audit.view
 *       → { auditLog: [{ actorId, actorName, action, targetType, targetId, metadata, ipAddress, createdAt }],
 *           pagination: { page, limit, total, totalPages, hasNext } }
 *   GET /api/admin/audit-log?page=&limit=&action=&targetType=&adminId=           audit.view
 *       → { logs: [{ adminId, adminName, action, targetType, targetId, changes, createdAt }],
 *           pagination: { page, limit, total, totalPages } }
 *
 * "Refused doors" is a list of its own (components/ops/RefusedDoors).
 *
 * The two logs on their own are filtered by exact action, target type and
 * person. `?about=<number>` opens what was done to one person.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { FileText, Download, RefreshCw } from '@/components/icons';
import { PageHead, Empty } from '@/components/kit';
import { Button, Card, CardBody, Segmented, Input } from '@/components/forge';
import { useAuditPage } from '@/lib/readers/ops.hooks';
import { count, auditCsvCells, csvCell } from '@/lib/readers/ops';
import { ReadFailed } from '@/components/ops/OpsBits';
import { lookOf } from '@/components/desk/partLooks';
import { Find, Narrow, Over, Pages } from '@/components/rows/Rows';
import { byDay, Did, ThreadDay } from '@/components/rows/Thread';
import { words } from '@/components/system/parts';
import RefusedDoors from '@/components/ops/RefusedDoors';

const LOGS = [
  { value: 'search', label: 'Everything' },
  { value: 'general', label: 'Admin actions' },
  { value: 'settings', label: 'Settings changes' },
  { value: 'refused', label: 'Refused doors' },
];
// Target types the server's own audit writers use (utils/audit.js callers and
// the settings log writers).
const TARGETS = {
  general: ['USER', 'TRADE', 'WITHDRAWAL', 'TRANSACTION', 'ESCROW', 'ESCROW_DISPUTE', 'SMARTESCROW', 'FEE_LAB', 'MONEY_SETTING',
    'RECONCILIATION_EXCEPTION', 'BUSINESS_PROFILE', 'BUSINESS_ORDER', 'BUSINESS_PAYOUT_REQUEST', 'STAFF_PROFILE', 'CONTROL_DEPARTMENT',
    'DUTY', 'VAULT', 'SAVINGSGOAL', 'SYSTEM'],
  settings: ['GLOBAL_SETTINGS', 'FEE_LAB', 'MONEY_SETTING', 'USER_RISK_TIER', 'USER_BALANCE', 'FIAT_LIQUIDITY_AUTHORITY'],
};
/** @typedef {'search'|'general'|'settings'} Kind */
/** @type {Record<Kind, Record<string, string>>} */
const EMPTY = {
  search: { q: '', from: '', to: '', by: '', about: '' },
  general: { action: '', targetType: '', actor: '' },
  settings: { action: '', targetType: '', actor: '' },
};
/** A person's number, digits only. @param {string} v */
const digits = (v) => v.replace(/\D/g, '').slice(0, 9);

/** A field's name as words: `adminNotes` is "Admin notes". @param {string} k */
const field = (k) => {
  const t = k.replace(/[_.]/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().trim();
  return t ? t[0].toUpperCase() + t.slice(1) : k;
};
/** A code the server keeps, as words; anything else as it was kept. @param {string} v */
const value = (v) => (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$|^[A-Z]{6,}$/.test(v) ? words(v) : v);
/** @param {string | null} iso */
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');
/** What the date and person fields say once they are in use. @type {Record<string, (v: string) => string>} */
const IN_USE = {
  from: (v) => `From ${v}`, to: (v) => `To ${v}`, by: (v) => `By person ${v}`, about: (v) => `Done to person ${v}`,
  targetType: (v) => words(v), actor: (v) => `Admin ${v}`,
};

/** What an entry changed: each field, its value or its old and new value. @param {{ row: any }} props */
function Changes({ row }) {
  const [all, setAll] = useState(false);
  const list = all ? row.details : row.details.slice(0, 3);
  return (
    <>
      <dl className="th-changes">
        {list.map((/** @type {any} */ d, /** @type {number} */ i) => (
          <div key={`${d.field}-${i}`}>
            <dt>{field(d.field)}</dt>
            {d.value !== undefined ? <dd>{value(d.value).slice(0, all ? 2000 : 120)}</dd> : <dd>{value(d.from)} → <b>{value(d.to)}</b></dd>}
          </div>
        ))}
      </dl>
      {row.details.length > 3 && (
        <button type="button" className="th-more" onClick={() => setAll(!all)}>{all ? 'Fewer' : `${row.details.length - 3} more`}</button>
      )}
    </>
  );
}

export default function AuditLog() {
  const [params, setParams] = useSearchParams();
  const refused = params.get('log') === 'refused';
  /** @param {string} log */
  const pick = (log) => setParams(log === 'refused' ? { log } : {}, { replace: true });
  if (!refused) return <Entries onRefused={() => pick('refused')} />;
  return (
    <div>
      <PageHead title="Audit log" lede="Every privileged action an admin or the system took, every settings change, and who was refused.">
        <Segmented options={LOGS} value="refused" onChange={pick} ariaLabel="Which log" />
      </PageHead>
      <RefusedDoors />
    </div>
  );
}

/** @param {{ onRefused: () => void }} props */
function Entries({ onRefused }) {
  const [params] = useSearchParams();
  const [kind, setKind] = useState(/** @type {Kind} */ ('search'));
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState(/** @type {Record<string, string>} */ ({ ...EMPTY.search, about: digits(params.get('about') || '') }));
  const [filters, setFilters] = useState(draft);
  const typed = kind === 'search' ? 'q' : 'action';
  // The page may already lie on the desk when somebody's link is followed.
  const about = digits(params.get('about') || '');
  useEffect(() => {
    if (!about) return;
    setKind('search'); setPage(1);
    setDraft({ ...EMPTY.search, about }); setFilters({ ...EMPTY.search, about });
  }, [about]);
  // What is typed is looked for once the hand rests.
  useEffect(() => {
    const t = setTimeout(() => {
      const said = kind === 'search' ? draft.q.trim() : draft.action.trim().toUpperCase();
      setFilters((f) => { if (f[typed] === said) return f; setPage(1); return { ...f, [typed]: said }; });
    }, 450);
    return () => clearTimeout(t);
  }, [draft, kind, typed]);
  const q = useAuditPage(kind, page, filters);
  const v = q.value;
  const filtered = Object.values(filters).some(Boolean);

  const apply = () => { setFilters(kind === 'search' ? { ...draft, q: draft.q.trim() } : { ...draft, action: draft.action.trim().toUpperCase() }); setPage(1); };
  const clear = () => { setDraft(EMPTY[kind]); setFilters(EMPTY[kind]); setPage(1); };
  const switchLog = (/** @type {Kind} */ x) => { setKind(x); setPage(1); setDraft(EMPTY[x]); setFilters(EMPTY[x]); };
  const set = (/** @type {string} */ name, /** @type {string} */ value) => setDraft({ ...draft, [name]: value });
  const backwards = Boolean(draft.from && draft.to && draft.to < draft.from);
  const older = Boolean(v?.more);
  const used = Object.entries(filters).filter(([k, x]) => x && k !== typed).map(([k, x]) => ({
    key: k, name: IN_USE[k](x), words: IN_USE[k](x),
    clear: () => { setDraft((d) => ({ ...d, [k]: '' })); setFilters((f) => ({ ...f, [k]: '' })); setPage(1); },
  }));

  const exportPage = () => {
    if (!v || v.rows.length === 0) return;
    const head = ['Time', 'Who', 'Who (id)', 'Action', 'Target type', 'Target id', 'Details', 'IP address'];
    const csv = [head, ...v.rows.map(auditCsvCells)].map((r) => r.map(csvCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${kind}-page-${page}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Saved the ${v.rows.length} entries on this page as CSV.`);
  };

  return (
    <div>
      <PageHead
        title="Audit log"
        lede={v && v.total !== null ? `${count(v.total)} ${filtered ? 'found' : `${v.total === 1 ? 'entry' : 'entries'} kept`}, newest first.` : 'Who did what, to whom, and when. Newest first.'}
        actions={(
          <>
            <Button icon={RefreshCw} onClick={() => q.refetch()}>Refresh</Button>
            <Button icon={Download} disabled={!v || v.rows.length === 0} onClick={exportPage}>Save as a file</Button>
          </>
        )}
      >
        <Segmented options={LOGS} value={kind} onChange={(/** @type {string} */ x) => (x === 'refused' ? onRefused() : switchLog(/** @type {Kind} */ (x)))} ariaLabel="Which log" />
      </PageHead>

      <div className="i-stack">
        <Over>
          <Find name="Search the log" value={draft[typed]} onChange={(x) => set(typed, x.slice(0, 100))}
            placeholder={kind === 'search' ? 'ban, refund, a name, a bill number' : kind === 'general' ? 'The exact action: FORCE_RELEASE_TRADE' : 'The exact action: UPDATE_SETTINGS'} />
          <Narrow name="Days and people" used={used}>
            {(close) => (
              <form className="rw-narrow" onSubmit={(e) => { e.preventDefault(); apply(); close(); }}>
                {kind === 'search' ? (
                  <>
                    <label className="i-field"><span className="i-label">From</span><Input type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => set('from', e.target.value)} /></label>
                    <label className="i-field"><span className="i-label">To</span><Input type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => set('to', e.target.value)} /></label>
                    <label className="i-field"><span className="i-label">Done by</span><Input value={draft.by} inputMode="numeric" onChange={(e) => set('by', digits(e.target.value))} placeholder="User number" /></label>
                    <label className="i-field"><span className="i-label">Done to</span><Input value={draft.about} inputMode="numeric" onChange={(e) => set('about', digits(e.target.value))} placeholder="User number" /></label>
                  </>
                ) : (
                  <>
                    <label className="i-field rw-narrow__whole"><span className="i-label">What it was done to</span>
                      <select className="f-input" value={draft.targetType} onChange={(e) => set('targetType', e.target.value)}>
                        <option value="">Anything</option>
                        {TARGETS[kind].map((t) => <option key={t} value={t}>{words(t)}</option>)}
                      </select>
                    </label>
                    <label className="i-field rw-narrow__whole"><span className="i-label">Which admin</span><Input value={draft.actor} inputMode="numeric" onChange={(e) => set('actor', digits(e.target.value))} placeholder="User number" /></label>
                  </>
                )}
                <div className="rw-narrow__end">
                  {filtered && <Button type="button" variant="ghost" onClick={() => { clear(); close(); }}>Clear all</Button>}
                  <Button type="submit" variant="primary" disabled={backwards}>Show</Button>
                </div>
              </form>
            )}
          </Narrow>
        </Over>

        <div data-testid="audit-list" style={{ opacity: q.fetching && v ? 0.7 : 1, transition: 'opacity 150ms' }}>
          {q.loading ? <Card><CardBody><div className="i-skel" style={{ height: 220 }} /></CardBody></Card>
            : q.failed || !v ? <Card><ReadFailed error={q.error} what={kind === 'settings' ? 'the settings log' : 'the audit log'} onRetry={() => q.refetch()} testId="audit-failed" /></Card>
              : v.rows.length === 0 ? (
                <Card><Empty icon={FileText}
                  title={filtered ? 'No entry matches that' : 'Nothing has been recorded yet'}
                  body={filtered ? (kind === 'search' ? 'Every word must be in the entry. Try fewer words or more days.' : 'This log matches exactly: check the action name, or clear what is chosen.') : 'What admins do is recorded here as they do it.'}
                  action={filtered ? <Button size="sm" variant="ghost" onClick={clear}>Clear all</Button> : undefined} /></Card>
              ) : byDay(v.rows, (r) => r.at).map(({ day, rows }) => (
                <ThreadDay key={day + rows[0].id} day={day} count={rows.length}>
                  {rows.map((r) => {
                    const { Picture, tone } = lookOf(words(r.action));
                    return (
                      <Did key={r.id} who={r.who} mark={Picture} tone={tone}
                        at={<time dateTime={r.at || undefined} title={r.at ? new Date(r.at).toLocaleString('en-GB') : undefined}>{clock(r.at)}</time>}
                        did={words(r.action)}
                        to={(r.targetType || r.targetId || r.ip) ? <>
                          {r.targetType && words(r.targetType).toLowerCase()} {r.targetId && <span className="i-code">{r.targetId}</span>}
                          {r.ip && <> · from <span className="i-code">{r.ip}</span></>}
                        </> : null}
                      >
                        {r.details.length ? <Changes row={r} /> : null}
                      </Did>
                    );
                  })}
                </ThreadDay>
              ))}
        </div>

        {v && (page > 1 || older) && (
          <Pages page={page} pages={v.totalPages ?? (older ? page + 1 : page)} busy={q.fetching} onPage={setPage}
            says={`Page ${page}${v.totalPages === null ? '' : ` of ${v.totalPages}`}`} />
        )}
      </div>
    </div>
  );
}
