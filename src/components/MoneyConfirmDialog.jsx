// The last look before money moves: who gets what, in which currency, the
// exact amounts, and that it cannot be undone (the words come from
// lib/moneyConfirm). The confirm button is off while the decision is on its
// way, and the dialog cannot be closed under it.
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/forge';

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {{ ok: boolean, title: string, lines: string[], undo: string } | null} props.plan
 * @param {string} props.confirmLabel
 * @param {'primary' | 'danger'} [props.tone]
 * @param {boolean} [props.pending]
 * @param {string | null} [props.error]
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onClose
 * @param {import('react').ReactNode} [props.children]   anything more to read before deciding
 */
export function MoneyConfirmDialog({ open, plan, confirmLabel, tone = 'primary', pending = false, error = null, onConfirm, onClose, children }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{plan?.title || 'Confirm'}</DialogTitle>
          <DialogDescription>Read who gets what before you confirm.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-[13px]" style={{ color: 'var(--text)' }} data-testid="money-confirm">
          {(plan?.lines || []).map((line) => <p key={line} style={{ margin: 0 }}>{line}</p>)}
          {children}
          {plan?.undo && (
            <p className="flex items-center gap-2" style={{ margin: 0, color: 'var(--stop)', fontWeight: 600 }}>
              <ShieldAlert size={14} className="flex-none" /> {plan.undo}
            </p>
          )}
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-[10px] border border-[var(--stop-edge)] bg-[var(--stop-bg)] px-3 py-2 text-[12.5px] text-[var(--stop)]">
              <AlertTriangle size={14} className="mt-0.5 flex-none" /> <span>{error}</span>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={onClose}>Go back</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={pending} disabled={!plan?.ok} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
