import { describe, expect, it } from 'vitest';
import { getMaterialById } from '@/lib/materials';
import { calculateRainwaterHarvesting, calculateWaterSupply, houseTank } from './utilities';

describe('house water tanks', () => {
  it('uses the catalog vertical tank for each house tank size', () => {
    expect(houseTank(2500)).toEqual({ id: 'tank-vertical-2500', name: 'Vertical Water Tank 2,500L' });
    expect(houseTank(5000).id).toBe('tank-vertical-5000');
    expect(houseTank(10000).id).toBe('tank-vertical-10000');
    expect(houseTank(7000).id).toBe('tank-vertical-5000'); // rounds down, as before
    for (const size of [2500, 5000, 10000]) expect(getMaterialById(houseTank(size).id)).toBeDefined();
  });

  it('puts the catalog tank in the water supply and rainwater lines', () => {
    const supply = calculateWaterSupply({
      source: 'borehole_tanks', boreholeExists: true, tankCount: 2, tankSize: 5000, tankStandRequired: false,
    });
    const tank = supply.find((item) => item.materialId.startsWith('tank-'))!;
    expect(tank).toMatchObject({ materialId: 'tank-vertical-5000', materialName: 'Vertical Water Tank 5,000L', quantity: 2 });

    const rain = calculateRainwaterHarvesting({ roofAreaM2: 100, gutterType: 'pvc', tankSizeLitres: 10000, firstFlush: false, sandFilter: false });
    expect(rain.map((item) => item.materialId)).toContain('tank-vertical-10000');
    expect(rain.map((item) => item.materialId).some((id) => id.startsWith('tank-jojo'))).toBe(false);
  });
});
