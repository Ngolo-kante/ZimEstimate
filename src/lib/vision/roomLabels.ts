// ─── Rooms from the words printed on a plan ──────────────────────────────────
// Most house plans print each room's name with its size under it —
// "LOUNGE / 5.0 x 4.5m". Text recognition (OCR) reads those words and where
// they sit; this turns them into rooms. It needs no AI service, so it still
// works when every AI reader is busy: the last thing tried before telling
// someone to use the room builder.
//
// It finds sizes ("5.0 x 4.5m", "4.2x3.8m", "5000 x 4500" in millimetres),
// finds room names (a list of the rooms Zimbabwean house plans use), and
// pairs each name with the size printed nearest below it — or beside it on
// the same line. A plan with no printed sizes gives nothing, honestly.

export type OcrWord = { text: string; x0: number; y0: number; x1: number; y1: number };
export type LabelledRoom = {
  name: string;
  width: number;
  length: number;
  /** Where the name sits, as a fraction of the image (0–1), for laying rooms out. */
  at: { x: number; y: number };
};

const ROOM_WORDS = [
  'CONSERVATORY', 'LANDING', 'UTILITY', "CUP'D", 'CUPBOARD',
  'LOUNGE', 'LIVING', 'SITTING', 'FAMILY', 'TV', 'DINING', 'KITCHEN', 'SCULLERY', 'PANTRY', 'LAUNDRY',
  'BEDROOM', 'BED', 'BEDRM', 'MASTER', 'GUEST', 'BATHROOM', 'BATH', 'TOILET', 'WC', 'W.C', 'SHOWER',
  'ENSUITE', 'EN-SUITE', 'EN', 'STUDY', 'OFFICE', 'GARAGE', 'CARPORT', 'VERANDAH', 'VERANDA', 'PATIO',
  'PORCH', 'STOEP', 'FOYER', 'ENTRANCE', 'ENTRY', 'LOBBY', 'PASSAGE', 'CORRIDOR', 'HALL', 'STORE',
  'STOREROOM', 'LINEN', 'CLOSET', 'WIR', 'ROBE', 'PLAYROOM', 'MAID', 'MAIDS', 'SERVANT', 'GYM', 'PRAYER',
];
const QUALIFIERS = new Set(['ROOM', 'AREA', 'SUITE', '1', '2', '3', '4', '5', '6', 'ONE', 'TWO', 'THREE', 'FOUR', 'MAIN', "MAID'S"]);
const NAME_WORDS = new Set(ROOM_WORDS);

type Line = { words: OcrWord[]; y: number; h: number };
type Span = { text: string; box: OcrWord };

