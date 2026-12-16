import { describe, expect, it } from 'vitest';
import { pricedPlanAreas } from '@/lib/calculations';
import { INITIAL_STATE } from '@/lib/vision/types';
import { planPricingConfig } from './useVisionTakeoff';

describe('plan result areas in m²', () => {
  const rooms = [{ area: 50 }, { area: 40 }];
  const config = planPricingConfig({
    ...INITIAL_STATE,
    verifiedTotalAreaM2: 110,
    config: { ...INITIAL_STATE.config, storeys: 2, upperFloorAreaM2: 70 },
  });

  it('counts both gross floors once and keeps the editor room sum separate', () => {
    expect(pricedPlanAreas(rooms, config)).toEqual({ rooms: 90, ground: 110, upper: 70, gross: 180 });
  });

  it('ignores a previous upper size when switched to one storey', () => {
    expect(pricedPlanAreas(rooms, { ...config, storeys: 1 }))
      .toEqual({ rooms: 90, ground: 110, upper: 0, gross: 110 });
  });

  it('uses the gross ground floor for an unspecified upper floor', () => {
    expect(pricedPlanAreas(rooms, { ...config, upperFloorAreaM2: undefined }))
      .toEqual({ rooms: 90, ground: 110, upper: 110, gross: 220 });
  });

  it('discards an earlier confirmation when cleared, including after serialization', () => {
    const cleared = planPricingConfig({ ...INITIAL_STATE, config, verifiedTotalAreaM2: null });
    expect(pricedPlanAreas(rooms, JSON.parse(JSON.stringify(cleared))))
      .toEqual({ rooms: 90, ground: 90, upper: 70, gross: 160 });
  });

  it('keeps the confirmed ground and revised upper size in the sign-in draft', () => {
    const restored = JSON.parse(JSON.stringify({ config: { ...config, upperFloorAreaM2: 75.5 } }));
    expect(pricedPlanAreas(rooms, restored.config))
      .toEqual({ rooms: 90, ground: 110, upper: 75.5, gross: 185.5 });
  });
});
