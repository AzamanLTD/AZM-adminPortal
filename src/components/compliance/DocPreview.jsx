// A document someone sent for review (an ID, a certificate, a bill): a small
// look at it, and the whole of it in a dialog. A PDF is framed, not drawn as
// an image; a document with no link says so.
import { useState } from 'react';
import { ExternalLink, FileText, ImageOff } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/forge';
import { isPdf } from '@/lib/readers/compliance';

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
  const pdf = isPdf(url);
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
          <img src={url} alt={label} onError={() => setBroken(true)} className="h-full w-full object-cover transition-opacity group-hover:opacity-90" />
        )}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
          <div className="flex min-h-[320px] items-center justify-center overflow-hidden rounded-[10px] bg-[var(--surface-sunk)]">
            {pdf ? <iframe title={label} src={url} className="h-[60vh] w-full" />
              : <img src={url} alt={label} className="max-h-[60vh] w-auto object-contain" />}
          </div>
          <a href={url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[12px] text-[var(--accent-ink)] hover:underline">
            Open in a new tab <ExternalLink size={12} />
          </a>
        </DialogContent>
      </Dialog>
    </>
  );
}
