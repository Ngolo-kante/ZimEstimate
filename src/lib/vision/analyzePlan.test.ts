import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzePlanFile, BUSY_RETRY_DELAY_MS, PDF_PREPARE_TIMEOUT_MS,
  PLAN_ANALYSIS_TIMEOUT_MS, PLAN_TIMEOUT_MESSAGE, planResponseError,
  shouldResizePhoto, withTimeLimit,
} from './analyzePlan';

const pdf = vi.hoisted(() => ({
  open: vi.fn<() => Promise<unknown>>(() => new Promise(() => {})),
  destroy: vi.fn(async () => {}),
  workerDestroy: vi.fn(),
}));
vi.mock('pdfjs-dist', () => ({
  PDFWorker: { create: () => ({ destroy: pdf.workerDestroy }) },
  getDocument: () => ({ promise: pdf.open(), destroy: pdf.destroy }),
}));

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// An unsupported type avoids browser preparation in the request lifecycle tests.
const file = () => new File(['plan'], 'plan.bin', { type: 'application/octet-stream' });

const drawing = (size: number) => new File([new Uint8Array(size)], 'set.pdf', { type: 'application/pdf' });

function stubReader() {
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ success: true, data: { rooms: [] } }));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('Worker', class { terminate = vi.fn(); });
  return fetcher;
}

function stubDrawing(labels: string[], imageBytes = 100) {
  const fetcher = stubReader();
  const extractPages = vi.fn().mockResolvedValue(new Uint8Array(900));
  const render = vi.fn().mockReturnValue({ promise: Promise.resolve() });
  const getPage = async (index: number) => ({
    getViewport: () => ({ width: 2400, height: 1600, convertToViewportPoint: (x: number, y: number) => [x, y] }),
    getTextContent: async () => ({
      items: [
        { str: labels[index - 1], transform: [12, 0, 0, 12, 20, 20], width: 120 },
        { str: '2675', transform: [0, 12, -12, 0, 50, 60], width: 30 },
      ],
    }),
    render,
  });
  pdf.open.mockResolvedValueOnce({ numPages: labels.length, getPage, extractPages });
  const toBlob = vi.fn((done: BlobCallback) => done(new Blob([new Uint8Array(imageBytes)], { type: 'image/jpeg' })));
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ fillRect: vi.fn(), drawImage: vi.fn() }), toBlob,
  }) });
  return { fetcher, extractPages, render, toBlob };
}

