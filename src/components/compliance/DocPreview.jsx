// A document someone sent for review (an ID, a certificate, a bill): a small
// look at it, and the whole of it in a dialog. A PDF is framed, not drawn as
// an image; a document with no link says so.
//
// The address is the sender's to write, so it is used only when it is a web
// address (lib/safeUrl); anything else is said to be refused and never
// opened. A PDF's frame is sandboxed: no script runs in it, and it is not
// treated as this portal's own page.
import { useState } from 'react';
import { ExternalLink, FileText, ImageOff, ShieldOff } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/forge';
import { isPdf } from '@/lib/readers/compliance';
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
  const pdf = isPdf(href);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Look at ${label}`}
        className="group relative block w-full overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-sunk)] text-left hover:border-[var(--line-firm)]"
        style={{ height }}>
        {pdf || broken ? (
          <span className="flex h-full flex-col items-center justify-center gap-1.5 text-[12px] text-[var(--text-2)]">
            <FileText size={20} className="text-[var(--accent-ink)]" />
            {pdf ? 'PDF document' : 'Open the document'}
          </span>
        ) : (
          <img src={href} alt={label} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-cover transition-opacity group-hover:opacity-90" />
        )}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
          <DocFrame href={href} label={label} pdf={pdf} />
          <a href={href} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-[12px] text-[var(--accent-ink)] hover:underline">
            Open in a new tab <ExternalLink size={12} />
          </a>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * The document itself, inside the dialog. `href` must already be a checked
 * web address (lib/safeUrl). The frame's sandbox grants nothing: no scripts,
 * no same origin, no forms, no pop-ups, no top navigation.
 * @param {{ href: string, label: string, pdf: boolean }} props
 */
export function DocFrame({ href, label, pdf }) {
  return (
    <div className="flex min-h-[320px] items-center justify-center overflow-hidden rounded-[10px] bg-[var(--surface-sunk)]">
      {pdf ? <iframe title={label} src={href} sandbox="" referrerPolicy="no-referrer" className="h-[60vh] w-full" />
        : <img src={href} alt={label} referrerPolicy="no-referrer" className="max-h-[60vh] w-auto object-contain" />}
    </div>
  );
}
