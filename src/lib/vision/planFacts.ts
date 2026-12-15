import type { WrongSheet } from './planFailure';

// ─── Facts a plan states about itself ────────────────────────────────────────
// Drawings often print the house's floor area in the title ("GROUND FLOOR PLAN
// (area=90sqm)", "TOTAL FLOOR AREA: 120 m²"). Adding up the rooms misses the
// walls and any room the reader skipped: on real uploads the same 90 m² plan
// came back as 69, 71 and 87 m². A stated total is exact, so it is used for
// the slab, roof and labour when the plan gives one.
//
// A stair means more than one floor. The BOQ prices one floor, so a plan with
// a stair is flagged for review rather than quietly priced at half its size
// (a real 270 m² two-storey upload came back as 129 m², then 55 m²).

const AREA_UNIT = String.raw`(?:sq\.?\s*m(?:etres?|eters?)?|sqm|m²|m2|square\s*met(?:re|er)s?)`;
const NUMBER = String.raw`(\d{1,4}(?:[.,]\d{1,2})?)`;

/** "area=90sqm", "Floor area: 120 m²", "TOTAL AREA 145,5 m2", "Gross area = 210 sq m". */
// Not the stand, roof or a wall: "Stand area 600 m²" is the plot.
// Check text before the entire match, including labels such as "site total
// area" and "roof plan area". A lookbehind on "area" alone misses both.
const OTHER_AREA = /\b(?:stand|plot|site|erf|land|yard|garden|paving|roof|wall|window|room|living|garage|parking|balcony|veranda[h]?)\b(?:[ \t-]+(?:total|gross|floor|plan|surface|covered))*[ \t-]*$/i;
const STATED_AREA = new RegExp(String.raw`\b(total|gross|floor|plinth|built[\s-]*up|house|building)?\s*(?:floor\s+)?area\s*(?:[:=]|is)?\s*${NUMBER}\s*${AREA_UNIT}(?![a-z])`, 'gi');

/** Smallest and largest whole-house areas worth believing. */
const MIN_HOUSE_M2 = 20;
const MAX_HOUSE_M2 = 2000;

/**
 * The floor area a plan states for the whole house, or null.
 *
 * Room stamps also say "Area: 11.97 m²", so a figure only counts when it is at
 * least as large as the rooms read add up to (less a little for rounding).
 * Explicit floor labels outrank bare area stamps. Within each group the largest wins.
 */
export function statedFloorArea(text: string, roomAreaM2: number): number | null {
  let best: number | null = null;
  let bestPriority = -1;
  for (const match of text.matchAll(STATED_AREA)) {
    if (OTHER_AREA.test(text.slice(Math.max(0, match.index - 80), match.index))) continue;
    const value = Number(match[2].replace(',', '.'));
    if (!Number.isFinite(value) || value < MIN_HOUSE_M2 || value > MAX_HOUSE_M2) continue;
    if (value < roomAreaM2 * 0.9) continue;
    const priority = match[1] ? 1 : 0;
    if (priority > bestPriority || (priority === bestPriority && (best === null || value > best))) {
      best = value;
      bestPriority = priority;
    }
  }
  return best;
}

const STAIR = /\bstair(?:s|case|way|well)?\b/i;
const UPPER_FLOOR = /\b(?:first|upper|second)\s+floor\b|\bdouble[\s-]*stor(?:e)?y\b/i;

/** True when the plan's words or room names show more than one floor. */
export function looksMultiStorey(text: string, roomNames: string[]): boolean {
  return STAIR.test(text) || UPPER_FLOOR.test(text) || roomNames.some((name) => STAIR.test(name) || UPPER_FLOOR.test(name));
}

// ─── Drawings that are not floor plans ───────────────────────────────────────
// People also upload the other sheets of a drawing set: on the first night of
// ads, a septic tank detail and an engineer's column schedule. The readers
// spent their whole 52 s on each and answered "took too long". A PDF says
// what it is in its text, so these are turned back at once with a pointer to
// the right page. Only when the text names no room at all and clearly names
// something else: some real plans carry their room names as drawn lines, not
// text, and must still be read.

const ROOM_NAME = /\b(?:lounge|living|sitting|dining|kitchen|bed(?:room|rm)?s?|bath(?:room)?|toilet|w\.?c|shower|en[\s-]?suite|study|office|garage|verand(?:ah?)|patio|porch|passage|corridor|hall|store|pantry|laundry|scullery|foyer|lobby|family)\b/i;

const OTHER_DRAWINGS: { kind: WrongSheet; pattern: RegExp }[] = [
  { kind: 'septic', pattern: /\b(?:septic|soak\s?away|absorption\s+pit)\b/i },
  { kind: 'structural', pattern: /\b(?:col(?:umn)?s?\s*(?:c\d|r\.?c\.?|detail|schedule)|r\.?c\.?\s+detail|reinforcement|\d+y1[0-6]\b|y1[0-6][-\s]\d|links?\b.*\bspacing|footing\s+schedule|bar\s+bending)/i },
  { kind: 'elevations', pattern: /\b(?:elevations?|sections?)\b/i },
];

/**
 * How much a PDF page's text looks like a floor plan: the rooms named on it,
 * and a little more for a "floor plan" title. 0 for a page that names no
 * room (a cover, a site plan, a quotation).
 */
export function floorPlanPageScore(text: string): number {
  const names = text.match(new RegExp(ROOM_NAME.source, 'gi'))?.length ?? 0;
  if (names === 0) return 0;
  return names + (/\bground\s+floor\s+plan\b/i.test(text) ? 3 : /\bfloor\s+plan\b/i.test(text) ? 1 : 0);
}

/**
 * The page of a drawing set to read (counted from 1): the one that looks most
 * like a floor plan, the earlier on a tie, so a ground floor comes before the
 * first floor. The first page when no page names a room, as a scan has no text.
 */
export function pickFloorPlanPage(pageTexts: string[]): number {
  let best = 0;
  let bestScore = 0;
  pageTexts.forEach((text, index) => {
    const score = floorPlanPageScore(text);
    if (score > bestScore) { best = index; bestScore = score; }
  });
  return best + 1;
}

/** Which other sheet of a drawing set this is; null if it may be a floor plan. */
export function otherDrawingKind(text: string): WrongSheet | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 20 || ROOM_NAME.test(text)) return null;
  return OTHER_DRAWINGS.find((drawing) => drawing.pattern.test(text))?.kind ?? null;
}

/** Why this sheet is not a floor plan, in words for the person; null if it may be one. */
export function notAFloorPlan(text: string): string | null {
  const kind = otherDrawingKind(text);
  if (kind === 'septic') return 'This looks like a septic tank drawing, not a house floor plan. For a septic tank estimate, use Quick Projects → Septic. For the house, upload the floor plan page, the one with the rooms.';
  if (kind === 'structural') return "This looks like an engineer's structural drawing (columns or reinforcement), not a floor plan. Upload the floor plan page, the one with the room names and sizes.";
  if (kind === 'elevations') return 'This page shows the outside views or sections of the house, not the floor plan. Upload the floor plan page, the one with the room names and sizes.';
  return null;
}
