// One decision, asked once: what will happen, a reason when one is needed,
// and the server's answer when it says no. The dialog stays open on a failure
// so the words are read where the decision was made.
//
// Asked once means sent once: while the decision is on its way (`pending`, or
// the promise `onConfirm` returned has not settled) a second press does
// nothing, whatever the button's state on screen.
import { useEffect, useState } from 'react';
import { useGate } from '@/lib/inFlight';
import { AlertTriangle } from 'lucide-react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Textarea } from '@/components/forge';

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {string} props.title
 * @param {import('react').ReactNode} [props.body]
 * @param {'required' | 'optional' | null} [props.reason]   ask for a reason
 * @param {string} [props.reasonLabel]
 * @param {number} [props.maxLength]
 * @param {string} props.confirmLabel
 * @param {'primary' | 'danger'} [props.tone]
 * @param {boolean} [props.pending]
 * @param {boolean} [props.disabled]
 * @param {string | null} [props.error]
 * @param {(reason: string) => void | Promise<unknown>} props.onConfirm   return the request's promise so the dialog waits for it
 * @param {import('react').ReactNode} [props.children]   fields above the reason
 */
export function DecisionDialog({
  open, onClose, title, body, reason = null, reasonLabel = 'Reason', maxLength = 500,
  confirmLabel, tone = 'primary', pending = false, disabled = false, error = null, onConfirm, children,
}) {
  const [text, setText] = useState('');
  const gate = useGate();
  useEffect(() => { if (open) setText(''); }, [open]);
  const trimmed = text.trim();
  const missing = reason === 'required' && trimmed.length === 0;
  const tooLong = trimmed.length > maxLength;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {body && <DialogDescription>{body}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-3">
          {children}
          {reason && (
            <label className="grid gap-1.5 text-[12.5px] text-[var(--text-2)]">
              <span>{reasonLabel}{reason === 'optional' ? ' (optional)' : ''}</span>
              <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={maxLength + 50} />
              <span className="text-[11px] text-[var(--text-3)]">{trimmed.length}/{maxLength}</span>
            </label>
          )}
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-[10px] border border-[var(--stop-edge)] bg-[var(--stop-bg)] px-3 py-2 text-[12.5px] text-[var(--stop)]">
              <AlertTriangle size={14} className="mt-0.5 flex-none" /> <span>{error}</span>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={pending}
            disabled={disabled || missing || tooLong} onClick={() => { if (!pending) gate.run(() => onConfirm(trimmed)); }}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
