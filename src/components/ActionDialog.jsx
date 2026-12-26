import { useState, useEffect } from 'react';
import { Button } from '@/components/forge';
import { Input } from '@/components/forge';
import { Textarea } from '@/components/forge';
import { AlertTriangle } from '@/components/icons';

/**
 * Reusable modal dialog for admin actions that previously used window.prompt().
 * Supports text input, select, or free-form textarea.
 *
 * Props:
 *   open: boolean
 *   title: string
 *   label: string (input label)
 *   placeholder: string
 *   confirmLabel: string
 *   variant: 'default' | 'destructive'
 *   onConfirm: (value: string) => void
 *   onCancel: () => void
 *   isPending: boolean
 *   inputType: 'text' | 'textarea' | 'select'
 *   options: [{ value, label }] (only for inputType='select')
 */
/** @param {{
 * open: boolean,
 * title?: string,
 * label?: string,
 * placeholder?: string,
 * confirmLabel?: string,
 * variant?: 'default' | 'destructive',
 * onConfirm: (value: string) => void,
 * onCancel: () => void,
 * isPending?: boolean,
 * inputType?: 'text' | 'textarea' | 'select',
 * options?: Array<{ value: string, label: string }>,
 * defaultValue?: string
 * }} props */
export default function ActionDialog({
  open,
  title,
  label,
  placeholder,
  confirmLabel = 'Confirm',
  variant = 'default',
  onConfirm,
  onCancel,
  isPending = false,
  inputType = 'text',
  options = [],
  defaultValue = '',
}) {
  const [value, setValue] = useState(defaultValue);

  // Sync defaultValue when dialog opens
  useEffect(() => {
    if (open) setValue(defaultValue);
  }, [open, defaultValue]);

  if (!open) return null;

  const handleConfirm = () => {
    if (value.trim()) {
      onConfirm(value.trim());
      setValue('');
    }
  };

  const handleCancel = () => {
    setValue('');
    onCancel();
  };

  // A destructive step is the one red button, solid inside this dialog; any
  // other is the ink pill.
  const confirmVariant = variant === 'destructive' ? 'danger' : 'primary';

  return (
    <div className="f-dialog-root fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 f-scrim" onClick={handleCancel} />
      <div role="dialog" aria-modal="true" aria-label={title} className="relative bg-surface-raised border border-line rounded-az-lg w-full max-w-md mx-4 p-6 space-y-4 shadow-float">
        <div className="flex items-start gap-3">
          {variant === 'destructive' && (
            <div className="w-9 h-9 rounded-xl bg-bad-bg flex items-center justify-center flex-shrink-0">
              <AlertTriangle className="w-4 h-4 text-bad" />
            </div>
          )}
          <h2 className="text-[18px] leading-[1.3] font-semibold text-ink pt-1">{title}</h2>
        </div>

        <div className="space-y-2">
          {label && <label className="text-xs text-ink-2 block">{label}</label>}
          {inputType === 'textarea' ? (
            <Textarea
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={placeholder}
              className="bg-bg border-line text-[var(--f-text)] min-h-[80px]"
              autoFocus
            />
          ) : inputType === 'select' ? (
            <select
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-full bg-bg border border-line rounded-lg px-3 py-2 text-sm text-[var(--f-text)]"
              autoFocus
            >
              <option value="">Select…</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          ) : (
            <Input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={placeholder}
              className="bg-bg border-line text-[var(--f-text)]"
              autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter' && value.trim()) handleConfirm(); }}
            />
          )}
        </div>

        <div className="flex gap-3">
          <Button
            className="flex-1"
            onClick={handleCancel}
          >
            Cancel
          </Button>
          <Button
            variant={confirmVariant}
            className="flex-1"
            disabled={!value.trim() || isPending}
            onClick={handleConfirm}
          >
            {isPending ? 'Processing…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
