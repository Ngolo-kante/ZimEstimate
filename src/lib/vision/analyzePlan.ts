import type { VisionAnalysisResult } from './types';
import { wordsFromTextItems, type PdfWords } from './pdfWords';
import { PLAN_TOO_LARGE_MESSAGE, PlanReadFailure, cleanPartial, failureCodeFor, isWrongSheet } from './planFailure';
import { pickFloorPlanPage } from './planFacts';

/* The server's readers have 52 s, then may fall back to the printed labels;
   its route allows 60. Waiting a little longer than that means the browser
   never gives up on an answer that is about to arrive. */
export const PLAN_ANALYSIS_TIMEOUT_MS = 63_000;

export const PDF_PREPARE_TIMEOUT_MS = 20_000;
export type AnalysisPhase = 'preparing' | 'reading' | 'retrying';
/** Enough of a sheet's text to tell what it is, and small enough to send. */
const PLAIN_TEXT_LIMIT = 30_000;

export const PLAN_TIMEOUT_MESSAGE = 'Reading the plan took too long. Check it is the floor plan, the page with the rooms (not a septic tank, column or elevation drawing), then try a clearer image, a smaller PDF, or the manual builder.';

/** Bounds even operations that do not honour AbortSignal; always removes listeners. */
export function withTimeLimit<T>(operation: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => finish(() => reject(new DOMException('Aborted', 'AbortError')));
    const timer = setTimeout(() => finish(() => reject(new DOMException('Timed out', 'TimeoutError'))), ms);
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      settle();
    };
    operation.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
}

export function shouldResizePhoto(type: string, bytes: number, width: number, height: number): boolean {
  return type.startsWith('image/') && (bytes > 3_000_000 || Math.max(width, height) > 2_400);
}

export function planResponseError(status: number, error?: unknown): string {
  if (status === 413) return PLAN_TOO_LARGE_MESSAGE;
  if (status === 504 || status === 408) return PLAN_TIMEOUT_MESSAGE;
  if (status === 503 && !error) return 'The plan reader is busy. Please try again shortly, or use the manual builder.';
  if (typeof error === 'string' && error.trim()) return error;
  return 'We could not read that plan. Try a clearer copy or use the manual builder.';
}

