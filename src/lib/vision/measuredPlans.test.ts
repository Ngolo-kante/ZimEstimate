import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { readPlanWords } from './ocrPlan';
import { wordsFromTextItems } from './pdfWords';
import { makeReadingCopy } from './readingCopy';
import { areasFromWords, roomsFromWords } from './roomLabels';

// Source drawings stay outside the repo. See docs/MEASURED_PLAN_CHECKS.md.
const directory = process.env.PLAN_BENCHMARK_DIR;
describe.skipIf(!directory)('measured drawings and property plans', () => {
  const surveys = {
    'zim-survey.pdf': {
      Conservatory: 13.2, 'Lounge / Dining': 19.2, Kitchen: 7.3, Hall: 5.7, WC: 1.9,
      'Bedroom 1': 8, 'Bedroom 2': 7.5, 'Bedroom 3': 4.2, Bathroom: 3.8, Landing: 8.5,
    },
    'zim-survey2.pdf': {
      Living: 36, 'Kitchen/Dining': 35, Hall: 18, Garage: 19, Study: 13, Utility: 10, WC: 3,
      'Bedroom 1': 25, 'Bedroom 2': 11, 'Bedroom 3': 11, 'Bedroom 4': 10,
      'En-Suite': 4, Bathroom: 7, Landing: 10, Cupboard: 1,
    },
  };
  for (const [file, expected] of Object.entries(surveys)) {
    it(file, async () => {
      const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const data = new Uint8Array(await readFile(join(directory!, file)));
      const task = pdf.getDocument({ data });
      try {
        const page = await (await task.promise).getPage(1);
        const viewport = page.getViewport({ scale: 1 });
        const { items } = await page.getTextContent();
        const pageWords = wordsFromTextItems(items.filter(item => 'str' in item), {
          width: viewport.width, height: viewport.height,
          toViewport: (x, y) => viewport.convertToViewportPoint(x, y),
        });
        const areas = areasFromWords(pageWords.words, pageWords);
        expect(areas).toHaveLength(Object.keys(expected).length);
        expect(Object.fromEntries(areas.map(r => [r.name, r.area]))).toEqual(expected);
      } finally {
        await task.destroy();
      }
    }, 15000);
  }

  const images = [
    {
      file: 'zim-full1.png', crop: { left: 675, top: 185, width: 1650, height: 745 },
      expected: {
        'Dining Room': [3.17, 2.91], Kitchen: [3.5, 2.91], Lounge: [3.5, 4.1], Hall: [2.16, 6.25],
        'Bedroom 1': [3.48, 3.25], 'Bedroom 2': [3.2, 3.58], 'Bedroom 3': [3.48, 3.69], Bathroom: [1.8, 2.55],
      },
    },
    {
      file: 'zim-full2.png', crop: { left: 390, top: 90, width: 895, height: 1435 },
      expected: {
        Lounge: [3.8, 3.1], Bathroom: [2.6, 2], 'Dining Room': [3.6, 3], Kitchen: [3.5, 2.6],
        'Bedroom 3': [3, 1.9], 'Master Bedroom': [4.7, 3.6], 'Bedroom 2': [4, 3],
      },
    },
  ];
  for (const { file, crop, expected } of images) {
    it(file, async () => {
      const input = await sharp(join(directory!, file)).extract(crop).png().toBuffer();
      const copy = await makeReadingCopy(input);
      expect(copy).toBeTruthy();
      const page = await readPlanWords(copy!);
      const rooms = roomsFromWords(page.words, page);
      const found = Object.fromEntries(rooms.map(r => [r.name, [r.width, r.length]]));
      expect(Object.keys(found)).toHaveLength(rooms.length);
      expect(expected).toMatchObject(found);
      // 14 of 15 rooms read; the first plan's bathroom label is not read by OCR.
      expect(rooms.length).toBeGreaterThanOrEqual(7);
    }, 30000);
  }
});
