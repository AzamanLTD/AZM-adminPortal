// A document someone sent for review (an ID, a certificate, a bill): a small
// look at it, and the whole of it in a dialog. An image is drawn; a PDF is
// named, with a link to open it in a new tab; a document with no link says so.
//
// The address is the sender's to write, so it is used only when it is a web
// address (lib/safeUrl); anything else is said to be refused and never
// opened. A PDF is never framed in the portal: a frame that grants nothing is
// left blank by the browser's PDF viewer, and a frame that grants enough to
// show it would let the document act inside the portal. It opens in a tab of
// its own, cut off from this one (rel="noopener noreferrer").
import { useState } from 'react';
import { ExternalLink, FileText, ImageOff, ShieldOff } from '@/components/icons';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/forge';
import { docFileName, isPdf } from '@/lib/readers/compliance';
import { safeUrl } from '@/lib/safeUrl';

/**
 * @param {object} props
 * @param {string | null} props.url
 * @param {string} props.label
 * @param {number} [props.height]
 */
export function DocPreview({ url, label, height = 120 }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (!url) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-[var(--r2)] border border-dashed border-[var(--line-firm)] text-[13px] text-[var(--text-3)]" style={{ height }}>
        <ImageOff size={16} strokeWidth={1.75} aria-hidden /> Not sent
      </div>
    );
  }
  const href = safeUrl(url);
  if (!href) {
    return (
      <div role="status" className="flex flex-col items-center justify-center gap-1.5 rounded-[var(--r2)] border border-dashed border-[var(--stop-edge)] px-3 py-2 text-center text-[13px] leading-[1.35] text-[var(--stop)]" style={{ minHeight: height }}>
        <ShieldOff size={16} strokeWidth={1.75} className="flex-none" aria-hidden /> Not opened: the link sent is not a web address.
      </div>
    );
  }
  if (isPdf(href)) return <PdfCard href={href} label={label} height={height} />;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Look at ${label}`}
        className="relative block w-full overflow-hidden rounded-[var(--r2)] border border-[var(--line)] bg-[var(--surface-sunk)] text-left transition-colors hover:border-[var(--line-firm)]"
        style={{ height }}>
        {broken ? (
          <span className="flex h-full flex-col items-center justify-center gap-1.5 px-2 text-center text-[13px] text-[var(--text-2)]">
            <FileText size={18} strokeWidth={1.75} className="text-[var(--text-3)]" aria-hidden />
            Not drawn here: open the document
          </span>
        ) : (
          <img src={href} alt={label} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        )}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
          <DocFrame href={href} label={label} />
          <div className="mt-3"><NewTabLink href={href} label={label} /></div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * A PDF: its name and type, and a link that opens it in a new tab. `href`
 * must already be a checked web address (lib/safeUrl).
 * @param {{ href: string, label: string, height?: number, name?: string }} props
 */
export function PdfCard({ href, label, height = 120, name: given }) {
  const name = given || docFileName(href) || label;
  return (
    <div className="flex flex-col items-center justify-center gap-1 rounded-[var(--r2)] border border-[var(--line)] bg-[var(--surface-sunk)] px-3 py-2 text-center"
      style={{ minHeight: height }} data-testid="doc-pdf">
      <FileText size={18} strokeWidth={1.75} className="flex-none text-[var(--text-2)]" aria-hidden />
      <span className="max-w-full truncate text-[14px] font-medium text-[var(--text)]" title={name}>{name}</span>
      <span className="i-small">PDF document, not shown in the portal</span>
      <NewTabLink href={href} label={label} />
    </div>
  );
}

/** @param {{ href: string, label: string }} props */
export function NewTabLink({ href, label }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label} in a new tab`}
      className="i-link inline-flex items-center gap-1 text-[13px] font-medium">
      Open in a new tab <ExternalLink size={14} strokeWidth={1.75} aria-hidden />
    </a>
  );
}

/**
 * An image document, whole, inside the dialog. `href` must already be a
 * checked web address (lib/safeUrl). Only images are drawn here; a PDF is
 * never framed (PdfCard).
 * @param {{ href: string, label: string, onError?: () => void }} props
 */
export function DocFrame({ href, label, onError }) {
  return (
    <div className="i-well flex min-h-[320px] items-center justify-center overflow-hidden">
      <img src={href} alt={label} referrerPolicy="no-referrer" onError={onError} className="max-h-[60vh] w-auto object-contain" />
    </div>
  );
}
