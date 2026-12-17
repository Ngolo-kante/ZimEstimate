import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { allocateBudget, type AllocateBudgetInput } from '@/lib/quick-projects/solar/allocateBudget';
import { BATTERY_BRANDS, INVERTER_BRANDS, PANEL_BRANDS } from '@/lib/quick-projects/solar/catalog';
import { SOLAR_EXPLORER_DEFAULTS } from '@/lib/quick-projects/solar/explorerUrl';
import type { BOQItem } from '@/lib/quick-projects/engine/types';
import { gateSaveBehindSignIn } from '@/lib/services/quickBoq';
import SolarBudgetExplorer from './SolarBudgetExplorer';

// Exercise the explorer's own controls and both save callbacks in Node.
const state = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0 }));
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useEffect: () => {},
  useRef: () => ({ current: null }),
  useCallback: (callback: unknown) => callback,
  useMemo: (calculate: () => unknown) => calculate(),
  useState: (initial: unknown) => {
    const i = state.cursor++;
    if (!(i in state.values)) state.values[i] = initial;
    return [state.values[i], (next: unknown) => {
      state.values[i] = typeof next === 'function' ? next(state.values[i]) : next;
    }];
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
vi.mock('@/components/providers/AuthProvider', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({}) }));
vi.mock('@/lib/services/quickBoq', () => ({ gateSaveBehindSignIn: vi.fn() }));
vi.mock('./QuickBOQTable', () => ({ default: () => null }));

type Props = {
  children?: ReactNode;
  'aria-label'?: string;
  label?: string;
  onClick?: () => void | Promise<void>;
  onCheckedChange?: (checked: boolean) => void;
  initialItems?: BOQItem[];
  onSave?: (items: BOQItem[], markup: number) => void;
};

function* elements(node: ReactNode): Generator<Props> {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child);
  } else if (node && typeof node === 'object' && 'props' in node) {
    const { props } = node as ReactElement<Props>;
    yield props;
    yield* elements(props.children);
  }
}

const textOf = (node: ReactNode): string => {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) return textOf((node as ReactElement<Props>).props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
};

const save = vi.fn<NonNullable<Parameters<typeof SolarBudgetExplorer>[0]['onSave']>>();
const render = () => {
  state.cursor = 0;
  return SolarBudgetExplorer({ onSave: save });
};
const controls = () => [...elements(render())];
const click = (name: string) => {
  const button = controls().find(p => p.onClick && (p['aria-label'] === name || textOf(p.children).trim().startsWith(name)));
  if (!button?.onClick) throw new Error(`Missing button ${name}`);
  return button.onClick();
};
const toggle = (name: string, on: boolean) => {
  const control = controls().find(p => p.label === `Include ${name}`);
  if (!control?.onCheckedChange) throw new Error(`Missing switch ${name}`);
  control.onCheckedChange(on);
};

beforeEach(() => {
  state.values = [];
  vi.clearAllMocks();
});

function fixture(totalBudget: number, battery: string, enabled = {}): AllocateBudgetInput {
  return {
    ...SOLAR_EXPLORER_DEFAULTS,
    totalBudget,
    batteryBrand: BATTERY_BRANDS.find(b => b.brand === battery)!,
    panelBrand: PANEL_BRANDS.find(b => b.brand === 'ja_solar')!,
    inverterBrand: INVERTER_BRANDS.find(b => b.brand === 'must')!,
    enabledCards: { ...SOLAR_EXPLORER_DEFAULTS.enabledCards, ...enabled },
  };
}

