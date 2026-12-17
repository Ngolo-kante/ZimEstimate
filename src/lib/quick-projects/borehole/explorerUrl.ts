import { parseBudgetInput } from '@/lib/estimators/budgetInput';
import { formatQuantity, formatUsdAmount } from '@/lib/format';
import { BOREHOLE_PRICES as P, LOCATION_DEFAULTS, boreholeAreaType } from './catalog';
import {
  fitBoreholeToBudget, getCasingExtras, getCasingLabel, getDrillingCost, getPumpPrice,
  getPumpSetCost, getSurveyCost, getTankCost, getTransportCost,
  type CasingGrade, type PumpType, type TankSize,
} from './pricing';

/**
 * The Borehole Budget Explorer's choices, as a link.
 *
 * Share used to send the page's bare address, so whoever opened the WhatsApp
 * message got a fresh $5,000 explorer rather than the borehole being shown to
 * them. Same approach as the solar explorer's links: everything the estimate
 * depends on goes in the query string, and decoding drops anything the
 * explorer cannot actually show, leaving its own default.
 */

export const BOREHOLE_CARD_IDS = ['drilling', 'casing', 'pump', 'tank', 'services', 'permits', 'transport'] as const;
export type BoreholeCardId = (typeof BOREHOLE_CARD_IDS)[number];

export interface BoreholeExplorerState {
  budget: number;
  depth: number;
  purpose: 'domestic' | 'commercial';
  location: string;
  enabledCards: Record<BoreholeCardId, boolean>;
  pumpType: PumpType;
  casingGrade: CasingGrade;
  tankSize: TankSize;
  useCombo: boolean;
  /**
   * Whether the components were chosen by hand. A link must carry it: without
   * it the recipient's explorer would re-fit pump, casing and tank to the
   * budget and quietly show a different borehole from the one shared.
   */
  userPickedComponents: boolean;
}

const PUMPS: PumpType[] = ['solar', 'hybrid', 'electric', 'hand'];
const CASINGS: CasingGrade[] = ['class_6', 'class_9', 'class_10'];
const TANKS: TankSize[] = ['2000', '2500', '5000', '10000', 'none'];

// The depth slider's own range and step.
export const MIN_DEPTH = 20;
export const MAX_DEPTH = 160;
const DEPTH_STEP = 5;

export const BOREHOLE_EXPLORER_DEFAULTS: Pick<BoreholeExplorerState, 'depth' | 'purpose' | 'location' | 'enabledCards'> = {
  depth: 40,
  purpose: 'domestic',
  location: 'other',
  enabledCards: { drilling: true, casing: true, pump: true, tank: true, services: true, permits: true, transport: true },
};

export function encodeBoreholeExplorerState(state: BoreholeExplorerState): URLSearchParams {
  const params = new URLSearchParams();
  params.set('mode', 'borehole');
  params.set('budget', String(Math.round(state.budget)));
  params.set('depth', String(state.depth));
  params.set('purpose', state.purpose);
  params.set('location', state.location);
  params.set('parts', BOREHOLE_CARD_IDS.filter((id) => state.enabledCards[id]).join(','));
  if (state.userPickedComponents) {
    params.set('pump', state.pumpType);
    params.set('casing', state.casingGrade);
    params.set('tank', state.tankSize);
    params.set('combo', state.useCombo ? '1' : '0');
  }
  return params;
}

export function decodeBoreholeExplorerState(params: URLSearchParams): Partial<BoreholeExplorerState> {
  const decoded: Partial<BoreholeExplorerState> = {};

  const { amount } = parseBudgetInput(params.get('budget') ?? '', 'whole');
  if (amount !== null) decoded.budget = amount;

  const depth = Number(params.get('depth'));
  if (params.get('depth') !== null && Number.isFinite(depth)) {
    // Snapped to the slider, so a hand-edited link cannot show a depth the
    // slider itself could never reach.
    const clamped = Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, depth));
    decoded.depth = Math.round(clamped / DEPTH_STEP) * DEPTH_STEP;
  }

  const purpose = params.get('purpose');
  if (purpose === 'domestic' || purpose === 'commercial') decoded.purpose = purpose;

  const location = params.get('location');
  if (location && Object.hasOwn(LOCATION_DEFAULTS, location)) decoded.location = location;

  const parts = params.get('parts');
  if (parts !== null) {
    const on = new Set(parts.split(',').map((part) => part.trim()));
    decoded.enabledCards = Object.fromEntries(
      BOREHOLE_CARD_IDS.map((id) => [id, on.has(id)]),
    ) as Record<BoreholeCardId, boolean>;
  }

  // Components travel together and only when they were chosen by hand; a
  // partial set would leave the explorer re-fitting the rest around them.
  const pump = params.get('pump');
  const casing = params.get('casing');
  const tank = params.get('tank');
  const combo = params.get('combo');
  if (
    PUMPS.includes(pump as PumpType) &&
    CASINGS.includes(casing as CasingGrade) &&
    TANKS.includes(tank as TankSize) &&
    (combo === '0' || combo === '1')
  ) {
    decoded.pumpType = pump as PumpType;
    decoded.casingGrade = casing as CasingGrade;
    decoded.tankSize = tank as TankSize;
    decoded.useCombo = combo === '1';
    decoded.userPickedComponents = true;
  }

  return decoded;
}

