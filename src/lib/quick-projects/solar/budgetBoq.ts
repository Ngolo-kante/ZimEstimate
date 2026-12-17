import type { AllocateBudgetInput, BudgetAllocation } from './allocateBudget';
import { solarSizingToBOQ } from './boq';

// The review table, sign-in handoff and direct save all start with these
// same rows. Keep the chosen brand even when the budget buys zero units.
export function budgetBoq(
  allocation: BudgetAllocation,
  { totalBudget, enabledCards, laborPct, wiringKit = 'full' }: Pick<
    AllocateBudgetInput, 'totalBudget' | 'enabledCards' | 'laborPct' | 'wiringKit'
  >,
) {
  const { panels, inverter, battery } = allocation;
  const panelCount = enabledCards.panels ? panels.count : 0;
  const inverterKva = enabledCards.inverter ? inverter.kva : 0;
  const batteryUnits = enabledCards.battery ? battery.units : 0;
  const sizing = {
    panelCount,
    solarArrayKw: panelCount * panels.brand.watt / 1000,
    inverterKva,
    batteryKwh: batteryUnits * battery.brand.unitKwh,
  };

  const answers = {
    intent: 'budget' as const,
    backupHours: null,
    location: '',
    propertyType: null,
    appliances: {},
    simultaneousLoads: { kettleMicrowave: false, pumpWithHouse: false, geyserWithHouse: false },
    roof: { type: null, shading: null, orientation: '', spaceM2: null },
    existing: { hasExisting: false, inverterKva: null, batteryKwh: null, panelCount: null, issues: '' },
    budgetUsd: totalBudget,
    quote: { totalUsd: null, inverterKva: null, batteryKwh: null, panelCount: null, panelWatt: null, notes: '' },
    panel_brand: panels.brand.brand,
    inverter_brand: inverter.brand.brand,
    battery_brand: battery.brand.brand,
    battery_units: batteryUnits,
    include_panels: panelCount > 0,
    include_inverter: inverterKva > 0,
    include_transport: enabledCards.transport,
    include_install: enabledCards.installation,
    include_protection: enabledCards.protection && allocation.protection.cost > 0,
    install_quote_usd: allocation.installation.isCustom ? allocation.installation.cost : undefined,
    install_labor_pct: allocation.installation.isCustom ? undefined : laborPct,
    wiring_kit: wiringKit,
  } satisfies Parameters<typeof solarSizingToBOQ>[1];

  return { answers, result: null, boqItems: solarSizingToBOQ(sizing, answers) };
}
