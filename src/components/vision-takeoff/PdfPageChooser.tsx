'use client';

import { useEffect, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/shadcn/dialog';
import { useOverlayFocus } from '@/components/ui/useOverlayFocus';
import { drawPdfThumbnails, THUMBNAIL_PAGE_LIMIT, type PdfThumbnail } from '@/lib/vision/pdfThumbnails';

/* Mounted when it opens, so every opening starts with no pages drawn.

   A drawing set is a cover, a site plan, the floor plans, elevations and
   sections. The page that looks most like a floor plan is read first
   (analyzePlan.ts); this lets the person point at the right one when that
   guess is wrong, without exporting the page on its own. */

interface PdfPageChooserProps {
  open: boolean;
  file: File;
  /** The page read last, counted from 1. */
  currentPage: number;
  pages: number;
  onChoose: (page: number) => void;
  onClose: () => void;
}

export default function PdfPageChooser({ open, file, currentPage, pages, onChoose, onClose }: PdfPageChooserProps) {
  const focus = useOverlayFocus();
  const [thumbnails, setThumbnails] = useState<PdfThumbnail[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const drawn: PdfThumbnail[] = [];
    drawPdfThumbnails(file, {
      width: 360,
      signal: controller.signal,
      onPage: (thumbnail) => {
        drawn.push(thumbnail);
        setThumbnails([...drawn]);
      },
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      for (const thumbnail of drawn) if (thumbnail.url) URL.revokeObjectURL(thumbnail.url);
    };
  }, [open, file]);

  const listed = Math.min(pages, THUMBNAIL_PAGE_LIMIT);
  const numbers = Array.from({ length: listed }, (_, index) => index + 1);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent {...focus} showCloseButton={false} className="!block !w-[calc(100%-1.5rem)] !max-w-[720px] !p-0">
        <div className="page-chooser">
          <header>
            <div>
              <DialogTitle asChild><h2>Which page is the floor plan?</h2></DialogTitle>
              <DialogDescription asChild>
                <p>Page {currentPage} of {pages} was read. Choose the page with the room names and sizes, and it is read instead.</p>
              </DialogDescription>
            </div>
            <button type="button" className="close" aria-label="Close" onClick={onClose}><X size={20} weight="bold" /></button>
          </header>
          {failed && <p className="note" role="alert">The pages could not be shown. You can still choose one by its number.</p>}
          <ul>
            {numbers.map((number) => {
              const thumbnail = thumbnails.find((item) => item.page === number);
              const isCurrent = number === currentPage;
              return (
                <li key={number}>
                  <button
                    type="button"
                    className={isCurrent ? 'current' : undefined}
                    aria-current={isCurrent ? 'true' : undefined}
                    onClick={() => (isCurrent ? onClose() : onChoose(number))}
                  >
                    <span className="picture">
                      {thumbnail?.url
                        // A page of the person's own file, from a blob URL.
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={thumbnail.url} alt="" />
                        : <span className={`placeholder ${thumbnail || failed ? '' : 'loading'}`} aria-hidden="true" />}
                    </span>
                    <span className="caption">
                      <strong>Page {number}</strong>
                      {isCurrent ? <small className="tag read">Read</small> : thumbnail?.namesRooms ? <small className="tag">Names rooms</small> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {pages > listed && <p className="note">The first {listed} of {pages} pages are shown. If the floor plan comes later, upload that page on its own.</p>}
        </div>
      </DialogContent>
      <style jsx>{`
        .page-chooser { max-height: min(86vh, 860px); overflow-y: auto; padding: 20px; color: var(--color-text); }
        header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
        h2 { margin: 0 0 4px; font-size: 1.125rem; font-weight: 700; }
        header p { margin: 0; color: var(--color-text-secondary); font-size: 0.875rem; line-height: 1.5; }
        .close { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border: 0; border-radius: 10px; background: transparent; color: var(--color-text-secondary); cursor: pointer; }
        .close:hover { background: var(--color-mist); }
        ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
        li button { display: flex; flex-direction: column; gap: 8px; width: 100%; padding: 8px; border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-surface); color: inherit; text-align: left; cursor: pointer; transition: border-color 150ms ease, box-shadow 150ms ease; }
        li button:hover { border-color: var(--color-accent); }
        li button:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
        li button.current { border-color: var(--color-accent); box-shadow: 0 0 0 1px var(--color-accent); }
        .picture { display: flex; align-items: center; justify-content: center; aspect-ratio: 4 / 3; overflow: hidden; border-radius: 8px; background: #fff; box-shadow: inset 0 0 0 1px var(--color-border); }
        .picture img { width: 100%; height: 100%; object-fit: contain; }
        .placeholder { width: 100%; height: 100%; background: var(--color-mist); }
        .placeholder.loading { animation: pulse 1.2s ease-in-out infinite; }
        .caption { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 0.8125rem; }
        .tag { padding: 2px 8px; border-radius: 999px; background: var(--color-mist); color: var(--color-text-secondary); font-size: 0.6875rem; font-weight: 600; white-space: nowrap; }
        .tag.read { background: var(--color-accent); color: #fff; }
        .note { margin: 14px 0 0; color: var(--color-text-secondary); font-size: 0.8125rem; line-height: 1.5; }
        @keyframes pulse { 50% { opacity: 0.55; } }
        @media (prefers-reduced-motion: reduce) { .placeholder.loading { animation: none; } li button { transition: none; } }
      `}</style>
    </Dialog>
  );
}
