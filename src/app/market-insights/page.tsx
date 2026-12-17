'use client';

import { isLaborCategory } from '@/lib/calculations/laborSubstages';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import MainLayout from '@/components/layout/MainLayout';
import Input from '@/components/ui/Input';
import { useCurrency } from '@/components/ui/CurrencyToggle';
import { supabase } from '@/lib/supabase';
import { useReveal } from '@/hooks/useReveal';
import {
  TrendUp,
  TrendDown,
  MagnifyingGlass,
  Cube,
  Drop,
  CheckCircle,
  Lightning,
  ChartLineUp,
  Storefront,
  Database as DatabaseIcon,
  Wrench,
  Tree,
  PaintBrush,
  Hammer,
  HardHat,
  Mountains,
  House,
} from '@phosphor-icons/react';
import {
  materials,
  getBestPrice,
} from '@/lib/materials';
import type { PublishedObservation } from '@/lib/pricing/publishedPrice';
import { marketSnapshot, TREND_MIN_GAP_DAYS, TREND_MAX_GAP_DAYS } from '@/lib/pricing/priceTrend';
import { mergeCatalog } from '@/lib/catalog/mergeCatalog';
import { loadCatalogRows } from '@/lib/catalog/useCatalog';

// Material categories for filtering
// Every catalogue category. Steel, timber, plumbing and the rest were missing,
// so materials in them (Y12 rebar, from the home page) had no filter of their own.
const categories = [
  { id: 'all', label: 'All', icon: Cube },
  { id: 'bricks', label: 'Bricks', icon: Cube },
  { id: 'cement', label: 'Cement', icon: CheckCircle },
  { id: 'sand', label: 'Sand', icon: Drop },
  { id: 'aggregates', label: 'Aggregates', icon: Mountains },
  { id: 'steel', label: 'Steel', icon: Wrench },
  { id: 'roofing', label: 'Roofing', icon: House },
  { id: 'timber', label: 'Timber', icon: Tree },
  { id: 'electrical', label: 'Electrical', icon: Lightning },
  { id: 'plumbing', label: 'Plumbing', icon: Drop },
  { id: 'finishes', label: 'Finishes', icon: PaintBrush },
  { id: 'hardware', label: 'Hardware', icon: Hammer },
  { id: 'labor', label: 'Labour', icon: HardHat },
];

const comparisonWindow = `${TREND_MIN_GAP_DAYS}–${TREND_MAX_GAP_DAYS} days`;
const marketDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Harare',
});

