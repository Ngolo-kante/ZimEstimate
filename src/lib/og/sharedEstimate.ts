import { allocateBudget } from '@/lib/quick-projects/solar/allocateBudget';
import { ROOF_COVERINGS, ROOF_SHAPES, type RoofCovering, type RoofShape } from '@/lib/calculations/roofingOptions';
import { BACKUP_LOADS, backupHours, describeBackup } from '@/lib/quick-projects/solar/backupHours';
import { BATTERY_BRANDS, INVERTER_BRANDS, PANEL_BRANDS } from '@/lib/quick-projects/solar/catalog';
import { decodeSolarExplorerState, SOLAR_EXPLORER_DEFAULTS } from '@/lib/quick-projects/solar/explorerUrl';
import { decodeBoreholeExplorerState } from '@/lib/quick-projects/borehole/explorerUrl';
import { fitBoreholeToBudget, getCasingLabel, type PumpType } from '@/lib/quick-projects/borehole/pricing';
import { LOCATION_DEFAULTS, boreholeAreaType } from '@/lib/quick-projects/borehole/catalog';
import { addLaterFromParam } from '@/lib/estimators/addLater';
import { displayCoverage, estimateStageReach, fundingLabels, stageStatusFromParams } from '@/lib/estimators/stageBudgetEstimator';
import {
  HOUSE_DEFAULTS,
  HOUSE_LOCATIONS,
  HOUSE_LOCATION_LABELS,
  HOUSE_PROFILES,
  type HouseLocation,
  type HouseProfile,
  brickFromParam,
  floorsFromParam,
} from '@/lib/estimators/houseBudgetOptions';

/**
 * What a shared Budget Estimator link says, in a few lines.
 *
 * Used for the link preview WhatsApp shows before anyone taps: the card image
 * and the title and description beside it. Every figure comes from the same
 * calculation, options and defaults the page uses for the same link, so the
 * card cannot promise a different estimate from the one that opens.
 *
 * Returns null when the link describes no particular estimate; the site's
 * normal preview is used then.
 */

export interface SharedEstimateSummary {
  /** Small label above the headline, e.g. "SOLAR". */
  kicker: string;
  headline: string;
  /** Two or three short facts. */
  lines: string[];
  /** One sentence for the preview's description text. */
  description: string;
  /** The card's button. Defaults to "Open and adjust" — right for an explorer, not for a read-only estimate. */
  cta?: string;
}

const usd = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;

const PUMP_LABELS: Record<PumpType, string> = {
  solar: 'Solar pump',
  hybrid: 'Hybrid AC/DC pump',
  electric: 'Electric pump',
  hand: 'Hand pump',
};

const placeName = (location: string) =>
  location === 'other' ? 'Zimbabwe' : location.charAt(0).toUpperCase() + location.slice(1);

function summariseSolar(params: URLSearchParams): SharedEstimateSummary | null {
  const shared = decodeSolarExplorerState(params);
  if (shared.budget === undefined) return null;
  const state = { ...SOLAR_EXPLORER_DEFAULTS, ...shared, budget: shared.budget };

  const panel = PANEL_BRANDS.find((b) => b.brand === state.panelBrand) ?? PANEL_BRANDS[1];
  const inverter = INVERTER_BRANDS.find((b) => b.brand === state.inverterBrand) ?? INVERTER_BRANDS[0];
  const battery = BATTERY_BRANDS.find((b) => b.brand === state.batteryBrand) ?? BATTERY_BRANDS[2];

  const result = allocateBudget({
    totalBudget: state.budget,
    panelBrand: panel,
    inverterBrand: inverter,
    batteryBrand: battery,
    enabledCards: state.enabledCards,
    objective: state.objective,
    installCustom: state.installCustom,
    laborPct: state.laborPct,
    redistribute: state.redistribute,
    wiringKit: state.wiringKit,
  });

  const kw = ((result.panels.count * panel.watt) / 1000).toFixed(1);
  const kwh = result.battery.units * result.battery.brand.unitKwh;
  const hours = backupHours(kwh, BACKUP_LOADS[1]);

  const lines = [`${kw} kW of panels · ${result.inverter.kva} kVA inverter`];
  if (kwh > 0) {
    lines.push(`${kwh.toFixed(1)} kWh battery — ${BACKUP_LOADS[1].label} for ${describeBackup(hours)} when ZESA is off`);
  }

  return {
    kicker: 'SOLAR',
    headline: `What ${usd(state.budget)} buys in solar`,
    lines,
    description: kwh > 0
      ? `${kw} kW of panels, a ${result.inverter.kva} kVA inverter and ${kwh.toFixed(1)} kWh of storage — about ${hours} hours of backup. Open it and change anything.`
      : `${kw} kW of panels and a ${result.inverter.kva} kVA inverter. Open it and change anything.`,
  };
}

function summariseBorehole(params: URLSearchParams): SharedEstimateSummary | null {
  const shared = decodeBoreholeExplorerState(params);
  if (shared.budget === undefined) return null;

  const depth = shared.depth ?? 40;
  const location = shared.location ?? 'other';
  const purpose = shared.purpose ?? 'domestic';

  // Hand-picked components travel in the link; otherwise the page fits them
  // to the budget, so the preview does the same.
  const components = shared.userPickedComponents && shared.pumpType && shared.casingGrade
    ? { pumpType: shared.pumpType, casingGrade: shared.casingGrade }
    : fitBoreholeToBudget({
        budget: shared.budget,
        depth,
        purpose,
        areaType: boreholeAreaType(location),
        councilFee: (LOCATION_DEFAULTS[location] ?? LOCATION_DEFAULTS.other).councilFee,
        location,
      });

  return {
    kicker: 'BOREHOLE',
    headline: `A ${usd(shared.budget)} borehole plan`,
    lines: [
      `${depth} m deep · ${placeName(location)}`,
      `${PUMP_LABELS[components.pumpType]} · ${getCasingLabel(components.casingGrade)} casing`,
    ],
    description: `A ${depth} m borehole in ${placeName(location)} with a ${PUMP_LABELS[components.pumpType].toLowerCase()}, priced against a ${usd(shared.budget)} budget. Open it and change anything.`,
  };
}

