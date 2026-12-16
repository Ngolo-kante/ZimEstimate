import { HOUSE_PROFILES } from './houseBudgetOptions';
import * as calculations from '@/lib/calculations';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADD_LATER_IDS } from './addLater';
import { estimateStageReach, stageStatusFromParams, stageStatusToParams, typicalRoomCount } from './stageBudgetEstimator';

describe('estimateStageReach', () => {
  it('returns all construction stages in order', () => {
    const result = estimateStageReach({
      budgetUsd: 15000,
      floorAreaM2: 120,
    });

    expect(result.rows).toHaveLength(5);
    expect(result.rows.map((row) => row.id)).toEqual([
      'substructure',
      'superstructure',
      'roofing',
      'finishing',
      'exterior',
    ]);
    // Plumbing and electrical sit inside the interior on this quick check.
    const interior = result.rows.find((row) => row.id === 'finishing')!;
    expect(interior.parts?.map((part) => part.label)).toEqual(['Finishes', 'Plumbing & electrical']);
    expect(interior.parts!.reduce((sum, part) => sum + part.usd, 0)).toBeCloseTo(interior.stageCostUsd, 6);
    expect(result.estimatedTotalUsd).toBeGreaterThan(0);
  });

  it('reports no completed stage for very small budgets', () => {
    const result = estimateStageReach({
      budgetUsd: 1,
      floorAreaM2: 120,
    });

    expect(result.reachableStageId).toBeNull();
    expect(result.reachableStageLabel).toBe('No stage completed');
    expect(result.coveragePercent).toBeGreaterThanOrEqual(0);
  });

  it('stops at the last funded stage with a positive cost', () => {
    const result = estimateStageReach({
      budgetUsd: 1_000_000,
      floorAreaM2: 120,
    });

    expect(result.reachableStageId).toBe('finishing');
    expect(result.reachableStageLabel).toBe('Interior & Finishing');
    expect(result.funding).toBe('materials');
    expect(result.coveragePercent).toBe(100);
    expect(result.rows.every((row) => row.affordable)).toBe(true);
  });

  it('falls back to safe defaults for invalid inputs', () => {
    const result = estimateStageReach({
      budgetUsd: Number.NaN,
      floorAreaM2: 0,
    });

    expect(result.estimatedTotalUsd).toBeGreaterThan(0);
    expect(result.rows).toHaveLength(5);
  });
});

