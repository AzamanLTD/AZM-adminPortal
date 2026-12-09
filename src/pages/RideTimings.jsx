/**
 * Ride payouts: when an arrived coach trip pays the operator.
 *
 * GET/PUT /api/admin/settings (platform.settings, reserved to super admins and
 * legacy full admins): rideArrivalMinMinutes (0-240) and
 * rideSettleDelayMinutes (0-1440), whole minutes (AzamanLTD/AZM-backend#475).
 * A timing an older server does not report is shown as not reported, never as
 * a default, and is never sent. Only what changed is sent; the server audits
 * the change as UPDATE_SETTINGS.
 *
 * The same page holds the station counter SMS switch, rideCounterSmsEnabled
 * (AzamanLTD/AZM-backend#479): off by default; when on, a counter sale may
 * queue its ticket as an SMS through the operator's own connected sender.
 * It saves on its own, apart from the timings form.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Flag, MessageSquare, RotateCcw, Save, Timer } from 'lucide-react';
import { Button, Card, CardBody, Field, Input, Tag } from '@/components/forge';
import { Failed, PageHead, StatCard } from '@/components/kit';
import api from '@/lib/api';
import { readSettingsSave, refusalOf } from '@/lib/readers/finance';
import { RIDE_TIMINGS, checkRideTimings, readCounterSms, readRideTimings, rideTimingsForm } from '@/lib/rideTimings';

const SETTINGS_KEY = ['admin', 'settings', 'ride-timings'];
const NOT_REPORTED = 'Not reported by this server: it needs AzamanLTD/AZM-backend#475 before this can be read or saved.';

/** A timing the server does not report says so; it is never a default. @param {number | null} v */
const mins = (v) => (v == null ? 'Not reported' : `${v} min`);

