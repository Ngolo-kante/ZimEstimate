import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBestPrice, getMaterialById, materials } from '@/lib/materials';
import { UNVERIFIED_NOTES } from '@/lib/pricing/verifiedPrices';
import { waterTankMaterials } from './waterTanks';

describe('water tank catalog', () => {
  it('lists vertical, slimline, underground and cone-bottom tanks in the common sizes', () => {
    for (const type of ['vertical', 'slimline', 'underground', 'cone-bottom']) {
      for (const litres of [1000, 2500, 5000]) {
        const tank = getMaterialById(`tank-${type}-${litres}`);
        expect(tank, `tank-${type}-${litres}`).toBeDefined();
        expect(tank!.unit).toBe('each');
        expect(tank!.category).toBe('plumbing');
      }
    }
    expect(getMaterialById('tank-vertical-500')!.name).toBe('Vertical Water Tank 500L');
    expect(getMaterialById('tank-vertical-10000')!.name).toBe('Vertical Water Tank 10,000L');
    expect(getMaterialById('tank-underground-10000')).toBeDefined();
  });

  it('keeps every id unique and valid as a material_catalog key', () => {
    const ids = materials.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const tank of waterTankMaterials) expect(tank.id).toMatch(/^[a-z0-9][a-z0-9-]{1,63}$/);
  });

  it('leaves tanks unpriced, with a note, rather than inventing a price', () => {
    for (const tank of waterTankMaterials) {
      expect(getBestPrice(tank.id)).toBeUndefined();
      expect(UNVERIFIED_NOTES[tank.id]).toMatch(/No checked price/);
    }
  });

  it('has a review-matcher alias in migration 073 for every tank', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/073_water_tank_types.sql'), 'utf8');
    for (const tank of waterTankMaterials) expect(sql).toContain(`('${tank.id}', `);
  });
});