describe('funding from generated lines', () => {
  const input = { budgetUsd: 1_000_000, floorAreaM2: 120, includeLabor: true, addLater: ADD_LATER_IDS };
  const lines = calculations.generateBOQFromBasics({
    floorArea: 120, roomCount: typicalRoomCount(120), wallHeight: 2.7, brickTypes: ['common'],
    cementTypes: ['cement_325'], scope: 'full_house', includeLabor: true,
  });
  const sum = (items: typeof lines) => items.reduce((total, item) => total + item.totalUsd, 0);
  afterEach(() => { vi.restoreAllMocks(); });

  it('requires a named quote for a missing material rate and stops reach before that stage', () => {
    const roof = lines.find(item => item.category === 'roofing')!;
    const generated = lines.map(item => item === roof ? { ...item, unitPriceUsd: 0, totalUsd: 0 } : item);
    vi.spyOn(calculations, 'generateBOQFromBasics').mockReturnValue(generated);
    const result = estimateStageReach(input);
    expect(result.estimatedTotalUsd).toBeCloseTo(sum(generated), 2);
    expect(result).toMatchObject({ funding: 'quotes', quotes: [roof.materialName], reachableStageId: 'superstructure' });
    expect(result.rows[2]).toMatchObject({ quotes: [roof.materialName], affordable: false, deferred: false });
    expect(result.rows[3].affordable).toBe(false);
    for (const roofing of ['skip', 'built'] as const) {
      expect(estimateStageReach({ ...input, stageStatus: { roofing } })).toMatchObject({ quotes: [], funding: 'selected' });
    }
  });

  it('does not backfill an absent stage or call it deferred', () => {
    const generated = lines.filter(item => !item.category.endsWith('exterior'));
    vi.spyOn(calculations, 'generateBOQFromBasics').mockReturnValue(generated);
    const result = estimateStageReach(input);
    expect(result.estimatedTotalUsd).toBeCloseTo(sum(generated), 2);
    expect(result.rows.at(-1)).toMatchObject({
      stageCostUsd: 0, coveragePercent: 0, affordable: false, deferred: false, quotes: ['External Work'],
    });
    expect(result.funding).toBe('quotes');
    expect(result.reachableStageId).toBe('finishing');
  });

  it('has no funded work when the only selected stage has no priced lines', () => {
    vi.spyOn(calculations, 'generateBOQFromBasics').mockReturnValue([]);
    const result = estimateStageReach({
      ...input, stageStatus: { substructure: 'built', superstructure: 'built', finishing: 'skip', exterior: 'skip' },
    });
    expect(result).toMatchObject({
      estimatedTotalUsd: 0, coveragePercent: 0, funding: 'quotes', quotes: ['Roofing'], reachableStageId: null,
    });
  });

  it('uses no substitute percentage for absent or deliberately zero labour', () => {
    const freeRoof = estimateStageReach({ ...input, laborRates: { roof_work: 0 } });
    const generated = lines.filter(item => item.category !== 'labor_roofing');
    vi.spyOn(calculations, 'generateBOQFromBasics').mockReturnValue(generated);
    const result = estimateStageReach(input);
    expect(result.estimatedTotalUsd).toBeCloseTo(sum(generated), 2);
    expect(result.laborUsd).toBeCloseTo(sum(generated.filter(item => item.category.startsWith('labor_'))), 2);
    expect(result.laborUsd).toBe(freeRoof.laborUsd);
    expect(result.quotes).toEqual(['Labour — Roof carpentry & covering']);
    expect(freeRoof.quotes).toEqual([]);
  });

  it('keeps a missing extra rate with the deferred item until it is included', () => {
    const kitchen = lines.find(item => item.materialId === 'kitchen-units')!;
    vi.spyOn(calculations, 'generateBOQFromBasics').mockReturnValue(lines.map(item =>
      item === kitchen ? { ...item, unitPriceUsd: 0, totalUsd: 0 } : item));
    const moveIn = estimateStageReach({ ...input, addLater: [] });
    expect(moveIn).toMatchObject({ funding: 'move-in', quotes: [] });
    expect(moveIn.addLater.find(item => item.id === 'kitchen')).toMatchObject({ usd: 0, quotes: [kitchen.materialName] });
    expect(estimateStageReach(input)).toMatchObject({ funding: 'quotes', quotes: [kitchen.materialName] });
  });

  it('reconciles every combination of extras with the generated BOQ including trades', () => {
    for (let mask = 0; mask < 2 ** ADD_LATER_IDS.length; mask++) {
      const addLater = ADD_LATER_IDS.filter((_, index) => mask & (1 << index));
      const result = estimateStageReach({ ...input, addLater });
      expect(result.quotes).toEqual([]);
      expect(result.estimatedTotalUsd + result.addLaterUsd).toBeCloseTo(sum(lines), 2);
      expect(result.laborByTrade.reduce((total, trade) => total + trade.usd, 0)).toBeCloseTo(result.laborUsd, 2);
    }
  });

  it('keeps an unpriced trade out of both the deferred amount and the selected cost', () => {
    const generated = lines.map(item => item.materialId === 'labor-boundary_wall'
      ? { ...item, unitPriceUsd: 0, totalUsd: 0 } : item);
    vi.spyOn(calculations, 'generateBOQFromBasics').mockReturnValue(generated);
    const deferred = estimateStageReach({ ...input, addLater: [] });
    expect(deferred.quotes).toEqual([]);
    expect(deferred.addLater.find(item => item.id === 'boundary')?.quotes).toEqual(['Labour — Boundary wall']);
    expect(deferred.estimatedTotalUsd + deferred.addLaterUsd).toBeCloseTo(sum(generated), 2);
    const included = estimateStageReach(input);
    expect(included.quotes).toEqual(['Labour — Boundary wall']);
    expect(included.estimatedTotalUsd).toBeCloseTo(sum(generated), 2);
    expect(included.reachableStageId).toBe('finishing');
  });

  it('requires the exact price of every stage, labour and extra to fund a full build', () => {
    const all = estimateStageReach(input);
    expect(all.estimatedTotalUsd).toBeCloseTo(sum(lines), 2);
    expect(all.funding).toBe('full');
    expect(estimateStageReach({ ...input, budgetUsd: all.estimatedTotalUsd })).toMatchObject({
      funding: 'full', reachableStageId: 'exterior',
    });
    expect(estimateStageReach({ ...input, budgetUsd: all.estimatedTotalUsd - 0.01 }).funding).toBe('short');
    expect(estimateStageReach({ ...input, addLater: ['boundary', 'paving'] })).toMatchObject({
      funding: 'move-in', reachableStageId: 'exterior',
    });
  });
});