async function preparePhoto(file: File, signal: AbortSignal): Promise<File> {
  const image = new Image();
  const url = URL.createObjectURL(file);
  const cleanup = () => { image.src = ''; URL.revokeObjectURL(url); };
  signal.addEventListener('abort', cleanup, { once: true });
  try {
    image.src = url;
    await image.decode();
    if (signal.aborted || !shouldResizePhoto(file.type, file.size, image.naturalWidth, image.naturalHeight)) return file;
    const scale = Math.min(1, PAGE_LONG_SIDE_PX / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encode = (quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    let blob = await encode(0.85);
    if (blob && blob.size > 3_500_000) blob = await encode(0.7);
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'plan'}.jpg`, { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  } finally {
    signal.removeEventListener('abort', cleanup);
    cleanup();
  }
}

/* Plans come as A1 and A3 sheets: at 1,600 px wide an A1 sheet's room labels
   were a few pixels tall. 2,400 px on the long side keeps them legible in
   the editor, where this image is shown, and the server still sends the
   readers at most 2,000 px. */
const PAGE_LONG_SIDE_PX = 2_400;

// Leave headroom below the host's 4.5 MB request limit.
const UPLOAD_LIMIT_BYTES = 4_200_000;

// Use the longest multipart boundary so we can budget the body without
// serializing a second copy of the file on the phone.
const BOUNDARY_BYTES = 70;

function partBytes(name: string, value: FormDataEntryValue): number {
  // Fixed ASCII field names. Include the boundary's "--" and CRLF, the
  // header separator and the trailing CRLF after the part's contents.
  const framing = BOUNDARY_BYTES + 4 + `Content-Disposition: form-data; name="${name}"`.length + 4 + 2;
  if (typeof value === 'string') return framing + new Blob([value.replace(/\r\n?|\n/g, '\r\n')]).size;
  const filename = value.name.replace(/["\r\n]/g, encodeURIComponent);
  const headers = `; filename="${filename}"\r\nContent-Type: ${value.type || 'application/octet-stream'}`;
  return framing + new Blob([headers]).size + value.size;
}

function remainingBytes(form: FormData): number {
  let remaining = UPLOAD_LIMIT_BYTES - (BOUNDARY_BYTES + 6); // --boundary-- followed by CRLF.
  for (const [name, value] of form) remaining -= partBytes(name, value);
  if (remaining < 0) throw new PlanReadFailure(PLAN_TOO_LARGE_MESSAGE, 'too_large');
  return remaining;
}

async function pageImageWithin(canvas: HTMLCanvasElement, budget: number): Promise<Blob | null> {
  const encode = (source: HTMLCanvasElement, quality: number) =>
    new Promise<Blob | null>((resolve) => source.toBlob(resolve, 'image/jpeg', quality));
  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await encode(canvas, quality);
    if (!blob || blob.size <= budget) return blob;
  }
  // Still too large: the page at the old 1,600 px, which every reader handled.
  const scale = 1_600 / Math.max(canvas.width, canvas.height);
  const small = document.createElement('canvas');
  small.width = Math.round(canvas.width * scale);
  small.height = Math.round(canvas.height * scale);
  small.getContext('2d')?.drawImage(canvas, 0, 0, small.width, small.height);
  const blob = await encode(small, 0.7);
  return blob && blob.size <= budget ? blob : null;
}

/* Drawing sets run to a dozen sheets; the floor plan is rarely past the
   first few, and reading every page's text costs time on a phone. */
const PAGES_SEARCHED = 30;

/** An explicit choice spans the entire PDF, including pages without previews. */
export function parsePdfPage(input: string | number, pages: number): number | null {
  if (typeof input === 'string' && !/^\d+$/.test(input.trim())) return null;
  const page = Number(input);
  return Number.isSafeInteger(page) && page >= 1 && page <= pages ? page : null;
}

// Prepare the chosen sheet and its printed measurements together. Only the
// optional JPEG for the editor and image readers may shrink or be omitted.
async function readPlanPage(
  file: File, signal: AbortSignal, form: FormData, wanted: number | undefined,
  onPage: (read: { page: number; pages: number }) => void,
): Promise<Blob | null> {
  const pdfjs = await import('pdfjs-dist');
  const data = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const port = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' });
  let worker: ReturnType<typeof pdfjs.PDFWorker.create> | undefined;
  let loadingTask: ReturnType<typeof pdfjs.getDocument> | undefined;
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    // Destruction itself may hang; never delay fallback or cancellation for it.
    try { void loadingTask?.destroy().catch(() => {}); } finally {
      try { worker?.destroy(); } finally { port.terminate(); }
    }
  };
  signal.addEventListener('abort', cleanup, { once: true });
  try {
    worker = pdfjs.PDFWorker.create({ port });
    loadingTask = pdfjs.getDocument({ data, worker });
    const pdf = await loadingTask.promise;
    signal.throwIfAborted();
    const pages = pdf.numPages;
    if (wanted !== undefined && parsePdfPage(wanted, pages) !== wanted) {
      throw new PlanReadFailure('Choose a page in this PDF.', 'unreadable');
    }
    let pageNumber = wanted ?? 1;
    if (wanted === undefined && pages > 1) {
      const texts: string[] = [];
      for (let index = 1; index <= Math.min(pages, PAGES_SEARCHED); index += 1) {
        const content = await (await pdf.getPage(index)).getTextContent().catch(() => null);
        texts.push(content ? content.items.map((item) => ('str' in item ? item.str : '')).join(' ') : '');
        signal.throwIfAborted();
      }
      pageNumber = pickFloorPlanPage(texts);
    }
    onPage({ page: pageNumber, pages });
    let upload = file;
    if (pages > 1) {
      const bytes = await pdf.extractPages([{ document: null, includePages: [pageNumber - 1] }]);
      signal.throwIfAborted();
      if (!bytes?.length) throw new Error('Could not extract the floor plan page.');
      upload = new File([bytes as Uint8Array<ArrayBuffer>], `${file.name.replace(/\.pdf$/i, '') || 'plan'}-page-${pageNumber}.pdf`, { type: 'application/pdf' });
    }
    form.append('file', upload);
    remainingBytes(form);
    const page = await pdf.getPage(pageNumber);
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 });
    let words: PdfWords | null = null;
    // All the page's text, rotated or not, for what the sheet says about
    // itself (planFacts.ts). AutoCAD sheets often store every label rotated or
    // mirrored, which the positioned words below leave out.
    let plainText = '';
    try {
      const text = await page.getTextContent();
      plainText = text.items.map((item) => ('str' in item ? item.str : '')).filter(Boolean).join(' ').slice(0, PLAIN_TEXT_LIMIT);
      words = wordsFromTextItems(text.items.filter((item) => 'str' in item), {
        width: base.width,
        height: base.height,
        toViewport: (x, y) => base.convertToViewportPoint(x, y),
      });
    } catch {
      // A scanned PDF has no text; the label reader reads the image instead.
    }
    signal.throwIfAborted();
    if (words?.words.length || words?.dimensions?.length) form.append('pdfText', JSON.stringify(words));
    if (plainText) form.append('pdfPlainText', plainText);
    const imageName = `page-${pageNumber}.jpg`;
    const budget = remainingBytes(form) - partBytes('readingCopy', new File([], imageName, { type: 'image/jpeg' }));
    if (budget <= 0) return null;
    const viewport = page.getViewport({ scale: Math.min(4, PAGE_LONG_SIDE_PX / Math.max(base.width, base.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    signal.throwIfAborted();
    const image = await pageImageWithin(canvas, budget);
    signal.throwIfAborted();
    if (image) form.append('readingCopy', image, imageName);
    return image;
  } finally {
    signal.removeEventListener('abort', cleanup);
    cleanup();
  }
}

type AnalyzePlanOptions = {
  onPhase?: (phase: AnalysisPhase) => void;
  accessToken?: string;
  signal?: AbortSignal;
  onPreviewImage?: (image: Blob) => void;
  /** Called when the readers were busy and the plan is being read again. */
  onRetry?: () => void;
  /** "Scan this plan again": a new reading, not the one remembered for this file. */
  fresh?: boolean;
  /** A PDF's page to read, counted from 1; left out, the one that looks most like a floor plan. */
  page?: number;
  /** Which page of a PDF was read, and how many it has. */
  onPdfPage?: (read: { page: number; pages: number }) => void;
};

/* A busy spell on the free AI readers usually passes within seconds; 6 of the
   7 failed uploads in the week to 2026-10-17 were "busy". One quiet retry
   before telling the person to come back later. */
export const BUSY_RETRY_DELAY_MS = 10_000;

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
  const abort = () => { cleanup(); reject(new DOMException('Aborted', 'AbortError')); };
  const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
});

export async function analyzePlanFile(
  file: File,
  { accessToken, signal, onPreviewImage, onRetry, onPhase, fresh, page: wantedPage, onPdfPage }: AnalyzePlanOptions = {},
): Promise<VisionAnalysisResult> {
  const preparation = new AbortController();
  const cancelPreparation = () => preparation.abort();
  signal?.addEventListener('abort', cancelPreparation, { once: true });
  try {
    signal?.throwIfAborted();
    onPhase?.('preparing');
    const formData = new FormData();
    if (fresh) formData.append('fresh', '1');
    try {
      if (file.type === 'application/pdf') {
        const image = await withTimeLimit(readPlanPage(file, preparation.signal, formData, wantedPage, read => onPdfPage?.(read)), PDF_PREPARE_TIMEOUT_MS, signal);
        if (image) onPreviewImage?.(image);
      } else if (file.type.startsWith('image/')) {
        formData.append('file', await withTimeLimit(preparePhoto(file, preparation.signal), PDF_PREPARE_TIMEOUT_MS, signal));
      } else {
        formData.append('file', file);
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof PlanReadFailure) throw error;
      // A failed JPEG leaves the extracted page and its text intact. If the
      // page could not be cut out, a file that fits is still sent whole: a
      // reading beats a dead end. Too big a file stops here as too_large.
      // A page the person chose themselves is never swapped for the whole set.
      if (!formData.has('file')) {
        if (wantedPage !== undefined) {
          if (error instanceof Error && error.name === 'TimeoutError') throw error;
          throw new PlanReadFailure('We could not separate that page. Choose another page or use the manual builder.', 'unreadable');
        }
        formData.append('file', file);
        remainingBytes(formData);
      }
      console.warn('Plan preview was skipped.', error);
    } finally {
      preparation.abort();
    }
    signal?.throwIfAborted();
    remainingBytes(formData);

    const send = async () => {
      const request = new AbortController();
      const cancel = () => request.abort();
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        signal?.throwIfAborted();
        onPhase?.('reading');
        return await withTimeLimit((async () => {
          const response = await fetch('/api/vision/analyze', {
            method: 'POST',
            headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
            body: formData,
            cache: 'no-store',
            signal: request.signal,
          });
          // A busy response can be retried without waiting for its body.
          const result = response.status === 503 ? null : await response.json().catch(() => null);
          return { response, result };
        })(), PLAN_ANALYSIS_TIMEOUT_MS, signal);
      } finally {
        signal?.removeEventListener('abort', cancel);
        request.abort();
      }
    };
    let reply = await send();
    if (reply.response.status === 503) {
      onPhase?.('retrying');
      onRetry?.();
      await wait(BUSY_RETRY_DELAY_MS, signal ?? new AbortController().signal);
      reply = await send();
    }
    if (!reply.response.ok || !reply.result?.success) {
      const { status } = reply.response;
      throw new PlanReadFailure(planResponseError(status, reply.result?.error), failureCodeFor(status, reply.result?.code), {
        sheet: isWrongSheet(reply.result?.sheet) ? reply.result.sheet : undefined,
        partial: cleanPartial(reply.result?.partial),
      });
    }
    return reply.result.data as VisionAnalysisResult;
  } catch (error) {
    // Every failure leaves here with a code, so the screen can offer the
    // right way forward rather than a sentence (planFailure.ts).
    if (signal?.aborted) throw new PlanReadFailure('Plan reading cancelled. Your file was not lost — you can try it again.', 'cancelled');
    if (error instanceof PlanReadFailure) throw error;
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) throw new PlanReadFailure(PLAN_TIMEOUT_MESSAGE, 'timeout');
    if (error instanceof TypeError) throw new PlanReadFailure('We could not upload your plan. Check your connection and try again, or use the manual builder.', 'network');
    throw new PlanReadFailure(error instanceof Error && error.message ? error.message : planResponseError(0), 'unreadable');
  } finally {
    preparation.abort();
    signal?.removeEventListener('abort', cancelPreparation);
  }
}