export default function RideTimings() {
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async () => {
      const body = await api.settings.get();
      const read = readRideTimings(body);
      if (!read) throw new Error('The settings answer was not in the shape this page reads.');
      return { ...read, rideCounterSmsEnabled: readCounterSms(body) };
    },
  });

  const s = settings.data;
  const [form, setForm] = useState(/** @type {Record<string, string> | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  useEffect(() => { if (s && !form) setForm(rideTimingsForm(s)); }, [s, form]);

  const checked = useMemo(() => (form && s ? checkRideTimings(/** @type {any} */ (form), s) : null), [form, s]);
  const dirty = Boolean(checked && checked.ok && Object.keys(checked.body).length > 0)
    || Boolean(checked && !checked.ok);
  const reported = s ? RIDE_TIMINGS.filter((t) => s[t.key] != null) : [];

  const save = useMutation({
    mutationFn: async () => {
      if (!checked || !checked.ok) throw new Error('Fix the values first.');
      return api.settings.update(checked.body);
    },
    onSuccess: async (res) => {
      if (readSettingsSave(res)) { toast.success('Ride payout timings saved. Arrivals from now on use them.'); setProblem(null); }
      else setProblem('The server answered without confirming the save. Reload to see the timings in force.');
      qc.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
      await qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      setForm(null);
    },
    onError: (e) => {
      const r = refusalOf(e);
      setProblem(r.status === 403 ? `The server refused: ${r.message}` : r.status && r.status < 500 ? r.message : `Not confirmed: ${r.message} Reload to see the timings in force.`);
    },
  });

  const [smsProblem, setSmsProblem] = useState(/** @type {string | null} */ (null));
  const sms = useMutation({
    mutationFn: async (/** @type {boolean} */ on) => api.settings.update({ rideCounterSmsEnabled: on }),
    onSuccess: async (res, on) => {
      if (readSettingsSave(res)) { toast.success(on ? 'Counter tickets by SMS switched on.' : 'Counter tickets by SMS switched off.'); setSmsProblem(null); }
      else setSmsProblem('The server answered without confirming the change. Reload to see the switch as it stands.');
      qc.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
      await qc.invalidateQueries({ queryKey: SETTINGS_KEY });
    },
    onError: (e) => {
      const r = refusalOf(e);
      setSmsProblem(r.status === 403 ? `The server refused: ${r.message}` : r.status && r.status < 500 ? r.message : `Not confirmed: ${r.message} Reload to see the switch as it stands.`);
    },
  });
  const smsOn = s ? s.rideCounterSmsEnabled : null;

  const loading = settings.isLoading;
  const failed = settings.isError;
  const err = refusalOf(settings.error);
  const [arrival, wait] = RIDE_TIMINGS;

  return (
    <div>
      <PageHead
        title="Ride payouts"
        lede="When an arrived coach trip pays the operator: how soon after leaving a coach may be marked arrived, how long a conductor's arrival waits before the trip settles, and whether station counter tickets may go by SMS."
        actions={form && s && reported.length > 0 ? (
          <>
            <Button icon={RotateCcw} disabled={!dirty || save.isPending} onClick={() => { setForm(null); setProblem(null); }}>Reset</Button>
            <Button variant="primary" icon={Save} loading={save.isPending} disabled={!dirty || !checked?.ok} onClick={() => save.mutate()}>Save timings</Button>
          </>
        ) : null}
      />

      <section className="i-section">
        <div className="i-stat-row">
          <StatCard label={arrival.label} value={s ? mins(s[arrival.key]) : null} hint={s && s[arrival.key] == null ? 'Not reported by this server' : 'After the coach left'} icon={Timer} loading={loading} failed={failed} />
          <StatCard label={wait.label} value={s ? mins(s[wait.key]) : null} hint={s && s[wait.key] == null ? 'Not reported by this server' : 'Unless a manager settles sooner'} icon={Flag} loading={loading} failed={failed} />
        </div>
      </section>

      {failed ? (
        <section className="i-section">
          <Failed
            title={err.status === 403 ? 'The server refused: platform settings need the platform.settings permission, held by super admins.' : 'The ride payout timings could not be loaded just now.'}
            body={err.message}
            onRetry={() => settings.refetch()}
          />
        </section>
      ) : (
        <>
          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Timings</h2>
                <p className="i-section__lede">Taken when each arrival is tapped: a change does not move a trip already arrived.</p>
              </div>
            </div>
            <Card>
              <CardBody className="grid gap-4">
                {loading || !form || !s ? <div className="i-skel" style={{ height: 120 }} /> : (
                  <>
                    <div className="i-grid-2">
                      {RIDE_TIMINGS.map((t) => (s[t.key] == null ? (
                        <div key={t.key} className="f-field" data-testid={`not-reported-${t.key}`}>
                          <span className="i-label">{t.label}</span>
                          <Tag tone="neutral" dot={false}>Not reported</Tag>
                          <span className="f-field__hint">{NOT_REPORTED}</span>
                        </div>
                      ) : (
                        <Field key={t.key} label={`${t.label} (minutes)`} hint={`0 to ${t.max}. ${t.hint}`}>
                          {({ id }) => (
                            <Input
                              id={id}
                              inputMode="numeric"
                              value={form[t.key]}
                              onChange={(e) => { setForm({ ...form, [t.key]: e.target.value }); setProblem(null); }}
                            />
                          )}
                        </Field>
                      )))}
                    </div>
                    {checked && 'error' in checked && (
                      <div className="i-banner i-banner--hold" role="status">
                        <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                        <div className="i-banner__body">{checked.error}</div>
                      </div>
                    )}
                    {problem && <Failed inline title={problem} />}
                    {dirty && checked?.ok && (
                      <div className="i-banner i-banner--hold" role="status">
                        <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                        <div className="i-banner__body">Not saved yet: the timings in force are still the ones above.</div>
                      </div>
                    )}
                  </>
                )}
              </CardBody>
            </Card>
          </section>

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Station counter tickets by SMS</h2>
                <p className="i-section__lede">When a station agent sells a seat for cash, the ticket can go to the buyer's phone. Each SMS goes out through the operator's own connected SMS sender, never Azaman's.</p>
              </div>
            </div>
            <Card>
              <CardBody className="grid gap-3 justify-items-start">
                {loading || !s ? <div className="i-skel" style={{ height: 60, width: '100%' }} /> : smsOn == null ? (
                  <div className="f-field" data-testid="not-reported-rideCounterSmsEnabled">
                    <Tag tone="neutral" dot={false}>Not reported</Tag>
                    <span className="f-field__hint">Not reported by this server: it needs AzamanLTD/AZM-backend#479 before this can be read or changed.</span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3 flex-wrap">
                      <MessageSquare size={18} strokeWidth={1.75} aria-hidden />
                      {smsOn ? <Tag tone="ok">On</Tag> : <Tag tone="neutral">Off</Tag>}
                      <span className="i-muted">{smsOn ? 'Agents can send a counter ticket by SMS. Without a connected SMS sender the ticket is printed instead.' : 'No counter ticket is sent by SMS. Agents print the ticket or show its code.'}</span>
                    </div>
                    <Button
                      variant={smsOn ? 'secondary' : 'primary'}
                      loading={sms.isPending}
                      onClick={() => sms.mutate(!smsOn)}
                    >
                      {smsOn ? 'Switch off' : 'Switch on'}
                    </Button>
                  </>
                )}
                {smsProblem && <Failed inline title={smsProblem} />}
              </CardBody>
            </Card>
          </section>

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">How a coach trip pays out</h2>
                <p className="i-section__lede">With the values as they stand on this page.</p>
              </div>
            </div>
            {form && s && (
              <div className="i-grid-3">
                {[
                  { n: 1, title: 'The coach leaves', body: `Arrived can be tapped ${form[arrival.key] || '?'} minutes after departure at the earliest.` },
                  { n: 2, title: 'A manager taps Arrived', body: 'The boarded fares settle at once: the operator is paid for every passenger who boarded.' },
                  { n: 3, title: 'A conductor taps Arrived', body: `Nobody is paid yet. The trip settles ${form[wait.key] || '?'} minutes later, unless a manager settles it sooner.` },
                ].map((step) => (
                  <Card key={step.n}>
                    <CardBody className="grid gap-2 justify-items-start">
                      <Tag tone="neutral" dot={false}>{`Step ${step.n}`}</Tag>
                      <h3 className="i-h3" style={{ marginTop: 4 }}>{step.title}</h3>
                      <p className="i-muted" style={{ margin: 0 }}>{step.body}</p>
                    </CardBody>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
