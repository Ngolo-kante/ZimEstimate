import type { Answers, BOQItem, LaborConfig, ProjectType } from './engine/types';
import { priceQuickEstimate } from './engine/boqEngine';
import { formatUsdAmount } from '@/lib/format';
import type { SharedEstimateSummary } from '@/lib/og/sharedEstimate';
// The one list of type labels; re-declaring it is how it drifted before.
import { QUICK_TYPE_LABELS } from '@/lib/quick-projects/typeLabels';

/**
 * A saved quick estimate as anyone with its share link sees it.
 *
 * Only what get_shared_quick_boq returns (migration 053): the estimate itself.
 * Not the owner, the linked project, the money they have put aside, their
 * target date or their compliance progress — those stay private even when
 * the estimate is shared.
 */

export interface SharedQuickEstimate {
  projectType: ProjectType;
  answers: Answers;
  boqItems: BOQItem[];
  labor: LaborConfig;
  markupPct: number;
  currency: 'USD' | 'ZWG';
  updatedAt: string;
}

/** The owner's own name for it, or a plain one. Used on the page and the preview. */
export function estimateName(projectType: string, answers: Answers | Record<string, unknown> | null | undefined): string {
  const named = (answers as Record<string, unknown> | null | undefined)?.project_name;
  if (typeof named === 'string' && named.trim()) return named.trim();
  return `${QUICK_TYPE_LABELS[projectType] ?? 'Quick'} estimate`;
}

const includedItem = (item: BOQItem) => item.included !== false && !item.owned;

/** Materials only, before the engine adds labour and contractor markup. */
export function quickEstimateTotal(items: BOQItem[]): number {
  return priceQuickEstimate(items, { enabled: false, method: 'percentage' }).materialsSubtotal;
}

/** Keep quick categories separate from house stages, including explicit installation lines. */
export function sharedQuickQuote(estimate: Pick<SharedQuickEstimate, 'boqItems' | 'labor' | 'markupPct' | 'answers'>) {
  const items = estimate.boqItems.filter(includedItem);
  const { materialsSubtotal, labour, totals } = priceQuickEstimate(items, estimate.labor, estimate.markupPct);
  const byCategory = new Map<string, BOQItem[]>();
  const missing = new Set<BOQItem>();
  for (const item of items) {
    const group = byCategory.get(item.category) ?? [];
    group.push(item);
    byCategory.set(item.category, group);
    // The solar editor accepts an explicit free installation quote.
    const freeInstall = item.id === 'sol_install' && estimate.answers.install_quote_usd === 0;
    if (item.quantity > 0 && !(item.unitCostUsd > 0) && !(item.totalCostUsd > 0) && !freeInstall) {
      missing.add(item);
    }
  }
  const includesLabour = items.some(item => /^labou?r$/i.test(item.category));
  const subtotalLabel = includesLabour ? 'Priced items' : missing.size ? 'Priced materials' : 'Materials';
  return { items, byCategory, missing, materialsSubtotal, labour, totals, includesLabour, subtotalLabel };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checked before the database is asked, so a mangled link is "not found", not an error. */
export function isShareToken(value: string): boolean {
  return UUID.test(value);
}

type SharedRow = {
  project_type: ProjectType;
  answers: Answers | null;
  boq_items: BOQItem[] | null;
  labor_enabled: boolean | null;
  labor_method: string | null;
  labor_value: number | null;
  labor_days: number | null;
  labor_workers: number | null;
  markup_pct: number | null;
  currency: 'USD' | 'ZWG' | null;
  updated_at: string;
};

/** The function's JSON, in the shape the app uses. Null for anything malformed. */
export function toSharedQuickEstimate(raw: unknown): SharedQuickEstimate | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as SharedRow;
  if (!row.project_type) return null;

  return {
    projectType: row.project_type,
    answers: row.answers ?? ({} as Answers),
    boqItems: Array.isArray(row.boq_items) ? row.boq_items : [],
    labor: {
      enabled: Boolean(row.labor_enabled),
      method: (row.labor_method as LaborConfig['method']) ?? 'percentage',
      percentage: row.labor_method === 'percentage' ? (row.labor_value ?? 25) : undefined,
      dailyRateUsd: row.labor_method === 'daily_rate' ? (row.labor_value ?? 35) : undefined,
      days: row.labor_days ?? undefined,
      workerCount: row.labor_workers ?? undefined,
    },
    markupPct: Number(row.markup_pct) || 0,
    currency: row.currency ?? 'USD',
    updatedAt: row.updated_at,
  };
}

/**
 * The preview covers included BOQ lines only. The linked page also shows
 * any separately calculated labour and contractor markup.
 */
export function summariseSavedEstimate(estimate: SharedQuickEstimate): SharedEstimateSummary {
  const { items, materialsSubtotal, missing, subtotalLabel } = sharedQuickQuote(estimate);
  const label = QUICK_TYPE_LABELS[estimate.projectType] ?? 'Quick';
  const priced = items.length - missing.size;
  const amount = formatUsdAmount(materialsSubtotal, true);
  const heading = !items.length ? 'No BOQ items yet.'
    : !priced ? 'No items priced yet.'
    : `${subtotalLabel}: ${amount}`;
  const detail = !items.length ? 'Open the estimate for details'
    : missing.size ? `Add from your quote · ${missing.size} item${missing.size === 1 ? '' : 's'}`
    : `${priced} item${priced === 1 ? '' : 's'} · priced for Zimbabwe`;

  return {
    kicker: label.toUpperCase(),
    headline: estimateName(estimate.projectType, estimate.answers),
    lines: [heading, detail],
    description: `${label} estimate — ${heading}${priced ? ' · ' : ' '}${detail}.`,
    cta: 'See every line',
  };
}
