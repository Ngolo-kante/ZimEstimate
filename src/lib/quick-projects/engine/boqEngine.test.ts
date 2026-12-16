import { describe, expect, it } from 'vitest';
import { priceQuickEstimate } from './boqEngine';
import type { BOQItem, LaborConfig } from './types';

// One function prices the quick-project editor, saved cards, the shared page
// and the PDF. These tests work the expected money out by hand, so a change to
// labour, optional lines or markup that moves any total is caught here.

const line = (id: string, totalCostUsd: number, extra: Partial<BOQItem> = {}): BOQItem => ({
  id,
  category: 'Materials',
  description: id,
  quantity: 1,
  unit: 'each',
  unitCostUsd: totalCostUsd,
  totalCostUsd,
  included: true,
  owned: false,
  optional: false,
  ...extra,
});

const noLabour: LaborConfig = { enabled: false, method: 'percentage', percentage: 25 };
const tenPercent: LaborConfig = { enabled: true, method: 'percentage', percentage: 10 };

describe('priceQuickEstimate', () => {
  it('prices the worked example: labour on required materials, markup on everything', () => {
    const items = [line('panels', 100), line('extras', 20, { optional: true })];
    const quote = priceQuickEstimate(items, tenPercent, 5);
    expect(quote.materialsTotal).toBe(100);
    expect(quote.materialsSubtotal).toBe(120);
    expect(quote.labour).toBe(10);
    expect(quote.totals.markupUsd).toBeCloseTo(6.5, 10);
    expect(quote.totals.grandTotalUsd).toBeCloseTo(136.5, 10);
  });

  it.each([
    // [case, items, labour, markup, materials subtotal, labour, markup, total]
    ['owned and excluded rows cost nothing', [line('a', 50), line('owned', 40, { owned: true }), line('skip', 30, { included: false })], tenPercent, 0, 50, 5, 0, 55],
    ['zero markup adds no markup line', [line('a', 80)], tenPercent, 0, 80, 8, 0, 88],
    ['labour switched off', [line('a', 80)], noLabour, 10, 80, 0, 8, 88],
    ['an optional line left out is not priced', [line('a', 60), line('opt', 40, { optional: true, included: false })], tenPercent, 0, 60, 6, 0, 66],
    ['fractional rates keep their cents', [line('a', 0.045 * 1000), line('b', 0.085 * 3)], noLabour, 0, 45.255, 0, 0, 45.255],
    ['an empty quote is zero', [], tenPercent, 15, 0, 0, 0, 0],
  ] as const)('%s', (_case, items, labor, markup, subtotal, labour, markupUsd, total) => {
    const quote = priceQuickEstimate([...items], labor, markup);
    expect(quote.materialsSubtotal).toBeCloseTo(subtotal, 10);
    expect(quote.labour).toBeCloseTo(labour, 10);
    expect(quote.totals.markupUsd).toBeCloseTo(markupUsd, 10);
    expect(quote.totals.grandTotalUsd).toBeCloseTo(total, 10);
    expect(quote.quotedLines.some((l) => l.id === 'contractor_markup')).toBe(markupUsd > 0);
  });

  it('prices worker-days as rate × days × workers', () => {
    const labor: LaborConfig = { enabled: true, method: 'daily_rate', dailyRateUsd: 35, days: 4, workerCount: 3 };
    const quote = priceQuickEstimate([line('a', 200)], labor, 10);
    expect(quote.labour).toBe(420);
    expect(quote.totals.markupUsd).toBeCloseTo(62, 10);
    expect(quote.totals.grandTotalUsd).toBeCloseTo(682, 10);
    const labourLine = quote.quotedLines.find((l) => l.id === 'labor_total');
    expect(labourLine).toMatchObject({ quantity: 12, unit: 'man-days', unitCostUsd: 35 });
  });

  it('quoted lines add up to the total at displayed (cent) precision', () => {
    const items = [line('a', 12.345), line('b', 0.333, { optional: true }), line('c', 7.1)];
    const quote = priceQuickEstimate(items, tenPercent, 7.5);
    const cents = (usd: number) => Math.round(usd * 100);
    const sum = quote.quotedLines.reduce((total, l) => total + l.totalCostUsd, 0);
    expect(Math.abs(cents(sum) - cents(quote.totals.grandTotalUsd))).toBeLessThanOrEqual(1);
  });

  it('repeat calls give the same answer and never add labour or markup twice', () => {
    const items = [line('a', 100), line('b', 20, { optional: true })];
    const before = JSON.stringify(items);
    const first = priceQuickEstimate(items, tenPercent, 5);
    const second = priceQuickEstimate(items, tenPercent, 5);
    expect(JSON.stringify(items)).toBe(before);
    expect(second.totals.grandTotalUsd).toBe(first.totals.grandTotalUsd);
    expect(second.quotedLines.filter((l) => l.id === 'labor_total')).toHaveLength(1);
    expect(second.quotedLines.filter((l) => l.id === 'contractor_markup')).toHaveLength(1);
  });
});
