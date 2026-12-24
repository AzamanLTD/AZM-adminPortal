/**
 * Money switches on System config: shared bills and "pay for me", cedi store
 * purchases, and the cedi escrow fee that goes with them.
 *
 * GET/PUT /api/admin/settings (platform.settings), the same route and client
 * the cedi rate above it uses. The server audits every save (UPDATE_SETTINGS).
 * What the page shows is what the server sent: a switch it did not send is
 * "not reported" and offers nothing, never "off". Every change is confirmed
 * in a dialog that says what it does, goes out once however often it is
 * pressed, and a refusal is shown in the server's own words.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ToggleLeft, Percent } from '@/components/icons';
import api from '@/lib/api';
import { financialApi } from '@/lib/financialApi';
import { useAuth } from '@/lib/AuthContext';
import { holdsRight } from '@/lib/readers/system';
import { readSettingsSave, refusalOf } from '@/lib/readers/finance';
import { whyNot } from '@/lib/rights';
import { usdcOn } from '@/lib/cryptoScope';
import { useGate, sendOnce } from '@/lib/inFlight';
import {
  MONEY_SWITCHES, readMoneySwitches, switchBody, parseGhsFee, ghsFeeText, ghsFeeInForce, sameFee, pctText, standardFeeName,
} from '@/lib/moneySwitches';
import {
  Button, Input, Field, Card, CardBody, Tag, Skel, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { Failed, StatCard } from '@/components/kit';
import { SectionHead, failMessage, useRefusals, Refused } from '@/components/system/parts';

export const MONEY_SWITCHES_KEY = ['config', 'money-switches'];

/**
 * @typedef {{ kind: 'switch', key: string, on: boolean } | { kind: 'fee', value: number | null }} MoneyChange
 */

/** @param {MoneyChange} change */
export function changeBody(change) {
  return change.kind === 'switch' ? switchBody(change.key, change.on) : { smartEscrowFeePctGhs: change.value };
}

/** @param {MoneyChange} change */
function changeField(change) {
  return change.kind === 'switch' ? change.key : 'smartEscrowFeePctGhs';
}

/**
 * The words of the confirmation for one change.
 * @param {MoneyChange} change
 * @param {number | null} usdcFee the USDC escrow fee in force, for the "same as" case
 */
export function confirmCopy(change, usdcFee) {
  if (change.kind === 'fee') {
    return {
      title: 'Change the cedi escrow fee?',
      body: change.value == null
        ? `Cedi store sales will be charged ${usdcOn() ? 'the same escrow fee as USDC sales' : 'the standard escrow fee'} (${pctText(usdcFee)} now, and whatever it is changed to in the Fee lab). Escrows already funded keep the fee they were charged.`
        : `Cedi store sales will be charged an escrow fee of ${pctText(change.value)}, whatever ${standardFeeName()} is. Escrows already funded keep the fee they were charged.`,
      action: 'Save the fee',
      danger: false,
    };
  }
  const sw = MONEY_SWITCHES.find((s) => s.key === change.key);
  const label = sw?.label ?? change.key;
  return change.on
    ? { title: `Turn on ${label.toLowerCase()}?`, body: `${sw?.whenOn ?? ''} This takes effect for customers straight away.`, action: 'Turn it on', danger: true }
    : { title: `Turn off ${label.toLowerCase()}?`, body: `${sw?.whenOff ?? ''} This takes effect for customers straight away.`, action: 'Turn it off', danger: false };
}

/**
 * Why a save failed, in words for the admin: the server's own message, and
 * what it most likely means when the server does not know the switch yet.
 * @param {MoneyChange} change @param {unknown} error
 */
export function failureText(change, error) {
  const r = refusalOf(error);
  const sw = change.kind === 'switch' ? MONEY_SWITCHES.find((s) => s.key === change.key) : null;
  const base = r.status === 403 ? `The server refused: ${r.message}` : r.status && r.status < 500 ? `Not saved: ${r.message}` : `Not confirmed: ${r.message} Reload to see the setting in force.`;
  return r.status === 400 && sw?.needs ? `${base} ${sw.needs}` : base;
}

/**
 * The confirmation dialog's body and buttons for one change. It owns the save,
 * so a press is sent once, and it hands the outcome back to the section.
 * @param {{ change: MoneyChange, usdcFee: number | null, blocked: string | null, onClose: () => void, onFailed: (text: string, error: unknown) => void }} props
 */
