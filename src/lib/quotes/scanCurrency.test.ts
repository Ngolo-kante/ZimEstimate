import { describe, expect, it } from 'vitest';
import { normaliseScannedBoq } from '../vision/boq-scan';
import { checkLine, summariseCheck } from './marketCheck';
import {
  currencyDescription, priceSummary, projectItems, quoteLines, rateDescription, restoreScanRates,
  reviewItems, scanCurrency, type ReviewItem, type ScanCurrency,
} from './scanCurrency';

const items = [
  { description: 'Cement', quantity: 2, unit: 'bags', unitPrice: 300, confidence: 95 },
  { description: 'Sand', quantity: 3, unit: 'cubes', unitPrice: 120, confidence: 55, note: 'Smudged' },
];
const legacy = items.map(({ unitPrice, ...item }) => ({ ...item, unitPriceUsd: unitPrice }));

// Exercise the two client request builders and the comparison engine on the same rows.
function expectRates(rows: ReviewItem[], currency: ScanCurrency, expected: (number | null)[], subtotal: number) {
  const saved = projectItems(rows, currency);
  const checked = quoteLines(rows, currency);
  expect(saved.map(row => row.unit_price_usd)).toEqual(expected.map(rate => rate ?? 0));
  expect(saved.map(row => row.unit_price_zwg)).toEqual([0, 0]);
  expect(saved.map(row => row.quantity)).toEqual([2, 3]);
  expect(checked).toEqual(items.map(({ description, quantity, unit }, i) => ({
    description, quantity, unit, unitPriceUsd: expected[i],
  })));
  const results = checked.map((line, i) => checkLine(line, {
    materialId: i === 0 ? 'cement-425' : 'sand-river', unitFactor: 1,
  }));
  expect(summariseCheck(results)).toMatchObject({
    quotedTotalUsd: subtotal,
    checked: expected.filter(rate => rate !== null).length,
  });
  expect(priceSummary(rows, currency)).toEqual({ subtotal, unpriced: expected.filter(rate => rate === null).length });
  for (const [i, rate] of expected.entries()) {
    expect(saved[i]).not.toHaveProperty('originalUnitPrice');
    if (rate === null) {
      expect(saved[i].notes).toContain('Add from your quote');
      expect(results[i].verdict).toBe('unchecked');
    }
  }
}

describe('currency review in BOQ Scanner and Quote Check', () => {
  it.each([
    { tag: { currency: 'ZWG' }, label: 'ZWG' },
    { tag: {}, label: 'Currency unknown' },
    { tag: { currency: null }, label: 'Currency unknown' },
    { tag: { currency: 'USD', currencyUncertain: true }, label: 'USD (uncertain)' },
    { tag: { currency: 'USD?' }, label: 'USD? (uncertain)' },
  ])('keeps $label reference-only until confirmed or replaced', ({ tag, label }) => {
    const scan = normaliseScannedBoq({ ...tag, items });
    expect(scan.items.map(item => item.unitPriceUsd)).toEqual([null, null]);
    const currency = scanCurrency(scan);
    expect(currencyDescription(currency)).toBe(label);
    const rows = reviewItems(scan.items);
    expect(rows.map(item => item.originalUnitPrice)).toEqual([300, 120]);
    expect(rateDescription(rows[0], currency)).toContain(`${label} 300 each. Unpriced · Add from your quote`);
    expectRates(rows, currency, [null, null], 0);
    expectRates(reviewItems(legacy), scanCurrency(tag), [null, null], 0);

    rows[0].enteredUsd = 10.25;
    expectRates(rows, currency, [10.25, null], 20.5);
    expect(rows[0].originalUnitPrice).toBe(300);
    const confirmed = { ...currency, useScannedUsd: true };
    expectRates(rows, confirmed, [10.25, 120], 380.5);
    expectRates(rows, currency, [10.25, null], 20.5);
  });

  it('keeps clear USD editable, including a deliberate blank after re-confirmation', () => {
    const scan = normaliseScannedBoq({ currency: 'USD', items });
    expect(scan.items.map(item => item.unitPriceUsd)).toEqual([300, 120]);
    const currency = scanCurrency(scan);
    const rows = reviewItems(scan.items);
    expectRates(rows, currency, [300, 120], 960);
    expectRates(reviewItems(legacy), currency, [300, 120], 960);
    rows[0].enteredUsd = null;
    rows[1].enteredUsd = 9;
    expectRates(rows, { ...currency, useScannedUsd: false }, [null, 9], 27);
    expectRates(rows, currency, [null, 9], 27);
  });

  it('requires review when a printed ZWG marker contradicts the USD tag', () => {
    const scan = normaliseScannedBoq({ currency: 'USD', items: [{ ...items[0], unitPrice: 'ZWG 300' }, items[1]] });
    expect(scan.currencyUncertain).toBe(true);
    expect(scan.currencyLabel).toContain('ZWG');
    expect(scan.items[0]).toMatchObject({ originalUnitPrice: 300, unitPriceUsd: null });
    expectRates(reviewItems(scan.items), scanCurrency(scan), [null, null], 0);
  });

  it('never fills an absent or zero rate on confirmation', () => {
    const scan = normaliseScannedBoq({ currency: 'ZWG', items: [
      { ...items[0], unitPrice: null, unitPriceUsd: 300 },
      { ...items[1], unitPrice: 0 },
    ] });
    expectRates(reviewItems(scan.items), { ...scanCurrency(scan), useScannedUsd: true }, [null, null], 0);
  });

  it('reopens old untagged drafts for review without submitting their dollar fields', () => {
    const draft = restoreScanRates({ items: legacy });
    expect(draft.resume).toBe(false);
    expect(draft.items[0]).toMatchObject({ originalUnitPrice: 300, quantity: 2 });
    expect(draft.items[0]).not.toHaveProperty('unitPriceUsd');
    expectRates(draft.items, draft.currency, [null, null], 0);
  });

  it.each([true, false])('restores edits and the explicit currency decision (%s) after sign-in', useScannedUsd => {
    const currency = { ...scanCurrency({ currency: 'ZWG' }), useScannedUsd };
    const rows = reviewItems(legacy);
    rows[0].enteredUsd = 10;
    const draft = restoreScanRates(JSON.parse(JSON.stringify({ currency, items: rows })));
    expect(draft.resume).toBe(true);
    expect(draft.items).toEqual(rows);
    expectRates(draft.items, draft.currency, [10, useScannedUsd ? 120 : null], useScannedUsd ? 380 : 20);
  });
});
