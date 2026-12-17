// ─── Solar BOQ Generator ───────────────────────────────────────────────────────
// Converts SolarSizingResult + wizard answers → BOQItem[]
// Updated Q1 2026 with Zimbabwe mid-range market pricing.

import { makeItem, type BOQItem } from '../engine/types';
import type { SolarSizingResult, SolarWizardAnswers } from './types';
import {
  INVERTER_BRANDS,
  BATTERY_BRANDS,
  PANEL_BRANDS,
  MAINTENANCE_SERVICES,
  getRequiredZeraTier,
  type SolarPackage,
} from './catalog';

// ─── Price Catalog ─────────────────────────────────────────────────────────────
// 2025 Zimbabwe mid-range prices. Overridden at runtime by Supabase weekly_prices.

const SOLAR_PRICES: Record<string, number> = {
  // ── Balance of System (Protection Layer) ──────────────────────────────────
  mounting_kit:          120.00,   // set - roof mounting rails + hardware
  dc_cable_6mm:            2.50,   // m - UV-resistant
  ac_cable_4mm:            1.80,   // m
  combiner_4str:          35.00,   // each - 4-string combiner box
  dc_isolator:            22.00,   // each
  ac_isolator:            18.00,   // each
  surge_dc:               25.00,   // each - DC surge protection device
  surge_ac:               25.00,   // each - AC surge protection device
  avs:                    35.00,   // each - Automatic Voltage Switcher (ZESA protection)
  battery_breaker:        28.00,   // each - 125A DC breaker for battery
  changeover_switch:      45.00,   // each - Solar/ZESA/Generator selector
  distribution_board:     55.00,   // each - 8-way DB board
  earthing_kit:           45.00,   // set - dedicated solar + AC earthing (<5 ohm)
  cable_trunking_m:        1.20,   // m
  antitheft_brackets:      8.00,   // set - panel anti-theft bolts

  // ── Installation ──────────────────────────────────────────────────────────
  transport:              80.00,   // trip
  // Share of hardware cost charged for installation labour. Was 0.25, then
  // 0.20; 0.15 is the Zimbabwe mid-market norm for a domestic solar install,
  // and 20% was pushing small budgets past what they could buy. Callers may
  // override it per estimate via answers.install_labor_pct.
  install_labor_pct:        0.15,
};

/**
 * Which wiring kit to price.
 *
 * "full" is what a registered installer fits. "basic" is what most budget
 * installs here actually get: everything that connects the system safely —
 * mounting, cable, isolators, AVS, battery breaker, changeover, DB board and
 * earthing — without the extras: surge arrestors (the AVS and earthing
 * already cover ZESA swings), a combiner box (a small array wires straight
 * into the inverter), trunking (cable is clipped instead) and anti-theft
 * bolts.
 */
export type SolarWiringKit = 'full' | 'basic';

/**
 * The wiring kit as BOQ lines.
 *
 * The single list both the BOQ and the budget explorer price from. It used to
 * exist twice — the explorer summed a hardcoded list while the BOQ emitted its
 * own, with a comment asking whoever added a part to one to add it to the
 * other — and the two had already drifted apart by over $100 once. Now
 * solarBalanceOfSystemCost is just the total of these lines.
 */
