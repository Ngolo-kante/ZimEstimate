import { describe, expect, it } from 'vitest';
import { catalogueRateLabel } from '@/lib/pricing/verifiedPrices';
import { checkLine, marketRange, summariseCheck } from './marketCheck';

describe('quote comparison sources', () => {
  it('keeps each date and range basis with its line in a mixed quote', () => {
    const lines = ['lintel-230', 'rebar-12', 'sand-river', null].map((materialId) =>
      checkLine(
        { description: materialId ?? 'Unknown', quantity: 1, unit: 'each', unitPriceUsd: 18 },
        { materialId, unitFactor: 1 },
      ));
    expect(lines.map(line => line.market)).toEqual([
      expect.objectContaining({ checkedOn: '2026-11-06', verified: true, estimated: true }),
      expect.objectContaining({ checkedOn: '2026-10-11', verified: true, estimated: false }),
      expect.objectContaining({ checkedOn: '2026-02-18', verified: false, estimated: true }),
      null,
    ]);
    expect(summariseCheck(lines)).toMatchObject({ checked: 3, high: 1, fair: 2, unchecked: 1, quotedTotalUsd: 72 });
    expect(lines[1].overByUsd).toBeCloseTo(18 - 5.26);
  });

  it('identifies converted listings as an estimate even with multiple source prices', () => {
    const range = marketRange('downpipe-fittings')!;
    expect(range).toMatchObject({ verified: true, estimated: true, checkedOn: '2026-11-06' });
    expect(range.lowUsd).toBeCloseTo(range.midUsd * 0.9);
    expect(range.highUsd).toBeCloseTo(range.midUsd * 1.1);
  });

  it('labels calendar days with the year and preserves the source when a date is unusable', () => {
    expect(catalogueRateLabel(true, '2026-10-11')).toBe('Supplier listing · Checked 11 October 2026');
    expect(catalogueRateLabel(false, '2026-02-18')).toBe('Catalogue reference · Updated 18 February 2026');
    for (const date of [null, undefined, '', 'unknown', '2026-02-31']) {
      expect(catalogueRateLabel(false, date)).toBe('Catalogue reference · Date unavailable');
    }
  });
});
