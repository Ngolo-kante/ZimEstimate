import { describe, expect, it } from 'vitest';
import { groupBoqByStage } from '@/lib/boqPresentation';
import { DEFAULT_CONFIG, type DetectedRoom, type VisionConfig } from '@/lib/vision/types';
import { generateBOQ, needsExteriorChoice } from './index';

const rooms: DetectedRoom[] = [{
  id: 'room', name: 'Room', dimensions: { width: 10, length: 12 }, area: 120,
  position: { x: 0, y: 0, width: 100, height: 120 }, wallType: 'external', isEdited: false,
}];

function price(scope: VisionConfig['scope'], options: Partial<VisionConfig> = {}) {
  return generateBOQ(rooms, [], { ...DEFAULT_CONFIG, scope, ...options });
}

// IDs are timestamped. Labour in ZWG uses the whole BOQ's material exchange rate.
function usdLines(lines: ReturnType<typeof price>) {
  return lines.map(({ materialId, category, quantity, unitPriceUsd, totalUsd, calculationNote }) =>
    ({ materialId, category, quantity, unitPriceUsd, totalUsd, calculationNote }));
}

describe('120 m² reviewed plan', () => {
  it('adds Services and its trades without changing roof quantities or USD costs', () => {
    const roof = price('roofing');
    const services = price('services');
    const combined = groupBoqByStage(price(['roofing', 'services']));
    expect(Object.keys(combined)).toEqual(['roofing', 'services']);
    for (const [stage, lines] of Object.entries({ roofing: roof, services })) {
      expect(lines.some((line) => line.category === stage)).toBe(true);
      expect(lines.every((line) => line.category === stage || line.category === 'labor_' + stage)).toBe(true);
      expect(usdLines(combined[stage])).toEqual(usdLines(lines));
    }
    expect(roof.filter((line) => line.category === 'labor_roofing').map((line) => line.materialId))
      .toEqual(['labor-roof_work']);
    expect(services.filter((line) => line.category === 'labor_services').map((line) => line.materialId))
      .toEqual(['labor-electrical', 'labor-plumbing']);
    expect(price(['roofing', 'services'], { includeLabor: false }).every((line) =>
      line.category === 'roofing' || line.category === 'services')).toBe(true);
  });

  it.each(['substructure', 'superstructure', 'finishing'] as const)('keeps two-storey %s labour inside the selected stage', (scope) => {
    const lines = price(scope, { storeys: 2 });
    expect(Object.keys(groupBoqByStage(lines))).toEqual([scope]);
    expect(lines.some((line) => line.category === 'labor_' + scope)).toBe(true);
    if (scope === 'superstructure') {
      expect(lines.find((line) => line.materialId === 'labor-to_slab')?.category).toBe('labor_superstructure');
    }
  });

  it('detects an empty exterior without changing Full House or adding work', () => {
    expect(needsExteriorChoice(DEFAULT_CONFIG)).toBe(false);
    expect(price('full_house').some((line) => line.category.endsWith('exterior'))).toBe(false);
    expect(needsExteriorChoice({ scope: 'exterior', includeExtras: [] })).toBe(true);
    expect(needsExteriorChoice({ scope: ['exterior'], includeExtras: ['kitchen'] })).toBe(true);
    expect(price('exterior')).toEqual([]);
  });

  it.each([
    { id: 'boundary', materials: ['durawall-panel', 'durawall-post', 'gate-vehicle', 'gate-pedestrian'], trade: 'labor-boundary_wall' },
    { id: 'paving', materials: ['paving-brick', 'cement-325', 'sand-river'], trade: 'labor-paving' },
  ])('prices only the chosen $id and its labour', ({ id, materials, trade }) => {
    const includeExtras = [id];
    expect(needsExteriorChoice({ scope: 'exterior', includeExtras })).toBe(false);
    const lines = price('exterior', { includeExtras });
    expect(Object.keys(groupBoqByStage(lines))).toEqual(['exterior']);
    expect(lines.map((line) => line.materialId)).toEqual([...materials, trade]);
    expect(price('exterior', { includeExtras, includeLabor: false }).map((line) => line.materialId)).toEqual(materials);
    expect(usdLines(price('roofing', { includeExtras }))).toEqual(usdLines(price('roofing')));
  });
});
