import { describe, expect, it } from 'vitest';
import { priceQuickEstimate } from '../engine/boqEngine';
import { allocateBudget, solarAllocationTotal, type AllocateBudgetInput } from './allocateBudget';
import { solarSizingToBOQ } from './boq';
import { budgetBoq } from './budgetBoq';
import { BATTERY_BRANDS, INVERTER_BRANDS, PANEL_BRANDS } from './catalog';
import { decodeSolarExplorerState, encodeSolarExplorerState, SOLAR_EXPLORER_DEFAULTS } from './explorerUrl';

const defaults = SOLAR_EXPLORER_DEFAULTS;
const fixture: AllocateBudgetInput = {
  ...defaults,
  totalBudget: 5000,
  panelBrand: PANEL_BRANDS.find(b => b.brand === 'ja_solar')!,
  inverterBrand: INVERTER_BRANDS.find(b => b.brand === 'must')!,
  batteryBrand: BATTERY_BRANDS.find(b => b.brand === 'dyness')!,
};

function estimate(overrides: Partial<AllocateBudgetInput>) {
  const input = { ...fixture, ...overrides };
  const allocation = allocateBudget(input);
  const { answers, boqItems } = budgetBoq(allocation, input);
  const spend = solarAllocationTotal(allocation);
  const saved = priceQuickEstimate(boqItems, { enabled: false, method: 'percentage' });
  expect(saved.totals.grandTotalUsd).toBeCloseTo(spend, 2);
  expect(boqItems.reduce((sum, line) => sum + Math.round(line.totalCostUsd * 100), 0)).toBe(Math.round(spend * 100));
  const labour = boqItems.filter(line => line.id === 'sol_install');
  expect(labour).toHaveLength(input.enabledCards.installation ? 1 : 0);
  expect(labour[0]?.totalCostUsd ?? 0).toBe(allocation.installation.cost);
  return { allocation, answers, spend, labour: labour[0], hardware: saved.materialsTotal };
}

describe('solar installation across allocation, BOQ and save', () => {
  it('charges the $250 Dyness quote once on the $5,000 budget', () => {
    const { spend, labour, answers } = estimate({ installCustom: 250 });
    expect(spend).toBe(4617.90);
    expect(labour).toMatchObject({ quantity: 1, unitCostUsd: 250, description: expect.stringContaining('fixed quote') });
    expect(answers.install_quote_usd).toBe(250);
  });

  for (const protection of [false, true]) {
    for (const transport of [false, true]) {
      const enabledCards = { ...defaults.enabledCards, protection, transport };
      it(`keeps cents and excludes delivery with protection=${protection}, transport=${transport}`, () => {
        const fixed = estimate({ enabledCards, installCustom: 250.75 });
        expect(fixed.labour.totalCostUsd).toBe(250.75);
        expect(fixed.answers.install_quote_usd).toBe(250.75);
        expect(fixed.allocation.protection.cost > 0).toBe(protection);
        expect(fixed.allocation.transport.cost > 0).toBe(transport);

        for (const wiringKit of ['basic', 'full'] as const) {
          const rate = estimate({ enabledCards, wiringKit, installCustom: null });
          const cents = Math.round(rate.hardware * 100);
          expect(rate.labour.totalCostUsd).toBe(Math.round(cents * 15 / 100) / 100);
          expect(rate.labour.description).toContain('15%');
        }
      });
    }
  }

  it('distinguishes a zero quote, clearing it and disabling installation', () => {
    const free = estimate({ installCustom: 0 });
    expect(free.answers.install_quote_usd).toBe(0);
    expect(free.labour.totalCostUsd).toBe(0);
    expect(free.allocation.installation.isCustom).toBe(true);

    const cleared = estimate({ installCustom: null, laborPct: 0.1 });
    expect(cleared.answers.install_quote_usd).toBeUndefined();
    expect(cleared.labour.description).toContain('10%');
    expect(cleared.labour.totalCostUsd).toBeGreaterThan(0);

    const off = estimate({ installCustom: 250.75, enabledCards: { ...defaults.enabledCards, installation: false } });
    expect(off.answers.include_install).toBe(false);
    expect(off.labour).toBeUndefined();
    expect(off.spend).toBe(free.spend);
  });

  it('charges only for enabled hardware, including when wiring is unaffordable', () => {
    const enabledCards = { ...defaults.enabledCards, inverter: false, transport: true };
    const partial = estimate({ totalBudget: 1000, enabledCards });
    expect(partial.allocation.protection.droppedForBudget).toBe(true);
    expect(partial.hardware).toBe(partial.allocation.panels.cost + partial.allocation.battery.cost);
    expect(partial.labour.totalCostUsd).toBeCloseTo(partial.hardware * 0.15, 2);
  });

  it('excludes owned equipment and rounds half cents up in the sizing wizard', () => {
    const { answers } = estimate({ installCustom: null });
    const lines = solarSizingToBOQ({ panelCount: 1, solarArrayKw: 0.44, inverterKva: 3, batteryKwh: 0 }, {
      ...answers, battery_units: 0, include_transport: true, include_protection: true,
      existing: { ...answers.existing, hasExisting: true, inverterKva: 3 },
    });
    // $56 panel + $496.30 wiring. Neither the owned inverter nor delivery
    // adds labour. 15% of $552.30 is $82.845.
    expect(lines.find(i => i.id === 'sol_install')?.totalCostUsd).toBe(82.85);
  });
});

describe('installer quotes in shared solar links', () => {
  it.each([250.75, 0.01, 0, null])('round trips %s with the selected rate and switches', (installCustom) => {
    for (const installation of [true, false]) {
      const state = {
        ...defaults, budget: 5000, installCustom, laborPct: 0.1,
        enabledCards: { ...defaults.enabledCards, installation },
      };
      const link = encodeSolarExplorerState(state);
      expect(link.has('quote')).toBe(installCustom !== null);
      const decoded = decodeSolarExplorerState(new URLSearchParams(link.toString()));
      expect({ ...defaults, ...decoded }).toEqual(state);
    }
  });

  it('accepts old whole-dollar and rate-only links without treating blank or invalid quotes as free', () => {
    const decode = (query: string) => decodeSolarExplorerState(new URLSearchParams(query));
    expect(decode('budget=5000&quote=250')).toEqual({ budget: 5000, installCustom: 250 });
    expect(decode('labour=20')).toEqual({ laborPct: 0.2, installCustom: null });
    expect(decode('budget=5000')).toEqual({ budget: 5000 });
    for (const quote of ['', ' ', '-1', 'NaN', 'Infinity', '1000001', '0.001', '0x0']) {
      expect(decode(`labour=15&quote=${quote}`).installCustom).toBeNull();
    }
  });
});

describe('labour rate as text', () => {
  it('shows whole percentages without floating-point noise', async () => {
    const { solarInstallation } = await import('./boq');
    const { encodeSolarExplorerState, SOLAR_EXPLORER_DEFAULTS } = await import('./explorerUrl');
    expect(solarInstallation(1000, true, 0.07, null).pct).toBe(7);
    expect(solarInstallation(1000, true, 0.15, null).pct).toBe(15);
    expect(encodeSolarExplorerState({ ...SOLAR_EXPLORER_DEFAULTS, budget: 2000, laborPct: 0.07 }).get('labour')).toBe('7');
  });
});
