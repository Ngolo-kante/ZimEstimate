import { describe, expect, it } from 'vitest';
import { buildLineFacts } from '@/lib/explain/lineFacts';
import { OWN_FIGURE_NOTE } from '@/lib/projectFees';
import { DEFAULT_CONFIG } from '@/lib/vision/types';
import { estimateRateDetails, generateBOQ } from './index';

const plan = generateBOQ([{
  id: 'room', name: 'Bedroom', dimensions: { width: 4, length: 5 }, area: 20,
  position: { x: 0, y: 0, width: 40, height: 50 }, wallType: 'internal', isEdited: false,
}], [], { ...DEFAULT_CONFIG, locationType: 'rural' }, 2, 3);

function lineFor(id: string) {
  const item = plan.find(item => item.materialId === id)!;
  return { ...item, stage: item.category, note: item.calculationNote };
}

describe('rate attribution in plan review and explanations', () => {
  it('uses the lintel check date even when the quantity has changed', () => {
    const line = { ...lineFor('lintel-230'), isEdited: true, quantity: 10 };
    const { basis } = estimateRateDetails(line, 'rural');
    expect(basis).toBe('Supplier listing · Checked 6 November 2026');
    expect(buildLineFacts(line, { locationType: 'rural' })).toContain(`Price: ${basis}.`);
  });

  it('keeps near-equal and explicitly entered rates separate from the supplier check', () => {
    const line = lineFor('lintel-115');
    for (const [override, basis] of [
      [{ ...line, unitPriceUsd: line.unitPriceUsd + 0.0001 }, 'Edited or saved rate · Date unavailable'],
      [{ ...line, note: `${line.note}\n${OWN_FIGURE_NOTE}` }, 'User-entered rate · Date unavailable'],
    ] as const) {
      const facts = buildLineFacts(override, {}).join('\n');
      expect(facts).toContain(basis);
      expect(facts).not.toMatch(/Supplier listing|2026/);
    }
    expect(estimateRateDetails({ ...line, rateEdited: true }).basis).toContain('User-entered rate');
  });

  it('distinguishes rural delivery, an urban reference and a price edit without changing the saved note', () => {
    const sand = lineFor('sand-river');
    expect(estimateRateDetails(sand, 'rural').basis).toBe('Delivered allowance (rural) · Date unavailable');
    expect(buildLineFacts(sand, { locationType: 'rural' }).join('\n')).toContain('Delivered allowance');
    const edited = { ...sand, unitPriceUsd: 18 };
    const display = estimateRateDetails(edited, 'rural');
    expect(display.basis).toBe('Edited or saved rate · Date unavailable');
    expect(estimateRateDetails({ ...edited, rateEdited: true }, 'rural').basis).toBe('User-entered rate · Date unavailable');
    expect(display.note).not.toContain('rural price');
    expect(edited.note).toContain('rural price');
    expect(buildLineFacts(edited, { locationType: 'rural' }).join('\n')).not.toMatch(/rural price|February/);
    expect(estimateRateDetails({ materialId: 'sand-river', unitPriceUsd: 18 }, 'urban').basis)
      .toBe('Catalogue reference · Updated 18 February 2026');
  });

  it('does not give a rural cement override the city supplier date, even at the exact city price', () => {
    const cement = lineFor('cement-325');
    expect(estimateRateDetails(cement, 'rural').basis).toContain('Delivered allowance');
    expect(estimateRateDetails({ ...cement, unitPriceUsd: 11.8 }, 'rural').basis).toBe('Edited or saved rate · Date unavailable');
  });

  it('keeps missing rates and labour distinct from checked prices', () => {
    expect(estimateRateDetails({ materialId: 'unknown', unitPriceUsd: 0 }).basis).toBe('Add from your quote');
    expect(estimateRateDetails(lineFor('labor-to_slab')).basis).toBe('Labour allowance · Date unavailable');
  });

  it('keeps the catalogue date for a priced planning allowance', () => {
    const cabin = { materialId: 'temp-cabin-6x3', unitPriceUsd: 350, note: '[Enablement Cost] Site cabin' };
    expect(estimateRateDetails(cabin).basis).toBe('Planning allowance · Catalogue reference · Updated 18 February 2026');
  });
});