describe('labour in the stage estimate', () => {
  it('adds each trade’s labour, priced the way builders quote it, on top of its materials', () => {
    const base = { budgetUsd: 10000, floorAreaM2: 120, locationType: 'urban' as const };
    const materialsOnly = estimateStageReach(base);
    const withLabour = estimateStageReach({ ...base, includeLabor: true });
    expect(materialsOnly.laborUsd).toBe(0);
    expect(withLabour.materialsUsd).toBeCloseTo(materialsOnly.materialsUsd, 6);
    expect(withLabour.laborUsd).toBeGreaterThan(withLabour.materialsUsd * 0.25);
    expect(withLabour.laborUsd).toBeLessThan(withLabour.materialsUsd * 0.45);
    // Explained trade by trade, in each trade's own unit, adding up to the total.
    const plastering = withLabour.laborByTrade.find((trade) => trade.id === 'plastering')!;
    expect(plastering.rateLabel).toBe('$7.40/m² of floor');
    expect(plastering.usd).toBeCloseTo(7.4 * 120, 2);
    expect(withLabour.laborByTrade.find((trade) => trade.id === 'plumbing')!.rateLabel).toBe('35% of materials');
    expect(withLabour.laborByTrade.reduce((sum, trade) => sum + trade.usd, 0)).toBeCloseTo(withLabour.laborUsd, 6);
    expect(withLabour.estimatedTotalUsd).toBeCloseTo(withLabour.materialsUsd + withLabour.laborUsd, 6);
    expect(withLabour.coveragePercent).toBeLessThan(materialsOnly.coveragePercent);
  });
});

describe('stages already built or left for later', () => {
  const base = { budgetUsd: 6000, floorAreaM2: 120, locationType: 'urban' as const, includeLabor: true };

  it('spends the budget from the first stage still to build', () => {
    const all = estimateStageReach(base);
    const fromRoof = estimateStageReach({ ...base, stageStatus: { substructure: 'built', superstructure: 'built' } });
    const cost = (id: string) => all.rows.find((row) => row.id === id)!.stageCostUsd;
    expect(fromRoof.estimatedTotalUsd).toBeCloseTo(cost('roofing') + cost('finishing') + cost('exterior'), 6);
    // The roof is now the first thing the money pays for.
    const roof = fromRoof.rows.find((row) => row.id === 'roofing')!;
    expect(roof.coveragePercent).toBeCloseTo(Math.min(100, (6000 / cost('roofing')) * 100), 6);
    expect(fromRoof.rows.find((row) => row.id === 'substructure')).toMatchObject({ status: 'built', affordable: true, coveragePercent: 100 });
    expect(fromRoof.coveragePercent).toBeGreaterThan(all.coveragePercent);
  });

  it('leaves a stage for later out of the total but keeps its cost on show', () => {
    // The whole house, "add later" items ticked, so the exterior has its wall and paving.
    const all = estimateStageReach({ ...base, addLater: ADD_LATER_IDS });
    const noExterior = estimateStageReach({ ...base, addLater: ADD_LATER_IDS, stageStatus: { exterior: 'skip' } });
    const exterior = noExterior.rows.find((row) => row.id === 'exterior')!;
    expect(exterior).toMatchObject({ status: 'skip', affordable: false, coveragePercent: 0 });
    expect(exterior.stageCostUsd).toBeCloseTo(all.rows.find((row) => row.id === 'exterior')!.stageCostUsd, 6);
    expect(noExterior.estimatedTotalUsd).toBeCloseTo(all.estimatedTotalUsd - exterior.stageCostUsd, 6);
    expect(noExterior.materialsUsd + noExterior.laborUsd).toBeCloseTo(noExterior.estimatedTotalUsd, 6);
  });

  it('does not invent a floor-area charge when all remaining work is deferred', () => {
    const options = {
      ...base,
      stageStatus: { substructure: 'built', superstructure: 'built', roofing: 'built', finishing: 'built' },
    } as const;
    const deferred = estimateStageReach(options);
    expect(deferred.estimatedTotalUsd).toBe(0);
    expect(deferred.coveragePercent).toBe(100);
    expect(deferred).toMatchObject({ funding: 'deferred', reachableStageId: null, quotes: [] });
    expect(deferred.rows.at(-1)).toMatchObject({ deferred: true, coveragePercent: 100 });
    const restored = estimateStageReach({ ...options, addLater: ['boundary'] });
    expect(restored.estimatedTotalUsd).toBeGreaterThan(0);
    expect(restored.estimatedTotalUsd).toBeCloseTo(deferred.addLater.find(item => item.id === 'boundary')!.usd, 1);
  });

  it('reports full coverage when the only stage left is affordable', () => {
    const result = estimateStageReach({
      ...base,
      addLater: ['boundary', 'paving'],
      budgetUsd: 1_000_000,
      stageStatus: { substructure: 'built', superstructure: 'built', roofing: 'built', finishing: 'built' },
    });
    expect(result.coveragePercent).toBe(100);
    expect(result.reachableStageId).toBe('exterior');
    expect(result.funding).toBe('selected');
  });
});

