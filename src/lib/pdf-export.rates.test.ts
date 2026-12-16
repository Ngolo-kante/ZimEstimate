import { describe, expect, it } from 'vitest';
import { formatPdfRate, pdfLineCells, PDF_UNPRICED, generateBOQPDF, getBOQDocumentBlob } from './pdf-export';

async function pdfText(data: ArrayBuffer): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data, verbosity: 0 }).promise;
  let text = '';
  for (let page = 1; page <= doc.numPages; page += 1) {
    const content = await (await doc.getPage(page)).getTextContent();
    text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ') + ' ';
  }
  return text.replace(/\s+/g, ' ');
}

describe('PDF unit rates', () => {
  it.each([
    [0.045, '$0.045'],
    [0.085, '$0.085'],
    [11.8, '$11.80'],
    [1250, '$1,250.00'],
  ])('prints %s as %s, as the screen does', (rate, shown) => {
    expect(formatPdfRate(rate, 'USD')).toBe(shown);
  });

  it('multiplies out: 1,000 farm bricks and 1,250,000 bricks', () => {
    expect(pdfLineCells({ quantity: 1000, unit: 'each', unitPrice: 0.045, total: 45 }, 'USD'))
      .toEqual({ quantity: '1,000 each', rate: '$0.045', total: '$45.00', unpriced: false });
    expect(pdfLineCells({ quantity: 1_250_000, unit: 'each', unitPrice: 0.085, total: 106_250 }, 'USD'))
      .toMatchObject({ rate: '$0.085', total: '$106,250.00' });
  });

  it('a quantity with no rate asks for the quote instead of printing $0.00', () => {
    expect(pdfLineCells({ quantity: 4, unit: 'each', unitPrice: 0, total: 0 }, 'USD'))
      .toEqual({ quantity: '4 each', rate: PDF_UNPRICED, total: '—', unpriced: true });
  });

  it('a zero quantity and a labour line stay priced', () => {
    expect(pdfLineCells({ quantity: 0, unit: 'm', unitPrice: 12, total: 0 }, 'USD')).toMatchObject({ rate: '$12.00', total: '$0.00', unpriced: false });
    expect(pdfLineCells({ quantity: 120, unit: 'm²', unitPrice: 0, total: 0, labour: true }, 'USD').unpriced).toBe(false);
  });

  it('both BOQ documents print the precise rate and flag the unpriced line', async () => {
    const lines = [
      { material_name: 'Farm bricks', category: 'superstructure', quantity: 1000, unit: 'each', unit_price_usd: 0.045, unit_price_zwg: 1.215 },
      { material_name: 'Earth leakage unit', category: 'services', quantity: 1, unit: 'each', unit_price_usd: 0, unit_price_zwg: 0 },
    ];
    const fresh = getBOQDocumentBlob({
      projectName: 'Rates', source: 'Budget Estimator', totalArea: 120,
      items: lines.map((l) => ({ ...l, note: '' })),
      totals: { usd: 45, zwg: 1215 },
      config: { scope: 'Full House', includeLabor: false, brickType: 'farm', cementType: 'cement_325' },
    });
    const saved = generateBOQPDF(
      { id: 'p', name: 'Rates', scope: 'entire_house', selected_stages: null, labor_preference: 'materials_only', total_usd: 45, total_zwg: 1215, location: 'Harare', status: 'draft' } as never,
      lines.map((l, i) => ({ ...l, id: `l${i}`, project_id: 'p', material_id: `m${i}`, sort_order: i, notes: null, total_usd: l.quantity * l.unit_price_usd, total_zwg: l.quantity * l.unit_price_zwg } as never)),
    );
    for (const data of [await fresh.arrayBuffer(), saved.output('arraybuffer')]) {
      const text = await pdfText(data);
      expect(text).toContain('$0.045');
      expect(text).toContain('$45.00');
      expect(text).not.toContain('$0.05 ');
      expect(text).toContain(PDF_UNPRICED);
      expect(text).toMatch(/excludes 1 unpriced line\b/);
    }
  });
});
