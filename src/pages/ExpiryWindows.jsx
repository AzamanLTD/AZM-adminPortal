/**
 * Holds and limits: how long unpaid orders, stays and coach seats are
 * kept, and how many stories a shop may sell from in a day, for the whole
 * platform or for one business (lib/expiryWindows.js).
 *
 * One limit is changed at a time: it is read back in words, confirmed, sent,
 * and shown as changed only when the server's answer says so.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, RotateCcw, Save, Search } from '@/components/icons';
import { Button, Card, CardBody, Field, Input, Tag } from '@/components/forge';
import { Failed, PageHead } from '@/components/kit';
import { MoneyConfirmDialog } from '@/components/MoneyConfirmDialog';
import { useAuth } from '@/lib/AuthContext';
import api from '@/lib/api';
import { mayOffer, whyNot } from '@/lib/rights';
import { readBusinessesPage } from '@/lib/readers/compliance';
import {
  EXPIRY_RIGHT, boundsWords, checkWindow, failureOf, formOf, groupWindows, hasHours, readSavedWindow, readWindows, savePlan, valueWords, wordsOf,
} from '@/lib/expiryWindows';

/** @param {string | null} businessProfileId */
export const windowsKey = (businessProfileId) => ['admin', 'expiry-windows', businessProfileId || 'platform'];

/**
 * One limit: its number in words, the boxes to change it, and its range.
 * @param {{ row: import('@/lib/expiryWindows').ExpiryWindow, forBusiness: boolean, may: boolean, why: string | null, onReview: (value: number) => void }} props
 */
