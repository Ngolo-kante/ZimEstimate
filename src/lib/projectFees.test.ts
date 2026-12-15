import { describe, expect, it } from 'vitest';
import { buildProjectFeeItems, councilFeesTotal, densityFromNotes } from './projectFees';

describe('project fee estimates', () => {
  it.each([
    { floorArea: 12, density: 'high', doubleStorey: false },
    { floorArea: 175.5, density: 'low', doubleStorey: true },
    { floorArea: 0, density: 'low', doubleStorey: false },
  ] as const)('matches the itemised fees for %o', (basis) => {
    const rate = 37;
    const items = buildProjectFeeItems(basis, rate);
    const usd = items.reduce((sum, item) => sum + (item.quantity ?? 0) * item.actualPriceUsd, 0);
    const zwg = items.reduce((sum, item) => sum + (item.quantity ?? 0) * item.actualPriceZwg, 0);

    expect(usd).toBeGreaterThan(0);
    expect(councilFeesTotal(basis)).toBeCloseTo(usd, 2);
    expect(zwg).toBeCloseTo(usd * rate, 2);
    expect(densityFromNotes(items.map(item => item.description))).toBe(basis.density);
  });

  it('leaves allowances unpriced and density unset without a fee basis', () => {
    const items = buildProjectFeeItems();
    expect(items.every(item => item.actualPriceUsd === 0 && item.actualPriceZwg === 0)).toBe(true);
    expect(densityFromNotes(items.map(item => item.description))).toBeNull();
  });
});
