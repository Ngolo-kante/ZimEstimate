import { describe, expect, it } from 'vitest';
import { BRICK_INFO, CEMENT_INFO, DEFAULT_CONFIG, type DetectedRoom, type VisionConfig } from '@/lib/vision/types';
import { generateBOQ } from './index';

const rooms: DetectedRoom[] = [{
  id: 'room', name: 'Room', dimensions: { width: 10, length: 12 }, area: 120,
  position: { x: 0, y: 0, width: 100, height: 120 }, wallType: 'external', isEdited: false,
}];

function price(brickType: VisionConfig['brickType'], cementType: VisionConfig['cementType']) {
  const items = generateBOQ(rooms, [], {
    ...DEFAULT_CONFIG, brickType, cementType, storeys: 2, includeExtras: ['paving'],
  });
  // Ignore the generated IDs, compare names, rates, quantities, notes and both currencies.
  return items.map(line => ({ ...line, id: undefined }));
}

describe('plan material costing', () => {
  it.each([
    ['common', 'cement_325'],
    ['farm', 'cement_325'],
    ['common', 'cement_425'],
    ['farm', 'cement_425'],
    ['blocks_6inch', 'cement_425'],
    ['face_brick', 'cement_325'],
  ] as const)('prices %s and %s exactly as sole choices on both floors', (brick, cement) => {
    const withAlternatives = price(
      [brick, brick === 'common' ? 'farm' : 'common', 'blocks_8inch'],
      [cement, cement === 'cement_325' ? 'cement_425' : 'cement_325'],
    );
    expect(withAlternatives).toEqual(price(brick, cement));
    expect(withAlternatives).toEqual(price([brick], [cement]));
    const walls = withAlternatives.filter(line => line.materialName.includes('(Walls)'));
    expect(walls.some(line => line.materialId === BRICK_INFO[brick].materialId)).toBe(true);
    const concrete = withAlternatives.filter(line => line.materialId.startsWith('cement-') && line.category !== 'finishing');
    expect(concrete.length).toBeGreaterThan(0);
    expect(new Set(concrete.map(line => line.materialId))).toEqual(new Set([CEMENT_INFO[cement].materialId]));
  });
});
