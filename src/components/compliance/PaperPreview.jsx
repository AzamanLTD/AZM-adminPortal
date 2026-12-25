// An identity or business paper someone sent for review. It stays closed until
// a reviewer asks to look: only then does the server check their right, write
// down who opened it, and answer an address that ends after five minutes. So
// a list never draws papers by itself, and every opening in the audit log is
// a person who looked.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, FileText, ImageOff, Lock } from '@/components/icons';
import { papers } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Skel } from '@/components/forge';
import { Failed } from '@/components/kit';
import { failureText, isPdf, readPaperLink } from '@/lib/readers/compliance';
import { DocFrame, NewTabLink, PdfCard } from './DocPreview';

const BOX = 'flex w-full flex-col items-center justify-center gap-1.5 rounded-[var(--r2)] border px-3 py-2 text-center text-[13px] leading-[1.35]';

/**
 * @param {object} props
 * @param {string} props.of   the record: "business:<document id>", "application:<id>:front|back|selfie|address",
 *                            "residency:<person id>" or "user:<person id>:front|back"
 * @param {string | null} props.url   the list's own word that a paper was sent; it is not opened from here
 * @param {string} props.label
 * @param {number} [props.height]
 * @param {string | null} [props.locked]   why this person may not open it
 */
export function PaperPreview({ of, url, label, height = 120, locked = null }) {
  const [open, setOpen] = useState(false);
  if (!url) {
    return (
      <div className={`${BOX} border-dashed border-[var(--line-firm)] text-[var(--text-3)]`} style={{ minHeight: height }}>
        <ImageOff size={16} strokeWidth={1.75} aria-hidden /> Not sent
      </div>
    );
  }
  if (locked) {
    return (
      <div className={`${BOX} border-dashed border-[var(--line-firm)] text-[var(--text-2)]`} style={{ minHeight: height }}>
        <Lock size={16} strokeWidth={1.75} className="text-[var(--text-3)]" aria-hidden /> Sent. {locked}
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Look at ${label}`}
        className={`${BOX} border-[var(--line)] bg-[var(--surface-sunk)] font-medium text-[var(--text)] transition-colors hover:border-[var(--line-firm)]`}
        style={{ minHeight: height }}>
        {isPdf(url)
          ? <FileText size={18} strokeWidth={1.75} className="text-[var(--text-2)]" aria-hidden />
          : <Eye size={18} strokeWidth={1.75} className="text-[var(--text-2)]" aria-hidden />}
        Look
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>Opening a paper is written down with your name.</DialogDescription>
          </DialogHeader>
          {open && <OpenedPaper of={of} label={label} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

// The server's own words when it refuses a paper (failureText would call its 404 a missing page).
const why = (/** @type {any} */ e) => (e?.code === 'PAPER_NOT_FOUND' ? 'It is not there, or you may not open it.' : failureText(e, 'Try again.'));

/** The paper itself: asked for once, and again only when the reviewer says so. @param {{ of: string, label: string }} props */
function OpenedPaper({ of, label }) {
  const [undrawn, setUndrawn] = useState(false);
  const paper = useQuery({
    queryKey: ['paper', of],
    queryFn: () => papers.link(of),
    // Every request is an opening in the audit log: none that nobody asked for.
    retry: false, staleTime: Infinity, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: false,
  });
  const again = () => { setUndrawn(false); paper.refetch(); };
  if (paper.isFetching) return <Skel h={320} />;
  if (paper.isError) return <Failed title="This paper was not opened." body={why(paper.error)} onRetry={again} />;
  const link = readPaperLink(paper.data);
  if (!link) return <Failed title="This paper was not opened." body="Its address is not a web address." />;
  if (link.kind === 'pdf') return <PdfCard href={link.url} name={label} label={label} height={160} />;
  if (undrawn) return <Failed title="This picture could not be drawn." body="An opened paper closes after five minutes. Open it again to keep reading." onRetry={again} />;
  return (
    <>
      <DocFrame href={link.url} label={label} onError={() => setUndrawn(true)} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <NewTabLink href={link.url} label={label} />
        <span className="i-small">{link.outside ? 'Kept on another website' : 'Closes after five minutes'}</span>
      </div>
    </>
  );
}