const box = (ws: OcrWord[], text = ws.map((w) => w.text).join(' ')): OcrWord => ({
  text,
  x0: Math.min(...ws.map((w) => w.x0)),
  y0: Math.min(...ws.map((w) => w.y0)),
  x1: Math.max(...ws.map((w) => w.x1)),
  y1: Math.max(...ws.map((w) => w.y1)),
});
const cx = (b: OcrWord) => (b.x0 + b.x1) / 2;
const cy = (b: OcrWord) => (b.y0 + b.y1) / 2;
const clean = (t: string) => t.toUpperCase().replace(/[^A-Z0-9.'\-]/g, '');
/** "BEDROOM2" is how the reader often returns "BEDROOM 2": the name, number attached. */
const nameWord = (t: string) => clean(t).replace(/(?<=[A-Z])\d+$/, '');

/** Words on roughly the same baseline, left to right. */
function toLines(words: OcrWord[]): Line[] {
  const lines: Line[] = [];
  for (const w of [...words].sort((a, b) => cy(a) - cy(b))) {
    const h = Math.max(1, w.y1 - w.y0);
    // Keep distant room stamps independent. A row of offset neighbours
    // can otherwise merge a metric line with the imperial line below it.
    const separator = /^[x×]$/i.test(w.text);
    const line = lines.find((l) => Math.abs(l.y - cy(w)) < (separator ? l.h : Math.max(l.h, h)) * 0.6
      && l.words.some(other => Math.max(other.x0 - w.x1, w.x0 - other.x1) <= 4 * Math.max(l.h, h)));
    if (line) {
      line.words.push(w);
      line.y = (line.y * (line.words.length - 1) + cy(w)) / line.words.length;
      line.h += (h - line.h) / line.words.length;
    } else {
      lines.push({ words: [w], y: cy(w), h });
    }
  }
  // Words are taken top to bottom, so a size's right-hand side can start its
  // own line before the words that bridge the gap ("4.7m into bay x 3.6m")
  // arrive. Join lines on one baseline once they touch.
  const extent = (l: Line) => box(l.words);
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < lines.length && !merged; i += 1) {
      for (let j = i + 1; j < lines.length && !merged; j += 1) {
        const [a, b] = [lines[i], lines[j]];
        // The smaller height: a wall misread as one tall letter must not
        // make every line beside it look level with it.
        const h = Math.min(a.h, b.h);
        const [ea, eb] = [extent(a), extent(b)];
        if (Math.abs(a.y - b.y) >= h * 0.6 || Math.max(ea.x0 - eb.x1, eb.x0 - ea.x1) > 4 * h) continue;
        const n = a.words.length + b.words.length;
        a.y = (a.y * a.words.length + b.y * b.words.length) / n;
        a.h = (a.h * a.words.length + b.h * b.words.length) / n;
        a.words.push(...b.words);
        lines.splice(j, 1);
        merged = true;
      }
    }
  }
  lines.forEach((l) => l.words.sort((a, b) => a.x0 - b.x0));
  return lines;
}

/** No room in a house is this long; a larger number is a misread. */
const MAX_ROOM_SIDE_M = 12;

/**
 * A metre value from a printed number: "4.5", "4,5", "4500" (mm).
 *
 * Text recognition often drops the decimal point: "3.5m x 3.0m" comes back as
 * "35m x 30m". Taken at face value that made a 9 m² kitchen 1,050 m² and a 90
 * m² house cost $100,000. A whole number that is too long for a room but
 * becomes a room size with the point put back is read that way; anything still
 * too long is dropped rather than priced.
 */
