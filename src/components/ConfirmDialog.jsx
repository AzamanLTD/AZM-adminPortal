import { AlertTriangle } from '@/components/icons';
import { Button } from '@/components/forge';

/**
 * Reusable confirmation dialog replacing window.confirm().
 * Simple yes/no modal — no text input needed.
 *
 * Props:
 *   open: boolean
 *   title: string
 *   message: string
 *   confirmLabel: string
 *   variant: 'default' | 'destructive'
 *   onConfirm: () => void
 *   onCancel: () => void
 *   isPending: boolean
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  variant = 'default',
  onConfirm,
  onCancel,
  isPending = false,
}) {
  if (!open) return null;

  // A destructive step is the one red button, solid inside this dialog; any
  // other is the ink pill.
  const confirmVariant = variant === 'destructive' ? 'danger' : 'primary';

  return (
    <div className="f-dialog-root fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 f-scrim" onClick={onCancel} />
      <div role="dialog" aria-modal="true" aria-label={title} className="relative bg-surface-raised border border-line rounded-az-lg w-full max-w-md mx-4 p-6 space-y-4 shadow-float">
        <div className="flex items-start gap-3">
          {variant === 'destructive' && (
            <div className="w-9 h-9 rounded-xl bg-bad-bg flex items-center justify-center flex-shrink-0">
              <AlertTriangle className="w-4 h-4 text-bad" />
            </div>
          )}
          <div className="space-y-1">
            <h2 className="text-[18px] leading-[1.3] font-semibold text-ink">{title}</h2>
            {message && <p className="text-sm text-ink-2">{message}</p>}
          </div>
        </div>

        <div className="flex gap-3">
          <Button
            className="flex-1"
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            variant={confirmVariant}
            className="flex-1"
            disabled={isPending}
            onClick={onConfirm}
          >
            {isPending ? 'Processing…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
