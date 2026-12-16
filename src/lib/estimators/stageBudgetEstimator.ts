import { generateBOQFromBasics, laborQuantitiesFor } from '@/lib/calculations';
import { ADD_LATER_ITEMS, type AddLaterId } from './addLater';
import type { RoofCovering, RoofShape } from '@/lib/calculations/roofingOptions';
import { LABOR_SUBSTAGES, formatLaborRate, isLaborCategory, laborLines, laborRateFor, laborSubstageFor, type LaborRates, type LaborSubstageId } from '@/lib/calculations/laborSubstages';
import type { LocationType } from '@/lib/calculations/assumptions';
import type { BrickType, CementType, GeneratedBOQItem } from '@/lib/vision/types';

const STAGE_ORDER = [
  { id: 'substructure', label: 'Site Preparation & Foundation' },
  { id: 'superstructure', label: 'Structural Walls & Frame' },
  { id: 'roofing', label: 'Roofing' },
  // Plumbing & Electrical is its own stage in the full BOQ; on this quick
  // check it is part of the interior, shown as a line inside it (owner's
  // choice, 2026-10-18), so the list stays short.
  { id: 'finishing', label: 'Interior & Finishing' },
  { id: 'exterior', label: 'External Work' },
] as const;

export type StageId = (typeof STAGE_ORDER)[number]['id'];

/**
 * Where each stage stands. People in Zimbabwe often build over years, so a
 * budget may start after the walls are up ('built'), or leave the boundary
 * wall for later ('skip'). Neither is counted; a built stage reads as done.
 */
export type StageStatus = 'build' | 'built' | 'skip';
export const STAGE_IDS: StageId[] = STAGE_ORDER.map((stage) => stage.id);

export type StageReachInput = {
  budgetUsd: number;
  floorAreaM2: number;
  storeys?: 1 | 2;
  roomCount?: number;
  wallHeightM?: number;
  brickTypes?: BrickType[];
  cementTypes?: CementType[];
  locationType?: LocationType;
  roofCovering?: RoofCovering;
  roofShape?: RoofShape;
  /** Adds each stage's labour, priced by trade (laborSubstages.ts), to its cost. */
  includeLabor?: boolean;
  /** The user's own labour rates by trade; missing ones use the defaults. */
  laborRates?: LaborRates;
  /** Stages left out of the budget. Missing means 'build'. */
  stageStatus?: Partial<Record<StageId, StageStatus>>;
  /**
   * "Add later" items (addLater.ts) the person has ticked to count now. The
   * rest are left out of the totals, labour included, and listed separately.
   */
  addLater?: AddLaterId[];
};

export type StageReachRow = {
  id: StageId;
  label: string;
  /** What the stage is made of, where it has distinct parts (the interior's plumbing and electrical). */
  parts?: Array<{ label: string; usd: number }>;
  deferred: boolean;
  /** This or an earlier selected stage still needs a quote. */
  quotesPending: boolean;
  quotes: string[];
  stageCostUsd: number;
  cumulativeCostUsd: number;
  affordable: boolean;
  coveragePercent: number;
  status: StageStatus;
};

export type StageReachResult = {
  /** Coverage is of this priced subtotal only while quotes are outstanding. */
  estimatedTotalUsd: number;
  quotes: string[];
  funding: 'quotes' | 'deferred' | 'short' | 'materials' | 'selected' | 'move-in' | 'full';
  /** The materials and labour inside estimatedTotalUsd. */
  materialsUsd: number;
  laborUsd: number;
  budgetUsd: number;
  coveragePercent: number;
  reachableStageId: StageId | null;
  reachableStageLabel: string;
  rows: StageReachRow[];
  /** Labour by trade, for explaining the labour figure: its rate as people read it ("$7.40/m² of floor"), cost and cost per m² of floor. */
  laborByTrade: Array<{ id: LaborSubstageId; label: string; rate: number; rateLabel: string; usd: number; perM2: number }>;
  /** Parts people often add after moving in, each with its cost (labour included) and whether it is counted. */
  addLater: Array<{ id: AddLaterId; label: string; why: string; usd: number; included: boolean; quotes: string[] }>;
  /** What the unticked "add later" items would add to the total. */
  addLaterUsd: number;
};

/**
 * Rooms in a typical house of this size, when nobody has said: one per 17 m²
 * (a 120 m² 3-bed has 3 bedrooms, lounge, kitchen, bathroom and toilet: 7).
 * Inside walls are estimated from it, so too few rooms means too few walls;
 * it was one per 28 m², 4 rooms and 12 m of inside wall for 120 m².
 */
export function typicalRoomCount(floorAreaM2: number): number {
  return Math.max(4, Math.round(floorAreaM2 / 17));
}

function clampPositive(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return value;
}

/** Rounding a partial stage up to 100% would hide a remaining shortfall. */
export function displayCoverage(percent: number): number {
  return percent >= 100 ? 100 : Math.max(0, Math.min(99, Math.round(percent)));
}

