import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzePlanFile, parsePdfPage } from './analyzePlan';
import { drawPdfThumbnails } from './pdfThumbnails';

const pdf = vi.hoisted(() => ({
  open: vi.fn(),
  destroy: vi.fn(async () => {}),
  destroyWorker: vi.fn(),
  terminate: vi.fn(),
}));
vi.mock('pdfjs-dist', () => ({
  PDFWorker: { create: () => ({ destroy: pdf.destroyWorker }) },
  getDocument: () => ({ promise: pdf.open(), destroy: pdf.destroy }),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function drawing(pages = 40) {
  const file = new File(['original set'], 'plans.pdf', { type: 'application/pdf' });
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ success: true, data: { rooms: [] } }));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('Worker', class { terminate = pdf.terminate; });
  const toBlob = vi.fn((done: BlobCallback) => done(new Blob(['preview'])));
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ fillRect: vi.fn() }), toBlob,
  }) });
  const render = vi.fn(() => ({ promise: Promise.resolve() }));
  const getPage = vi.fn(async (page: number) => ({
    getViewport: () => ({ width: 300, height: 200 }),
    getTextContent: async () => ({ items: [{ str: 'Sheet ' + page }] }),
    render,
    cleanup: vi.fn(),
  }));
  const extractPages = vi.fn(async () => new Uint8Array([1]));
  pdf.open.mockResolvedValue({ numPages: pages, getPage, extractPages });
  const onPage = vi.fn();
  const controller = new AbortController();
  const previews = () => drawPdfThumbnails(file, { width: 360, signal: controller.signal, onPage });
  return { file, fetcher, getPage, render, extractPages, previews, onPage, controller, toBlob };
}

describe('choosing a PDF page by number', () => {
  it.each([1, 30, 31, 35, 40])('reads only sheet %i once from the original set', async page => {
    const { file, getPage, render, extractPages, fetcher } = drawing();
    const choice = parsePdfPage(String(page), 40);
    expect(choice).toBe(page);
    const onPdfPage = vi.fn();
    await analyzePlanFile(file, { page: choice ?? undefined, onPdfPage });
    expect(onPdfPage.mock.calls).toEqual([[{ page, pages: 40 }]]);
    expect(getPage.mock.calls).toEqual([[page]]);
    expect(render).toHaveBeenCalledOnce();
    expect(extractPages).toHaveBeenCalledExactlyOnceWith([{ document: null, includePages: [page - 1] }]);
    expect(fetcher).toHaveBeenCalledOnce();
    const body = fetcher.mock.calls[0][1]?.body as FormData;
    expect(body.getAll('file')).toMatchObject([{ name: `plans-page-${page}.pdf` }]);
    expect(body.get('pdfPlainText')).toBe(`Sheet ${page}`);
    expect(body.get('readingCopy')).toMatchObject({ name: `page-${page}.jpg` });
    expect(await file.text()).toBe('original set');
  });

  it.each(['', '   ', '0', '-1', '1.5', '35.0', '1e1', '3a', '41'])('rejects "%s" without rounding or clamping', value => {
    expect(parsePdfPage(value, 40)).toBeNull();
  });

  it('checks the real page count again before extracting or posting', async () => {
    const { file, getPage, fetcher, extractPages } = drawing(34);
    await expect(analyzePlanFile(file, { page: 35 })).rejects.toMatchObject({ code: 'unreadable' });
    expect(getPage).not.toHaveBeenCalled();
    expect(extractPages).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('never posts the set on extraction failure and can reuse it for retry and another choice', async () => {
    const { file, extractPages, fetcher } = drawing();
    extractPages.mockRejectedValueOnce(new Error('extraction failed'));
    await expect(analyzePlanFile(file, { page: 35 })).rejects.toMatchObject({ code: 'unreadable' });
    expect(fetcher).not.toHaveBeenCalled();
    await analyzePlanFile(file, { page: 35 });
    await analyzePlanFile(file, { page: 40 });
    expect(fetcher.mock.calls.map(([, request]) => (request?.body as FormData).get('file')))
      .toMatchObject([{ name: 'plans-page-35.pdf' }, { name: 'plans-page-40.pdf' }]);
  });
});

describe('drawing previews independently of page selection', () => {
  it.each([[40, 30], [3, 3]])('limits a %i-page set to %i previews', async (pages, count) => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const { previews, getPage, onPage, fetcher } = drawing(pages);
    await previews();
    expect(getPage.mock.calls.flat()).toEqual(Array.from({ length: count }, (_, i) => i + 1));
    expect(onPage).toHaveBeenCalledTimes(count);
    expect(fetcher).not.toHaveBeenCalled();
    expect(pdf.terminate).toHaveBeenCalledOnce();
  });

  it('still reads page 35 when preview rendering fails', async () => {
    const { file, previews, render, onPage, fetcher } = drawing();
    render.mockImplementation(() => { throw new Error('render blocked'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await previews();
    expect(onPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 30, url: null }));
    await analyzePlanFile(file, { page: 35 });
    expect(fetcher).toHaveBeenCalledOnce();
    const body = fetcher.mock.calls[0][1]?.body as FormData;
    expect(body.get('file')).toMatchObject({ name: 'plans-page-35.pdf' });
    expect(body.get('readingCopy')).toBeNull();
  });

  it('releases a late preview and the worker once on dismissal, then allows reopening', async () => {
    const { previews, controller, toBlob, onPage, file } = drawing(2);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:late');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    toBlob.mockImplementationOnce(done => {
      controller.abort();
      done(new Blob(['late']));
    });
    await previews();
    expect(onPage).not.toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith('blob:late');
    expect(pdf.destroy).toHaveBeenCalledOnce();
    expect(pdf.destroyWorker).toHaveBeenCalledOnce();
    expect(pdf.terminate).toHaveBeenCalledOnce();
    await drawPdfThumbnails(file, { width: 360, signal: new AbortController().signal, onPage });
    expect(onPage).toHaveBeenCalledTimes(2);
  });
});