export function solarWiringKitItems(
  panelCount: number,
  hasBattery: boolean,
  kit: SolarWiringKit = 'full',
): BOQItem[] {
  const full = kit === 'full';
  const dcCableM = panelCount * 4 + 5;
  const acCableM = 10;

  return [
    full
      ? makeItem('sol_mount', 'Balance of System', 'Panel mounting kit (rails + hardware + anti-theft)', 1, 'set', SOLAR_PRICES.mounting_kit + SOLAR_PRICES.antitheft_brackets)
      : makeItem('sol_mount', 'Balance of System', 'Panel mounting kit (rails + hardware)', 1, 'set', SOLAR_PRICES.mounting_kit),
    makeItem('sol_dc_cable', 'Balance of System', 'DC cable 6mm² (UV-resistant)', dcCableM, 'm', SOLAR_PRICES.dc_cable_6mm),
    makeItem('sol_ac_cable', 'Balance of System', 'AC cable 4mm²', acCableM, 'm', SOLAR_PRICES.ac_cable_4mm),
    ...(full ? [makeItem('sol_combiner', 'Balance of System', '4-string combiner box', 1, 'each', SOLAR_PRICES.combiner_4str)] : []),
    makeItem('sol_dc_iso', 'Protection', 'DC isolator', 1, 'each', SOLAR_PRICES.dc_isolator),
    makeItem('sol_ac_iso', 'Protection', 'AC isolator', 1, 'each', SOLAR_PRICES.ac_isolator),
    ...(full
      ? [
          makeItem('sol_surge_dc', 'Protection', 'DC surge protection device (SPD)', 1, 'each', SOLAR_PRICES.surge_dc,
            { notes: 'Protects against lightning-induced surges on solar lines' }),
          makeItem('sol_surge_ac', 'Protection', 'AC surge protection device (SPD)', 1, 'each', SOLAR_PRICES.surge_ac,
            { notes: 'Shields inverter from grid-side surges' }),
        ]
      : []),
    makeItem('sol_avs', 'Protection', 'Automatic Voltage Switcher (AVS)', 1, 'each', SOLAR_PRICES.avs,
      { notes: 'Disconnects system during ZESA brownouts or over-voltage' }),
    // Only meaningful when there is a battery to isolate.
    ...(hasBattery
      ? [makeItem('sol_bat_breaker', 'Protection', 'Battery DC breaker (125A)', 1, 'each', SOLAR_PRICES.battery_breaker)]
      : []),
    makeItem('sol_changeover', 'Protection', 'Changeover switch (Solar/ZESA/Generator)', 1, 'each', SOLAR_PRICES.changeover_switch),
    makeItem('sol_db', 'Protection', 'Distribution board (8-way)', 1, 'each', SOLAR_PRICES.distribution_board),
    makeItem('sol_earth', 'Protection', 'Earthing kit (solar + AC, <5Ω)', 1, 'set', SOLAR_PRICES.earthing_kit),
    ...(full
      ? [makeItem('sol_trunking', 'Balance of System', 'Cable trunking / conduit', dcCableM + acCableM, 'm', SOLAR_PRICES.cable_trunking_m)]
      : []),
  ];
}

/**
 * The wiring kit's total for a given system size — what the budget explorer
 * reserves, and exactly what the BOQ will charge, because both come from
 * solarWiringKitItems.
 */
export function solarBalanceOfSystemCost(
  panelCount: number,
  hasBattery: boolean,
  kit: SolarWiringKit = 'full',
): number {
  const total = solarWiringKitItems(panelCount, hasBattery, kit).reduce((sum, item) => sum + item.totalCostUsd, 0);
  return +total.toFixed(2);
}

/** The share of hardware cost the BOQ adds for installation labour. */
export const SOLAR_INSTALL_LABOR_PCT = SOLAR_PRICES.install_labor_pct;

export function solarLaborRate(rate = SOLAR_INSTALL_LABOR_PCT): number {
  return Number.isFinite(rate) ? Math.min(0.4, Math.max(0.05, rate)) : SOLAR_INSTALL_LABOR_PCT;
}

/** Price the purchased hardware and wiring only. A zero quote is still a quote. */
export function solarInstallation(
  hardware: number,
  enabled: boolean,
  rate: number,
  quote: number | null,
) {
  if (!enabled) return { cost: 0, pct: 0, isCustom: false };
  if (quote !== null && Number.isFinite(quote) && quote >= 0) {
    const cost = Math.round(quote * 100) / 100;
    return { cost, pct: hardware > 0 ? Math.round(cost / hardware * 100) : 0, isCustom: true };
  }
  // Round the base to cents before multiplying so a half-cent rounds up
  // even when the sum of the individual wiring lines has floating-point noise.
  const hardwareCents = Math.round(hardware * 100);
  return { cost: Math.round(hardwareCents * rate) / 100, pct: Math.round(rate * 10000) / 100, isCustom: false };
}

/** Transport cost the BOQ adds when delivery is included. */
export const SOLAR_TRANSPORT_COST = SOLAR_PRICES.transport;

// ─── Brand Lookup Helpers ──────────────────────────────────────────────────────

function panelPrice(brand: string): { price: number; watt: number; label: string } {
  const found = PANEL_BRANDS.find((p) => p.brand === brand);
  if (found) return { price: found.pricePerPanel, watt: found.watt, label: found.label };
  // Default to JA Solar (best value mid-range)
  return { price: 56, watt: 440, label: 'JA Solar' };
}