export const fundingLabels = {
  quotes: 'Quotes needed',
  deferred: 'All items deferred',
  short: 'Partial coverage',
  materials: 'Selected materials covered',
  selected: 'Selected work covered',
  'move-in': 'Move-in costs covered',
  full: 'Full build covered',
} satisfies Record<StageReachResult['funding'], string>;

function money(value: number) {
  return Math.round(value * 100) / 100;
}

export function isPricedLine(line: { unitPriceUsd: number; totalUsd: number }) {
  return Number.isFinite(line.unitPriceUsd) && line.unitPriceUsd > 0 &&
    Number.isFinite(line.totalUsd) && line.totalUsd > 0;
}

// Allocate extras out of the generated lines. Only a shared trade needs
// splitting (e.g. a bath gets its share of the plumbing allowance).
function splitExtras(
  materials: GeneratedBOQItem[],
  trades: Map<string, GeneratedBOQItem>,
  floorAreaM2: number,
  input: StageReachInput,
) {
  const deferredLabor = new Map<LaborSubstageId, number>();
  const deferredMaterials = new Set<GeneratedBOQItem>();
  const addLater: StageReachResult['addLater'] = [];
  for (const entry of ADD_LATER_ITEMS) {
    const items = materials.filter(entry.matches);
    if (!items.length) continue;
    const included = input.addLater?.includes(entry.id) ?? false;
    if (!included) items.forEach(item => deferredMaterials.add(item));
    const quotes = items.filter(item => !isPricedLine(item)).map(item => item.materialName);
    let usd = items.filter(isPricedLine).reduce((sum, item) => sum + item.totalUsd, 0);
    const shares = input.includeLabor
      ? laborLines(items, laborQuantitiesFor(items, floorAreaM2), input.laborRates)
      : [];
    for (const share of shares) {
      const line = trades.get(`labor-${share.id}`);
      if (!line || !isPricedLine(line)) {
        if (share.rate > 0) quotes.push(`Labour — ${share.label}`);
        continue;
      }
      const shared = materials.some(item => !entry.matches(item) && laborSubstageFor(item) === share.id);
      const amount = shared ? Math.min(line.totalUsd, share.usd) : line.totalUsd;
      usd += amount;
      if (!included) deferredLabor.set(share.id, (deferredLabor.get(share.id) ?? 0) + amount);
    }
    addLater.push({ id: entry.id, label: entry.label, why: entry.why, usd: money(usd), included, quotes });
  }
  return { addLater, deferredMaterials, deferredLabor };
}

