/**
 * The counter till on System config: whether businesses may take cash at the
 * till, and whether customers may pay at the till with an Azaman pay QR.
 *
 * GET/PUT /api/admin/settings (platform.settings), the same route and client
 * the cedi rate on this page uses. The server audits every save
 * (UPDATE_SETTINGS). What the page shows is what the server sent: a switch it
 * did not send is "not reported" and offers nothing, never "off". Every
 * change is confirmed in a dialog that says what it does, goes out once
 * however often it is pressed, and a refusal is shown in the server's words.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ToggleLeft } from 'lucide-react';
import api from '@/lib/api';
import { financialApi } from '@/lib/financialApi';
import { useAuth } from '@/lib/AuthContext';
import { holdsRight } from '@/lib/readers/system';
import { readSettingsSave, refusalOf } from '@/lib/readers/finance';
import { whyNot } from '@/lib/rights';
import { useGate, sendOnce } from '@/lib/inFlight';
import { TILL_SWITCHES, TILL_BACKEND_NEEDED, readTillSwitches, tillSwitchBody } from '@/lib/tillSwitches';
import {
  Button, Card, CardBody, Tag, Skel, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { Failed } from '@/components/kit';
import { SectionHead, failMessage, useRefusals, Refused } from '@/components/system/parts';

export const TILL_SWITCHES_KEY = ['config', 'till-switches'];

/** @typedef {{ key: string, on: boolean }} TillChange */

/** The words of the confirmation for one change. @param {TillChange} change */
export function tillConfirmCopy(change) {
  const sw = TILL_SWITCHES.find((s) => s.key === change.key);
  const name = sw?.label ?? change.key;
  // Lower-case the first word only, and never the name Azaman.
  const label = name.startsWith('Azaman') ? name : name[0].toLowerCase() + name.slice(1);
  return change.on
    ? { title: `Turn on ${label}?`, body: `${sw?.whenOn ?? ''} This takes effect at every till straight away.`, action: 'Turn it on', danger: true }
    : { title: `Turn off ${label}?`, body: `${sw?.whenOff ?? ''} This takes effect at every till straight away.`, action: 'Turn it off', danger: false };
}

/**
 * Why a save failed, in words for the admin: the server's own message, and
 * what it most likely means when the server does not know the switch yet.
 * @param {unknown} error
 */
export function tillFailureText(error) {
  const r = refusalOf(error);
  const base = r.status === 403 ? `The server refused: ${r.message}` : r.status && r.status < 500 ? `Not saved: ${r.message}` : `Not confirmed: ${r.message} Reload to see the setting in force.`;
  return r.status === 400 ? `${base} ${TILL_BACKEND_NEEDED}` : base;
}

/**
 * The confirmation dialog's body and buttons for one change. It owns the
 * save, so a press is sent once, and hands the outcome back to the section.
 * @param {{ change: TillChange, blocked: string | null, onClose: () => void, onFailed: (text: string, error: unknown) => void }} props
 */
export function ConfirmTillChange({ change, blocked, onClose, onFailed }) {
  const qc = useQueryClient();
  const gate = useGate();
  const copy = tillConfirmCopy(change);
  const save = useMutation({
    mutationFn: () => financialApi.settings.update(tillSwitchBody(change.key, change.on)),
    onSuccess: async (res) => {
      const ok = readSettingsSave(res);
      // Show what the server now holds, not what was asked for.
      qc.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
      await qc.invalidateQueries({ queryKey: TILL_SWITCHES_KEY });
      onClose();
      if (ok && ok.fields.includes(change.key)) toast.success(`Saved: ${change.on ? 'on' : 'off'}.`);
      else onFailed('The server answered without confirming this change. Reload to see the setting in force.', null);
    },
    onError: (e) => {
      onClose();
      const text = tillFailureText(e);
      onFailed(text, e);
      toast.error(text);
    },
  });
  return (
    <>
      <DialogHeader>
        <DialogTitle>{copy.title}</DialogTitle>
        <DialogDescription>{copy.body}</DialogDescription>
      </DialogHeader>
      {blocked && <Refused message={blocked} />}
      <DialogFooter>
        <Button variant="ghost" disabled={save.isPending} onClick={onClose}>Cancel</Button>
        <Button variant={copy.danger ? 'danger' : 'primary'} loading={save.isPending} disabled={!!blocked} onClick={() => { if (!blocked) sendOnce(gate, save); }}>
          {copy.action}
        </Button>
      </DialogFooter>
    </>
  );
}

/** The section. */
export default function TillSwitches() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: TILL_SWITCHES_KEY,
    queryFn: async () => {
      const r = readTillSwitches(await api.settings.get());
      if (!r) throw new Error('The server sent settings this page could not read.');
      return r;
    },
    retry: (count, e) => !(e && /** @type {any} */ (e).statusCode === 403) && count < 1,
  });
  const { refused, note } = useRefusals();
  // A setting that opens a way to pay (platform.settings): off until the
  // admin's rights are known to include it, and off once the server refused.
  const writeRefusal = refused.write || (holdsRight(user, 'platform.settings') === true ? null : whyNot(user, 'platform.settings'));
  const [pending, setPending] = useState(/** @type {TillChange | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const st = q.data;

  return (
    <section className="i-section" data-section="till-switches">
      <SectionHead title="Counter till" lede="How walk-in customers may pay at a shop's counter. Both stay off until an admin turns them on. Each change is saved on the server's settings trail and takes effect straight away." />
      <Card>
        <CardBody className="i-stack">
          {q.isLoading ? <Skel h={140} /> : q.isError ? (
            /** @type {any} */ (q.error)?.statusCode === 403
              ? <Refused message={failMessage(q.error, 'Permission required.')} />
              : <Failed inline title={`The till switches could not be loaded: ${failMessage(q.error, 'no reason given')}`} onRetry={() => q.refetch()} />
          ) : st && (
            <>
              <div className="i-rows">
                {TILL_SWITCHES.map((sw) => {
                  const on = st.switches[sw.key];
                  return (
                    <div key={sw.key} className="i-row" style={{ alignItems: 'flex-start' }} data-switch={sw.key}>
                      <div className="i-row__main" style={{ gap: 6 }}>
                        <span className="flex flex-wrap items-center gap-2">
                          <strong>{sw.label}</strong>
                          <Tag tone={on === true ? 'ok' : on === false ? 'neutral' : 'warn'}>{on === true ? 'On' : on === false ? 'Off' : 'Not reported'}</Tag>
                        </span>
                        <span className="i-small"><strong>On:</strong> {sw.whenOn}</span>
                        <span className="i-small"><strong>Off:</strong> {sw.whenOff}</span>
                        {on == null && <span className="i-small">This server did not say whether the switch is on, so it cannot be changed here. {TILL_BACKEND_NEEDED}</span>}
                      </div>
                      {on != null && !writeRefusal && (
                        <span className="i-row__end">
                          <Button icon={ToggleLeft} variant={on ? 'ghost' : 'primary'} onClick={() => { setProblem(null); setPending({ key: sw.key, on: !on }); }}>
                            {on ? 'Turn off' : 'Turn on'}
                          </Button>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              {writeRefusal && <Refused message={writeRefusal} />}
              {problem && <Failed inline title={problem} />}
            </>
          )}
        </CardBody>
      </Card>

      <Dialog open={!!pending} onOpenChange={(o) => { if (!o) setPending(null); }}>
        <DialogContent className="max-w-md">
          {pending && (
            <ConfirmTillChange change={pending} blocked={writeRefusal}
              onClose={() => setPending(null)}
              onFailed={(text, e) => { note('write', e); setProblem(text); }} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
