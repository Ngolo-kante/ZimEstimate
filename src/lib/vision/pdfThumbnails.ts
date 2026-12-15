import { floorPlanPageScore } from './planFacts';

/* A drawing set runs to a dozen sheets; past this many the chooser says so
   rather than keep a phone busy drawing pages nobody will pick. */
export const THUMBNAIL_PAGE_LIMIT = 30;

export type PdfThumbnail = {
  /** Counted from 1. */
  page: number;
  /** A blob: URL of a small JPEG of the page; null if it could not be drawn. */
  url: string | null;
  /** The page names rooms in its text, so it may well be the floor plan. */
  namesRooms: boolean;
};

/**
 * Small pictures of a PDF's pages, for choosing the floor plan page. Each
 * page is handed to `onPage` as soon as it is drawn, so the first ones show
 * while the rest are still coming. The caller revokes the URLs.
 */
export async function drawPdfThumbnails(
  file: Blob,
  { width, signal, onPage }: { width: number; signal: AbortSignal; onPage: (thumbnail: PdfThumbnail) => void },
): Promise<void> {
  const pdfjs = await import('pdfjs-dist');
  const data = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const port = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' });
  const worker = pdfjs.PDFWorker.create({ port });
  const loadingTask = pdfjs.getDocument({ data, worker });
  const cleanup = () => {
    try { void loadingTask.destroy().catch(() => {}); } finally {
      try { worker.destroy(); } finally { port.terminate(); }
    }
  };
  signal.addEventListener('abort', cleanup, { once: true });
  try {
    const pdf = await loadingTask.promise;
    for (let number = 1; number <= Math.min(pdf.numPages, THUMBNAIL_PAGE_LIMIT); number += 1) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const content = await page.getTextContent().catch(() => null);
      const text = content ? content.items.map((item) => ('str' in item ? item.str : '')).join(' ') : '';
      let url: string | null = null;
      try {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / Math.max(base.width, base.height) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const context = canvas.getContext('2d');
        if (context) {
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
          if (blob) url = URL.createObjectURL(blob);
        }
      } catch {
        // A page that will not draw is still listed, by its number.
      }
      if (signal.aborted) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      onPage({ page: number, url, namesRooms: floorPlanPageScore(text) > 0 });
      page.cleanup();
    }
  } finally {
    signal.removeEventListener('abort', cleanup);
    cleanup();
  }
}
