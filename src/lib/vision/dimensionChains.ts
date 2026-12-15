// ─── Dimension chains along the walls ────────────────────────────────────────
// Most Zimbabwean drawings give no "W x L" beside a room. They print strings of
// millimetre dimensions along the walls instead: 115 | 2,675 | 115 | 950 | …,
// each figure centred on the stretch it measures, the long ones being rooms and
// the short ones walls. A PDF exported from the drawing program keeps those
// figures as text with their exact places, and that is enough to read, for
// each room the AI reader found, the exact printed size of each side.
//
// What this does not do is find rooms: which walls bound a room is the AI
// reader's call. It only replaces the reader's estimate of a side with the
// printed figure that measures it, and only when that figure is within 15 %
// of the estimate. On two hand-checked drawings, estimates 10 % out came back
// exact every time; estimates 30 % out sometimes took a neighbour's figure
// instead (better twice as often as worse), so a room sized this way is still
// marked for the person to check ("Scaled from drawing"), never as printed.

import type { DetectedRoom } from './types';
import type { OcrWord } from './roomLabels';
import { roomNamesFromWords } from './roomLabels';
import { sameName } from './planCheck';

/** A number printed on a PDF page, read as a length in millimetres. */
export interface DimensionText {
  /** Millimetres. */
  value: number;
  /** Centre of the text along its own direction, in page units. */
  at: number;
  /** Centre of the text across its direction (its row), in page units. */
  cross: number;
  /** Text that runs up or down the page. */
  vertical: boolean;
  /** Height of the letters, in page units. */
  size: number;
  /** Length of the text along its direction, in page units. */
  length: number;
}

/** A stretch measured by a printed dimension, in page units along one axis. */
export interface ChainSegment {
  value: number;
  lo: number;
  hi: number;
  /** Where its row sits across the axis, in page units. */
  row: number;
}

export interface DimensionChains {
  /** Page units per millimetre. */
  scale: number;
  horizontal: ChainSegment[];
  vertical: ChainSegment[];
  /** Long figures in no chain: often one dimension line drawn across a room, inside it. */
  single: DimensionText[];
}

/* Shorter stretches (walls of 115 and 230, small returns) are printed beside
   their mark when the figure does not fit, so where they are printed says
   little. A room is longer than this. */
const LONG_MM = 500;
const MAX_MM = 30_000;
/* Scales of neighbouring figures in one chain agree to well within this. */
const SAME_SCALE = 0.015;
const CHAIN_FIT = 0.03;
/* Fewer pairs agreeing than this, and the sheet has no chains worth reading. */
const MIN_SCALE_SUPPORT = 4;
/* Wall thicknesses: a room's figure in a chain sits between two of these.
   A chain of window and door positions has none, and its long figures
   measure nothing a room is sized by. */
const WALL_MM = { min: 90, max: 240 };
/* The printed figure replaces the reader's only when this close to it. */
const SNAP_TOLERANCE = 0.15;

/** A figure as printed on a drawing, in millimetres; null if it is not a plain length. */
export function dimensionValue(text: string): number | null {
  const s = text.trim();
  let match = s.match(/^(\d{1,2})[ ,.](\d{3})$/);
  const value = match ? Number(match[1] + match[2]) : (match = s.match(/^\d{2,5}$/)) ? Number(s) : null;
  return value !== null && value >= 50 && value <= MAX_MM ? value : null;
}

type Row = { cross: number; items: DimensionText[] };