function metres(raw: string, unit?: string): number | null {
  const n = Number(raw.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  let m = unit === 'mm' || (!unit && n >= 300) ? n / 1000 : n;
  const wholeNumber = !/[.,]/.test(raw);
  if (m > MAX_ROOM_SIDE_M && wholeNumber && unit !== 'mm' && n < 300 && n / 10 >= 0.8 && n / 10 <= MAX_ROOM_SIDE_M) m = n / 10;
  // "2.91m" read as "291m": three digits marked as metres can only be a
  // two-decimal size with its point lost. Unmarked numbers stay as they are.
  if (m > MAX_ROOM_SIDE_M && wholeNumber && unit === 'm' && raw.length === 3 && n / 100 >= 0.8) m = n / 100;
  return m >= 0.8 && m <= MAX_ROOM_SIDE_M ? Math.round(m * 100) / 100 : null;
}

/** True when metres() had to put back a decimal point to make a room size. */
function restored(raw: string, unit: string | undefined, m: number): boolean {
  const n = Number(raw.replace(',', '.'));
  const face = unit === 'mm' || (!unit && n >= 300) ? n / 1000 : n;
  return Math.abs(face - m) > 1e-9;
}

/** Words some plans print between the two sides: "4.7m into bay x 3.6m". */
const BETWEEN_SIDES = /^(into|bay\.?)$/i;

const DIMENSION = /(\d{1,5}(?:[.,]\d{1,3})?)\s*(mm|m)?\s*[x×X*]\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(mm|m)?/g;

/**
 * True when words start..end sit in a run of more than six closely spaced
 * words: a sentence in the drawing's notes ("New 2.400 x 1.900 ensuite in
 * the north-east corner…"), not a room's label. Labels on one baseline are
 * far apart, so a row of rooms' sizes is not mistaken for prose.
 */
function inProse(line: Line, start: number, end: number): boolean {
  const ws = line.words;
  const close = (i: number) => ws[i + 1].x0 - ws[i].x1 < (ws[i].y1 - ws[i].y0) * 1.5;
  let first = start;
  while (first > 0 && close(first - 1)) first--;
  let last = end;
  while (last < ws.length - 1 && close(last)) last++;
  return last - first + 1 > 6;
}

/** Sizes in one line, with the words they came from. */
const SCHEDULE_ROW = 8;

/**
 * Eight or more sizes on one baseline, however far apart, are a door and
 * window schedule (each opening's width x height in a row of cells), not
 * rooms. Paired with the room names in the next row, one real ArchiCAD sheet
 * gave 36 "rooms".
 */
function withoutSchedules<T extends Span>(sizes: T[]): T[] {
  return sizes.filter((size) => {
    const h = size.box.y1 - size.box.y0;
    return sizes.filter((other) => Math.abs(cy(other.box) - cy(size.box)) < h * 0.5).length < SCHEDULE_ROW;
  });
}

/** door: an opening's size, kept only so a schedule row is counted whole. */
type Dimension = Span & { width: number; length: number; restored?: boolean; door?: boolean };

function dimensionsIn(line: Line): Dimension[] {
  // Rebuild the line's text, remembering which word each character came from,
  // so a size split over "3.6" + "x4.5m" is found and placed.
  let text = '';
  const owner: number[] = [];
  line.words.forEach((w, i) => {
    if (i > 0) { text += ' '; owner.push(i); }
    const t = BETWEEN_SIDES.test(w.text) ? '' : w.text.replace(/[×]/g, 'x');
    text += t;
    for (let k = 0; k < t.length; k += 1) owner.push(i);
  });
  const found: Dimension[] = [];
  for (const match of text.matchAll(DIMENSION)) {
    // An imperial line such as 11'4 x 8'8 contains the substring "4 x 8".
    // Skip it so the metric label underneath can be paired with the room.
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    if (/['’′"”″]\s*$/.test(before) || /^\s*['’′"”″]/.test(after)) continue;
    const a = metres(match[1], match[2] ?? match[4]);
    const b = metres(match[3], match[4] ?? match[2]);
    if (a === null || b === null) continue;
    const start = owner[match.index ?? 0];
    const end = owner[(match.index ?? 0) + match[0].length - 1];
    if (inProse(line, start, end)) continue;
    // A door's size (0.9 x 2.1 m, the standard 900 x 2100) printed by a
    // room name is not that room's size.
    const [short, long] = [a, b].sort((p, q) => p - q);
    const door = short <= 1.0 && long >= 2.0 && long <= 2.4;
    found.push({
      door,
      text: match[0], box: box(line.words.slice(start, end + 1)), width: a, length: b,
      restored: restored(match[1], match[2] ?? match[4], a) || restored(match[3], match[4] ?? match[2], b),
    });
  }
  return found;
}

function isRoomName(text: string): boolean {
  return text.split('/').every(part => NAME_WORDS.has(nameWord(part)));
}

/** Room names in one line: a room word, with the words that belong to it. */
function namesIn(line: Line): Span[] {
  const names: Span[] = [];
  const ws = line.words;
  for (let i = 0; i < ws.length; i += 1) {
    if (!isRoomName(ws[i].text)) continue;
    let j = i;
    while (j + 1 < ws.length) {
      const next = clean(ws[j + 1].text);
      const gap = ws[j + 1].x0 - ws[j].x1;
      if (gap > (ws[j].y1 - ws[j].y0) * 2.5) break;
      if (ws[j + 1].text === '/' && ws[j + 2] && isRoomName(ws[j + 2].text)
        && ws[j + 2].x0 - ws[j + 1].x1 <= (ws[j].y1 - ws[j].y0) * 2.5) {
        j += 2;
        continue;
      }
      if (isRoomName(ws[j + 1].text) || QUALIFIERS.has(next)) { j += 1; continue; }
      break;
    }
    const part = ws.slice(i, j + 1);
    // OCR often wraps a name in bits of the wall around it: "[BATHROOM|".
    const words = part.map((w) => w.text.replace(/^[[\]|({]+|[[\]|)}]+$/g, '').replace(/(?<=[A-Za-z])(\d+)$/, ' $1'));
    names.push({ text: words.join(' ').trim(), box: box(part) });
    i = j;
  }
  return names;
}

const titleCase = (s: string) =>
  s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bCup'D\b/g, "Cupboard").replace(/\bWc\b/, 'WC').replace(/\bTv\b/, 'TV');

/**
 * Words that can be label text. A wall or door swing read as one letter
 * comes back several times taller than the writing, and grouping it with
 * real words pulled a room's name onto the feet-and-inches line beside it.
 */
function labelWords(words: OcrWord[]): OcrWord[] {
  const ws = words.filter((w) => w.text.trim() && w.x1 > w.x0 && w.y1 > w.y0);
  const chars = (w: OcrWord) => w.text.replace(/[^A-Za-z0-9]/g, '').length;
  // Measured on real words only: specks from hatching would shrink it.
  const heights = ws.filter((w) => chars(w) >= 3).map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  if (!heights.length) return ws;
  const median = heights[Math.floor(heights.length / 2)];
  return ws.filter((w) => chars(w) > 2 || w.y1 - w.y0 <= median * 3);
}

const STACKED = new Set(['ROOM', 'AREA', 'SUITE']);

/**
 * Names printed over two lines, "DINING" with "ROOM" under it: a lone ROOM,
 * AREA or SUITE just below a name, and not part of another name, joins it.
 */
function allNames(lines: Line[]): Span[] {
  const names = lines.flatMap(namesIn);
  const inName = (w: OcrWord) => names.some(n => cx(w) >= n.box.x0 && cx(w) <= n.box.x1 && cy(w) >= n.box.y0 && cy(w) <= n.box.y1);
  const taken = new Set<OcrWord>();
  return names.map((name) => {
    const h = name.box.y1 - name.box.y0;
    const below = lines.flatMap(l => l.words).find(w => !taken.has(w) && STACKED.has(clean(w.text)) && !inName(w)
      && cy(w) - cy(name.box) >= h * 0.6 && cy(w) - cy(name.box) <= h * 1.8
      && cx(w) >= name.box.x0 - h && cx(w) <= name.box.x1 + h);
    if (!below) return name;
    taken.add(below);
    const text = `${name.text} ${below.text}`;
    return { text, box: box([name.box, below], text) };
  });
}

export function roomsFromWords(words: OcrWord[], image: { width: number; height: number }): LabelledRoom[] {
  const lines = toLines(labelWords(words));
  const sizes = withoutSchedules(lines.flatMap(dimensionsIn)).filter((size) => !size.door);
  return pairWithNames(allNames(lines), sizes, lines)
    .map(({ name, size }) => ({
      name: titleCase(name.text),
      width: size.width,
      length: size.length,
      at: { x: cx(name.box) / image.width, y: cy(name.box) / image.height },
    }))
    .sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
}

/** Every room name printed on the plan and where it sits (fraction of the image), sized or not. */
export function roomNamesFromWords(words: OcrWord[], image: { width: number; height: number }): Array<{ name: string; at: { x: number; y: number } }> {
  return allNames(toLines(labelWords(words)))
    .map((name) => ({ name: titleCase(name.text), at: { x: cx(name.box) / image.width, y: cy(name.box) / image.height } }));
}

const AREA = /^(\d{1,3}(?:[.,]\d{1,3})?)\s*(?:m²|m2|sqm|sq\.?\s?m)$/i;

/** Floor areas in one line: "11,972m²", "17.5 m2". A drawing program's room stamp. */
function areasIn(line: Line): Array<Span & { area: number }> {
  const found: Array<Span & { area: number }> = [];
  line.words.forEach((w, i) => {
    // The unit is sometimes its own word: "17.5" "m²".
    const next = line.words[i + 1];
    const joined = next && /^(m²|m2|sqm)$/i.test(next.text.trim()) ? `${w.text}${next.text}` : w.text;
    const match = joined.trim().match(AREA);
    if (!match || inProse(line, i, joined !== w.text ? i + 1 : i)) return;
    // A comma here is a decimal comma: no room is thousands of square metres.
    const area = Number(match[1].replace(',', '.'));
    if (area >= 1 && area <= 150) found.push({ text: joined, box: next && joined !== w.text ? box([w, next]) : w, area });
  });
  return found;
}

export type LabelledArea = { name: string; area: number; at: { x: number; y: number } };

/**
 * Room names with a printed floor area instead of a size — how ArchiCAD and
 * similar programs stamp rooms ("BEDROOM 2 / 11,97 m²"). Most of the PDF plans
 * uploaded in October 2026 were labelled this way. Used to check a scan, not
 * to make rooms: an area alone does not say the room's shape.
 */
export function areasFromWords(words: OcrWord[], image: { width: number; height: number }): LabelledArea[] {
  const lines = toLines(labelWords(words));
  return pairWithNames(allNames(lines), lines.flatMap(areasIn), lines)
    .map(({ name, size }) => ({ name: titleCase(name.text), area: size.area, at: { x: cx(name.box) / image.width, y: cy(name.box) / image.height } }))
    .sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
}

/**
 * Each printed figure goes to the room name just above it, or beside it on its line.
 * Figures printed as written are placed first. One that needed a decimal point
 * put back may be an imperial size whose feet and inch marks OCR dropped
 * ("8'4 x 6'5" read as "84x65", a 55 m² bathroom), so it only goes to a room
 * no written size claimed.
 */
function pairWithNames<T extends Span & { restored?: boolean }>(names: Span[], sizes: T[], lines: Line[]): Array<{ name: Span; size: T }> {
  // The height of the label text itself. Averaging every line let the specks
  // a reader picks out of walls and hatching shrink it, and a size printed a
  // normal line below its name then looked too far away to belong to it.
  const labelHeights = [...names, ...sizes].map((span) => span.box.y1 - span.box.y0).sort((a, b) => a - b);
  const lineHeight = labelHeights.length
    ? labelHeights[Math.floor(labelHeights.length / 2)]
    : lines.length ? lines.reduce((s, l) => s + l.h, 0) / lines.length : 20;

  const used = new Set<number>();
  const pairs: Array<{ name: Span; size: T }> = [];
  const order = [...sizes].sort((a, b) => Number(!!a.restored) - Number(!!b.restored) || cy(a.box) - cy(b.box));
  for (const size of order) {
    let best = -1;
    let bestScore = Infinity;
    names.forEach((name, i) => {
      if (used.has(i)) return;
      const dy = cy(size.box) - cy(name.box);
      const dx = Math.abs(cx(size.box) - cx(name.box));
      const sameLine = Math.abs(dy) < lineHeight * 0.6;
      if (!sameLine && (dy <= 0 || dy > lineHeight * 4.5)) return;
      if (dx > Math.max(name.box.x1 - name.box.x0, size.box.x1 - size.box.x0) * 1.6 + lineHeight * 2) return;
      const score = (sameLine ? lineHeight : dy) + dx * 0.5;
      if (score < bestScore) { bestScore = score; best = i; }
    });
    if (best < 0) continue;
    used.add(best);
    pairs.push({ name: names[best], size });
  }
  return pairs;
}