export function ConfirmMoneyChange({ change, usdcFee, blocked, onClose, onFailed }) {
  const qc = useQueryClient();
  const gate = useGate();
  const copy = confirmCopy(change, usdcFee);
  const save = useMutation({
    mutationFn: () => financialApi.settings.update(changeBody(change)),
    onSuccess: async (res) => {
      const ok = readSettingsSave(res);
      // Show what the server now holds, not what was asked for.
      qc.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
      await qc.invalidateQueries({ queryKey: MONEY_SWITCHES_KEY });
      onClose();
      if (ok && ok.fields.includes(changeField(change))) toast.success(change.kind === 'fee' ? 'The cedi escrow fee is saved.' : `Saved: ${change.on ? 'on' : 'off'}.`);
      else onFailed('The server answered without confirming this change. Reload to see the setting in force.', null);
    },
    onError: (e) => {
      onClose();
      const text = failureText(change, e);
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
export default function MoneySwitches() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: MONEY_SWITCHES_KEY,
    queryFn: async () => {
      const r = readMoneySwitches(await api.settings.get());
      if (!r) throw new Error('The server sent settings this page could not read.');
      return r;
    },
    retry: (count, e) => !(e && /** @type {any} */ (e).statusCode === 403) && count < 1,
  });
  const { refused, note } = useRefusals();
  // A money setting (platform.settings): off until the admin's rights are
  // known to include it (lib/rights), and off once the server has refused it.
  const writeRefusal = refused.write || (holdsRight(user, 'platform.settings') === true ? null : whyNot(user, 'platform.settings'));
  const [pending, setPending] = useState(/** @type {MoneyChange | null} */ (null));
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  // What the admin typed; null shows the fee the server holds.
  const [feeDraft, setFeeDraft] = useState(/** @type {string | null} */ (null));
  const st = q.data;
  // A fresh answer from the server replaces whatever was typed.
  useEffect(() => { setFeeDraft(null); }, [st]);
  const feeText = feeDraft ?? (st ? ghsFeeText(st.escrowFeePctGhs) : '');
  const fee = parseGhsFee(feeText);
  const feeChanged = !!st && fee.ok && !sameFee(fee.value, st.escrowFeePctGhs);

  const ask = (/** @type {MoneyChange} */ change) => { setProblem(null); setPending(change); };

  return (
    <section className="i-section">
      <SectionHead title="Money switches" lede="Ways customers can pay that stay closed until an admin opens them. Each change is saved on the server's settings trail, and takes effect straight away." />
      <Card>
        <CardBody className="i-stack">
          {q.isLoading ? <Skel h={160} /> : q.isError ? (
            /** @type {any} */ (q.error)?.statusCode === 403
              ? <Refused message={failMessage(q.error, 'Permission required.')} />
              : <Failed inline title={`The money switches could not be loaded: ${failMessage(q.error, 'no reason given')}`} onRetry={() => q.refetch()} />
          ) : st && (
            <>
              <div className="i-rows">
                {MONEY_SWITCHES.map((sw) => {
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
                        {on == null && <span className="i-small">This server did not say whether the switch is on, so it cannot be changed here. {sw.needs ?? ''}</span>}
                      </div>
                      {on != null && !writeRefusal && (
                        <span className="i-row__end">
                          <Button icon={ToggleLeft} variant={on ? 'ghost' : 'primary'} onClick={() => ask({ kind: 'switch', key: sw.key, on: !on })}>
                            {on ? 'Turn off' : 'Turn on'}
                          </Button>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="i-stat-row">
                <StatCard label="Cedi escrow fee in force" icon={Percent} value={ghsFeeInForce(st)}
                  hint="Charged on a cedi store sale when the escrow is funded" />
              </div>
              {st.ghsFeeReported ? (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Cedi escrow fee (%)" className="min-w-[220px] flex-1 sm:max-w-[320px]"
                    hint={`0 to 100. Leave empty to charge the same as ${standardFeeName()} (${pctText(st.escrowFeePct)}).`}
                    error={'error' in fee ? fee.error : undefined}>
                    {({ id, invalid }) => <Input id={id} invalid={invalid} inputMode="decimal" value={feeText} placeholder={usdcOn() ? 'Same as USDC' : 'Same as standard'} onChange={(e) => { setFeeDraft(e.target.value); setProblem(null); }} />}
                  </Field>
                  {!writeRefusal && (
                    <Button disabled={!feeChanged} onClick={() => { if (fee.ok) ask({ kind: 'fee', value: fee.value }); }}>Save the cedi escrow fee</Button>
                  )}
                </div>
              ) : (
                <span className="i-small">This server does not report a cedi escrow fee, so it cannot be changed here.</span>
              )}

              {writeRefusal && <Refused message={writeRefusal} />}
              {problem && <Failed inline title={problem} />}
            </>
          )}
        </CardBody>
      </Card>

      <Dialog open={!!pending} onOpenChange={(o) => { if (!o) setPending(null); }}>
        <DialogContent className="max-w-md">
          {pending && (
            <ConfirmMoneyChange change={pending} usdcFee={st?.escrowFeePct ?? null} blocked={writeRefusal}
              onClose={() => setPending(null)}
              onFailed={(text, e) => { note('write', e); setProblem(text); }} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
