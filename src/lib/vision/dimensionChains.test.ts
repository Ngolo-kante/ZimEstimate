import { describe, expect, it } from 'vitest';
import { dimensionValue, readDimensionChains, withChainSizes, withChainSizesFromPdf, type DimensionText } from './dimensionChains';
import { parsePdfWords, wordsFromTextItems } from './pdfWords';
import type { DetectedRoom } from './types';

/* A drawing at 0.04 page units per millimetre (1:100 on a sheet scaled to
   fit), laid out like the bungalows uploaded in October 2026: a row of rooms
   with wall thicknesses between, chains outside, a chain of window positions,
   and a dimension line drawn across one room. */
const SCALE = 0.04;
const PAGE = { width: 1000, height: 1000 };

/** A chain of figures starting at `start` page units along an axis. */
function chain(values: number[], start: number, cross: number, vertical = false): DimensionText[] {
  let at = start;
  return values.map((value) => {
    const span = value * SCALE;
    const long = value >= 500;
    const d = { value, at: at + span / 2, cross, vertical, size: 8, length: long ? span * 0.3 : 20 };
    at += span;
    return d;
  });
}

// Across the bottom: wall, Bedroom 2 (2,675), wall, passage (950), wall, Main Bedroom (2,915), wall.
const bottom = chain([115, 2675, 115, 950, 115, 2915, 115], 100, 600);
// Down the left: wall, Bedroom 3 (2,915), wall, Bedroom 2 (2,915), wall.
const left = chain([115, 2915, 115, 2915, 115], 100, 60, true);
// Window positions down the left, beside it: no walls between, measuring no room.
const windows = chain([1300, 2608, 3085, 772], 100, 80, true);

const x0 = 100 + 115 * SCALE; // inside face of the left wall
const room = (id: string, name: string, x: number, y: number, widthMm: number, lengthMm: number, estimate: [number, number]): DetectedRoom => ({
  id,
  name,
  dimensions: { width: estimate[0], length: estimate[1] },
  area: estimate[0] * estimate[1],
  position: { x: (x / PAGE.width) * 100, y: (y / PAGE.height) * 100, width: ((widthMm * SCALE) / PAGE.width) * 100, height: ((lengthMm * SCALE) / PAGE.height) * 100 },
  wallType: 'internal',
  isEdited: false,
  dimensionSource: 'estimated',
});
const bedroom3Top = 100 + 115 * SCALE;
const bedroom2Top = bedroom3Top + (2915 + 115) * SCALE;

describe('dimensionValue', () => {
  it('reads millimetre figures as drawing programs print them', () => {
    expect(dimensionValue('2,675')).toBe(2675);
    expect(dimensionValue('13 170')).toBe(13170);
    expect(dimensionValue('6.230')).toBe(6230);
    expect(dimensionValue('0.230')).toBe(230);
    expect(dimensionValue('115')).toBe(115);
  });

  it('ignores what is not a plain length', () => {
    for (const text of ['3.6', '823x2,100', '+2,500', '38827', '7', 'W02', '2026']) {
      expect(dimensionValue(text), text).toBe(text === '2026' ? 2026 : null);
    }
  });
});

describe('readDimensionChains', () => {
  it('finds the drawing scale from its chains', () => {
    const chains = readDimensionChains([...bottom, ...left, ...windows]);
    expect(chains?.scale).toBeCloseTo(SCALE, 4);
  });

  it('keeps room figures, which sit between walls, and drops window positions', () => {
    const chains = readDimensionChains([...bottom, ...left, ...windows])!;
    expect(chains.horizontal.map((s) => s.value)).toEqual([2675, 950, 2915]);
    expect(chains.vertical.map((s) => s.value)).toEqual([2915, 2915]);
  });

  it('finds nothing on a sheet without chains', () => {
    expect(readDimensionChains(chain([2675], 100, 600))).toBeNull();
    expect(readDimensionChains([])).toBeNull();
  });

  it('takes wall figures printed a line above the room figures into the chain', () => {
    const lifted = bottom.map((d) => (d.value < 500 ? { ...d, cross: d.cross - 10 } : d));
    const chains = readDimensionChains([...lifted, ...left, ...windows])!;
    expect(chains.horizontal.map((s) => s.value)).toEqual([2675, 950, 2915]);
  });
});