function summariseHouse(params: URLSearchParams): SharedEstimateSummary | null {
  const budget = Number(params.get('budget'));
  if (!params.get('budget') || !Number.isFinite(budget) || budget <= 0) return null;

  const areaRaw = Number(params.get('area'));
  const area = Number.isFinite(areaRaw) && areaRaw > 0 ? areaRaw : HOUSE_DEFAULTS.area;
  const loc = params.get('loc');
  const location: HouseLocation = HOUSE_LOCATIONS.includes(loc as HouseLocation) ? (loc as HouseLocation) : HOUSE_DEFAULTS.location;
  const profileRaw = params.get('profile');
  const profile: HouseProfile = profileRaw && profileRaw in HOUSE_PROFILES ? (profileRaw as HouseProfile) : HOUSE_DEFAULTS.profile;
  const config = HOUSE_PROFILES[profile];
  const roof = params.get('roof');

  // The same inputs the page restores, so the preview shows the sender's figure.
  const result = estimateStageReach({
    budgetUsd: budget,
    floorAreaM2: area,
    storeys: floorsFromParam(params.get('floors')),
    locationType: location,
    brickTypes: [brickFromParam(params.get('brick'), location)],
    wallHeightM: config.wallHeightM,
    cementTypes: [config.cementType],
    roofCovering: roof && roof in ROOF_COVERINGS ? (roof as RoofCovering) : undefined,
    roofShape: (() => { const shape = params.get('shape'); return shape && shape in ROOF_SHAPES ? (shape as RoofShape) : undefined; })(),
    includeLabor: params.get('labour') !== '0',
    // Old links may carry labourPct, a percentage from before labour was
    // priced by trade; it is ignored and today's trade rates apply.
    stageStatus: stageStatusFromParams(params),
    addLater: addLaterFromParam(params.get('add')),
  });
  const coverage = displayCoverage(result.coveragePercent);
  const stages = result.rows.filter(row => row.status === 'build');
  const materialsOnly = params.get('labour') === '0';
  const selected = stages.length !== result.rows.length || materialsOnly;
  const total = usd(result.estimatedTotalUsd);
  const place = HOUSE_LOCATION_LABELS[location];
  const headline = selected
    ? `${usd(budget)} budget for a ${area}\u00a0m² house`
    : `How far ${usd(budget)} goes on a ${area}\u00a0m² house`;
  const reach = result.reachableStageId ? `Reaches: ${result.reachableStageLabel}` : null;
  const basis = materialsOnly ? 'Materials only' : 'Materials and labour';

  if (result.funding === 'quotes') {
    const subtotal = `Priced subtotal ${total}`;
    const amount = result.estimatedTotalUsd ? `${coverage}% of priced work` : 'No priced work';
    // Keep the image short. The description and estimate list every quote.
    const [first, ...more] = result.quotes;
    const quote = first.length > 30 ? first.slice(0, 29) + '…' : first;
    return {
      kicker: 'HOUSE BUILD',
      headline,
      lines: [reach ?? basis, `${subtotal} · ${amount}`, `Add from your quote · ${quote}${more.length ? ` + ${more.length} more` : ''}`],
      description: `${basis}. ${subtotal} · ${amount}. Add from your quote · ${result.quotes.join(', ')}.`,
    };
  }

  if (selected) {
    const scope = stages.filter(row => row.stageCostUsd > 0).map(row => row.label).join(', ');
    const amount = result.funding === 'deferred'
      ? 'All remaining items deferred'
      : `${coverage}% of ${total} for selected work`;
    return {
      kicker: 'HOUSE BUILD',
      headline,
      lines: [reach ?? (scope || 'No work priced now'), materialsOnly ? `Materials only · ${amount}` : amount],
      description: scope ? `${basis} · ${scope}. ${amount}.` : amount,
    };
  }

  const amount = result.funding === 'full'
    ? `Covers the full build · ${total}`
    : result.funding === 'move-in'
      ? `${fundingLabels['move-in']} · ${total}`
      : `${coverage}% of an estimated ${total} ${result.addLater.some(item => !item.included) ? 'to move in' : 'for the full build'}`;
  const progress = reach ?? 'Not yet enough for the foundation';
  return {
    kicker: 'HOUSE BUILD',
    headline,
    lines: [progress, `${amount} · ${place}`],
    description: result.funding === 'full'
      ? `${usd(budget)} covers the full build at an estimated ${total} to move in with all listed extras.`
      : `${amount} · ${place}. ${progress}. Open it and change anything.`,
  };
}

export function summariseSharedEstimate(params: URLSearchParams): SharedEstimateSummary | null {
  const mode = params.get('mode');
  if (mode === 'solar') return summariseSolar(params);
  if (mode === 'borehole') return summariseBorehole(params);
  if (mode === null || mode === 'house') return summariseHouse(params);
  return null;
}