function rowsOf(dimensions: DimensionText[]): Row[] {
  const rows: Row[] = [];
  for (const d of [...dimensions].sort((a, b) => a.cross - b.cross)) {
    const row = rows.find((r) => Math.abs(r.cross - d.cross) < d.size * 0.6);
    if (row) row.items.push(d);
    else rows.push({ cross: d.cross, items: [d] });
  }
  // Some programs print the short figures (walls) a little above the line of
  // long ones when they do not fit: a row of nothing but short figures
  // belongs to the nearest row of long ones, if that is about a line away.
  const long = rows.filter((row) => row.items.some((d) => d.value >= LONG_MM));
  const merged = new Set<Row>();
  for (const row of rows) {
    if (long.includes(row)) continue;
    const size = Math.max(...row.items.map((d) => d.size));
    const home = long
      .filter((other) => Math.abs(other.cross - row.cross) <= size * 1.6)
      .sort((a, b) => Math.abs(a.cross - row.cross) - Math.abs(b.cross - row.cross))[0];
    if (home) { home.items.push(...row.items); merged.add(row); }
  }
  const kept = rows.filter((row) => !merged.has(row));
  for (const row of kept) row.items.sort((a, b) => a.at - b.at);
  return kept.filter((row) => row.items.length >= 2);
}

/** Scale implied by each long figure and the next long one in its row, counting the short ones between. */
function pairScales(row: Row): { scale: number; from: DimensionText; to: DimensionText }[] {
  const pairs: { scale: number; from: DimensionText; to: DimensionText }[] = [];
  const items = row.items;
  for (let i = 0; i < items.length; i += 1) {
    if (items[i].value < LONG_MM) continue;
    let between = 0;
    for (let j = i + 1; j < items.length; j += 1) {
      if (items[j].value >= LONG_MM) {
        const span = items[i].value / 2 + between + items[j].value / 2;
        const scale = (items[j].at - items[i].at) / span;
        if (scale > 0) pairs.push({ scale, from: items[i], to: items[j] });
        break;
      }
      between += items[j].value;
    }
  }
  return pairs;
}

/**
 * The dimension chains on a page: its scale, read from the chains themselves,
 * and every long figure that a neighbour in its chain confirms. Null when the
 * page has no chains that agree on a scale.
 */