export function fitBoreholeExplorer({ budget, depth, purpose, location }: Pick<BoreholeExplorerState, 'budget' | 'depth' | 'purpose' | 'location'>) {
  return fitBoreholeToBudget({
    budget, depth, purpose, location, areaType: boreholeAreaType(location),
    councilFee: LOCATION_DEFAULTS[location].councilFee,
  });
}

// The fit picks equipment for the whole job. Price only the rows left on,
// including the tests and flushing that are outside the fitter's subtotal.
export function boreholeExplorerCosts({
  depth, purpose, location, enabledCards, casingGrade, pumpType, tankSize, useCombo,
}: Omit<BoreholeExplorerState, 'budget' | 'userPickedComponents'>) {
  const diameter = purpose === 'domestic' ? '140mm' : '180mm';
  const tank = getTankCost(tankSize, useCombo);
  const costs = {
    drilling: enabledCards.drilling ? getDrillingCost(depth) : 0,
    casing: enabledCards.casing ? getCasingExtras(casingGrade, diameter).total : 0,
    pump: enabledCards.pump ? getPumpSetCost(pumpType, depth, purpose) : 0,
    tank: enabledCards.tank ? tank.cost : 0,
    services: enabledCards.services
      ? getSurveyCost(boreholeAreaType(location)) + P.borehole_flushing + P.yield_test + P.water_test_bacteriological
      : 0,
    permits: enabledCards.permits ? P.zinwa_permit_gw1 + LOCATION_DEFAULTS[location].councilFee : 0,
    transport: enabledCards.transport ? getTransportCost(location) : 0,
  };
  return {
    ...costs,
    totalAllocated: BOREHOLE_CARD_IDS.reduce((sum, id) => sum + costs[id], 0),
    pumpDesc: getPumpPrice(pumpType, depth).desc,
    tankDesc: tank.desc,
    casingLabel: getCasingLabel(casingGrade),
  };
}

const PUMP_LABELS: Record<PumpType, string> = {
  solar: 'Solar pump',
  hybrid: 'Hybrid AC/DC pump',
  electric: 'Electric pump',
  hand: 'Hand pump',
};

export function boreholeShareSummary(options: Partial<BoreholeExplorerState> & { budget: number }) {
  const state = { ...BOREHOLE_EXPLORER_DEFAULTS, ...options };
  const { budget, depth, location, enabledCards, purpose } = state;
  const components = state.userPickedComponents && state.pumpType && state.casingGrade && state.tankSize && state.useCombo !== undefined
    ? { pumpType: state.pumpType, casingGrade: state.casingGrade, tankSize: state.tankSize, useCombo: state.useCombo }
    : fitBoreholeExplorer(state);
  const costs = boreholeExplorerCosts({ ...state, ...components });
  const { totalAllocated } = costs;
  const over = totalAllocated > budget ? ` · ${formatUsdAmount(totalAllocated - budget, true)} over budget` : '';
  const place = location === 'other' ? 'Zimbabwe' : location.charAt(0).toUpperCase() + location.slice(1);
  const lines = [`${formatUsdAmount(totalAllocated, true)} allocated${over} · ${place}`];

  const drilling = [];
  if (costs.drilling) drilling.push(`${depth} m drilling`);
  // Standard casing is only supplied with drilling. An upgrade costs extra.
  if (costs.casing || (enabledCards.casing && costs.drilling)) {
    const diameter = purpose === 'domestic' ? '140' : '180';
    drilling.push(`${diameter} mm ${costs.casingLabel.split(' — ')[0]} casing${costs.casing ? ' upgrade' : ''}`);
  }
  if (drilling.length) lines.push(drilling.join(' · '));

  const equipment = [];
  if (costs.pump) equipment.push(PUMP_LABELS[components.pumpType]);
  if (costs.tank) {
    const combo = components.useCombo && ['5000', '10000'].includes(components.tankSize);
    equipment.push(`${formatQuantity(Number(components.tankSize), 'L')} tank + stand${combo ? ' combo' : ''}`);
  }
  if (equipment.length) lines.push(equipment.join(' · '));

  const extras = [];
  if (costs.services) extras.push('Survey & tests');
  if (costs.permits) extras.push('Permits');
  if (costs.transport) extras.push('Transport');
  if (extras.length) lines.push(extras.join(' · '));
  if (!totalAllocated) lines.push('No work allocated');

  return { headline: `Borehole budget of ${formatUsdAmount(budget, true)}`, lines };
}
