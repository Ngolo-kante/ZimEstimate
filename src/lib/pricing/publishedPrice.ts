export const MANUAL_PRICE_SOURCE = 'Admin manual price';

export type PublishedObservation = {
  id: string;
  material_key: string;
  price_usd: number | null;
  price_zwg: number | null;
  unit: string | null;
  source_name: string | null;
  supplier_name: string | null;
  scraped_at: string;
  review_status: 'auto' | 'pending' | 'confirmed' | 'rejected';
};

function eligible<T extends PublishedObservation>(
  rows: T[],
  unit: string,
  baselineUsd?: number | null,
  now = Date.now(),
): T[] {
  return rows.filter((row) => {
    if (!Number.isFinite(row.price_usd) || !row.price_usd || row.price_usd <= 0) return false;
    if (!['auto', 'confirmed'].includes(row.review_status)) return false;
    // An empty expected unit means the caller does not know it; skip the check.
    if (unit.trim() && row.unit && row.unit.trim().toLowerCase() !== unit.trim().toLowerCase()) return false;
    const age = now - new Date(row.scraped_at).getTime();
    if (!Number.isFinite(age) || age < 0) return false;
    if (row.source_name === MANUAL_PRICE_SOURCE) return row.review_status === 'confirmed';
    if (age > 30 * 24 * 60 * 60 * 1000) return false;
    if (baselineUsd && baselineUsd > 0) {
      const ratio = row.price_usd / baselineUsd;
      if (ratio > 10 || ratio < 0.1) return false;
    }
    return true;
  }).sort((a, b) => Date.parse(b.scraped_at) - Date.parse(a.scraped_at));
}

/** Manual prices stay published until an admin replaces or withdraws them. */
export function selectPublishedObservation(
  rows: PublishedObservation[],
  unit: string,
  baselineUsd?: number | null,
  now = Date.now(),
): PublishedObservation | null {
  const valid = eligible(rows, unit, baselineUsd, now);
  return valid.find(row => row.source_name === MANUAL_PRICE_SOURCE) ?? valid[0] ?? null;
}

export function latestSupplierObservations<T extends PublishedObservation & { location?: string | null }>(
  rows: T[], unit: string, baselineUsd?: number | null, now = Date.now(),
): T[] {
  const seen = new Set<string>();
  return eligible(rows, unit, baselineUsd, now).filter(row => {
    if (row.source_name === MANUAL_PRICE_SOURCE) return false;
    const supplier = row.supplier_name?.trim() || row.source_name?.trim() || row.id;
    const key = JSON.stringify([supplier.toLowerCase(), row.location?.trim().toLowerCase() ?? '']);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
