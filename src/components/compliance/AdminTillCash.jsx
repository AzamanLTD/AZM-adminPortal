// The admin's "Cash at the till" switch for one business.
//
//   PATCH /api/admin/businesses/:bizId/till { cashAllowed }   business.manage, audited by the server
//   → { success, business: { id, adminTill: { cashAllowed } } }
//
// What is shown is what the server sent (businessMeta.adminTill on the
// business profile; absent means allowed). The switch only lets or stops this
// business taking cash: cash at a till also needs the platform switch on
// System config, and the business's own till setting.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Banknote } from 'lucide-react';
import { businesses as bizApi } from '@/lib/api';
import { readTillSave, TILL_BACKEND_NEEDED } from '@/lib/tillSwitches';
import { Button, Card, Tag } from '@/components/forge';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';

/**
 * The words of the confirmation.
 * @param {string} name @param {boolean} allow
 */
export function tillCashCopy(name, allow) {
  return allow
    ? {
      title: `Let ${name} take cash at the till?`,
      body: 'The business may record cash sales at its counter till again, while cash at the till is on for the platform and the business has not turned it off itself.',
      confirm: 'Allow cash',
    }
    : {
      title: `Stop ${name} taking cash at the till?`,
      body: 'The business can no longer record a cash sale at its till, whatever its own setting says. Customers can still pay at the counter with an Azaman pay QR when that is on. Cash sales already recorded stay as they are.',
      confirm: 'Stop cash',
    };
}

/**
 * Why the save failed, in the server's words.
 * @param {any} e
 */
export function tillCashFailure(e) {
  const status = typeof e?.statusCode === 'number' ? e.statusCode : null;
  const msg = e?.message || 'The request failed.';
  if (status === 404) return `Not saved: ${msg} ${TILL_BACKEND_NEEDED}`;
  if (status === 403) return `The server refused: ${msg}`;
  return status && status < 500 ? `Not saved: ${msg}` : `Not confirmed: ${msg} Refresh to see the setting in force.`;
}

/**
 * @param {{
 *   bizId: string,
 *   name: string,
 *   cashAllowed: boolean | null,
 *   may: boolean,
 *   why: string | null,
 *   onRefused?: (e: unknown) => void,
 * }} props
 */
export function AdminTillCash({ bizId, name, cashAllowed, may, why, onRefused }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const allowNext = cashAllowed === false;

  const save = useMutation({
    mutationFn: () => bizApi.setTill(bizId, allowNext),
    onSuccess: async (res) => {
      const ok = readTillSave(res);
      await qc.invalidateQueries({ queryKey: ['compliance', 'business', 'profile'] });
      if (ok && ok.cashAllowed === allowNext) {
        setAsking(false);
        toast.success(ok.cashAllowed ? 'Cash at the till is allowed for this business.' : 'Cash at the till is stopped for this business.');
      } else {
        setError('The server answered without confirming this change. Refresh to see the setting in force.');
      }
    },
    onError: (e) => { onRefused?.(e); setError(tillCashFailure(e)); },
  });

  const copy = tillCashCopy(name, allowNext);
  return (
    <section className="i-section" data-section="admin-till">
      <div className="i-section__head"><div>
        <h2 className="i-h2">Counter till</h2>
        <p className="i-section__lede">Whether this business may take cash at its counter till. Cash also needs the platform switch on System config, and the business's own setting.</p>
      </div></div>
      <Card className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div className="grid min-w-0 gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <strong>Cash at the till</strong>
            {cashAllowed === true && <Tag tone="ok">Allowed</Tag>}
            {cashAllowed === false && <Tag tone="bad">Stopped by an admin</Tag>}
            {cashAllowed == null && <Tag tone="warn">Not reported</Tag>}
          </span>
          <span className="i-small">
            {cashAllowed === false
              ? 'An admin stopped cash for this business. Its till offers only the Azaman pay QR, when that is on.'
              : cashAllowed === true
                ? 'The business may take cash at its till when cash is on for the platform and it has not turned cash off itself.'
                : 'The server did not send this business\'s till settings, so this cannot be changed here.'}
          </span>
          {!may && cashAllowed != null && <span className="i-small">Changing it: {why}</span>}
        </div>
        {may && cashAllowed != null && (
          <Button icon={Banknote} variant={allowNext ? 'primary' : 'danger'} onClick={() => { setError(null); setAsking(true); }}>
            {allowNext ? 'Allow cash' : 'Stop cash'}
          </Button>
        )}
      </Card>
      {cashAllowed != null && <DecisionDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={copy.title}
        body={copy.body}
        confirmLabel={copy.confirm}
        tone={allowNext ? 'primary' : 'danger'}
        pending={save.isPending}
        error={error}
        onConfirm={() => save.mutateAsync().catch(() => undefined)}
      />}
    </section>
  );
}
