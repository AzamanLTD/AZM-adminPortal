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
import { ExternalLink, FileText, ImageOff, ShieldOff } from 'lucide-react';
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
      <div className="flex items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--line-firm)] text-[12px] text-[var(--text-3)]" style={{ height }}>
        <ImageOff size={14} /> Not sent
      </div>
    );
  }
  const href = safeUrl(url);
  if (!href) {
    return (
      <div role="status" className="flex items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--stop-edge)] px-2 text-center text-[12px] text-[var(--stop)]" style={{ height }}>
        <ShieldOff size={14} className="flex-none" /> Not opened: the link sent is not a web address.
      </div>
    );
  }
  if (isPdf(href)) return <PdfCard href={href} label={label} height={height} />;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Look at ${label}`}
        className="group relative block w-full overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-sunk)] text-left hover:border-[var(--line-firm)]"
        style={{ height }}>
        {broken ? (
          <span className="flex h-full flex-col items-center justify-center gap-1.5 text-[12px] text-[var(--text-2)]">
            <FileText size={20} className="text-[var(--accent-ink)]" />
            Not drawn here: open the document
          </span>
        ) : (
          <img src={href} alt={label} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-cover transition-opacity group-hover:opacity-90" />
        )}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
          <DocFrame href={href} label={label} />
          <NewTabLink href={href} label={label} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * A PDF: its name and type, and a link that opens it in a new tab. `href`
 * must already be a checked web address (lib/safeUrl).
 * @param {{ href: string, label: string, height?: number }} props
 */
export function PdfCard({ href, label, height = 120 }) {
  const name = docFileName(href) || label;
  return (
    <div className="flex flex-col items-center justify-center gap-1 rounded-[10px] border border-[var(--line)] bg-[var(--surface-sunk)] px-2 text-center"
      style={{ minHeight: height }} data-testid="doc-pdf">
      <FileText size={18} className="flex-none text-[var(--accent-ink)]" aria-hidden />
      <span className="max-w-full truncate text-[12px] font-semibold text-[var(--text)]" title={name}>{name}</span>
      <span className="text-[11px] text-[var(--text-3)]">PDF document, not shown in the portal</span>
      <NewTabLink href={href} label={label} />
    </div>
  );
}

/** @param {{ href: string, label: string }} props */
function NewTabLink({ href, label }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label} in a new tab`}
      className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-ink)] hover:underline">
      Open in a new tab <ExternalLink size={12} aria-hidden />
    </a>
  );
}

/**
 * An image document, whole, inside the dialog. `href` must already be a
 * checked web address (lib/safeUrl). Only images are drawn here; a PDF is
 * never framed (PdfCard).
 * @param {{ href: string, label: string }} props
 */
export function DocFrame({ href, label }) {
  return (
    <div className="flex min-h-[320px] items-center justify-center overflow-hidden rounded-[10px] bg-[var(--surface-sunk)]">
      <img src={href} alt={label} referrerPolicy="no-referrer" className="max-h-[60vh] w-auto object-contain" />
    </div>
  );
}