async function loadObservations(signal: AbortSignal): Promise<PublishedObservation[] | null> {
  // A single capped response can drop the older half of a comparison.
  const rows: PublishedObservation[] = [];
  const pageSize = 1000;
  while (!signal.aborted) {
    const { data, error } = await supabase
      .from('price_observations')
      .select('id, material_key, price_usd, price_zwg, unit, source_name, supplier_name, scraped_at, review_status')
      .in('review_status', ['auto', 'confirmed'])
      .order('scraped_at', { ascending: false })
      .order('id')
      .range(rows.length, rows.length + pageSize - 1)
      .abortSignal(signal);
    if (error || !data) return null;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
  return null;
}

function PriceDisplay({ priceUsd, priceZwg }: { priceUsd: number; priceZwg: number | null }) {
  const { formatPrice } = useCurrency();
  return <>{formatPrice(priceUsd, priceZwg ?? priceUsd * 30)}</>;
}

/** Catalogue units are inconsistent: some already start with "per". */
function formatUnit(unit: string): string {
  const u = unit.trim();
  return /^per\b/i.test(u) ? u.charAt(0).toUpperCase() + u.slice(1) : `Per ${u}`;
}

export default function MarketInsightsPage() {
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'price' | 'change'>('name');
  // Set by the summary cards: only materials whose price moved, or only those
  // with no price yet.
  const [focus, setFocus] = useState<'none' | 'movers' | 'unpriced'>('none');

  const [snapshot, setSnapshot] = useState<ReturnType<typeof marketSnapshot> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const isLoading = snapshot === null;
  const failed = snapshot?.sourceCount === null;
  const {
    items: marketPrices = [], measured = 0, avgChange = null, risingCount, fallingCount, sourceCount,
  } = snapshot ?? {};

  useReveal({ deps: [marketPrices.length, selectedCategory, isLoading] });

  useEffect(() => {
    const controller = new AbortController();
    async function fetchPrices() {
      let catalog = materials;
      let observations: PublishedObservation[] | null = null;
      try {
        catalog = mergeCatalog(materials, await loadCatalogRows());
        observations = await loadObservations(controller.signal);
      } catch (error) {
        if (!controller.signal.aborted) console.error('Failed to fetch market prices:', error);
      }
      if (controller.signal.aborted) return;
      const baseItems = catalog.filter(m => !m.hidden).map(({ id, name, category, unit }) => {
        const bestPrice = getBestPrice(id);
        return {
          id, name, category, unit,
          priceUsd: bestPrice?.priceUsd ?? null,
          priceZwg: bestPrice?.priceZwg ?? null,
          lastUpdated: bestPrice?.lastUpdated ?? null,
        };
      });
      setSnapshot(marketSnapshot(baseItems, observations));
    }

    void fetchPrices();
    return () => controller.abort();
  }, [attempt]);

  const filteredMaterials = marketPrices
    .filter((m) => selectedCategory === 'all' || (isLaborCategory(selectedCategory) ? isLaborCategory(m.category) : m.category === selectedCategory))
    .filter((m) => focus === 'none'
      || (focus === 'movers' ? m.move?.trend === 'up' || m.move?.trend === 'down' : m.priceUsd === null || m.priceUsd <= 0))
    .filter((m) => m.name.toLowerCase().includes(searchQuery.toLowerCase()))
    .sort((a, b) => {
      if (sortBy === 'price') return (b.priceUsd ?? -1) - (a.priceUsd ?? -1);
      if (sortBy === 'change') return (b.move?.changePercent ?? -Infinity) - (a.move?.changePercent ?? -Infinity);
      return a.name.localeCompare(b.name);
    });

  const pricedCount = marketPrices.filter((m) => m.priceUsd !== null && m.priceUsd > 0).length;
  const coverage = isLoading ? 'Checking sources…'
    : failed ? 'Source count unavailable'
    : snapshot.empty ? 'No market prices reported. Showing catalogue prices where available.'
    : `${sourceCount} ${sourceCount === 1 ? 'source' : 'sources'} updated in the last 30 days`;

  /** The cards act on the list below them; take the reader there. */
  const showList = (next: { focus?: typeof focus; sort?: typeof sortBy }) => {
    if (next.focus !== undefined) setFocus(next.focus);
    if (next.sort) setSortBy(next.sort);
    setSelectedCategory('all');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('price-list')?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
  };
  const FOCUS_LABEL: Record<Exclude<typeof focus, 'none'>, string> = {
    movers: 'Materials whose price moved',
    unpriced: 'Materials not priced yet',
  };

  return (
    <MainLayout title="Market Insights" mobileNavy>
      <div className="market-page">
        {/* Page Header */}
        <div className="page-header reveal" data-delay="1">
          <div className="header-content">
            {/* MainLayout already renders an <h1> from its title prop, so this
                page was serving two identical top-level headings. */}
            <p>
              Construction material prices for Zimbabwe, from our catalogue and
              live supplier observations where available.
            </p>
          </div>
        </div>

        {failed && (
          <div className="request-error" role="alert">
            <span>We couldn’t load market prices. Showing catalogue prices where available.</span>
            <button type="button" onClick={() => { setSnapshot(null); setAttempt(n => n + 1); }}>
              Retry
            </button>
          </div>
        )}

        {/* Summary Stats — each one opens the part of the list it describes. */}
        <div className="stats-row">
          <button type="button" className="stat-card reveal" data-delay="1"
            onClick={() => showList({ focus: 'none', sort: 'change' })}>
            <div className="stat-icon icon-tile">
              <ChartLineUp size={24} weight="duotone" />
            </div>
            <div>
              <p className="stat-label">Market Trend</p>
              {avgChange === null ? (
                <>
                  <p className="stat-value neutral">&mdash;</p>
                  <p className="stat-period">
                    {failed ? 'Trend unavailable' : `Needs two prices for the same unit, ${comparisonWindow} apart.`}
                  </p>
                </>
              ) : (
                <>
                  <p className={`stat-value ${avgChange >= 0 ? 'up' : 'down'}`}>
                    {avgChange >= 0 ? '+' : ''}{avgChange.toFixed(1)}%
                  </p>
                  <p className="stat-period">
                    Average for {measured} {measured === 1 ? 'material' : 'materials'} with prices {comparisonWindow} apart
                  </p>
                </>
              )}
              <span className="stat-action">Sort by change &rarr;</span>
            </div>
          </button>

          <button type="button" className={`stat-card reveal ${focus === 'movers' ? 'active' : ''}`} data-delay="2"
            onClick={() => showList({ focus: focus === 'movers' ? 'none' : 'movers', sort: 'change' })}
            aria-pressed={focus === 'movers'}>
            <div className="stat-icon icon-tile">
              <Storefront size={24} weight="duotone" />
            </div>
            <div>
              <p className="stat-label">Price Movers</p>
              <p className="stat-value neutral">
                {measured === 0 ? <>&mdash;</> : <>{risingCount} <span className="sub">up</span> · {fallingCount} <span className="sub">down</span></>}
              </p>
              <p className="stat-period">
                {isLoading ? 'Checking prices…' : failed ? 'Price changes unavailable' : measured === 0 ? 'No comparable prices yet'
                  : `Of ${measured} ${measured === 1 ? 'material' : 'materials'} with comparable prices`}
              </p>
              <span className="stat-action">{focus === 'movers' ? 'Show everything' : 'Show the movers'} &rarr;</span>
            </div>
          </button>

          <button type="button" className={`stat-card reveal ${focus === 'unpriced' ? 'active' : ''}`} data-delay="3"
            onClick={() => showList({ focus: focus === 'unpriced' ? 'none' : 'unpriced' })}
            aria-pressed={focus === 'unpriced'}>
            <div className="stat-icon icon-tile">
              <DatabaseIcon size={24} weight="duotone" />
            </div>
            <div>
              <p className="stat-label">Data Coverage</p>
              <p className="stat-value neutral">
                {isLoading ? <>&mdash;</> : <>{pricedCount} <span className="sub">of {marketPrices.length} priced</span></>}
              </p>
              <p className="stat-period" role="status">{coverage}</p>
              <span className="stat-action">
                {focus === 'unpriced' ? 'Show everything' : isLoading ? 'Show unpriced materials' : `See the ${marketPrices.length - pricedCount} not priced`} &rarr;
              </span>
            </div>
          </button>
        </div>

        {/* content grid */}
        <div className="content-grid">
          {/* Sidebar / Filters */}
          <div className="filters-sidebar reveal" data-delay="3">
            <div className="search-box">
              <Input
                aria-label="Search material prices"
                placeholder="Search materials..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                icon={<MagnifyingGlass size={18} weight="bold" />}
              />
            </div>

            <div className="category-list">
              <h3>Categories</h3>
              <div className="pills-container">
                {categories.map((cat) => {
                  const IconComponent = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={selectedCategory === cat.id}
                      className={`category-pill ${selectedCategory === cat.id ? 'active' : ''}`}
                      onClick={() => setSelectedCategory(cat.id)}
                    >
                      <IconComponent size={18} weight={selectedCategory === cat.id ? "fill" : "regular"} />
                      <span>{cat.label}</span>
                      {selectedCategory === cat.id && <div className="active-dot" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sat at the very bottom of the page — roughly 2,500px down, below
                the price table and the disclaimer. The people it is addressed
                to are reading the prices, and never scrolled that far. In the
                sidebar it sits beside what they came to look at, and on narrow
                screens the sidebar stacks above the table rather than after it. */}
            <div className="join-cta">
              <p>
                <strong>In the trade?</strong> List your prices where builders are already looking,
                or register as a contractor to quote on their projects.
              </p>
              <div className="join-cta__actions">
                <Link href="/supplier/register" className="join-cta__link">Register as a supplier &rarr;</Link>
                <Link href="/contractor/register" className="join-cta__link">Register as a contractor &rarr;</Link>
              </div>
            </div>
          </div>

          {/* Main Content */}
          <div className="listings-section reveal" data-delay="4" id="price-list">
            <div className="list-header">
              <h2>{categories.find(c => c.id === selectedCategory)?.label} Prices</h2>
              {focus !== 'none' && (
                <button type="button" className="focus-chip" onClick={() => setFocus('none')}>
                  {FOCUS_LABEL[focus]} <span aria-hidden="true">&times;</span><span className="sr-only">Show all</span>
                </button>
              )}
              <div className="sort-control">
                <select aria-label="Sort material prices" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
                  <option value="name">Sort by Name</option>
                  <option value="price">Sort by Price</option>
                  <option value="change">Sort by Change</option>
                </select>
              </div>
            </div>

            <div className="prices-container">
              {isLoading ? (
                <div className="loading-state">
                  <div className="spinner"></div>
                  <p>Fetching latest market data...</p>
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="prices-table">
                    <thead>
                      <tr>
                        <th className="col-name">Material</th>
                        <th className="col-price">Current Price</th>
                        <th className="col-trend">Trend</th>
                        <th className="col-updated">Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMaterials.map((material) => (
                        <tr key={material.id}>
                          <td data-label="Material" className="col-name">
                            <div className="material-info">
                              <span className="name">{material.name}</span>
                              {/* Units already read "per 50kg bag", so the old
                                  "Per {unit}" prefix produced "Per per 50kg bag". */}
                              <span className="unit">{formatUnit(material.unit)}</span>
                            </div>
                          </td>
                          <td data-label="Current price" className="col-price">
                            {material.priceUsd === null || material.priceUsd <= 0 ? (
                              <span className="no-data">Not priced yet</span>
                            ) : (
                              <div className="price-tag">
                                <PriceDisplay priceUsd={material.priceUsd} priceZwg={material.priceZwg} />
                                {material.isCatalogue && <span className="price-note">Catalogue price</span>}
                              </div>
                            )}
                          </td>
                          <td data-label="Trend" className="col-trend">
                            {!material.move ? (
                              <span className="no-data">{failed ? 'Unavailable' : 'No comparison'}</span>
                            ) : (
                              <div>
                                <div className={`trend-badge ${material.move.trend}`}>
                                  {material.move.trend === 'up' ? <TrendUp size={14} weight="bold" /> :
                                    material.move.trend === 'down' ? <TrendDown size={14} weight="bold" /> :
                                      <div className="dash" />}
                                  <span>
                                    {material.move.trend === 'stable' ? 'Stable' :
                                      `${material.move.changePercent > 0 ? '+' : ''}${material.move.changePercent}%`}
                                  </span>
                                </div>
                                <span className="price-note">Since {marketDate.format(new Date(material.move.since))}</span>
                              </div>
                            )}
                          </td>
                          <td data-label="Updated" className="col-updated">
                            {material.lastUpdated
                              ? marketDate.format(new Date(material.lastUpdated))
                              : <span className="no-data">&mdash;</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="market-disclaimer">
              <p>
                <strong>Note:</strong> Prices are aggregated from local suppliers and classifieds. Always verify final quotes.
              </p>
              <Link href="/ai/quote-scanner" className="quote-link">
                Get an Official Quote &rarr;
              </Link>
            </div>

          </div>
        </div>
      </div>

      <style jsx>{`
        .market-page {
          --color-accent: #1d4ed8;
          max-width: var(--container-max);
          margin: 0 auto;
          padding: var(--space-8) var(--container-padding);
          font-family: var(--font-body);
        }

        /* Header */
        .page-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          margin-bottom: var(--space-8);
          padding-bottom: var(--space-6);
          border-bottom: 1px solid var(--color-border-light);
        }

        .header-content h1 {
          font-family: var(--font-heading);
          font-size: var(--text-h2);
          font-weight: var(--font-bold);
          color: var(--color-heading);
          letter-spacing: -0.03em;
          margin-bottom: var(--space-2);
        }

        .header-content p {
          color: var(--color-text-secondary);
          font-size: var(--text-lg);
          margin: 0;
        }

        .request-error {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          padding: 16px;
          margin-bottom: 16px;
          color: var(--color-text);
          background: var(--color-surface);
          border: 1px solid var(--color-border-light);
          border-radius: 12px;
        }

        .request-error button {
          min-height: 44px;
          padding: 8px 16px;
          border-radius: 8px;
          background: var(--color-accent);
          color: white;
          font-weight: 600;
          cursor: pointer;
        }

        .request-error button:focus-visible, .sort-control select:focus-visible {
          outline: 3px solid var(--color-accent);
          outline-offset: 2px;
        }

        .focus-chip, .category-pill, .sort-control select { min-height: 44px; }

        /* Stats Cards */
        .stats-row {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: var(--grid-gutter);
          margin-bottom: var(--space-10);
        }

        .stat-card {
          background: var(--color-surface);
          border: 1px solid var(--color-border-light);
          border-radius: var(--card-radius);
          padding: var(--card-padding);
          display: flex;
          align-items: flex-start;
          gap: var(--space-4);
          box-shadow: var(--shadow-sm);
          transition: none;
        }
      @media (hover: hover) and (pointer: fine) {
          .stat-card:hover {
              box-shadow: var(--shadow-md);
        }
      }

        /* The cards are buttons now: they sort or filter the list. */
        button.stat-card {
          width: 100%;
          font: inherit;
          color: inherit;
          text-align: left;
          cursor: pointer;
        }

        button.stat-card:focus-visible {
          outline: 2px solid var(--color-focus-ring, #2e6cf6);
          outline-offset: 2px;
        }

        .stat-card.active {
          border-color: var(--color-accent);
          box-shadow: 0 0 0 2px rgba(46, 108, 246, 0.15);
        }

        .stat-action {
          display: inline-block;
          margin-top: 8px;
          color: var(--color-accent);
          font-size: 0.8rem;
          font-weight: 700;
        }

        .focus-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 10px;
          border: 1px solid var(--color-accent);
          border-radius: 999px;
          background: rgba(46, 108, 246, 0.08);
          color: var(--color-accent);
          font-size: 0.8rem;
          font-weight: 700;
          cursor: pointer;
        }

        .stat-icon {
          width: 48px;
          height: 48px;
          border-radius: var(--radius-md);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .stat-icon.neutral { background: var(--color-mist); color: var(--color-slate-light); }
        .stat-icon.blue { background: rgba(46, 108, 246, 0.1); color: var(--color-accent); }

        .stat-label {
          font-size: var(--text-xs);
          text-transform: uppercase;
          letter-spacing: 0.05em;
          font-weight: var(--font-semibold);
          color: var(--color-text-muted);
          margin: 0 0 var(--space-1) 0;
        }

        .stat-value {
          font-family: var(--font-heading);
          font-size: var(--text-h3);
          font-weight: var(--font-bold);
          color: var(--color-text);
          margin: 0 0 var(--space-1) 0;
          display: flex;
          align-items: baseline;
          gap: 4px;
        }

        .stat-value .sub {
          font-size: var(--text-sm);
          color: var(--color-text-muted);
          font-weight: var(--font-medium);
          margin-left: var(--space-1);
          font-family: var(--font-body);
        }

        .stat-value.up { color: var(--color-emerald); }
        .stat-value.down { color: var(--color-danger); }

        .stat-period {
          font-size: var(--text-xs);
          color: var(--color-text-muted);
          margin: 0;
        }

        /* Layout Grid */
        .content-grid {
          display: grid;
          grid-template-columns: 260px 1fr;
          gap: var(--grid-gutter);
        }

        .no-data {
          font-size: var(--text-sm);
          color: var(--color-text-muted);
          font-style: italic;
        }

        /* Sidebar */
        .filters-sidebar {
          display: flex;
          flex-direction: column;
          gap: var(--space-6);
          /* A grid item stretches to its row by default, so this column was as
             tall as the price table and the join CTA at its end landed ~2,200px
             down — the same burial it had at the page bottom. Sizing to content
             keeps the CTA directly under the categories. */
          align-self: start;
        }

        .category-list h3 {
          font-size: var(--text-xs);
          text-transform: uppercase;
          color: var(--color-text-muted);
          font-weight: var(--font-bold);
          margin-bottom: var(--space-3);
          padding-left: var(--space-2);
        }

        .pills-container {
          display: flex;
          flex-direction: column;
          gap: var(--space-1);
        }

        .category-pill {
          display: flex;
          align-items: center;
          gap: var(--space-3);
          padding: var(--space-2) var(--space-3);
          width: 100%;
          background: transparent;
          border: none;
          border-radius: var(--radius-md);
          font-size: var(--text-sm);
          color: var(--color-text-secondary);
          font-weight: var(--font-medium);
          cursor: pointer;
          transition: none;
          text-align: left;
          font-family: var(--font-body);
        }
      @media (hover: hover) and (pointer: fine) {
          .category-pill:hover {
              background: var(--color-mist);
              color: var(--color-text);
        }
      }

        .category-pill.active {
          background: rgba(46, 108, 246, 0.08);
          color: var(--color-accent);
          font-weight: var(--font-semibold);
        }

        .active-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--color-accent);
          margin-left: auto;
        }

        /* Main Listing Area */
        .listings-section {
          display: flex;
          flex-direction: column;
          gap: var(--space-5);
        }

        .list-header {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .list-header h2 {
          font-family: var(--font-heading);
          font-size: var(--text-h4);
          font-weight: var(--font-bold);
          color: var(--color-heading);
          margin: 0;
        }

        .sort-control select {
          background: transparent;
          border: none;
          color: var(--color-text-secondary);
          font-size: var(--text-sm);
          font-weight: var(--font-medium);
          cursor: pointer;
          outline: none;
          font-family: var(--font-body);
        }
      @media (hover: hover) and (pointer: fine) {
          .sort-control select:hover {
              color: var(--color-heading);
        }
      }

        .prices-container {
          background: var(--color-surface);
          border: 1px solid var(--color-border-light);
          border-radius: var(--card-radius);
          box-shadow: var(--shadow-sm);
          overflow: hidden;
          min-height: 400px;
        }

        .prices-table {
          width: 100%;
          border-collapse: collapse;
        }

        .prices-table th {
          position: sticky;
          top: 0;
          text-align: left;
          padding: var(--space-4) var(--space-6);
          background: var(--color-mist);
          border-bottom: 1px solid var(--color-border-light);
          font-size: var(--text-xs);
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--color-text-secondary);
          font-weight: var(--font-bold);
          z-index: 10;
        }

        .prices-table td {
          padding: var(--space-4) var(--space-6);
          border-bottom: 1px solid var(--color-border-light);
          color: var(--color-text);
          vertical-align: middle;
        }

        .prices-table tr:last-child td {
          border-bottom: none;
        }

        .prices-table tr:nth-child(even) {
          background-color: var(--table-zebra-bg);
        }
      @media (hover: hover) and (pointer: fine) {
          .prices-table tr:hover {
              background-color: var(--table-row-hover);
        }
      }

        .material-info {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .material-info .name {
          font-weight: var(--font-semibold);
          color: var(--color-heading);
          font-size: var(--text-sm);
        }

        .material-info .unit {
          font-size: var(--text-xs);
          color: var(--color-text-muted);
        }

        @media (min-width: 769px) {
          .prices-table .col-price, .prices-table .col-trend { text-align: right; }
        }

        .price-tag {
          font-variant-numeric: tabular-nums;
          font-family: var(--font-mono);
          font-weight: var(--font-medium);
          color: var(--color-heading);
          font-size: var(--text-sm);
        }

        .price-note {
          display: block;
          margin-top: 4px;
          color: var(--color-text-secondary);
          font: 400 0.75rem/1.4 var(--font-body);
        }

        .price-note, .col-updated, .trend-badge, .stat-value { font-variant-numeric: tabular-nums; }

        .trend-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border-radius: var(--radius-full);
          font-size: var(--text-xs);
          font-weight: var(--font-semibold);
        }

        .trend-badge.up { background: rgba(22, 163, 74, 0.1); color: var(--color-emerald); }
        .trend-badge.down { background: rgba(220, 38, 38, 0.1); color: var(--color-danger); }
        .trend-badge.stable { background: var(--color-mist); color: var(--color-text-secondary); }

        .dash {
          width: 6px;
          height: 2px;
          background: currentColor;
          border-radius: 2px;
        }

        .col-updated {
          color: var(--color-text-muted);
          font-size: var(--text-xs);
        }

        .join-cta {
          margin-top: var(--space-4);
          padding: var(--space-4);
          border: 1px solid var(--color-border-light);
          border-radius: var(--radius-lg);
          background: var(--color-surface);
        }

        .join-cta p {
          font-size: var(--text-sm);
          color: var(--color-text-secondary);
          line-height: 1.6;
        }

        .join-cta__actions {
          display: flex;
          flex-wrap: wrap;
          gap: var(--space-4);
          margin-top: var(--space-3);
        }

        /* :global() because these are next/link anchors — styled-jsx never
           lands its scope class on them, so an unwrapped rule matches nothing. */
        .join-cta__actions :global(a) {
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          font-size: var(--text-sm);
          font-weight: 600;
          color: var(--color-accent);
          text-decoration: none;
        }
      @media (hover: hover) and (pointer: fine) {
          .join-cta__actions :global(a:hover) {
              text-decoration: underline;
        }
      }

        .market-disclaimer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: var(--space-4) var(--space-6);
          background: var(--color-mist);
          border-radius: var(--radius-md);
          border: 1px solid var(--color-border-light);
          color: var(--color-text-secondary);
          font-size: var(--text-sm);
        }

        .market-disclaimer p { margin: 0; }
        .quote-link {
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          color: var(--color-accent);
          font-weight: var(--font-medium);
          text-decoration: none;
        }
@media (hover: hover) and (pointer: fine) {
    .quote-link:hover {     text-decoration: underline; }
}

        .loading-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          height: 400px;
          color: var(--color-text-muted);
          gap: var(--space-4);
        }

        .spinner {
          width: 32px;
          height: 32px;
          border: 3px solid var(--color-mist);
          border-top-color: var(--color-accent);
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }

        @keyframes spin { to { transform: rotate(360deg); } }

        @media (max-width: 900px) {
            .stats-row { grid-template-columns: 1fr; gap: var(--space-4); }
            .content-grid { grid-template-columns: 1fr; gap: var(--space-8); }
            /* Grid and flex children default to min-width:auto, so the filter
               column refused to shrink below its content and rendered 476px
               wide inside a 375px screen, pushing the whole page sideways. */
            .content-grid > *, .filters-sidebar, .listings-section { min-width: 0; }
            .filters-sidebar { flex-direction: column; gap: var(--space-4); }
            .category-list { width: 100%; min-width: 0; }
            .pills-container {
              flex-direction: row;
              flex-wrap: nowrap;
              overflow-x: auto;
              gap: 8px;
              padding-bottom: 4px;
              scrollbar-width: none;
            }
            .pills-container::-webkit-scrollbar { display: none; }
            .category-pill { width: auto; flex: 0 0 auto; white-space: nowrap; }
            .page-header { flex-direction: column; align-items: flex-start; gap: var(--space-4); }
        }

        /* Below 768px the price table becomes cards, matching the BOQ and usage
           tables. Four columns of prices do not fit a phone, and a header row
           that has scrolled out of view labels nothing. */
        @media (max-width: 768px) {
            .table-responsive { overflow-x: visible; }
            .prices-table, .prices-table tbody, .prices-table tr, .prices-table td {
              display: block; width: auto;
            }
            .prices-table thead {
              position: absolute; width: 1px; height: 1px;
              overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap;
            }
            .prices-table tr {
              border: 1px solid var(--color-border, var(--pw-line-e2e8f0));
              border-radius: 12px;
              padding: 4px 14px;
              margin-bottom: 10px;
              background: var(--color-surface, var(--pw-fill-ffffff));
            }
            .prices-table td {
              display: flex; align-items: center; justify-content: space-between;
              gap: 14px; padding: 9px 0; text-align: right;
              border: 0; border-bottom: 1px solid var(--color-border-subtle, var(--pw-line-f1f5f9));
            }
            .prices-table td:last-child { border-bottom: 0; }
            .prices-table td::before {
              content: attr(data-label);
              flex-shrink: 0; text-align: left;
              font-size: 0.75rem; font-weight: 600;
              color: var(--color-text-secondary, var(--pw-ink-64748b));
            }
            .prices-table td.col-name { display: block; text-align: left; padding: 12px 0 10px; }
            .prices-table td.col-name::before { content: none; }
        }

        @media (max-width: 640px) {
          .market-page { margin-inline: -8px; padding: 0 0 24px; }
          .page-header { margin-bottom: 16px; padding-bottom: 14px; border-color: var(--color-primary-light); }
          .header-content p, .category-list h3 { color: var(--color-muted-on-navy); }
          .list-header h2 { color: var(--color-text-inverse); }
          .stats-row { gap: 10px; }
          .stat-card { padding: 12px; }
          .stat-card.active { border-color: var(--color-gold-ink); box-shadow: inset 0 0 0 1px var(--color-gold-ink); }
          .pills-container { padding: 4px; }
          .category-pill, .sort-control select {
            min-height: 44px;
            background: var(--color-surface);
            color: var(--color-heading);
          }
          .category-pill.active, .focus-chip {
            background: var(--color-selected-surface);
            color: var(--color-selected-ink);
          }
          .focus-chip { min-height: 44px; border-color: var(--color-gold-ink); }
          .category-pill.active .active-dot { background: var(--color-gold-ink); }
          .sort-control select { border-radius: 8px; padding-inline: 8px; }
          .category-pill:focus-visible, .focus-chip:focus-visible, .sort-control select:focus-visible,
          button.stat-card:focus-visible {
            outline: 2px solid var(--color-gold-on-navy);
            outline-offset: 2px;
          }
        }

        @media (pointer: coarse) {
          .sort-control select, .search-box :global(input) { font-size: 16px; }
        }

        @media (prefers-reduced-motion: reduce) {
          .spinner { animation: none; }
        }
      `}</style>
    </MainLayout>
  );
}