async function compareSaves(input: AllocateBudgetInput) {
  const { panels, inverter, battery, protection } = allocateBudget(input);
  expect(panels.brand).toEqual(input.panelBrand);
  expect(inverter.brand).toEqual(input.inverterBrand);
  expect(battery.brand).toEqual(input.batteryBrand);

  await click('Save Project');
  const direct = save.mock.calls.at(-1)![0];
  expect(direct.answers).toMatchObject({
    panel_brand: panels.brand.brand, inverter_brand: inverter.brand.brand, battery_brand: battery.brand.brand,
    include_panels: panels.count > 0, include_inverter: inverter.kva > 0, battery_units: battery.units,
  });
  expect(gateSaveBehindSignIn).toHaveBeenCalledWith(expect.objectContaining({
    answers: direct.answers, boqItems: direct.boqItems,
  }));

  await click('Generate BOQ');
  const table = controls().find(p => p.initialItems)!;
  const lines = table.initialItems!;
  const line = (id: string) => lines.find(item => item.id === id);
  if (panels.count) {
    expect(line('sol_panels')).toMatchObject({
      quantity: panels.count, totalCostUsd: panels.cost,
      description: expect.stringContaining(`${panels.brand.watt}W ${panels.brand.label}`),
      notes: `${panels.count * panels.brand.watt / 1000}kW total array`,
    });
  } else expect(line('sol_panels')).toBeUndefined();
  if (inverter.kva) {
    expect(line('sol_inverter')).toMatchObject({
      quantity: 1, totalCostUsd: inverter.cost,
      description: expect.stringContaining(`${inverter.kva}kVA ${inverter.brand.label}`),
    });
  } else expect(line('sol_inverter')).toBeUndefined();
  if (battery.units) {
    expect(line('sol_batteries')).toMatchObject({
      quantity: battery.units, totalCostUsd: battery.cost,
      description: expect.stringContaining(`${battery.brand.unitKwh}kWh ${battery.brand.label}`),
      notes: `${+(battery.units * battery.brand.unitKwh).toFixed(2)}kWh total storage`,
    });
  } else {
    expect(line('sol_batteries')).toBeUndefined();
    expect(line('sol_bat_breaker')).toBeUndefined();
  }

  const hardware = lines.filter(i => i.included && !i.owned && !i.optional);
  expect(hardware.reduce((sum, i) => sum + i.totalCostUsd, 0))
    .toBeCloseTo(panels.cost + inverter.cost + battery.cost + protection.cost, 2);
  expect(direct.boqItems).toEqual(lines);
  save.mockClear();
  table.onSave!(lines, 0);
  expect(save).toHaveBeenCalledExactlyOnceWith(direct);
  await click('Back to Budget Explorer');
}

describe('solar equipment in the explorer, BOQ and save', () => {
  it('keeps unfunded BYD on rejection and prices Svolt only after acceptance', async () => {
    await click('$1,000');
    await click('Show Battery Storage options');
    await click('BYD');
    expect(textOf(render())).toContain('BYD is not funded');
    await click('Keep BYD');
    expect(textOf(render())).toContain('No battery included');
    await compareSaves(fixture(1000, 'byd'));
    await click('Switch to Svolt');
    expect(textOf(render())).toContain('2.56 kWh');
    await compareSaves(fixture(1000, 'svolt'));
  });

  it('preserves even manually chosen defaults across priority changes', async () => {
    await click('$5,000');
    await click('Show Solar Panels options');
    await click('JA Solar');
    await click('Show Inverter options');
    await click('Must');
    await click('Switch to Svolt');
    for (const objective of ['quality', 'economy', 'balanced'] as const) {
      await click(objective[0].toUpperCase() + objective.slice(1));
      await compareSaves({ ...fixture(5000, 'svolt'), objective });
    }
  });

  it.each([
    ['Inverter', 'inverter'],
    ['Battery Storage', 'battery'],
    ['Solar Panels', 'panels'],
  ])('omits disabled %s and restores it on re-enabling', async (label, id) => {
    await click('$5,000');
    toggle(label, false);
    const input = fixture(5000, 'dyness', { [id]: false });
    const allocation = allocateBudget(input);
    if (id === 'inverter') expect(allocation.inverter).toMatchObject({ cost: 0, kva: 0 });
    if (id === 'panels') expect(allocation.panels).toMatchObject({ cost: 0, count: 0 });
    if (id === 'battery') expect(allocation.battery).toMatchObject({ cost: 0, units: 0 });
    if (id !== 'panels') expect(textOf(render())).not.toContain('Load-shedding');
    await compareSaves(input);
    toggle(label, true);
    await compareSaves(fixture(5000, 'dyness'));
  });
});