describe('withChainSizes', () => {
  const chains = readDimensionChains([...bottom, ...left, ...windows]);
  const rooms = [
    room('b3', 'Bedroom 3', x0, bedroom3Top, 2675, 2915, [2.4, 3.2]),
    room('b2', 'Bedroom 2', x0, bedroom2Top, 2675, 2915, [2.85, 3.1]),
  ];

  it('sets a side the reader had nearly right to the printed figure', () => {
    const { rooms: sized, applied } = withChainSizes(rooms, chains, PAGE);
    const bedroom2 = sized.find((r) => r.id === 'b2')!;
    expect(bedroom2.dimensions).toEqual({ width: 2.675, length: 2.915 });
    expect(bedroom2.area).toBe(7.8);
    expect(bedroom2.dimensionSource).toBe('scaled');
    expect(applied).toBe(2);
  });

  it('measures each room by the chain beside it, not one across another room', () => {
    // Bedroom 3's width is on no chain: the bottom chain measures Bedroom 2, which is in the way.
    const bedroom3 = withChainSizes(rooms, chains, PAGE).rooms.find((r) => r.id === 'b3')!;
    expect(bedroom3.dimensions).toEqual({ width: 2.4, length: 2.915 });
    expect(bedroom3.dimensionSource).toBe('estimated');
  });

  it('leaves a side alone when no printed figure is within 15 % of the reader', () => {
    const far = [room('b2', 'Bedroom 2', x0, bedroom2Top, 2675, 2915, [3.5, 2.2])];
    expect(withChainSizes(far, chains, PAGE)).toEqual({ rooms: far, applied: 0 });
  });

  it('leaves printed sizes and the person\'s own alone', () => {
    const own = rooms.map((r) => ({ ...r, dimensionSource: 'user' as const }));
    expect(withChainSizes(own, chains, PAGE).applied).toBe(0);
  });

  it('reads a dimension line drawn across the room, not a window size by its wall', () => {
    const top = bedroom3Top;
    const across = { value: 2675, at: x0 + (2675 * SCALE) / 2, cross: top + 40, vertical: false, size: 8, length: 30 };
    const windowSize = { value: 2600, at: x0 + 15, cross: top + 20, vertical: false, size: 8, length: 30 };
    const alone = readDimensionChains([...left, ...windows, across, windowSize])!;
    const sized = withChainSizes([room('b3', 'Bedroom 3', x0, top, 2675, 2915, [2.45, 3.1])], alone, PAGE).rooms[0];
    expect(sized.dimensions).toEqual({ width: 2.675, length: 2.915 });
    const noLine = readDimensionChains([...left, ...windows, windowSize])!;
    expect(withChainSizes([room('b3', 'Bedroom 3', x0, top, 2675, 2915, [2.45, 3.1])], noLine, PAGE).rooms[0].dimensions.width).toBe(2.45);
  });
});

describe('dimension figures in a PDF', () => {
  const page = { width: 1000, height: 1000, toViewport: (x: number, y: number) => [x, 1000 - y] };

  it('are kept either way up, with where they sit along their line', () => {
    const words = wordsFromTextItems([
      { str: '2,675', transform: [8, 0, 0, 8, 100, 400], width: 24 },
      { str: '2,915', transform: [0, 8, -8, 0, 60, 300], width: 24 },
      { str: 'BEDROOM', transform: [8, 0, 0, 8, 200, 500], width: 50 },
    ], page);
    expect(words.words.map((w) => w.text)).toEqual(['2,675', 'BEDROOM']);
    expect(words.dimensions).toEqual([
      { value: 2675, at: 112, cross: 600, vertical: false, size: 8, length: 24 },
      { value: 2915, at: 688, cross: 60, vertical: true, size: 8, length: 24 },
    ]);
    expect(parsePdfWords(JSON.stringify(words))?.dimensions).toEqual(words.dimensions);
  });

  it('size a room through its own printed name', () => {
    const words = {
      ...PAGE,
      words: [{ text: 'BEDROOM', x0: x0 + 10, x1: x0 + 60, y0: bedroom2Top + 50, y1: bedroom2Top + 58 }, { text: '2', x0: x0 + 63, x1: x0 + 68, y0: bedroom2Top + 50, y1: bedroom2Top + 58 }],
      dimensions: [...bottom, ...left, ...windows],
    };
    const sized = withChainSizesFromPdf([room('b2', 'Bedroom 2', x0, bedroom2Top, 2675, 2915, [2.85, 3.1])], words).rooms[0];
    expect(sized.dimensions).toEqual({ width: 2.675, length: 2.915 });
    expect(withChainSizesFromPdf([room('b2', 'Bedroom 2', x0, bedroom2Top, 2675, 2915, [2.85, 3.1])], { ...words, dimensions: [] }).applied).toBe(0);
  });
});