export function estimateStageReach(input: StageReachInput): StageReachResult {
  const budgetUsd = clampPositive(input.budgetUsd, 0);
  const floorAreaM2 = clampPositive(input.floorAreaM2, 120);
  const roomCount = clampPositive(input.roomCount ?? typicalRoomCount(floorAreaM2), 4);
  const wallHeightM = clampPositive(input.wallHeightM ?? 2.7, 2.7);
  const brickType = (input.brickTypes && input.brickTypes.length > 0) ? input.brickTypes[0] : 'common';
  const cementType = (input.cementTypes && input.cementTypes.length > 0) ? input.cementTypes[0] : 'cement_325';
  const locationType = input.locationType ?? 'urban';

  const generatedItems = generateBOQFromBasics({
    floorArea: floorAreaM2,
    storeys: input.storeys,
    roomCount,
    wallHeight: wallHeightM,
    brickTypes: [brickType],
    cementTypes: [cementType],
    scope: 'full_house',
    includeLabor: Boolean(input.includeLabor),
    laborRates: input.laborRates,
    locationType,
    roofCovering: input.roofCovering,
    roofShape: input.roofShape,
  });

  const statusOf = (id: StageId): StageStatus => input.stageStatus?.[id] ?? 'build';
  const materials = generatedItems.filter(item => !isLaborCategory(item.category) && item.quantity > 0);
  const trades = new Map(generatedItems.filter(item => isLaborCategory(item.category)).map(item => [item.materialId, item]));
  const selectedMaterials = materials.filter(item =>
    statusOf(item.category === 'services' ? 'finishing' : item.category as StageId) === 'build'
  );
  const { addLater, deferredMaterials, deferredLabor } = splitExtras(selectedMaterials, trades, floorAreaM2, input);
  const laborByTrade: StageReachResult['laborByTrade'] = [];
  let materialsUsd = 0;
  let laborUsd = 0;
  let cumulative = 0;
  let quotesPending = false;

  const rows = STAGE_ORDER.map(({ id, label }): StageReachRow => {
    const status = statusOf(id);
    const counts = status === 'build';
    const belongs = (category: string) => category === id || (id === 'finishing' && category === 'services');
    const stageMaterials = materials.filter(item => belongs(item.category));
    const current = stageMaterials.filter(item => !deferredMaterials.has(item));
    const quotes = new Set<string>();
    let materialCost = 0;
    let laborCost = 0;
    let services = 0;
    for (const item of current) {
      if (!isPricedLine(item)) {
        if (counts) quotes.add(item.materialName);
        continue;
      }
      materialCost += item.totalUsd;
      if (item.category === 'services') services += item.totalUsd;
    }

    if (input.includeLabor) {
      for (const trade of LABOR_SUBSTAGES.filter(trade => belongs(trade.stage))) {
        const line = trades.get(`labor-${trade.id}`);
        const rate = laborRateFor(trade.id, input.laborRates);
        const needed = current.some(item => laborSubstageFor(item) === trade.id);
        if (!needed && stageMaterials.some(item => laborSubstageFor(item) === trade.id)) continue;
        if (!line || !isPricedLine(line)) {
          if (counts && rate > 0 && (line || needed)) quotes.add(line?.materialName ?? `Labour — ${trade.label}`);
          continue;
        }
        const usd = money(Math.max(0, line.totalUsd - (deferredLabor.get(trade.id) ?? 0)));
        laborCost += usd;
        if (trade.stage === 'services') services += usd;
        if (counts && usd > 0) {
          laborByTrade.push({ id: trade.id, label: trade.label, rate, rateLabel: formatLaborRate(trade.id, rate), usd, perM2: usd / floorAreaM2 });
        }
      }
    }

    const stageCostUsd = money(materialCost + laborCost);
    const deferred = counts && stageMaterials.length > 0 && current.length === 0 && !quotes.size && stageCostUsd === 0;
    if (counts && !stageMaterials.length && !quotes.size) quotes.add(label);
    const start = cumulative;
    if (counts) {
      materialsUsd = money(materialsUsd + materialCost);
      laborUsd = money(laborUsd + laborCost);
      cumulative = money(cumulative + stageCostUsd);
      quotesPending ||= quotes.size > 0;
    }
    // A quote leaves the cost of reaching this and subsequent stages unknown.
    const affordable = status === 'built' || (counts && !quotesPending && budgetUsd >= cumulative);
    const coveragePercent = status === 'built' || deferred ? 100
      : !counts || !stageCostUsd ? 0
      : budgetUsd >= cumulative ? 100
      : Math.max(0, (budgetUsd - start) / stageCostUsd * 100);
    return {
      id, label, status, deferred, quotesPending: counts && quotesPending, quotes: [...quotes],
      stageCostUsd, cumulativeCostUsd: cumulative, affordable, coveragePercent,
      ...(services > 0 ? { parts: [
        { label: 'Finishes', usd: money(stageCostUsd - services) },
        { label: 'Plumbing & electrical', usd: money(services) },
      ] } : {}),
    };
  });

  const deferred = addLater.filter(item => !item.included);
  const addLaterUsd = money(deferred.reduce((sum, item) => sum + item.usd, 0));
  const quotes = [...new Set(rows.flatMap(row => row.quotes))];
  const estimatedTotalUsd = cumulative;
  const coveragePercent = estimatedTotalUsd > 0
    ? Math.min(100, (budgetUsd / estimatedTotalUsd) * 100)
    : quotes.length ? 0 : 100;
  const funding = quotes.length ? 'quotes'
    : !estimatedTotalUsd ? 'deferred'
    : budgetUsd < estimatedTotalUsd ? 'short'
    : !input.includeLabor ? 'materials'
    : rows.some(row => row.status !== 'build') ? 'selected'
    : deferred.length ? 'move-in' : 'full';

  const reached = rows.findLast(row => row.status === 'build' && row.affordable && row.stageCostUsd > 0);

  return {
    estimatedTotalUsd,
    quotes,
    funding,
    materialsUsd,
    laborUsd,
    budgetUsd,
    coveragePercent,
    reachableStageId: reached?.id ?? null,
    reachableStageLabel: reached?.label ?? 'No stage completed',
    rows,
    laborByTrade,
    addLater,
    addLaterUsd,
  };
}

/** Stage choices as link parameters: ?done=substructure,superstructure&later=exterior. */
export function stageStatusToParams(status: Partial<Record<StageId, StageStatus>>): Record<string, string> {
  const pick = (value: StageStatus) => STAGE_IDS.filter((id) => status[id] === value).join(',');
  const params: Record<string, string> = {};
  if (pick('built')) params.done = pick('built');
  if (pick('skip')) params.later = pick('skip');
  return params;
}

export function stageStatusFromParams(params: URLSearchParams): Partial<Record<StageId, StageStatus>> {
  const status: Partial<Record<StageId, StageStatus>> = {};
  const read = (key: string, value: StageStatus) => {
    for (const id of (params.get(key) ?? '').split(',')) {
      if ((STAGE_IDS as string[]).includes(id)) status[id as StageId] = value;
    }
  };
  read('done', 'built');
  read('later', 'skip');
  // At least one stage has to be left to build.
  return STAGE_IDS.every((id) => status[id]) ? {} : status;
}
