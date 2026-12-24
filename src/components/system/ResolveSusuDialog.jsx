// The decision on a frozen Susu, from Susu Groups or Susu Incidents.
// POST /api/admin/susu/:id/resolve { action: RESUME | REFUND_AND_CLOSE, notes (1..500), alertId? }.
// The server refuses (409) a group that is no longer frozen; that refusal is
// said as the server says it.
import { useState } from 'react';
import { Play, RotateCcw } from '@/components/icons';
import { toast } from 'sonner';
import { useResolveSusu } from '@/lib/useAdminData';
import { readSusuResolve, money } from '@/lib/readers/system';
import {
  Button, Field, Textarea, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/forge';
import { words } from '@/components/system/parts';
import { usdcOn } from '@/lib/cryptoScope';
import { useGate } from '@/lib/inFlight';

/**
 * @param {{ susu: { id: string, name: string, frozenReason: string|null } | null, alertId?: string, onClose: () => void }} props
 */
export function ResolveSusuDialog({ susu, alertId, onClose }) {
  const [action, setAction] = useState('REFUND_AND_CLOSE');
  const [notes, setNotes] = useState('');
  const resolve = useResolveSusu();
  const gate = useGate();
  const trimmed = notes.trim();

  // A decision that refunds members goes out once: a second press while the
  // first is on its way does nothing.
  function submit() {
    if (!susu || resolve.isPending) return;
    gate.run(() => resolve.mutateAsync({ id: susu.id, action, notes: trimmed, alertId }).then((res) => {
      const r = readSusuResolve(res);
      if (!r) toast.success('The server accepted the decision; refresh to see where the group stands.');
      else if (r.status === 'ACTIVE') toast.success(`${susu.name} is running again.`);
      else if (r.refundedMembers == null || (usdcOn() && r.refundedTotalUsdc == null)) toast.success(`${susu.name} is closed. The server did not say how much was refunded: read the group before telling members.`);
      else toast.success(`${susu.name} is closed: ${r.refundedMembers} contribution(s) refunded${usdcOn() ? `, ${money(r.refundedTotalUsdc, 'USDC')} in all` : ''}.`);
      setNotes('');
      onClose();
    }, (e) => toast.error(e.message || 'The decision was not recorded.')));
  }

  /** @param {string} value @param {any} Icon @param {string} title @param {string} body */
  const choice = (value, Icon, title, body) => (
    <button type="button" onClick={() => setAction(value)} aria-pressed={action === value}
      className="text-left"
      style={{
        display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', alignItems: 'flex-start',
        padding: '12px 14px', borderRadius: 'var(--r2)', cursor: 'pointer',
        border: `1px solid ${action === value ? 'var(--accent-ink)' : 'var(--line-firm)'}`,
        background: action === value ? 'var(--accent-soft)' : 'var(--surface)',
        transition: 'border-color var(--t-hover) var(--ease), background-color var(--t-hover) var(--ease)',
      }}>
      <Icon size={16} strokeWidth={1.75} style={{ color: 'var(--text-2)', marginBottom: 6 }} aria-hidden />
      <p style={{ margin: 0, font: '500 14px/1.35 var(--font)', color: 'var(--text)' }}>{title}</p>
      <p className="i-small" style={{ margin: '2px 0 0' }}>{body}</p>
    </button>
  );

  return (
    <Dialog open={!!susu} onOpenChange={(o) => { if (!o && !resolve.isPending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Decide on {susu?.name}</DialogTitle>
          <DialogDescription>
            Frozen for {susu?.frozenReason ? words(susu.frozenReason).toLowerCase() : 'a dispute'}. Resuming lifts the freeze and lets cycles continue.
            Refunding returns every paid contribution of the open cycles to the members who paid it and cancels the group.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {choice('REFUND_AND_CLOSE', RotateCcw, 'Refund and close', 'Money moves back to members; the group is cancelled. This cannot be undone.')}
            {choice('RESUME', Play, 'Resume', 'Lift the freeze; the next scheduled cycle runs.')}
          </div>
          <Field label="Why (kept with the incident)" hint={`${trimmed.length}/500`} required>
            {({ id }) => (
              <Textarea id={id} rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)}
                placeholder="What you checked and why this is the right call" />
            )}
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={resolve.isPending} onClick={onClose}>Cancel</Button>
          <Button variant={action === 'REFUND_AND_CLOSE' ? 'danger' : 'primary'} loading={resolve.isPending}
            disabled={!trimmed || trimmed.length > 500} onClick={submit}>
            {action === 'RESUME' ? 'Resume the group' : 'Refund and close'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
