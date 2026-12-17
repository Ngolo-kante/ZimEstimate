import { describe, expect, it } from 'vitest';
import { marketSnapshot, priceMove } from './priceTrend';
import { MANUAL_PRICE_SOURCE, type PublishedObservation } from './publishedPrice';

const now = Date.parse('2026-12-01T12:00:00Z');
const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString();
const current = { priceUsd: 10, at: daysAgo(0), unit: 'bag', baselineUsd: 10 };
const catalogue = ['cement', 'lime', 'sand'].map(id => ({
  id, name: id, category: 'materials', unit: 'bag',
  priceUsd: 11, priceZwg: null, lastUpdated: '2026-01-01',
}));
const row = (days: number, overrides: Partial<PublishedObservation> = {}): PublishedObservation => ({
  id: String(days), material_key: 'cement', unit: 'bag', price_usd: 10, price_zwg: null,
  review_status: 'auto', scraped_at: daysAgo(days), source_name: 'Shop', supplier_name: null,
  ...overrides,
});

describe('market comparisons', () => {
  it.each([28, 120])('includes a price exactly %i days earlier', days => {
    expect(priceMove(current, [row(days)])?.since).toBe(daysAgo(days));
  });

  it.each([27, 121])('excludes a price %i days earlier', days => {
    expect(priceMove(current, [row(days)])).toBeNull();
  });

  it('skips incompatible, missing, unapproved, invalid and implausible rows before selecting', () => {
    const invalid = [
      row(28, { unit: 'tonne', price_usd: 5 }),
      row(29, { unit: null }),
      row(30, { review_status: 'pending' }),
      row(31, { review_status: 'rejected' }),
      row(32, { source_name: MANUAL_PRICE_SOURCE }),
      row(33, { scraped_at: 'invalid' }),
      row(34, { scraped_at: '2026-09-31' }),
      row(35, { price_usd: Infinity }),
      row(36, { price_usd: 0 }),
      row(37, { price_usd: 0.99 }),
      row(38, { price_usd: 101 }),
    ];
    expect(priceMove(current, invalid)).toBeNull();
    expect(priceMove(current, [...invalid,
      row(100), row(91, { unit: ' BAG ', review_status: 'confirmed', price_usd: 8 }), row(92),
    ])).toMatchObject({ since: daysAgo(91), changePercent: 25, trend: 'up' });
  });

  it('checks both the catalogue baseline and the pair ratio', () => {
    expect(priceMove({ ...current, priceUsd: 90 }, [row(40, { price_usd: 110 })])).toBeNull();
    expect(priceMove({ ...current, priceUsd: 90 }, [row(40, { price_usd: 5 })])).toBeNull();
    expect(priceMove(current, [row(40, {
      source_name: MANUAL_PRICE_SOURCE, review_status: 'confirmed', price_usd: 101,
    })])).toBeNull();
  });

  it('compares instants across offsets and rejects invalid current readings', () => {
    const latest = '2026-10-01T23:00:00Z';
    const history = [row(61, { scraped_at: latest }), row(61, { scraped_at: '2026-10-02T00:00:00+02:00' })];
    expect(priceMove(current, history)?.since).toBe(latest);
    expect(priceMove({ ...current, at: 'invalid' }, history)).toBeNull();
    expect(priceMove({ ...current, priceUsd: Infinity }, history)).toBeNull();
    expect(priceMove({ ...current, unit: null }, history)).toBeNull();
  });
});

