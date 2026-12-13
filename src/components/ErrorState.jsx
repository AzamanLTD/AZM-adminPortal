import { AlertCircle, RotateCcw } from '@/components/icons';
import { Button } from '@/components/forge';

/**
 * Reusable error state for when a query or mutation fails: the message, said
 * as a failure, and a way to try again when there is one.
 */
export default function ErrorState({ message = 'Something went wrong.', onRetry, compact = false }) {
  if (compact) {
    return (
      <div className="i-failed i-failed--inline">
        <AlertCircle size={16} strokeWidth={1.75} style={{ flex: 'none', color: 'var(--stop)' }} aria-hidden />
        <span style={{ flex: 1, minWidth: 0 }}>{message}</span>
        {onRetry && (
          <Button variant="ghost" size="sm" icon={RotateCcw} onClick={onRetry}>Try again</Button>
        )}
      </div>
    );
  }

  return (
    <div className="i-failed">
      <span className="i-failed__icon"><AlertCircle size={22} strokeWidth={1.75} aria-hidden /></span>
      <div className="i-failed__body">{message}</div>
      {onRetry && (
        <Button size="sm" icon={RotateCcw} onClick={onRetry} style={{ marginTop: 6 }}>Try again</Button>
      )}
    </div>
  );
}