function inverterPrice(kva: number, brand: string): number {
  const found = INVERTER_BRANDS.find((b) => b.brand === brand);
  if (found) {
    // Find exact or closest kVA
    if (found.prices[kva]) return found.prices[kva];
    const sizes = Object.keys(found.prices).map(Number).sort((a, b) => a - b);
    const closest = sizes.find((s) => s >= kva) ?? sizes[sizes.length - 1];
    return found.prices[closest];
  }
  // Default mid-range pricing per kVA
  const defaults: Record<number, number> = { 3: 350, 5: 650, 8: 1000, 10: 1400, 12: 1800 };
  return defaults[kva] ?? kva * 130;
}

function inverterLabel(brand: string): string {
  const found = INVERTER_BRANDS.find((b) => b.brand === brand);
  return found?.label ?? 'Hybrid';
}

function batteryUnitPrice(brand: string): { price: number; kwh: number; label: string } {
  const found = BATTERY_BRANDS.find((b) => b.brand === brand);
  if (found) return { price: found.unitPrice, kwh: found.unitKwh, label: found.label };
  // Default mid-range
  return { price: 790, kwh: 5.12, label: 'LiFePO4' };
}

// ─── Main Converter ────────────────────────────────────────────────────────────

export function solarSizingToBOQ(
  result: Pick<SolarSizingResult, 'panelCount' | 'solarArrayKw' | 'inverterKva' | 'batteryKwh'>,
  answers: SolarWizardAnswers & {
    panel_brand?: string;
    inverter_brand?: string;
    battery_brand?: string;
    /** The explorer buys whole units. The sizing wizard specifies a target in kWh. */
    battery_units?: number;
    include_panels?: boolean;
    include_inverter?: boolean;
    include_transport?: boolean;
    include_install?: boolean;
    /** Defaults to true — a system without protection is not one anyone should quote. */
    include_protection?: boolean;
    include_contingency?: boolean;
    /** Labour as a share of hardware, e.g. 0.15. Defaults to the catalog rate. */
    install_labor_pct?: number;
    /** A fixed installer quote overrides the rate, including when it is zero. */
    install_quote_usd?: number;
    /** Which wiring kit to emit. Defaults to the full kit. */
    wiring_kit?: SolarWiringKit;
  }
): BOQItem[] {
  const pBrand = answers.panel_brand ?? 'ja_solar';
  const iBrand = answers.inverter_brand ?? 'must';
  const bBrand = answers.battery_brand ?? 'dyness';

  // Owned items from the existing wizard
  const ownedPanels = answers.existing?.hasExisting && (answers.existing.panelCount ?? 0) >= result.panelCount;
  const ownedInverter = answers.existing?.hasExisting && (answers.existing.inverterKva ?? 0) >= result.inverterKva;
  const ownedBatteries = answers.existing?.hasExisting && (answers.existing.batteryKwh ?? 0) >= result.batteryKwh;

  const panel = panelPrice(pBrand);
  const battery = batteryUnitPrice(bBrand);
  const batteryUnits = Math.max(0, answers.battery_units ?? Math.ceil(result.batteryKwh / battery.kwh));
  const systemWatts = result.solarArrayKw * 1000;
  const items: BOQItem[] = [];

  // The sizing wizard includes panels and an inverter by default. The
  // explorer can explicitly leave either out of the purchase.
  if (answers.include_panels !== false) {
    items.push(makeItem(
      'sol_panels', 'Solar Panels',
      `${panel.watt}W ${panel.label} solar panels`,
      result.panelCount, 'each', panel.price,
      { owned: ownedPanels, notes: `${result.panelCount * panel.watt / 1000}kW total array` }
    ));
  }
  if (answers.include_inverter !== false) {
    items.push(makeItem(
      'sol_inverter', 'Inverter',
      `${result.inverterKva}kVA ${inverterLabel(iBrand)} hybrid inverter`,
      1, 'each', inverterPrice(result.inverterKva, iBrand),
      { owned: ownedInverter }
    ));
  }
  if (batteryUnits > 0) {
    items.push(makeItem(
      'sol_batteries', 'Batteries',
      `${battery.kwh}kWh ${battery.label} LiFePO4 × ${batteryUnits}`,
      batteryUnits, 'each', battery.price,
      { owned: ownedBatteries, notes: `${+(batteryUnits * battery.kwh).toFixed(2)}kWh total storage` }
    ));
  }

  // ── Protection Layer (critical for system longevity) ──────────────────────
  //
  // The budget explorer has a protection toggle, default OFF, and this function
  // had no matching flag — so it emitted these items unconditionally. The
  // explorer therefore budgeted nothing for balance-of-system while the BOQ
  // charged for all of it, then added installation as a percentage on top. That
  // was the single largest reason a $1,000 budget produced a $2,139 BOQ.
  const includeProtection = answers.include_protection !== false;
  if (includeProtection) {
    items.push(...solarWiringKitItems(result.panelCount, batteryUnits > 0, answers.wiring_kit ?? 'full'));
  }

  // ── Transport ─────────────────────────────────────────────────────────
  if (answers.include_transport) {
    items.push(makeItem('sol_transport', 'Site Work', 'Equipment delivery / transport', 1, 'trip', SOLAR_PRICES.transport, { optional: true }));
  }

  // ── Installation ──────────────────────────────────────────────────────
  if (answers.include_install) {
    const hardware = items.filter((i) => i.included && !i.owned && !i.optional).reduce((s, i) => s + i.totalCostUsd, 0);
    const { cost, pct, isCustom } = solarInstallation(
      hardware, answers.include_install, solarLaborRate(answers.install_labor_pct), answers.install_quote_usd ?? null,
    );
    const basis = isCustom ? 'fixed quote' : `${pct}% of hardware`;
    items.push(makeItem('sol_install', 'Labor', `Installation labour (${basis})`, 1, 'lump sum', cost, {
      optional: true,
      notes: `Requires ZERA ${getRequiredZeraTier(systemWatts)} licensed technician for this ${(systemWatts / 1000).toFixed(1)}kW system`,
    }));
  }

  // ── Contingency ───────────────────────────────────────────────────────
  if (answers.include_contingency) {
    const hardware = items.filter((i) => !i.owned && !i.optional).reduce((s, i) => s + i.totalCostUsd, 0);
    items.push(makeItem('sol_contingency', 'Contingency', 'Contingency (5%)', 1, 'lump sum', +(hardware * 0.05).toFixed(2), { optional: true }));
  }

  return items;
}

