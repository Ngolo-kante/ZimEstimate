import {
  isEligiblePrice, observationTime, recentPriceSource, selectPublishedObservation,
  type PriceCandidate, type PublishedObservation,
} from './publishedPrice';

const DAY = 24 * 60 * 60 * 1000;
export const TREND_MIN_GAP_DAYS = 28;
export const TREND_MAX_GAP_DAYS = 120;

export type TrendObservation = PriceCandidate;
export type PriceMove = { changePercent: number; trend: 'up' | 'down' | 'stable'; since: string };

/** Find the latest comparable observation relative to the published price, not today. */
export function priceMove(
  current: { priceUsd: number; at: string; unit?: string | null; baselineUsd?: number | null },
  history: TrendObservation[],
): PriceMove | null {
  const currentAt = observationTime(current.at);
  if (!Number.isFinite(currentAt) || !Number.isFinite(current.priceUsd) || current.priceUsd <= 0) return null;
  // Compare like with like: a price saved without a unit (most scraped rows)
  // only with other unitless prices, and a known unit only with the same unit.
  const kind = (unit?: string | null) => unit?.trim().toLowerCase() ?? '';
  const currentKind = kind(current.unit);

  let latest = -Infinity;
  let move: PriceMove | null = null;
  for (const row of history) {
    if (kind(row.unit) !== currentKind) continue;
    if (!isEligiblePrice(row, currentKind, current.baselineUsd)) continue;
    const at = observationTime(row.scraped_at);
    const gap = (currentAt - at) / DAY;
    if (!Number.isFinite(at) || at <= latest || gap < TREND_MIN_GAP_DAYS || gap > TREND_MAX_GAP_DAYS) continue;

    const ratio = current.priceUsd / row.price_usd;
    if (ratio > 10 || ratio < 0.1) continue;
    latest = at;
    const changePercent = Math.round((ratio - 1) * 1000) / 10;
    move = {
      changePercent,
      trend: changePercent > 1 ? 'up' : changePercent < -1 ? 'down' : 'stable',
      since: row.scraped_at,
    };
  }
  return move;
}

type CataloguePrice = {
  id: string;
  name: string;
  category: string;
  unit: string;
  priceUsd: number | null;
  priceZwg: number | null;
  lastUpdated: string | null;
};

/** Only visible materials contribute to coverage. A null response means the request failed. */
export function marketSnapshot(
  catalogue: CataloguePrice[], observations: PublishedObservation[] | null, now = Date.now(),
) {
  const byMaterial = new Map<string, PublishedObservation[]>();
  for (const row of observations ?? []) {
    const rows = byMaterial.get(row.material_key);
    if (rows) rows.push(row);
    else byMaterial.set(row.material_key, [row]);
  }

  const sources = new Set<string>();
  const items = catalogue.map(item => {
    const rows = byMaterial.get(item.id) ?? [];
    for (const row of rows) {
      const source = recentPriceSource(row, item.unit, item.priceUsd, now);
      if (source) sources.add(source);
    }
    const current = selectPublishedObservation(rows, item.unit, item.priceUsd, now);
    if (!current || current.price_usd === null) {
      return { ...item, isCatalogue: item.priceUsd !== null, move: null };
    }
    return {
      ...item,
      priceUsd: current.price_usd,
      priceZwg: current.price_zwg,
      lastUpdated: current.scraped_at,
      isCatalogue: false,
      move: priceMove({
        priceUsd: current.price_usd, at: current.scraped_at, unit: current.unit ?? null, baselineUsd: item.priceUsd,
      }, rows),
    };
  });

  const moves = items.flatMap(item => item.move ? [item.move] : []);
  return {
    items,
    sourceCount: observations === null ? null : sources.size,
    empty: observations?.length === 0,
    measured: moves.length,
    avgChange: moves.length ? moves.reduce((sum, move) => sum + move.changePercent, 0) / moves.length : null,
    risingCount: moves.filter(move => move.trend === 'up').length,
    fallingCount: moves.filter(move => move.trend === 'down').length,
  };
}
