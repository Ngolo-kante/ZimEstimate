/**
 * Water tanks in the materials catalog, one entry per type and size
 * (tank-<type>-<litres>). The list lives in waterTanks.json so the supplier
 * price script (scripts/pricing/facebook_prices.py) matches posts to the same
 * ids. None has a price yet: they stay unpriced, with a note, until the owner
 * confirms a supplier price.
 */
import data from './waterTanks.json';
import type { Material } from '@/lib/materials';

export interface WaterTankType {
  type: string;
  label: string;
  specifications: string;
  aliases: string[];
  litres: number[];
}

export const WATER_TANK_TYPES: WaterTankType[] = data.types;

export const waterTankId = (type: string, litres: number) => `tank-${type}-${litres}`;

export const waterTankMaterials: Material[] = WATER_TANK_TYPES.flatMap((tank) =>
  tank.litres.map((litres) => ({
    id: waterTankId(tank.type, litres),
    name: `${tank.label} ${litres.toLocaleString('en-US')}L`,
    category: 'plumbing' as const,
    subcategory: 'Water Storage',
    unit: 'each',
    specifications: tank.specifications,
    milestones: ['services'],
  })),
);

/** Why each tank has no price, in the shape of UNVERIFIED_NOTES. */
export const WATER_TANK_PRICE_NOTES: Record<string, string> = Object.fromEntries(
  waterTankMaterials.map((tank) => [
    tank.id,
    'No checked price yet. Collect supplier posts with scripts/pricing/facebook_prices.py and confirm on Admin → Scraper review.',
  ]),
);