describe('prepared upload size and page identity', () => {
  it('sends only the floor plan from a large set, with its own JPEG, labels and printed dimensions', async () => {
    const { fetcher, extractPages } = stubDrawing(['Cover', 'Ground floor plan Kitchen Lounge']);
    const onPdfPage = vi.fn();
    await analyzePlanFile(drawing(8_000_000), { onPdfPage, fresh: true });
    expect(onPdfPage).toHaveBeenCalledWith({ page: 2, pages: 2 });
    expect(extractPages).toHaveBeenCalledWith([{ document: null, includePages: [1] }]);
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect(body.get('file')).toMatchObject({ name: 'set-page-2.pdf', size: 900 });
    expect(body.get('readingCopy')).toMatchObject({ name: 'page-2.jpg', size: 100 });
    expect(body.get('fresh')).toBe('1');
    expect(body.get('pdfPlainText')).toBe('Ground floor plan Kitchen Lounge 2675');
    expect(JSON.parse(String(body.get('pdfText'))).dimensions).toMatchObject([{ value: 2675, vertical: true }]);
    expect((await new Response(body).blob()).size).toBeLessThanOrEqual(4_200_000);
  });

  it('keeps an explicit page and its dimension-only text even when rendering fails', async () => {
    const { fetcher, extractPages, render } = stubDrawing(['Kitchen Lounge', '']);
    render.mockImplementationOnce(() => ({ promise: Promise.reject(new Error('render failed')) }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await analyzePlanFile(drawing(6_000_000), { page: 2 });
    expect(extractPages).toHaveBeenCalledWith([{ document: null, includePages: [1] }]);
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect(body.get('file')).toMatchObject({ name: 'set-page-2.pdf' });
    expect(body.get('readingCopy')).toBeNull();
    expect(JSON.parse(String(body.get('pdfText')))).toMatchObject({ words: [], dimensions: [{ value: 2675 }] });
  });

  it('drops only an optional JPEG that cannot fit alongside the encoded text', async () => {
    const label = '房'.repeat(10_000);
    const { fetcher, toBlob } = stubDrawing([label], 60_000);
    const original = drawing(4_100_000);
    await analyzePlanFile(original);
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect(toBlob).toHaveBeenCalledTimes(4);
    expect(body.get('readingCopy')).toBeNull();
    expect(body.get('file')).toBe(original);
    expect(body.get('pdfPlainText')).toContain(label);
    expect(JSON.parse(String(body.get('pdfText'))).dimensions[0].value).toBe(2675);
    const size = (await new Response(body).blob()).size;
    expect(size).toBeLessThanOrEqual(4_200_000);
    expect(size + 60_000).toBeGreaterThan(4_200_000);
  });

  it.each([
    ['a 6 MB single sheet', 6_000_000, 'Kitchen'],
    ['both UTF-8 text fields', 4_150_000, '房'.repeat(10_000)],
  ] as const)('rejects %s before reading or posting', async (_, size, label) => {
    const { fetcher, render } = stubDrawing([label]);
    const onPhase = vi.fn();
    await expect(analyzePlanFile(drawing(size), { onPhase })).rejects.toMatchObject({ code: 'too_large' });
    expect(onPhase.mock.calls).toEqual([['preparing']]);
    expect(render).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not replace an oversized extracted page with the smaller original', async () => {
    const { fetcher, extractPages } = stubDrawing(['Cover', 'Kitchen']);
    extractPages.mockResolvedValueOnce(new Uint8Array(4_200_001));
    await expect(analyzePlanFile(drawing(1000))).rejects.toMatchObject({ code: 'too_large' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('never sends a 6,000,000-byte drawing set when extraction fails', async () => {
    const { fetcher, extractPages } = stubDrawing(['Cover', 'Kitchen']);
    extractPages.mockResolvedValueOnce(null);
    await expect(analyzePlanFile(drawing(6_000_000))).rejects.toMatchObject({ code: 'too_large' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('sends a small drawing set whole when its page cannot be cut out, rather than dead-ending', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetcher, extractPages } = stubDrawing(['Cover', 'Kitchen']);
    extractPages.mockResolvedValueOnce(null);
    await analyzePlanFile(drawing(1000));
    expect(fetcher).toHaveBeenCalledOnce();
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect((body.get('file') as File).size).toBe(1000);
  });

  it('does not swap a page the person chose for the whole set', async () => {
    const { fetcher, extractPages } = stubDrawing(['Cover', 'Kitchen']);
    extractPages.mockResolvedValueOnce(null);
    await expect(analyzePlanFile(drawing(1000), { page: 2 })).rejects.toMatchObject({ code: 'unreadable' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('refuses an unavailable page instead of reading page one', async () => {
    const { fetcher } = stubDrawing(['Cover', 'Kitchen']);
    await expect(analyzePlanFile(drawing(1000), { page: 3 })).rejects.toMatchObject({ code: 'unreadable' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('counts multipart framing, escaped filenames and the fresh flag at the limit', async () => {
    const fetcher = stubReader();
    const original = new File([new Uint8Array(4_199_690)], 'plan.bin');
    await analyzePlanFile(original);
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect((await new Response(body).blob()).size).toBeLessThanOrEqual(4_200_000);
    await expect(analyzePlanFile(original, { fresh: true })).rejects.toMatchObject({ code: 'too_large' });
    const renamed = new File([original], '房"'.repeat(30));
    await expect(analyzePlanFile(renamed)).rejects.toMatchObject({ code: 'too_large' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('does not upload an oversized original if photo decoding fails', async () => {
    const fetcher = stubReader();
    vi.stubGlobal('Image', class { decode = async () => { throw new Error('decode failed'); }; });
    const photo = new File([new Uint8Array(6_000_000)], 'photo.jpg', { type: 'image/jpeg' });
    await expect(analyzePlanFile(photo)).rejects.toMatchObject({ code: 'too_large' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('bounded preparation', () => {
  it('returns a completed operation and clears its deadline', async () => {
    vi.useFakeTimers();
    await expect(withTimeLimit(Promise.resolve('ready'), 20)).resolves.toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('times out a stalled operation', async () => {
    vi.useFakeTimers();
    const pending = expect(withTimeLimit(new Promise(() => {}), 20)).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(20);
    await pending;
    expect(vi.getTimerCount()).toBe(0);
  });
  it('rejects failures and both early and later cancellation', async () => {
    const controller = new AbortController();
    const pending = expect(withTimeLimit(new Promise(() => {}), 20_000, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await pending;
    await expect(withTimeLimit(Promise.resolve(1), 20, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(withTimeLimit(Promise.reject(new Error('failed')), 20)).rejects.toThrow('failed');
  });
  it.each([[6_000_000, undefined, 'too_large'], [1000, 2, 'timeout']] as const)(
    'does not post a %i-byte original on preparation timeout with page %s', async (size, page, code) => {
      vi.useFakeTimers();
      const fetcher = stubReader();
      const pending = expect(analyzePlanFile(drawing(size), { page })).rejects.toMatchObject({ code });
      await vi.advanceTimersByTimeAsync(PDF_PREPARE_TIMEOUT_MS);
      await pending;
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it('keeps the selected page and measurements when only the preview times out', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetcher, render } = stubDrawing(['Cover', 'Kitchen']);
    render.mockReturnValueOnce({ promise: new Promise(() => {}) });
    const pending = analyzePlanFile(drawing(1000), { page: 2 });
    await vi.advanceTimersByTimeAsync(PDF_PREPARE_TIMEOUT_MS);
    await pending;
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect(body.get('file')).toMatchObject({ name: 'set-page-2.pdf' });
    expect(body.get('readingCopy')).toBeNull();
    expect(body.get('pdfPlainText')).toBe('Kitchen 2675');
  });
  it('destroys a stalled PDF worker and posts the original without preview data', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    vi.stubGlobal('Worker', class { terminate = terminate; });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetcher = vi.fn().mockResolvedValue(Response.json({ success: true, data: { rooms: [] } }));
    vi.stubGlobal('fetch', fetcher);
    const phases: string[] = [];
    const pending = analyzePlanFile(new File(['pdf'], 'plan.pdf', { type: 'application/pdf' }), { onPhase: phase => phases.push(phase) });
    await vi.advanceTimersByTimeAsync(PDF_PREPARE_TIMEOUT_MS);
    await expect(pending).resolves.toEqual({ rooms: [] });
    expect(pdf.destroy).toHaveBeenCalled();
    expect(terminate).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('Plan preview was skipped.', expect.anything());
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect(body.get('readingCopy')).toBeNull();
    expect(body.get('pdfText')).toBeNull();
    expect(body.get('file')).toBeInstanceOf(File);
    expect(phases).toEqual(['preparing', 'reading']);
  });
});

describe('photo resizing decision', () => {
  it('keeps PDFs and small images intact', () => {
    expect(shouldResizePhoto('application/pdf', 8_000_000, 5000, 5000)).toBe(false);
    expect(shouldResizePhoto('image/png', 3_000_000, 2400, 1800)).toBe(false);
  });
  it('shrinks large bytes or either long dimension', () => {
    expect(shouldResizePhoto('image/jpeg', 3_000_001, 1200, 800)).toBe(true);
    expect(shouldResizePhoto('image/png', 100, 2401, 800)).toBe(true);
    expect(shouldResizePhoto('image/png', 100, 800, 2401)).toBe(true);
  });
});

describe('request lifecycle and readable errors', () => {
  it('uses actionable timeout and size messages', () => {
    expect(planResponseError(504)).toBe(PLAN_TIMEOUT_MESSAGE);
    expect(planResponseError(413)).toMatch(/too large.*smaller/i);
  });
  it.each([413, 504])('handles a non-JSON %s error', async status => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Error</html>', { status })));
    await expect(analyzePlanFile(file())).rejects.toThrow(planResponseError(status));
  });
  it('times out even when fetch ignores cancellation', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const pending = expect(analyzePlanFile(file())).rejects.toThrow(PLAN_TIMEOUT_MESSAGE);
    await vi.advanceTimersByTimeAsync(PLAN_ANALYSIS_TIMEOUT_MS);
    await pending;
  });
  it('includes stalled response bodies in the request deadline', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200, ok: true, json: () => new Promise(() => {}) }));
    const pending = expect(analyzePlanFile(file())).rejects.toThrow(PLAN_TIMEOUT_MESSAGE);
    await vi.advanceTimersByTimeAsync(PLAN_ANALYSIS_TIMEOUT_MS);
    await pending;
  });
  it('retries a 503 once with a fresh deadline, retaining both callbacks', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 })).mockImplementation(() => new Promise(() => {}));
    vi.stubGlobal('fetch', fetcher);
    const onRetry = vi.fn();
    const onPhase = vi.fn();
    const pending = expect(analyzePlanFile(file(), { onRetry, onPhase })).rejects.toThrow(PLAN_TIMEOUT_MESSAGE);
    await vi.advanceTimersByTimeAsync(BUSY_RETRY_DELAY_MS);
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onPhase.mock.calls.map(([phase]) => phase)).toEqual(['preparing', 'reading', 'retrying', 'reading']);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(PLAN_ANALYSIS_TIMEOUT_MS);
    await pending;
    expect(vi.getTimerCount()).toBe(0);
  });
  it('cancels a stalled PDF immediately and terminates its worker', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    vi.stubGlobal('Worker', class { terminate = terminate; });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const controller = new AbortController();
    const pending = expect(analyzePlanFile(new File(['pdf'], 'plan.pdf', { type: 'application/pdf' }), { signal: controller.signal })).rejects.toThrow(/cancelled/i);
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await pending;
    expect(terminate).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('cancels during the retry delay without sending again', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetcher);
    const controller = new AbortController();
    const pending = expect(analyzePlanFile(file(), { signal: controller.signal })).rejects.toThrow(/cancelled/i);
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await pending;
    expect(fetcher).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('shrinks photos to 2400 pixels and retries JPEG quality when needed', async () => {
    vi.stubGlobal('Image', class {
      src = '';
      naturalWidth = 4800;
      naturalHeight = 3200;
      decode = async () => {};
    });
    const toBlob = vi.fn()
      .mockImplementationOnce((done: (blob: Blob) => void) => done(new Blob([new Uint8Array(3_500_001)])))
      .mockImplementationOnce((done: (blob: Blob) => void) => done(new Blob(['jpeg'], { type: 'image/jpeg' })));
    const canvas = { width: 0, height: 0, getContext: () => ({ fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' }), toBlob };
    vi.stubGlobal('document', { createElement: () => canvas });
    const fetcher = vi.fn().mockResolvedValue(Response.json({ success: true, data: { rooms: [] } }));
    vi.stubGlobal('fetch', fetcher);
    await analyzePlanFile(new File(['photo'], 'floor-plan.png', { type: 'image/png' }));
    expect([canvas.width, canvas.height]).toEqual([2400, 1600]);
    expect(toBlob.mock.calls.map(call => call[2])).toEqual([0.85, 0.7]);
    const upload = (fetcher.mock.calls[0][1].body as FormData).get('file') as File;
    expect(upload.name).toBe('floor-plan.jpg');
    expect(upload.type).toBe('image/jpeg');
  });
  it('sends the original photo when decoding fails', async () => {
    vi.stubGlobal('Image', class {
      src = '';
      decode = async () => { throw new Error('decode failed'); };
    });
    const fetcher = vi.fn().mockResolvedValue(Response.json({ success: true, data: { rooms: [] } }));
    vi.stubGlobal('fetch', fetcher);
    const original = new File(['photo'], 'plan.png', { type: 'image/png' });
    await analyzePlanFile(original);
    expect((fetcher.mock.calls[0][1].body as FormData).get('file')).toBe(original);
  });
  it('cancels without starting a request, including an already aborted signal', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const controller = new AbortController();
    controller.abort();
    await expect(analyzePlanFile(file(), { signal: controller.signal })).rejects.toThrow(/cancelled/i);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