describe('Market Insights coverage and summaries', () => {
  it('keeps an unmatched price out of movers and the average until a comparable row arrives', () => {
    const rows = [
      row(0), row(28, { price_usd: 5, unit: 'tonne', source_name: 'Bulk' }),
      row(1, { material_key: 'lime', price_usd: 9 }), row(50, { material_key: 'lime' }),
    ];
    const unmatched = marketSnapshot(catalogue, rows, now);
    expect(unmatched.items[0]).toMatchObject({ priceUsd: 10, isCatalogue: false, move: null });
    expect(unmatched).toMatchObject({ measured: 1, avgChange: -10, risingCount: 0, fallingCount: 1, sourceCount: 1 });

    const matched = marketSnapshot(catalogue, [...rows, row(91, { price_usd: 8, source_name: 'Old' })], now);
    expect(matched.items[0]).toMatchObject({ lastUpdated: daysAgo(0), move: { since: daysAgo(91), changePercent: 25 } });
    expect(matched).toMatchObject({ measured: 2, avgChange: 7.5, risingCount: 1, fallingCount: 1, sourceCount: 1 });
  });

  it('counts distinct recent eligible sources across visible materials, including non-winning quotes', () => {
    const result = marketSnapshot(catalogue, [
      row(1), row(2, { material_key: 'lime', source_name: ' SHOP ' }),
      row(30, { source_name: null, supplier_name: 'Yard' }),
      row(31, { source_name: 'Stale' }),
      row(-1, { source_name: 'Future' }),
      row(3, { source_name: 'Invalid', scraped_at: 'bad date' }),
      row(4, { source_name: 'Hidden', material_key: 'hidden' }),
      row(5, { source_name: 'Wrong unit', unit: 'tonne' }),
      row(6, { source_name: 'Outlier', price_usd: 200 }),
      row(7, { source_name: 'Pending', review_status: 'pending' }),
      row(8, { source_name: '   ' }),
      row(9, { source_name: MANUAL_PRICE_SOURCE, review_status: 'confirmed' }),
      row(10, { source_name: MANUAL_PRICE_SOURCE, review_status: 'confirmed' }),
    ], now);
    expect(result.sourceCount).toBe(3);
    expect(result.items[0].lastUpdated).toBe(daysAgo(9));
  });

  it('keeps old confirmed manual prices published and measures relative to them without counting stale sources', () => {
    const result = marketSnapshot(catalogue, [
      row(1), row(60, { source_name: MANUAL_PRICE_SOURCE, review_status: 'confirmed', price_usd: 120 }),
      row(180, { price_usd: 100 }),
    ], now);
    expect(result.sourceCount).toBe(1);
    expect(result.items[0]).toMatchObject({ priceUsd: 120, isCatalogue: false, move: { changePercent: 20 } });
  });

  it('compares prices saved without a unit with each other, never with a known unit', () => {
    const unitless = { ...current, unit: null };
    expect(priceMove(unitless, [row(40, { unit: null, price_usd: 8 })])).toMatchObject({ changePercent: 25 });
    expect(priceMove(unitless, [row(40, { price_usd: 8 })])).toBeNull();
    expect(priceMove(current, [row(40, { unit: null, price_usd: 8 })])).toBeNull();
  });

  it('preserves publication of an unknown unit but never compares it with a known unit', () => {
    const result = marketSnapshot(catalogue, [
      row(0, { unit: null }), row(42, { price_usd: 5 }),
      row(1, { material_key: 'lime' }), row(50, { material_key: 'lime' }),
    ], now);
    expect(result.items[0]).toMatchObject({ isCatalogue: false, priceUsd: 10, move: null });
    expect(result).toMatchObject({ measured: 1, avgChange: 0, risingCount: 0, fallingCount: 0 });
  });

  it('distinguishes failure, empty results, and a catalogue fallback among published prices', () => {
    expect(marketSnapshot(catalogue, null, now)).toMatchObject({ sourceCount: null, empty: false, avgChange: null });
    expect(marketSnapshot(catalogue, [], now)).toMatchObject({ sourceCount: 0, empty: true, avgChange: null });
    const result = marketSnapshot(catalogue, [row(0), row(31, { material_key: 'lime' })], now);
    expect(result.items[1]).toMatchObject({ isCatalogue: true, priceUsd: 11, move: null });
    expect(result).toMatchObject({ sourceCount: 1, empty: false, measured: 0, avgChange: null });
  });
});