function WindowRow({ row, forBusiness, may, why, onReview }) {
  const words = wordsOf(row.key);
  const [form, setForm] = useState(() => formOf(row));
  const locked = forBusiness && row.platformOnly;
  const unknown = row.minutes === null;
  const checked = checkWindow(row, form);
  const start = formOf(row);
  const touched = form.hours !== start.hours || form.rest !== start.rest;
  const bounds = boundsWords(row);
  const box = (/** @type {'hours' | 'rest'} */ part, /** @type {string} */ label) => (
    <Field label={label}>
      {(/** @type {{ id: string }} */ { id }) => (
        <Input
          id={id} inputMode="numeric" autoComplete="off" style={{ width: 96 }} disabled={!may} aria-label={`${words.label}: ${label.toLowerCase()}`}
          value={form[part]} placeholder={unknown ? '—' : undefined} invalid={touched && !checked.ok}
          onChange={(/** @type {any} */ e) => setForm({ ...form, [part]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <div className="i-row" data-testid={`window-${row.key}`} style={{ flexWrap: 'wrap', alignItems: 'flex-start', rowGap: 12 }}>
      <div className="i-row__main" style={{ flex: '1 1 300px' }}>
        <span className="i-row__title">{words.label}</span>
        <span className="i-num" style={{ font: '600 18px/1.4 var(--font)', color: 'var(--text)' }}>{valueWords(row, row.minutes)}</span>
        {words.hint && <span className="i-row__meta">{words.hint}</span>}
        <span className="i-row__meta">
          {bounds ? `From ${bounds}.` : 'The server did not say what range it takes.'}{row.default === null ? '' : ` Default: ${valueWords(row, row.default)}.`}
        </span>
        {(words.unused || (row.platformOnly && !forBusiness)) && (
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {words.unused && <Tag tone="neutral" dot={false}>Not in use yet</Tag>}
            {row.platformOnly && !forBusiness && <Tag tone="neutral" dot={false}>One number for everyone</Tag>}
          </span>
        )}
      </div>
      {locked ? (
        <span className="i-row__meta" style={{ flex: '0 1 260px' }}>One number for the whole platform. It cannot be set for one business.</span>
      ) : (
        <div style={{ flex: '0 1 auto', display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }}>
            {hasHours(row) && box('hours', 'Hours')}
            {box('rest', row.unit === 'count' ? 'Number' : 'Minutes')}
            <Button icon={Save} disabled={!may || !touched || !checked.ok || !checked.changed} title={why || undefined}
              aria-label={`Review: ${words.label}`} onClick={() => { if (checked.ok) onReview(checked.value); }}>Review</Button>
            {touched && <Button variant="ghost" icon={RotateCcw} aria-label={`Undo: ${words.label}`} onClick={() => setForm(formOf(row))}>Undo</Button>}
          </div>
          {touched && (checked.ok
            ? <span className="i-row__meta" role="status">{checked.changed ? `${valueWords(row, checked.value)}. Not saved yet.` : 'The same as now.'}</span>
            : <span className="f-field__err" role="alert">{'error' in checked ? checked.error : ''}</span>)}
        </div>
      )}
    </div>
  );
}

/** Finding the business whose own limits are to be read. @param {{ onPick: (b: { id: string, name: string }) => void }} props */
function BusinessFinder({ onPick }) {
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const found = useQuery({
    queryKey: ['admin', 'expiry-windows', 'find-business', asked],
    queryFn: async () => {
      const read = readBusinessesPage(await api.businesses.list(1, asked));
      if (!read) throw new Error('The businesses answer was not in the shape this page reads.');
      return read.rows;
    },
    enabled: asked !== '',
  });
  return (
    <div className="grid gap-3">
      <form style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }} onSubmit={(e) => { e.preventDefault(); setAsked(typed.trim()); }}>
        <Field label="Set a limit for one business">
          {(/** @type {{ id: string }} */ { id }) => <Input id={id} value={typed} placeholder="Name or BIZ id" onChange={(/** @type {any} */ e) => setTyped(e.target.value)} />}
        </Field>
        <Button type="submit" icon={Search} disabled={!typed.trim()} loading={found.isFetching}>Find</Button>
      </form>
      {found.isError && <Failed inline title="The businesses could not be searched just now." onRetry={() => found.refetch()} />}
      {found.data && !found.isError && (found.data.length === 0
        ? <p className="i-muted" style={{ margin: 0 }}>No business matches “{asked}”.</p>
        : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {found.data.slice(0, 12).map((/** @type {any} */ b) => (
              <Button key={b.id} size="sm" onClick={() => onPick({ id: b.id, name: b.businessName })}>{b.businessName} · {b.bizId}</Button>
            ))}
          </div>
        ))}
    </div>
  );
}

export default function ExpiryWindows() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const may = mayOffer(user, EXPIRY_RIGHT);
  const why = whyNot(user, EXPIRY_RIGHT);
  const [business, setBusiness] = useState(/** @type {{ id: string, name: string } | null} */ (null));
  const [review, setReview] = useState(/** @type {{ row: import('@/lib/expiryWindows').ExpiryWindow, value: number } | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const scope = business?.id || null;

  const windows = useQuery({
    queryKey: windowsKey(scope),
    queryFn: async () => {
      const read = readWindows(await api.expiryWindows.list(scope));
      if (!read) throw new Error('The limits answer was not in the shape this page reads.');
      return read;
    },
    retry: (count, e) => count < 1 && failureOf(e).kind === 'unconfirmed',
  });
  const failure = windows.isError ? failureOf(windows.error) : null;

  const save = useMutation({
    mutationFn: async (/** @type {{ key: string, value: number }} */ { key, value }) => {
      const answer = await api.expiryWindows.update(key, { minutes: value, ...(scope ? { businessProfileId: scope } : {}) });
      if (!readSavedWindow(answer, { key, value, businessProfileId: scope })) throw new Error('The answer did not say the limit was saved.');
    },
    onSuccess: async () => {
      toast.success('The limit is changed.');
      setReview(null);
      setProblem(null);
      qc.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'expiry-windows'] });
    },
    onError: (e) => {
      const f = failureOf(e);
      setProblem([f.title, f.body].filter(Boolean).join(' '));
      if (f.kind === 'unconfirmed') qc.invalidateQueries({ queryKey: windowsKey(scope) });
    },
  });

  const rows = windows.isError ? null : windows.data;
  return (
    <div>
      <PageHead
        title="Holds and limits"
        lede="How long unpaid orders, stays and coach seats are kept before they are released, how many unpaid seats one passenger may keep, and how many stories a shop may sell from in a day."
      />

      {why && failure?.kind !== 'unavailable' && (
        <section className="i-section">
          <div className="i-banner i-banner--hold" role="status">
            <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
            <div className="i-banner__body">{why}</div>
          </div>
        </section>
      )}

      {failure ? (
        <section className="i-section">
          <Failed
            testId={failure.kind === 'unavailable' ? 'expiry-unavailable' : 'expiry-failed'}
            title={failure.kind === 'unconfirmed' ? 'The limits could not be loaded just now.' : failure.title}
            body={failure.kind === 'unconfirmed' ? refusedText(windows.error) : failure.body}
            onRetry={failure.kind === 'refused' ? undefined : () => windows.refetch()}
          />
          {business && <Button style={{ marginTop: 12 }} onClick={() => setBusiness(null)}>Back to the whole platform</Button>}
        </section>
      ) : (
        <>
          <section className="i-section">
            <Card>
              <CardBody className="grid gap-4">
                <div className="i-row" style={{ borderTop: 0, padding: 0, flexWrap: 'wrap' }}>
                  <div className="i-row__main">
                    <span className="i-row__title" data-testid="expiry-scope">{business ? business.name : 'The whole platform'}</span>
                    <span className="i-row__meta">
                      {business ? 'The numbers in force for this business: its own where one was set, otherwise the platform’s. The server does not say which.'
                        : 'These numbers apply to every business that was not given its own.'}
                    </span>
                  </div>
                  {business && <Button onClick={() => setBusiness(null)}>Back to the whole platform</Button>}
                </div>
                {!business && rows && <BusinessFinder onPick={setBusiness} />}
              </CardBody>
            </Card>
          </section>
          {!rows ? <section className="i-section"><div className="i-skel" style={{ height: 240 }} /></section> : groupWindows(rows).map((g) => (
            <section key={g.id} className="i-section" aria-label={g.title}>
              <div className="i-section__head">
                <div>
                  <h2 className="i-h2">{g.title}</h2>
                  <p className="i-section__lede">{g.lede}</p>
                </div>
              </div>
              <Card>
                <CardBody>
                  <div className="i-rows">
                    {g.rows.map((row) => (
                      <WindowRow key={`${scope}-${row.key}-${row.minutes}`} row={row} forBusiness={Boolean(business)} may={may} why={why}
                        onReview={(value) => { setProblem(null); setReview({ row, value }); }} />
                    ))}
                  </div>
                </CardBody>
              </Card>
            </section>
          ))}
          <p className="i-muted">Orders and coach seats already made keep the time they were given. A room already asked for is measured by the new number at once, and so are today’s stories.</p>
        </>
      )}

      <MoneyConfirmDialog
        open={Boolean(review)}
        plan={review ? savePlan(review.row, review.value, business?.name || null) : null}
        description="Read what changes, and for whom, before you confirm."
        confirmLabel="Change the limit"
        pending={save.isPending}
        error={problem}
        onConfirm={() => { if (review) { setProblem(null); save.mutate({ key: review.row.key, value: review.value }); } }}
        onClose={() => { setReview(null); setProblem(null); }}
      />
    </div>
  );
}

/** @param {any} e */
const refusedText = (e) => (typeof e?.message === 'string' ? e.message : null);
