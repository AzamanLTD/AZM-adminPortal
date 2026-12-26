// src/components/forge/Sheet.jsx
// Forge Sheet — side drawer built on Radix Dialog
import * as RadixDialog from '@radix-ui/react-dialog';
import { usePaneActive } from '@/lib/paneActive';
import { X } from '@/components/icons';

const sideClasses = {
  right: 'f-side fixed top-0 right-0 h-full w-full max-w-sm z-50 rounded-l-az-lg border-l border-line bg-surface-raised shadow-float',
  left: 'fixed top-0 left-0 h-full w-full max-w-sm z-50 rounded-r-az-lg border-r border-line bg-surface-raised shadow-float',
  top: 'fixed top-0 left-0 right-0 z-50 rounded-b-az-lg border-b border-line bg-surface-raised shadow-float',
  bottom: 'fixed bottom-0 left-0 right-0 z-50 rounded-t-az-lg border-t border-line bg-surface-raised shadow-float',
};

export function Sheet({ open, onOpenChange, children }) {
  // It is drawn over the whole window, so it steps aside while its page is
  // folded on the desk and is there again when the page is opened.
  const inUse = usePaneActive();
  return (
    <RadixDialog.Root open={!!open && inUse} onOpenChange={onOpenChange}>
      {children}
    </RadixDialog.Root>
  );
}

export function SheetTrigger({ children, ...props }) {
  return <RadixDialog.Trigger {...props}>{children}</RadixDialog.Trigger>;
}

export function SheetContent({ children, side = 'right', className = '' }) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="f-scrim" />
      <RadixDialog.Content className={`${sideClasses[side]} ${className}`}>
        {children}
        <RadixDialog.Close className="absolute top-4 right-4 grid h-8 w-8 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface-sunken hover:text-ink">
          <X size={17} strokeWidth={1.75} />
          <span className="sr-only">Close</span>
        </RadixDialog.Close>
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

export function SheetHeader({ children, className = '' }) {
  return <div className={`flex flex-col gap-1.5 p-4 border-b border-line ${className}`}>{children}</div>;
}

export function SheetTitle({ children, className = '' }) {
  return (
    <RadixDialog.Title className={`pr-8 text-[18px] font-semibold leading-[1.3] tracking-[-0.01em] text-ink ${className}`}>
      {children}
    </RadixDialog.Title>
  );
}

export function SheetDescription({ children, className = '' }) {
  return (
    <RadixDialog.Description className={`text-base text-ink-3 ${className}`}>
      {children}
    </RadixDialog.Description>
  );
}

export function SheetFooter({ children, className = '' }) {
  return <div className={`flex justify-end gap-3 p-4 border-t border-line ${className}`}>{children}</div>;
}