export function readDimensionChains(dimensions: DimensionText[]): DimensionChains | null {
  const rows = { horizontal: rowsOf(dimensions.filter((d) => !d.vertical)), vertical: rowsOf(dimensions.filter((d) => d.vertical)) };
  const pairs = [...rows.horizontal, ...rows.vertical].flatMap(pairScales);
  if (pairs.length < MIN_SCALE_SUPPORT) return null;
  // The scale most pairs agree on: every chain on one drawing shares it.
  let scale = 0;
  let support = 0;
  for (const pair of pairs) {
    const agreeing = pairs.filter((other) => Math.abs(other.scale / pair.scale - 1) < SAME_SCALE).length;
    if (agreeing > support) { support = agreeing; scale = pair.scale; }
  }
  if (support < MIN_SCALE_SUPPORT) return null;
  const confirmed = new Set<DimensionText>();
  for (const pair of pairs) {
    if (Math.abs(pair.scale / scale - 1) <= CHAIN_FIT) { confirmed.add(pair.from); confirmed.add(pair.to); }
  }
  const isWall = (d: DimensionText | undefined) => d !== undefined && d.value >= WALL_MM.min && d.value <= WALL_MM.max;
  const segments = (list: Row[]): ChainSegment[] => list.flatMap((row) => row.items
    .filter((d, i) => confirmed.has(d) && d.length < scale * d.value * 1.05 && (isWall(row.items[i - 1]) || isWall(row.items[i + 1])))
    .map((d) => ({ value: d.value, lo: d.at - (scale * d.value) / 2, hi: d.at + (scale * d.value) / 2, row: row.cross })));
  const horizontal = segments(rows.horizontal);
  const vertical = segments(rows.vertical);
  const single = dimensions.filter((d) => d.value >= LONG_MM && !confirmed.has(d));
  return { scale, horizontal, vertical, single };
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * The printed figure for one side of a room: of the segments that run
 * through the room's label (or its middle), lie mostly within the room as the
 * reader drew it, and are within 15 % of the reader's own estimate, the one
 * in the chain nearest the room. An outer chain along the same wall measures
 * whichever room is at the edge of the house; the chain beside a room is the
 * one drawn for it.
 */
type Span = { from: number; to: number };
type Extent = { along: Span; across: Span };

function printedSide(
  segments: ChainSegment[],
  anchor: { along: number; across: number },
  room: Extent,
  others: Extent[],
  estimateMm: number,
): number | null {
  const { from, to } = room.along;
  const slack = (to - from) * 0.15;
  // Another room between this one and the chain: the chain measures that one.
  const blocked = (segment: ChainSegment) => others.some((other) => {
    const middle = (other.across.from + other.across.to) / 2;
    const between = segment.row > room.across.to ? middle > room.across.to && middle < segment.row
      : segment.row < room.across.from ? middle < room.across.from && middle > segment.row
        : false;
    return between && overlap(segment.lo, segment.hi, other.along.from, other.along.to) >= (segment.hi - segment.lo) * 0.5;
  });
  let best: ChainSegment | null = null;
  for (const segment of segments) {
    if (segment.lo > anchor.along || segment.hi < anchor.along) continue;
    if (overlap(segment.lo, segment.hi, from - slack, to + slack) < (segment.hi - segment.lo) * 0.5) continue;
    if (Math.abs(segment.value / estimateMm - 1) > SNAP_TOLERANCE) continue;
    if (blocked(segment)) continue;
    if (!best || Math.abs(segment.row - anchor.across) < Math.abs(best.row - anchor.across)) best = segment;
  }
  return best?.value ?? null;
}

const inside = (segment: ChainSegment, room: Extent) => segment.row > room.across.from && segment.row < room.across.to;

/**
 * A dimension line drawn across the room itself: a figure inside the room as
 * the reader drew it, running the same way as the side, centred on the room
 * along that side, close to the reader's estimate and to the room's size on
 * the drawing. Window and door sizes printed by an opening sit at a wall,
 * off the middle, and are not taken.
 */
function singleSide(
  singles: DimensionText[],
  vertical: boolean,
  box: { x0: number; x1: number; y0: number; y1: number },
  scale: number,
  estimateMm: number,
): number | null {
  const [from, to] = vertical ? [box.y0, box.y1] : [box.x0, box.x1];
  const [crossFrom, crossTo] = vertical ? [box.x0, box.x1] : [box.y0, box.y1];
  const middle = (from + to) / 2;
  const drawnMm = (to - from) / scale;
  let best: DimensionText | null = null;
  for (const d of singles) {
    if (d.vertical !== vertical) continue;
    if (d.cross < crossFrom || d.cross > crossTo || d.at < from || d.at > to) continue;
    if (Math.abs(d.at - middle) > (to - from) * 0.25) continue;
    if (Math.abs(d.value / estimateMm - 1) > SNAP_TOLERANCE || Math.abs(d.value / drawnMm - 1) > 0.25) continue;
    if (!best || Math.abs(d.at - middle) < Math.abs(best.at - middle)) best = d;
  }
  return best?.value ?? null;
}

/**
 * The reader's rooms with each side the drawing's chains measure set to the
 * printed figure. `labelFor` gives where a room's name is printed (page
 * units); a room's own label is a surer place to measure through than the
 * middle of the box the reader drew. Rooms already sized from printed
 * labels, or entered by the person, are left alone.
 */
export function withChainSizes(
  rooms: DetectedRoom[],
  chains: DimensionChains | null,
  page: { width: number; height: number },
  labelFor: (room: DetectedRoom) => { x: number; y: number } | null = () => null,
): { rooms: DetectedRoom[]; applied: number } {
  if (!chains) return { rooms, applied: 0 };
  let applied = 0;
  const boxOf = (room: DetectedRoom) => {
    const { x, y, width, height } = room.position;
    return { x0: (x / 100) * page.width, x1: ((x + width) / 100) * page.width, y0: (y / 100) * page.height, y1: ((y + height) / 100) * page.height };
  };
  const placed = rooms.filter((room) => room.position.width > 0 && room.position.height > 0);
  const next = rooms.map((room) => {
    if (room.dimensionSource === 'printed' || room.dimensionSource === 'user') return room;
    if (!(room.position.width > 0 && room.position.height > 0)) return room;
    const box = boxOf(room);
    const others = placed.filter((other) => other !== room).map(boxOf);
    const columns = (b: typeof box): Extent => ({ along: { from: b.x0, to: b.x1 }, across: { from: b.y0, to: b.y1 } });
    const rowsOf = (b: typeof box): Extent => ({ along: { from: b.y0, to: b.y1 }, across: { from: b.x0, to: b.x1 } });
    const label = labelFor(room);
    const anchor = label ?? { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
    // Which of the reader's two sides runs across the page: the one nearer the box's own width.
    const acrossMm = (box.x1 - box.x0) / chains.scale;
    const downMm = (box.y1 - box.y0) / chains.scale;
    const w = room.dimensions.width * 1000;
    const l = room.dimensions.length * 1000;
    const widthAcross = Math.abs(w - acrossMm) + Math.abs(l - downMm) <= Math.abs(l - acrossMm) + Math.abs(w - downMm);
    // Most particular first: a chain drawn through the room, a dimension line
    // inside it, then the nearest chain outside it.
    const side = (segments: ChainSegment[], vertical: boolean, at: { along: number; across: number }, extent: Extent, otherExtents: Extent[], estimate: number) =>
      printedSide(segments.filter((s) => inside(s, extent)), at, extent, otherExtents, estimate)
      ?? singleSide(chains.single, vertical, box, chains.scale, estimate)
      ?? printedSide(segments.filter((s) => !inside(s, extent)), at, extent, otherExtents, estimate);
    const across = side(chains.horizontal, false, { along: anchor.x, across: anchor.y }, columns(box), others.map(columns), widthAcross ? w : l);
    const down = side(chains.vertical, true, { along: anchor.y, across: anchor.x }, rowsOf(box), others.map(rowsOf), widthAcross ? l : w);
    if (across === null && down === null) return room;
    const acrossM = across !== null ? across / 1000 : (widthAcross ? room.dimensions.width : room.dimensions.length);
    const downM = down !== null ? down / 1000 : (widthAcross ? room.dimensions.length : room.dimensions.width);
    const dimensions = widthAcross ? { width: acrossM, length: downM } : { width: downM, length: acrossM };
    if (dimensions.width === room.dimensions.width && dimensions.length === room.dimensions.length) return room;
    applied += 1;
    return {
      ...room,
      dimensions,
      area: Math.round(dimensions.width * dimensions.length * 100) / 100,
      // Both sides off the drawing; one side is still partly the reader's own.
      ...(across !== null && down !== null ? { dimensionSource: 'scaled' as const } : {}),
    };
  });
  return { rooms: next, applied };
}

/**
 * withChainSizes for a PDF's own text: its chains, and each room measured
 * through its printed name when one of that name sits in or near the room
 * the reader drew (within 8 % of the page).
 */
export function withChainSizesFromPdf(
  rooms: DetectedRoom[],
  pdf: { width: number; height: number; words: OcrWord[]; dimensions?: DimensionText[] } | null,
): { rooms: DetectedRoom[]; applied: number } {
  if (!pdf?.dimensions?.length) return { rooms, applied: 0 };
  const chains = readDimensionChains(pdf.dimensions);
  if (!chains) return { rooms, applied: 0 };
  const names = roomNamesFromWords(pdf.words, pdf);
  const labelFor = (room: DetectedRoom) => {
    const { x, y, width, height } = room.position;
    const gap = (at: { x: number; y: number }) => Math.hypot(
      Math.max(x - at.x * 100, 0, at.x * 100 - x - width),
      Math.max(y - at.y * 100, 0, at.y * 100 - y - height),
    );
    const near = names.filter((name) => sameName(room.name, name.name) && gap(name.at) <= 8).sort((a, b) => gap(a.at) - gap(b.at))[0];
    return near ? { x: near.at.x * pdf.width, y: near.at.y * pdf.height } : null;
  };
  return withChainSizes(rooms, chains, pdf, labelFor);
}
