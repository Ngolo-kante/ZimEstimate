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

const RECENT_MS = 30 * 24 * 60 * 60 * 1000;

export type PriceCandidate = {
  price_usd: number | null;
  scraped_at: string;
  review_status: string;
  unit?: string | null;
  source_name?: string | null;
};

export function observationTime(value: string): number {
  // Date.parse silently rolls an impossible ISO day (e.g. 31 April) into the next month.
  const date = value?.slice(0, 10);
  const midnight = Date.parse(date);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(value);
}

/** Shared checks before applying the current-price or trend time window. */
export function isEligiblePrice(
  row: PriceCandidate, unit: string, baselineUsd?: number | null,
): row is PriceCandidate & { price_usd: number } {
  if (!Number.isFinite(row.price_usd) || !row.price_usd || row.price_usd <= 0) return false;
  if (!['auto', 'confirmed'].includes(row.review_status)) return false;
  // Publication permits an unknown unit, but never an explicit mismatch.
  if (unit.trim() && row.unit && row.unit.trim().toLowerCase() !== unit.trim().toLowerCase()) return false;
  if (row.source_name === MANUAL_PRICE_SOURCE) return row.review_status === 'confirmed';
  if (baselineUsd && baselineUsd > 0) {
    const ratio = row.price_usd / baselineUsd;
    if (ratio > 10 || ratio < 0.1) return false;
  }
  return true;
}

function eligible<T extends PublishedObservation>(
  rows: T[],
  unit: string,
  baselineUsd?: number | null,
  now = Date.now(),
): T[] {
  return rows.filter((row) => {
    if (!isEligiblePrice(row, unit, baselineUsd)) return false;
    const age = now - observationTime(row.scraped_at);
    return age >= 0 && (row.source_name === MANUAL_PRICE_SOURCE || age <= RECENT_MS);
  }).sort((a, b) => Date.parse(b.scraped_at) - Date.parse(a.scraped_at));
}

/** Even a permanent manual price only counts as a recent source for 30 days. */
export function recentPriceSource(
  row: PublishedObservation, unit: string, baselineUsd: number | null, now: number,
): string | null {
  if (!isEligiblePrice(row, unit, baselineUsd)) return null;
  const age = now - observationTime(row.scraped_at);
  if (!(age >= 0 && age <= RECENT_MS)) return null;
  if (row.source_name === MANUAL_PRICE_SOURCE) return 'zimestimate';
  const name = row.source_name?.trim() || row.supplier_name?.trim();
  return name?.toLowerCase() || null;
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
