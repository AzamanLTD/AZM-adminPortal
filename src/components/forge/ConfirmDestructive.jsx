import { Modal } from './Modal';
import { Button } from './Button';
import { AlertTriangle } from '@/components/icons';
import { useGate } from '@/lib/inFlight';

// A destructive step, confirmed once and sent once: while `loading`, or while
// the promise `onConfirm` returned has not settled, a second press does nothing.

export function ConfirmDestructive({
  open, onClose, onConfirm, loading,
  title = 'Are you sure?', body,
  confirmLabel = 'Delete', cancelLabel = 'Cancel',
}) {
  const gate = useGate();
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
           footer={
             <>
               <Button onClick={onClose} disabled={loading}>{cancelLabel}</Button>
               <Button variant="danger" onClick={() => { if (!loading) gate.run(() => onConfirm()); }} loading={loading}
                       icon={AlertTriangle}>{confirmLabel}</Button>
             </>
           }>
      <p className="text-sm text-ink-2">{body ?? 'This action cannot be undone.'}</p>
    </Modal>
  );
}