describe('stage choices in links', () => {
  it('round-trips through link parameters and refuses a link with nothing left to build', () => {
    const status = { substructure: 'built', superstructure: 'built', exterior: 'skip' } as const;
    const params = new URLSearchParams(stageStatusToParams(status));
    expect(params.toString()).toBe('done=substructure%2Csuperstructure&later=exterior');
    expect(stageStatusFromParams(params)).toEqual(status);
    expect(stageStatusFromParams(new URLSearchParams('done=substructure,superstructure,roofing,finishing,exterior'))).toEqual({});
    expect(stageStatusFromParams(new URLSearchParams('done=garden'))).toEqual({});
  });
});

describe('a labour rate of the user’s own', () => {
  it('replaces that trade’s default and leaves the others', () => {
    const base = { budgetUsd: 10000, floorAreaM2: 120, locationType: 'urban' as const, includeLabor: true };
    const standard = estimateStageReach(base);
    const own = estimateStageReach({ ...base, laborRates: { plastering: 10 } });
    expect(own.laborUsd - standard.laborUsd).toBeCloseTo((10 - 7.4) * 120, 2);
  });
});

describe('parts people add later', () => {
  const base = { budgetUsd: 20000, floorAreaM2: 120, locationType: 'urban' as const, includeLabor: true };
  const everything = ADD_LATER_IDS;

  it('leaves them out of the headline, with their labour, and lists what they cost', () => {
    const moveIn = estimateStageReach(base);
    const full = estimateStageReach({ ...base, addLater: everything });
    expect(moveIn.addLater.map((item) => item.id)).toEqual(['kitchen', 'boundary', 'paving', 'geyser', 'bath', 'outside_paint']);
    expect(moveIn.addLater.every((item) => !item.included && item.usd > 0)).toBe(true);
    // Ticking everything puts back exactly what was left out, labour included.
    expect(moveIn.estimatedTotalUsd + moveIn.addLaterUsd).toBeCloseTo(full.estimatedTotalUsd, 0);
    expect(full.addLaterUsd).toBe(0);
    // The boundary wall takes its own labour with it.
    const boundary = moveIn.addLater.find((item) => item.id === 'boundary')!;
    expect(boundary.usd).toBeGreaterThan(full.laborByTrade.find((trade) => trade.id === 'boundary_wall')!.usd);
    expect(moveIn.laborByTrade.some((trade) => trade.id === 'boundary_wall')).toBe(false);
    expect(moveIn.laborByTrade.reduce((sum, trade) => sum + trade.usd, 0)).toBeCloseTo(moveIn.laborUsd, 1);
    // Floor tiles and ceilings stay in.
    expect(moveIn.laborByTrade.some((trade) => trade.id === 'tiling')).toBe(true);
    expect(moveIn.laborByTrade.some((trade) => trade.id === 'ceilings')).toBe(true);
  });

  it('counts a ticked item and only that one', () => {
    const moveIn = estimateStageReach(base);
    const withKitchen = estimateStageReach({ ...base, addLater: ['kitchen'] });
    const kitchen = moveIn.addLater.find((item) => item.id === 'kitchen')!.usd;
    expect(withKitchen.estimatedTotalUsd - moveIn.estimatedTotalUsd).toBeCloseTo(kitchen, 1);
    expect(withKitchen.addLater.find((item) => item.id === 'kitchen')!.included).toBe(true);
    expect(moveIn.addLaterUsd - withKitchen.addLaterUsd).toBeCloseTo(kitchen, 1);
  });

  it('treats an emptied stage as done, and offers nothing in a stage already built', () => {
    const moveIn = estimateStageReach({ ...base, budgetUsd: 1e6 });
    const exterior = moveIn.rows.find((row) => row.id === 'exterior')!;
    expect(exterior.stageCostUsd).toBe(0);
    expect(exterior.coveragePercent).toBe(100);
    const built = estimateStageReach({ ...base, stageStatus: { exterior: 'built' } });
    expect(built.addLater.some((item) => item.id === 'boundary' || item.id === 'paving')).toBe(false);
  });
});

