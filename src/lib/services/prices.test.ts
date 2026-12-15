import { beforeEach, describe, expect, it, vi } from 'vitest';

type QueryResult = { data: unknown; error: unknown };
type QueryHandler = (state: { table: string }) => QueryResult;

const createSupabaseMock = (handlers: Record<string, QueryHandler>) => {
  return {
    from: (table: string) => {
      const state = { table };
      const exec = () => (handlers[table] ? handlers[table](state) : { data: null, error: null });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock builder requires self-referencing any
      const builder: Record<string, any> = {
        select: () => builder,
        eq: () => builder,
        gte: () => builder,
        in: () => builder,
        order: () => builder,
        limit: () => builder,
        single: () => builder,
        maybeSingle: () => builder,
      };
      builder.then = (resolve: (v: QueryResult) => void, reject: (e: unknown) => void) => Promise.resolve(exec()).then(resolve, reject);
      builder.catch = (reject: (e: unknown) => void) => Promise.resolve(exec()).catch(reject);
      return builder;
    },
  };
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe('price services', () => {
  it('returns scraped price when observations exist', async () => {
    vi.doMock('@/lib/supabase', () => ({
      hasSupabaseConfig: true,
      supabase: createSupabaseMock({
        price_observations: () => ({
          data: [
            {
              material_key: 'cement',
              review_status: 'auto',
              source_name: 'Supplier A site',
              unit: null,
              price_usd: 120,
              price_zwg: 3600,
              confidence: 4,
              scraped_at: new Date().toISOString(),
              supplier_name: 'Supplier A',
              location: 'Harare',
            },
          ],
          error: null,
        }),
      }),
    }));

    vi.doMock('@/lib/materials', () => ({
      getBestPrice: () => null,
      getMaterialById: () => ({ unit: 'per 50kg bag' }),
      getPricesForMaterial: () => [],
      materials: [],
    }));

    const { getLatestPrice } = await import('./prices');
    const result = await getLatestPrice('cement');

    expect(result).not.toBeNull();
    expect(result?.source).toBe('scraped');
    expect(result?.priceUsd).toBe(120);
  });

  it.each([true, false])('uses reference rates without observations (configured: %s)', async (configured) => {
    vi.doMock('@/lib/supabase', () => ({
      hasSupabaseConfig: configured,
      supabase: configured ? createSupabaseMock({
        price_observations: () => ({ data: [], error: null }),
      }) : null,
    }));

    vi.doMock('@/lib/materials', () => ({
      getBestPrice: () => ({
        priceUsd: 95,
        priceZwg: 2850,
        lastUpdated: '2026-02-01',
      }),
      getMaterialById: () => ({ unit: 'per tonne' }),
      getPricesForMaterial: () => [],
      materials: [],
    }));

    const { getLatestPrice, getBatchPrices } = await import('./prices');
    const result = await getLatestPrice('steel');
    const batch = await getBatchPrices(['steel', 'cement']);
    expect(batch.get('cement')?.source).toBe('static');

    expect(result).not.toBeNull();
    expect(result?.source).toBe('static');
    expect(result?.priceUsd).toBe(95);
  });

  it('computes weekly trend from price_weekly history', async () => {
    vi.doMock('@/lib/supabase', () => ({
      hasSupabaseConfig: true,
      supabase: createSupabaseMock({
        price_observations: () => ({
          data: [
            {
              material_key: 'bricks',
              review_status: 'auto',
              price_usd: 10,
              price_zwg: 300,
              confidence: 3,
              scraped_at: new Date().toISOString(),
            },
          ],
          error: null,
        }),
        price_weekly: () => ({
          data: [
            { material_key: 'bricks', week_start: '2026-01-08', avg_price_usd: 10 },
            { material_key: 'bricks', week_start: '2026-01-01', avg_price_usd: 8 },
          ],
          error: null,
        }),
      }),
    }));

    vi.doMock('@/lib/materials', () => ({
      getBestPrice: () => null,
      getMaterialById: () => ({ unit: 'per 50kg bag' }),
      getPricesForMaterial: () => [],
      materials: [],
    }));

    const { getPriceWithTrend } = await import('./prices');
    const result = await getPriceWithTrend('bricks');

    expect(result).not.toBeNull();
    expect(result?.trend).toBe('up');
    expect(result?.priceHistory.length).toBe(2);
  });
});
