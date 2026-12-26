// src/components/forge/Dialog.jsx
// Forge Dialog — built on Radix Dialog with forge tokens
import * as RadixDialog from '@radix-ui/react-dialog';
import { usePaneActive } from '@/lib/paneActive';
import { X } from '@/components/icons';
import { cn } from '@/lib/utils';

export function Dialog({ open, onOpenChange, children }) {
  // It is drawn over the whole window, so it steps aside while its page is
  // folded on the desk and is there again when the page is opened.
  const inUse = usePaneActive();
  return (
    <RadixDialog.Root open={!!open && inUse} onOpenChange={onOpenChange}>
      {children}
    </RadixDialog.Root>
  );
}

export function DialogTrigger({ children, ...props }) {
  return <RadixDialog.Trigger {...props}>{children}</RadixDialog.Trigger>;
}

export function DialogContent({ children, className = '', showClose = true }) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="f-scrim" />
      <RadixDialog.Content
        className={cn('f-dialog fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-az-lg border border-line bg-surface-raised p-6 shadow-float focus:outline-none', className)}
      >
        {children}
        {showClose && (
          <RadixDialog.Close className="absolute top-4 right-4 grid h-8 w-8 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface-sunken hover:text-ink">
            <X size={17} strokeWidth={1.75} />
            <span className="sr-only">Close</span>
          </RadixDialog.Close>
        )}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

export function DialogHeader({ children, className = '' }) {
  return <div className={`flex flex-col gap-1.5 mb-4 ${className}`}>{children}</div>;
}

export function DialogTitle({ children, className = '' }) {
  return (
    <RadixDialog.Title className={`pr-8 text-[18px] font-semibold leading-[1.3] tracking-[-0.01em] text-ink ${className}`}>
      {children}
    </RadixDialog.Title>
  );
}

export function DialogDescription({ children, className = '' }) {
  return (
    <RadixDialog.Description className={`text-base text-ink-3 ${className}`}>
      {children}
    </RadixDialog.Description>
  );
}

export function DialogFooter({ children, className = '' }) {
  return (
    <div className={`f-dialog-foot flex justify-end gap-3 mt-6 ${className}`}>
      {children}
    </div>
  );
}
