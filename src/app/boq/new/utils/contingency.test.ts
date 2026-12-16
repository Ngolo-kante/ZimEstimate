import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { normalizeHouseExtras } from '@/lib/houseExtras';
import { getCostBreakdown, OWN_FIGURE_NOTE } from '@/lib/projectFees';
import { needsQuote, quotedRate, useBoqWizardStore, type BOQItem } from '@/store/boqWizardStore';
import { buildLiveMilestones } from './liveEstimator';

vi.hoisted(() => vi.stubGlobal('localStorage', { setItem: vi.fn() }));
afterAll(() => vi.unstubAllGlobals());

const state = useBoqWizardStore.getState;

function refresh() {
  const wizard = state();
  wizard.setMilestonesState(buildLiveMilestones({
    ...wizard,
    geometryMode: 'quick',
    previousMilestones: wizard.milestonesState,
  }));
}

beforeEach(() => {
  state().resetWizard();
  state().updateProjectDetails({ floorPlanSize: '120', buildingType: 'single_storey', finishLevel: 'standard' });
  state().setLaborType('materials_labor');
  refresh();
});

function allowance(id: string): BOQItem {
  return {
    id, materialId: id, materialName: 'Contingency allowance', category: 'services',
    quantity: 1, calculatedQuantity: 1, unit: 'lot', averagePriceUsd: 0, averagePriceZwg: 0,
    ...quotedRate(null),
  };
}

function services() {
  return state().milestonesState.find((stage) => stage.id === 'services')!.items;
}

it('distinguishes an outstanding quote from an entered zero, including after a quantity edit', () => {
  const before = state().getTotalEstimateUSD();
  const id = 'contingency-services-1';
  const line = () => services().find((item) => item.id === id)!;
  state().addMilestoneItem('services', allowance(id));
  state().updateMilestoneItemQuantity('services', id, 2);
  expect(needsQuote(line())).toBe(true);
  expect(line().description).toBe('Add from your quote');
  expect(state().getTotalEstimateUSD()).toBe(before);

  state().updateMilestoneItem('services', id, { actualPriceUsd: 0 });
  refresh();
  expect(needsQuote(line())).toBe(false);
  expect(line().description).toBe(OWN_FIGURE_NOTE);
  expect(state().getTotalEstimateUSD()).toBeCloseTo(before, 2);

  state().updateMilestoneItem('services', id, { actualPriceUsd: 23.45 });
  expect(state().getTotalEstimateUSD()).toBeCloseTo(before + 46.90, 2);
  state().updateMilestoneItem('services', id, { actualPriceUsd: null });
  expect(needsQuote(line())).toBe(true);
  expect(line()).toMatchObject({ actualPriceUsd: 0, actualPriceZwg: 0, description: 'Add from your quote' });
  expect(state().getTotalEstimateUSD()).toBeCloseTo(before, 2);
});

it('keeps independent contingency quotes through a rebuild without inflating percentage labour or fees', () => {
  const before = getCostBreakdown(state().milestonesState);
  const id = 'contingency-services-1';
  state().addMilestoneItem('services', allowance(id));
  state().updateMilestoneItem('services', id, { actualPriceUsd: 23.45 });
  state().addMilestoneItem('services', allowance('contingency-services-2'));
  refresh();
  const lines = services().filter((item) => item.materialId.startsWith('contingency-'));
  expect(lines).toHaveLength(2);
  expect(lines.find((item) => item.id === id)).toMatchObject({
    quantity: 1, actualPriceUsd: 23.45, actualPriceZwg: 703.5, description: OWN_FIGURE_NOTE,
  });
  expect(lines.filter(needsQuote)).toHaveLength(1);
  const after = getCostBreakdown(state().milestonesState);
  expect(after.total).toBeCloseTo(before.total + 23.45, 2);
  expect(after.labor).toBe(before.labor);
  expect(after.fees).toBe(before.fees);
});

it('matches edited materials by their calculation notes and keeps both currencies in sync', () => {
  const material = services().find((item) => item.category === 'services' && item.actualPriceUsd > 0)!;
  const current = () => services().find((item) => item.id === material.id)!;
  const count = services().length;
  state().updateMilestoneItem('services', material.id, { actualPriceUsd: null });
  refresh();
  expect(needsQuote(current())).toBe(true);
  expect(current().actualPriceZwg).toBe(0);
  state().updateMilestoneItem('services', material.id, { actualPriceUsd: 0 });
  refresh();
  expect(needsQuote(current())).toBe(false);
  expect(current().actualPriceUsd).toBe(0);
  state().updateMilestoneItem('services', material.id, { actualPriceUsd: material.actualPriceUsd * 2 });
  refresh();
  expect(services()).toHaveLength(count);
  expect(current().actualPriceZwg).toBeCloseTo(material.actualPriceZwg * 2, 2);
  expect(current().description).toBe([material.description, OWN_FIGURE_NOTE].filter(Boolean).join('\n'));
});

it('preserves the tariff quantity and a user-entered fee after the area changes', () => {
  const fee = () => state().milestonesState.find((stage) => stage.id === 'project_fees')!.items
    .find((item) => item.materialId === 'project-fee-building-inspections')!;
  state().updateMilestoneItem('project_fees', fee().id, { actualPriceUsd: 12.25 });
  state().updateProjectDetails({ floorPlanSize: '140' });
  refresh();
  expect(fee()).toMatchObject({ quantity: 6, actualPriceUsd: 12.25, actualPriceZwg: 367.5, description: OWN_FIGURE_NOTE });
});

it('marks a generated missing rate once and clears the reminder when quoted', () => {
  state().updateProjectDetails({ houseExtras: normalizeHouseExtras({ site_setup: { enabled: true } }) });
  const cabin = () => state().milestonesState.flatMap((stage) => stage.items)
    .find((item) => item.materialId === 'extra-site_setup--cabin')!;
  refresh();
  refresh();
  expect(cabin().description?.match(/Add from your quote/g)).toHaveLength(1);
  state().updateMilestoneItem('substructure', cabin().id, { actualPriceUsd: 12.34 });
  refresh();
  expect(cabin().actualPriceUsd).toBe(12.34);
  expect(cabin().description).toBe(`No published Zimbabwe price.\n${OWN_FIGURE_NOTE}`);
});