/**
 * A ready-made supplier package as a BOQ: the package is one line at its listed
 * price. Pricing its parts from the catalogue instead made the $749 1kVA kit a
 * $1,242 BOQ, since suppliers sell bundles below the sum of the parts. Package
 * prices here already include wiring, protection and installation (owner,
 * 19 Nov, from a solar installer), so none of those are added. Only delivery
 * and a contingency, when asked for, follow as their own lines.
 */
export function solarPackageToBOQ(
  pkg: SolarPackage,
  options: { include_transport?: boolean; include_contingency?: boolean } = {}
): BOQItem[] {
  const items: BOQItem[] = [
    makeItem(
      'sol_package', 'Solar package',
      `${pkg.name}: ${pkg.kva}kVA inverter, ${pkg.batteryKwh}kWh battery, ${pkg.panelCount} × ${pkg.panelWatt}W panels`,
      1, 'package', pkg.price,
      { notes: `Listed package price${pkg.provider ? ` (${pkg.provider})` : ''}, including wiring, protection and installation. Confirm with the supplier before you buy.` }
    ),
  ];
  if (options.include_transport) {
    items.push(makeItem('sol_transport', 'Site Work', 'Equipment delivery / transport', 1, 'trip', SOLAR_PRICES.transport, { optional: true }));
  }
  if (options.include_contingency) {
    items.push(makeItem('sol_contingency', 'Contingency', 'Contingency (5%)', 1, 'lump sum', +(pkg.price * 0.05).toFixed(2), { optional: true }));
  }
  return items;
}

// ─── Maintenance BOQ ────────────────────────────────────────────────────────────

export function maintenanceToBOQ(selectedServiceIds: string[]): BOQItem[] {
  const items: BOQItem[] = [];

  for (const svc of MAINTENANCE_SERVICES) {
    if (selectedServiceIds.includes(svc.id)) {
      items.push(makeItem(
        `maint_${svc.id}`,
        'Maintenance',
        svc.label,
        1,
        'each',
        svc.price,
        { notes: svc.description },
      ));
    }
  }

  // Add transport if any physical on-site service selected
  const onSiteServices = ['panel_cleaning', 'system_health_check', 'inverter_diagnostics', 'battery_replacement', 'wiring_inspection', 'surge_protection_install'];
  if (selectedServiceIds.some((id) => onSiteServices.includes(id))) {
    items.push(makeItem('maint_transport', 'Transport', 'Technician transport to site', 1, 'trip', SOLAR_PRICES.transport, { optional: true }));
  }

  return items;
}