describe('rooms in a typical house', () => {
  it('counts a 120 m² 3-bed as 7 rooms, and never fewer than 4', () => {
    expect(typicalRoomCount(120)).toBe(7);
    expect(typicalRoomCount(40)).toBe(4);
    expect(typicalRoomCount(213)).toBe(13);
  });
});


describe('double-storey stage estimates', () => {
  const input = {
    budgetUsd: 40000, floorAreaM2: 240, storeys: 2 as const,
    locationType: 'urban' as const, brickTypes: ['common' as const],
    wallHeightM: HOUSE_PROFILES.standard.wallHeightM,
    cementTypes: [HOUSE_PROFILES.standard.cementType],
  };

  it('passes storeys through and counts the slab and stair in Structural Walls & Frame', () => {
    const result = estimateStageReach(input);
    const items = calculations.generateBOQFromBasics({
      floorArea: input.floorAreaM2, roomCount: typicalRoomCount(input.floorAreaM2),
      storeys: 2, wallHeight: input.wallHeightM, brickTypes: input.brickTypes,
      cementTypes: input.cementTypes, locationType: input.locationType,
      scope: 'full_house', includeLabor: false,
    });
    const structure = items.filter((item) => item.category === 'superstructure');
    const slabAndStair = structure.filter((item) => /First-floor Slab|Staircase/.test(item.materialName));
    expect(slabAndStair.length).toBeGreaterThan(0);
    const cost = (lines: typeof items) => lines.reduce((sum, item) => sum + item.totalUsd, 0);
    const walls = result.rows.find((row) => row.id === 'superstructure')!;
    expect(walls.label).toBe('Structural Walls & Frame');
    expect(walls.stageCostUsd).toBeCloseTo(cost(structure), 6);
    expect(walls.stageCostUsd - cost(structure.filter((item) => !slabAndStair.includes(item))))
      .toBeCloseTo(cost(slabAndStair), 6);
    const single = estimateStageReach({ ...input, storeys: 1 });
    expect(walls.stageCostUsd).toBeGreaterThan(single.rows.find((row) => row.id === 'superstructure')!.stageCostUsd);
    expect(result.rows.find((row) => row.id === 'roofing')!.stageCostUsd)
      .toBeLessThan(single.rows.find((row) => row.id === 'roofing')!.stageCostUsd);
  });

  it('keeps default estimates unchanged and explains labour over both floors with one roof', () => {
    expect(estimateStageReach({ ...input, storeys: undefined }))
      .toEqual(estimateStageReach({ ...input, storeys: 1 }));
    const result = estimateStageReach({ ...input, includeLabor: true });
    const trade = (id: string) => result.laborByTrade.find((entry) => entry.id === id)!;
    expect(trade('plastering').usd).toBeCloseTo(240 * 7.4, 2);
    expect(trade('roof_work').usd).toBeCloseTo(120 * 6.7, 2);
    expect(trade('ceilings').usd).toBeCloseTo(120 * 0.95 * 5, 2);
    expect(result.laborByTrade.reduce((sum, entry) => sum + entry.usd, 0)).toBeCloseTo(result.laborUsd, 1);
  });
});
