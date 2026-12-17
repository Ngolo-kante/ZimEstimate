'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { X } from '@phosphor-icons/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/shadcn/dialog';
import { useOverlayFocus } from '@/components/ui/useOverlayFocus';
import { parsePdfPage } from '@/lib/vision/analyzePlan';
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

// On phones the keyboard can cover the layout viewport without resizing it.
function fitAboveKeyboard(dialog: HTMLDivElement | null) {
  const viewport = window.visualViewport;
  if (!dialog || !viewport) return;
  const fit = () => {
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    dialog.style.setProperty('--keyboard-inset', `${inset}px`);
    dialog.style.setProperty('--visible-height', `${viewport.height}px`);
  };
  fit();
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  return () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
  };
}

export default function PdfPageChooser({ open, file, currentPage, pages, onChoose, onClose }: PdfPageChooserProps) {
  const focus = useOverlayFocus();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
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
  const submitPage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const page = parsePdfPage(input.current?.value ?? '', pages);
    if (page === null) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    onChoose(page);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent {...focus} ref={fitAboveKeyboard} showCloseButton={false} className="pdf-page-dialog !block !max-w-[720px] !p-0">
        <div className="page-chooser">
          <header>
            <div>
              <DialogTitle asChild><h2>Which page is the floor plan?</h2></DialogTitle>
              <DialogDescription asChild>
                <p>Current page {currentPage} of {pages}. Choose the page with room names and sizes.</p>
              </DialogDescription>
            </div>
            <button type="button" className="close" aria-label="Close" onClick={onClose}><X size={20} weight="bold" /></button>
          </header>
          <form onSubmit={submitPage}>
            <label htmlFor={inputId}>Page number (1–{pages})</label>
            <div className="entry">
              <input
                id={inputId}
                ref={input}
                type="text"
                inputMode="numeric"
                enterKeyHint="go"
                autoComplete="off"
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? `${inputId}-error` : undefined}
                onChange={() => setInvalid(false)}
              />
              <button type="submit">Read page</button>
            </div>
            {invalid && <p id={`${inputId}-error`} role="alert">Enter a whole page number from 1 to {pages}.</p>}
          </form>
          {failed || thumbnails.some(item => !item.url)
            ? <p className="note" role="status">Some previews are unavailable. You can still choose any page by number.</p>
            : pages > listed && <p className="note">Previews cover pages 1–{listed}. Enter any page number above.</p>}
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
                    onClick={() => onChoose(number)}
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
                      {isCurrent ? <small className="tag read">Current</small> : thumbnail?.namesRooms ? <small className="tag">Names rooms</small> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </DialogContent>
      <style jsx>{`
        :global(.pdf-page-dialog) {
          background: var(--studio-midnight);
          width: min(100%, calc(100vw - 32px));
          border-radius: 16px;
        }
        .page-chooser {
          max-height: min(86dvh, 860px);
          overflow-y: auto;
          overscroll-behavior: contain;
          padding: 20px;
          color: var(--studio-ink);
          font-variant-numeric: tabular-nums;
        }
        header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
        h2 { margin: 0 0 4px; font-size: 1.125rem; font-weight: 700; line-height: 1.3; }
        header p, .note { margin: 0; color: var(--studio-muted); font-size: 0.875rem; line-height: 1.5; }
        button { min-height: 44px; border-radius: 8px; cursor: pointer; }
        button:focus-visible, input:focus { outline: 3px solid var(--studio-brass); outline-offset: 2px; }
        .close { flex: none; display: grid; place-items: center; width: 44px; background: var(--studio-steel); color: var(--studio-ink); }
        form { margin-bottom: 16px; }
        label { display: block; margin-bottom: 8px; font-weight: 600; }
        .entry { display: flex; flex-wrap: wrap; gap: 12px; }
        input {
          flex: 1 1 88px;
          min-width: 0;
          min-height: 44px;
          padding: 8px 12px;
          border: 1px solid #cbd6e4;
          border-radius: 8px;
          background: white;
          color: var(--studio-midnight);
          font-size: max(1rem, 16px);
        }
        button[type="submit"] { padding: 8px 20px; background: #1d4ed8; color: white; font-weight: 700; }
        form p { margin-top: 8px; color: #fecaca; }
        .note { margin-bottom: 12px; }
        ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(132px, 100%), 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
        li button {
          display: flex;
          flex-direction: column;
          gap: 8px;
          width: 100%;
          height: 100%;
          padding: 8px;
          border: 1px solid #d7e0eb;
          border-radius: 12px;
          background: #fafcff;
          color: var(--studio-midnight);
          text-align: left;
        }
        li button.current { border-color: #1d4ed8; box-shadow: inset 0 0 0 2px #1d4ed8; }
        .picture { display: flex; width: 100%; aspect-ratio: 4 / 3; overflow: hidden; border-radius: 8px; background: white; }
        .picture img { width: 100%; height: 100%; object-fit: contain; }
        .placeholder { width: 100%; background: #e4ebf4; }
        .caption { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px; width: 100%; font-size: 0.875rem; }
        .tag { padding: 2px 6px; border-radius: 999px; background: #e4ebf4; font-size: max(0.75rem, 12px); font-weight: 600; }
        .tag.read { background: #1d4ed8; color: white; }
        @media (hover: hover) and (pointer: fine) {
          .close:hover { background: var(--studio-line); }
          li button:hover { border-color: #1d4ed8; }
          button[type="submit"]:hover { background: var(--color-accent-dark); }
        }
        @media (max-width: 767px) {
          :global(.pdf-page-dialog) {
            top: auto;
            bottom: var(--keyboard-inset, 0px);
            translate: -50% 0;
            width: 100%;
            border-radius: 16px 16px 0 0;
          }
          .page-chooser {
            max-height: min(90dvh, calc(var(--visible-height, 100dvh) - 12px));
            padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px));
          }
        }
        @media (prefers-reduced-motion: no-preference) {
          .placeholder.loading { animation: pulse 1.2s ease-in-out infinite; }
        }
        @keyframes pulse { 50% { opacity: 0.55; } }
      `}</style>
    </Dialog>
  );
}
