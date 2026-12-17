import { groupBoqByStage } from '@/lib/boqPresentation';
import { formatUsdAmount, usdPartFormatter } from '@/lib/format';
import type { sharedQuickQuote } from '@/lib/quick-projects/savedEstimate';

/**
 * The text that goes with a shared copy of a project — in a WhatsApp
 * message, an email, or next to the PDF. A snapshot of the numbers, not
 * access: the person receiving it cannot open or change the project (that
 * is what Invite is for).
 *
 * Totals are summed from each line's total_usd, the same figures the BOQ
 * PDF prints, so the message and the attachment agree.
 */

export interface ShareSummaryProject {
  name: string;
  location: string | null;
}

export interface ShareSummaryItem {
  category: string;
  quantity: number;
  unit_price_usd: number;
  total_usd: number | null;
}

const STAGE_LABELS: Record<string, string> = {
  substructure: 'Foundations',
  superstructure: 'Walls',
  roofing: 'Roofing',
  finishing: 'Finishes',
  services: 'Plumbing & electrical',
  exterior: 'Outside works',
  labor: 'Labour',
};

/** "pump_and_controls" → "Pump and controls" for categories without a label. */
const readable = (key: string) => (key.charAt(0).toUpperCase() + key.slice(1)).replace(/[_-]+/g, ' ');

function lineTotal(item: ShareSummaryItem): number | null {
  const stored = Number(item.total_usd);
  const calculated = Number(item.quantity) * Number(item.unit_price_usd);
  const total = item.total_usd != null && Number.isFinite(stored) ? stored : calculated;
  if (!Number.isFinite(total) || (item.quantity > 0 && !(item.unit_price_usd > 0) && total === 0)) return null;
  return total;
}

interface ShareGroup {
  label: string;
  amounts: (number | null)[];
}

function shareText(project: ShareSummaryProject, groups: ShareGroup[], siteUrl: string, quickTotal?: number) {
  const amounts = groups.flatMap(group => group.amounts);
  const total = quickTotal ?? amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const count = amounts.length;
  const missing = amounts.filter(value => value === null).length;
  const subtotals = groups.map(({ amounts }) => {
    const priced = amounts.filter(value => value !== null);
    return priced.length ? priced.reduce((sum, amount) => sum + amount, 0) : null;
  });
  const formatPart = usdPartFormatter(subtotals.filter(value => value !== null), total, true);
  const breakdown = groups.map(({ label }, index) => {
    const value = subtotals[index];
    return `• ${label}: ${value === null ? 'Add from your quote' : formatPart(value)}`;
  });

  const showGroups = groups.length > 1 || (groups.length === 1 && (quickTotal !== undefined || missing > 0));
  return [
    `${project.name}${project.location ? ` — ${project.location}` : ''}`,
    !count ? 'No BOQ items yet.'
      : missing === count ? 'No items priced yet.'
      : `${missing ? 'Priced subtotal' : 'Estimated cost'}: ${formatUsdAmount(total, true)} (${count} BOQ item${count === 1 ? '' : 's'})`,
    ...(missing ? [`Add from your quote · ${missing} missing quote${missing === 1 ? '' : 's'}`] : []),
    ...(showGroups ? ['', ...breakdown] : []),
    '',
    `Estimate made with ZimEstimate — prices change, so confirm with suppliers. ${siteUrl}`,
  ].join('\n');
}

export function projectShareSummary(project: ShareSummaryProject, items: ShareSummaryItem[], siteUrl = 'https://zimestimate.com'): string {
  const groups = Object.entries(groupBoqByStage(items)).map(([stage, lines]) => ({
    label: Object.hasOwn(STAGE_LABELS, stage) ? STAGE_LABELS[stage] : readable(stage),
    amounts: lines.map(lineTotal),
  }));
  return shareText(project, groups, siteUrl);
}

export function quickShareSummary(project: ShareSummaryProject, quote: ReturnType<typeof sharedQuickQuote>, siteUrl = 'https://zimestimate.com'): string {
  const groups: ShareGroup[] = Array.from(quote.byCategory, ([label, lines]) => ({
    label,
    amounts: lines.map(item => quote.missing.has(item) ? null : Number(item.totalCostUsd)),
  }));
  if (quote.labour) groups.push({ label: 'Labour', amounts: [quote.labour] });
  if (quote.totals.markupUsd) groups.push({ label: 'Contractor markup', amounts: [quote.totals.markupUsd] });
  return shareText(project, groups, siteUrl, quote.totals.grandTotalUsd);
}
